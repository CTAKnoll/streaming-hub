import {createHash,randomUUID} from 'node:crypto';
import {manualHistoryRow,type HistoryPreview} from '../../domain/history';
import {immediateTransaction} from './database';
import type {SqliteDatabase} from './driver';
import {eventContext,assignment} from './corrections';
import {resolveSource} from './media-resolution';
import {pointer,writePointer} from './pointer-writer';

type Preview = Extract<HistoryPreview,{ok:true}>;
type Assignment = {
  serviceId: string;
  providerProfileId: string | null;
  /** Trusted, already verified source mapping scope. Absent by default for manual files. */
  verifiedMediaScope?: string;
  viewerSetId?: string;
};
const reported = (row: Preview['rows'][number]['data']) => row.completed === true ? 'completed' :
  row.positionMs !== null ? 'progress' : 'unknown';

export function commitHistory(db:SqliteDatabase, input: Assignment, preview:Preview, now=Date.now(), fault?:()=>void) {
  return immediateTransaction(db,()=>{
    if (!preview.ok || preview.rows.length < 1 || preview.rows.length > 5000) throw new Error('Invalid import preview');
    if (input.providerProfileId && !db.prepare('SELECT 1 FROM provider_viewing_profile WHERE id=? AND service_id=?')
      .get(input.providerProfileId,input.serviceId)) throw new Error('Unknown provider viewing profile');
    if (input.viewerSetId && !db.prepare(`SELECT 1 FROM viewer_set s WHERE s.id=? AND NOT EXISTS (
      SELECT 1 FROM viewer_set_member m JOIN viewer v ON v.id=m.viewer_id WHERE m.viewer_set_id=s.id AND v.archived_at_ms IS NOT NULL)`)
      .get(input.viewerSetId)) throw new Error('Invalid import viewer set');
    const run = randomUUID();
    const scope = input.providerProfileId ?? 'manual-unassigned';
    const set = input.viewerSetId ?? null;
    db.prepare(`INSERT INTO import_run(id,service_id,provider_profile_id,assigned_viewer_set_id,assignment_scope_json,
      importer_version,started_at_ms,status) VALUES (?,?,?,?,?,'manual-v1',?,'running')`)
      .run(run,input.serviceId,input.providerProfileId,set,JSON.stringify({assignment:set?'explicit':'unknown'}),now);
    const counters={newRecords:0,revisions:0,unchanged:0,matched:0,ambiguous:0,distinct:0,seeded:0};
    const seen = new Set<string>();
    for (const {number,data} of preview.rows) {
      const row = manualHistoryRow.parse(data);
      if (!Number.isSafeInteger(number) || number < 1 || seen.has(row.recordKey)) throw new Error('Invalid import row');
      seen.add(row.recordKey);
      const serialized = JSON.stringify(row);
      const digest = createHash('sha256').update(serialized).digest('hex');
      const previous = db.prepare(`SELECT id,default_viewer_set_id FROM import_record
        WHERE service_id=? AND source_scope_key=? AND identity_key=?`).get(input.serviceId,scope,row.recordKey);
      const recordId = previous ? String(previous.id) : randomUUID();
      if (!previous) {
        counters.newRecords++;
        db.prepare(`INSERT INTO import_record(id,service_id,provider_profile_id,source_scope_key,identity_key,
          identity_confidence,first_import_run_id,default_viewer_set_id,created_at_ms) VALUES (?,?,?,?,?,'stable_id',?,?,?)`)
          .run(recordId,input.serviceId,input.providerProfileId,scope,row.recordKey,run,set,now);
      }
      const existing = db.prepare('SELECT id FROM import_record_revision WHERE import_record_id=? AND payload_digest=?')
        .get(recordId,digest);
      const revisionId = existing ? String(existing.id) : randomUUID();
      if (existing) counters.unchanged++;
      else {
        counters.revisions++;
        const media = input.verifiedMediaScope ? db.prepare(`SELECT id FROM source_media WHERE service_id=?
          AND source_scope_key=? AND source_namespace=? AND source_media_key=?
          AND (media_kind_hint=? OR ?='unknown')`).get(input.serviceId,input.verifiedMediaScope,input.serviceId,row.mediaKey,row.kind,row.kind) : null;
        const sourceMediaId = typeof media?.id === 'string' ? media.id : null;
        db.prepare(`INSERT INTO import_record_revision(id,import_record_id,import_run_id,source_media_id,occurred_at_ms,
          time_precision,reported_status,reported_position_ms,reported_runtime_ms,source_payload_json,payload_digest,received_at_ms)
          VALUES (?,?,?,?,?,'millisecond',?,?,?,?,?,?)`).run(revisionId,recordId,run,sourceMediaId,row.viewedAtMs,
          reported(row),row.positionMs,row.runtimeMs,serialized,digest,now);
        const candidates = sourceMediaId ? db.prepare(`SELECT DISTINCT e.viewing_session_id FROM playback_event e
          WHERE e.source_media_id=? AND e.occurred_at_ms BETWEEN ? AND ? LIMIT 2`)
          .all(sourceMediaId,Math.max(0,row.viewedAtMs-60_000),Math.min(Number.MAX_SAFE_INTEGER,row.viewedAtMs+60_000)) : [];
        const exact = sourceMediaId && candidates.length === 1 ? db.prepare(`SELECT event_id,viewing_session_id FROM playback_event
          WHERE viewing_session_id=? AND source_media_id=? AND occurred_at_ms=?
          AND ((?=1 AND event_type='ENDED') OR (?=0 AND position_ms=?))
          ORDER BY source_sequence LIMIT 1`).get(String(candidates[0].viewing_session_id),sourceMediaId,row.viewedAtMs,
          row.completed===true?1:0,row.completed===true?1:0,row.positionMs) : null;
        const status = exact ? 'matched' : candidates.length ? 'ambiguous' : 'distinct';
        counters[status]++;
        const previousLink = db.prepare('SELECT id FROM reconciliation_link WHERE import_record_id=? ORDER BY ledger_seq DESC LIMIT 1')
          .get(recordId);
        db.prepare(`INSERT INTO reconciliation_link(id,import_record_id,matched_viewing_session_id,status,
          method,confidence,supersedes_id,evidence_json,created_at_ms) VALUES (?,?,?,?,?,?,?,?,?)`)
          .run(randomUUID(),recordId,exact ? String(exact.viewing_session_id) : null,status,'manual_v1_exact_source_and_anchor',
            exact?1:null,previousLink ? String(previousLink.id) : null,JSON.stringify({eventId:exact?.event_id??null,revisionId}),now);
        const assigned = previous ? previous.default_viewer_set_id : set;
        if (status==='distinct' && sourceMediaId && typeof assigned==='string' && row.completed !== true &&
            row.positionMs !== null && row.runtimeMs !== null && row.positionMs < row.runtimeMs) {
          const resolved = resolveSource(db,sourceMediaId,now);
          const target = resolved.target;
          const runtime = target ? db.prepare('SELECT runtime_ms FROM playback_timeline WHERE id=?').pluck().get(target.timelineId) : null;
          if (target && runtime === row.runtimeMs && pointer(db,assigned,target.scopeWorkId).id === null) {
            writePointer(db,assigned,target.scopeWorkId,null,{...target,positionMs:row.positionMs},{reason:'import_seed',atMs:now,importId:recordId});
            counters.seeded++;
          }
        }
      }
      db.prepare('INSERT INTO import_run_record VALUES (?,?,?,?)').run(run,number,recordId,revisionId);
    }
    fault?.();
    db.prepare(`UPDATE import_run SET status='completed',finished_at_ms=?,diagnostics_json=? WHERE id=?`)
      .run(now,JSON.stringify(counters),run);
    return {runId:run,...counters};
  });
}

export function effectiveImport(db:SqliteDatabase, recordId:string) {
  const row = db.prepare(`SELECT r.default_viewer_set_id,l.status,l.evidence_json,v.reported_status,
    (SELECT run.id FROM import_run run WHERE run.id=v.import_run_id) AS run_id
    FROM import_record r JOIN reconciliation_link l ON l.ledger_seq=(SELECT MAX(ledger_seq) FROM reconciliation_link WHERE import_record_id=r.id)
    JOIN import_record_revision v ON v.id=json_extract(l.evidence_json,'$.revisionId') WHERE r.id=?`).get(recordId);
  if (!row) return null;
  if (row.status==='matched') {
    const eventId: unknown = JSON.parse(String(row.evidence_json)).eventId;
    const context = typeof eventId==='string' ? eventContext(db,eventId) : null;
    return {status:'matched',included:context ? assignment(db,context).included : false,
      viewerSetId:context ? assignment(db,context).viewerSetId : null,completionAssertion:false};
  }
  const edits = db.prepare(`SELECT operation,assigned_viewer_set_id FROM correction c WHERE
    (c.import_record_id=? OR c.import_run_id=?) AND NOT EXISTS (SELECT 1 FROM correction undo WHERE undo.revoked_correction_id=c.id)
    ORDER BY ledger_seq DESC`).all(recordId,row.run_id??null);
  const assign=edits.find(e=>e.operation==='assign_attribution'), include=edits.find(e=>e.operation==='include'||e.operation==='exclude');
  const included = row.status==='distinct' && include?.operation!=='exclude';
  const viewerSetId = assign ? assign.assigned_viewer_set_id : row.default_viewer_set_id;
  return {status:row.status,included,viewerSetId:typeof viewerSetId==='string'?viewerSetId:null,
    completionAssertion:included && typeof viewerSetId==='string' && row.reported_status==='completed'};
}
