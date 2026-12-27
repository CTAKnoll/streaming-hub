import {randomUUID} from 'node:crypto';
import type {SqliteDatabase} from './driver';
import type {MediaTarget} from './media-resolution';

export type PointerCause = {
  reason: 'confirmed_playback' | 'shared_advance' | 'manual' | 'correction' | 'import_seed' | 'mapping_resolution';
  atMs: number; eventId?: string; launchId?: string | null; correctionId?: string;
  importId?: string; assertionId?: string;
};
export function pointer(db: SqliteDatabase, setId: string, scope: string) {
  const row = db.prepare(`SELECT t.id,t.next_pointer_json,t.committed_at_ms,t.reason_code,t.launch_id,
      e.occurred_at_ms,e.source_stream_id,e.source_sequence,t.event_id
    FROM resume_pointer_transition t LEFT JOIN playback_event e ON e.event_id=t.event_id
    WHERE t.viewer_set_id=? AND t.scope_work_id=? ORDER BY t.seq DESC LIMIT 1`).get(setId, scope);
  return {
    id: typeof row?.id === 'string' ? row.id : null,
    target: typeof row?.next_pointer_json === 'string' ? JSON.parse(row.next_pointer_json) as MediaTarget : null,
    committedAtMs: Number(row?.committed_at_ms ?? 0),
    reason: row?.reason_code ?? null, launchId: row?.launch_id ?? null,
    occurredAtMs: row?.occurred_at_ms ?? null, streamId: row?.source_stream_id ?? null,
    sequence: row?.source_sequence ?? null, eventId: row?.event_id ?? null,
  };
}

export function writePointer(db: SqliteDatabase, setId: string, scope: string, expectedId: string | null,
  next: MediaTarget | null, cause: PointerCause): void {
  if (!db.inTransaction) throw new Error('Pointer write requires a transaction');
  const prior = pointer(db, setId, scope);
  if (prior.id !== expectedId || (next && next.scopeWorkId !== scope)) throw new Error('Stale pointer change');
  const id = randomUUID();
  db.prepare(`INSERT INTO resume_pointer_transition
    (id,viewer_set_id,scope_work_id,previous_pointer_json,next_pointer_json,reason_code,event_id,
    launch_id,correction_id,import_record_id,assertion_id,committed_at_ms)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, setId, scope,
    prior.target ? JSON.stringify(prior.target) : null, next ? JSON.stringify(next) : null,
    cause.reason, cause.eventId ?? null, cause.launchId ?? null, cause.correctionId ?? null,
    cause.importId ?? null, cause.assertionId ?? null, cause.atMs);
  if (!next) db.prepare('DELETE FROM resume_pointer WHERE viewer_set_id=? AND scope_work_id=?').run(setId, scope);
  else db.prepare(`INSERT INTO resume_pointer
    (viewer_set_id,scope_work_id,target_work_id,target_source_media_id,edition_id,timeline_id,position_ms,updated_at_ms,last_transition_id)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(viewer_set_id,scope_work_id) DO UPDATE SET
    target_work_id=excluded.target_work_id,target_source_media_id=excluded.target_source_media_id,
    edition_id=excluded.edition_id,timeline_id=excluded.timeline_id,position_ms=excluded.position_ms,
    updated_at_ms=excluded.updated_at_ms,last_transition_id=excluded.last_transition_id`)
    .run(setId, scope, next.workId, next.sourceMediaId, next.editionId, next.timelineId, next.positionMs, cause.atMs, id);
}

// Null means incompatible or unknown, not equal. Never compare positions across cuts.
export function compareTargets(left: MediaTarget, right: MediaTarget): number | null {
  if (left.scopeWorkId !== right.scopeWorkId) return null;
  if (left.workId === right.workId) {
    return left.timelineId === right.timelineId ? Math.sign(left.positionMs - right.positionMs) : null;
  }
  if (left.order === null || right.order === null || left.order === right.order) return null;
  return Math.sign(left.order - right.order);
}
