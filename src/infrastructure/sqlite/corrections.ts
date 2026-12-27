import {randomUUID} from 'node:crypto';
import type {EvidenceAnchor} from '../../domain/observation';
import {immediateTransaction} from './database';
import type {SqliteDatabase} from './driver';
import type {MediaTarget} from './media-resolution';
import {pointer, writePointer} from './pointer-writer';

export type EventContext = {
  eventId: string; streamId: string; sequence: number;
  viewingId: string | null; launchId: string | null; viewerSetId: string | null;
};
const eventContextQuery = `SELECT e.event_id,e.source_stream_id,e.source_sequence,v.id AS viewing_id,
  v.launch_id,v.default_viewer_set_id,seg.viewing_session_id IS NOT NULL AS stable
  FROM playback_event e JOIN viewing_session v ON v.id=e.viewing_session_id
  LEFT JOIN observation_segment seg ON seg.viewing_session_id=v.id`;
const text = (value: unknown) => typeof value === 'string' ? value : null;
export function eventContext(db: SqliteDatabase, eventId: string): EventContext | null {
  const row = db.prepare(`${eventContextQuery} WHERE e.event_id=?`).get(eventId);
  return row ? {
    eventId, streamId: String(row.source_stream_id), sequence: Number(row.source_sequence),
    viewingId: row.stable ? String(row.viewing_id) : null,
    launchId: text(row.launch_id), viewerSetId: text(row.default_viewer_set_id),
  } : null;
}
export function assignment(db: SqliteDatabase, c: EventContext): EvidenceAnchor['assignment'] & {
  attributionCorrectionId: string | null; inclusionCorrectionId: string | null;
} {
  const rows = db.prepare(`SELECT c.id,c.operation,c.assigned_viewer_set_id FROM correction c
    WHERE NOT EXISTS (SELECT 1 FROM correction r WHERE r.revoked_correction_id=c.id)
    AND (c.launch_id=? OR c.viewing_session_id=? OR c.event_id=? OR
      (c.source_stream_id=? AND (c.start_sequence IS NULL OR
        (c.start_sequence<=? AND (c.end_sequence_exclusive IS NULL OR c.end_sequence_exclusive>?)))))
    ORDER BY c.ledger_seq DESC`).all(c.launchId,c.viewingId,c.eventId,c.streamId,c.sequence,c.sequence);
  const assign = rows.find(r => r.operation === 'assign_attribution');
  const include = rows.find(r => r.operation === 'include' || r.operation === 'exclude');
  return {viewerSetId: assign ? text(assign.assigned_viewer_set_id) : c.viewerSetId,
    included: include?.operation !== 'exclude', attributionCorrectionId: text(assign?.id),
    inclusionCorrectionId: text(include?.id)};
}

export type CorrectionTarget = 
  | {kind: 'launch' | 'viewing' | 'event' | 'import_run' | 'import_record' | 'manual_assertion'; id: string}
  | {kind: 'stream'; id: string; start?: number; end?: number};
export type CorrectionCommand =
  | {operation: 'assign_attribution'; target: CorrectionTarget; viewerSetId: string | null}
  | {operation: 'include' | 'exclude'; target: CorrectionTarget}
  | {operation: 'revoke'; correctionId: string};
const columns = {
  launch: 'launch_id', viewing: 'viewing_session_id', stream: 'source_stream_id', event: 'event_id',
  import_run: 'import_run_id', import_record: 'import_record_id', manual_assertion: 'assertion_id',
} as const;

/** Reconcile only the causal suffix changed by this ledger action. Never retract unrelated/manual intent. */
function reconcile(db: SqliteDatabase, correctionsId: string, atMs: number) {
  for (const row of db.prepare(`SELECT viewer_set_id,scope_work_id FROM resume_pointer ORDER BY viewer_set_id,scope_work_id`).all()) {
    const set = String(row.viewer_set_id), scope = String(row.scope_work_id);
    const prior = pointer(db, set, scope);
    if (!prior.eventId || (prior.reason !== 'confirmed_playback' && prior.reason !== 'shared_advance')) continue;
    const history = db.prepare(`SELECT id,reason_code,event_id,next_pointer_json FROM resume_pointer_transition
      WHERE viewer_set_id=? AND scope_work_id=? ORDER BY seq DESC`).all(set, scope);
    const isApplicable = (eventId: string) => {
      const ctx = eventContext(db, eventId);
      if (!ctx) return false;
      const effective = assignment(db, ctx);
      if (!effective.included || !effective.viewerSetId) return false;
      if (effective.viewerSetId === set) return true;
      return !!db.prepare(`SELECT 1 FROM viewer_set_member a JOIN viewer_set_member b ON a.viewer_id=b.viewer_id
        JOIN viewer_set s ON s.id=a.viewer_set_id WHERE a.viewer_set_id=? AND b.viewer_set_id=? AND s.member_count=1`)
        .get(set,effective.viewerSetId);
    };
    if (isApplicable(String(prior.eventId))) continue;
    let next: MediaTarget | null = null;
    for (const transition of history.slice(1)) {
      if (transition.reason_code === 'correction') break;
      if (transition.event_id && !isApplicable(String(transition.event_id))) continue;
      next = transition.next_pointer_json ? JSON.parse(String(transition.next_pointer_json)) as MediaTarget : null;
      break;
    }
    writePointer(db, set, scope, prior.id, next, {reason: 'correction', atMs, correctionId: correctionsId});
  }
}

export function correct(db: SqliteDatabase, command: CorrectionCommand, atMs: number, after?: () => void) {
  return immediateTransaction(db, () => {
    const id = randomUUID();
    if (command.operation === 'revoke') {
      if (!db.prepare(`SELECT 1 FROM correction c WHERE c.id=? AND c.operation<>'revoke'
        AND NOT EXISTS(SELECT 1 FROM correction r WHERE r.revoked_correction_id=c.id)`).get(command.correctionId)) {
        throw new Error('Correction cannot be undone');
      }
      db.prepare(`INSERT INTO correction(id,operation,revoked_correction_id,reason_code,recorded_at_ms)
        VALUES (?,'revoke',?,'explicit_undo',?)`).run(id,command.correctionId,atMs);
    } else {
      const target = command.target;
      if (target.kind === 'viewing' &&
        !db.prepare('SELECT 1 FROM observation_segment WHERE viewing_session_id=?').get(target.id)) {
        throw new Error('Viewing membership not stable enough for correction');
      }
      const start = target.kind === 'stream' ? target.start ?? null : null;
      const end = target.kind === 'stream' ? target.end ?? null : null;
      if ((start !== null && (!Number.isSafeInteger(start) || start < 0)) ||
        (end !== null && (!Number.isSafeInteger(end) || start === null || end <= start))) {
        throw new Error('Invalid source sequence range');
      }
      db.prepare(`INSERT INTO correction(id,operation,target_kind,${columns[target.kind]},assigned_viewer_set_id,
        start_sequence,end_sequence_exclusive,reason_code,recorded_at_ms) VALUES (?,?,?,?,?,?,?,'explicit_correction',?)`)
        .run(id,command.operation,target.kind,target.id,
          command.operation === 'assign_attribution' ? command.viewerSetId : null,start,end,atMs);
    }
    reconcile(db,id,atMs);
    after?.();
    return id;
  });
}
