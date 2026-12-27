import type {SqliteDatabase} from './driver';

export type MediaTarget = {
  scopeWorkId: string; workId: string; sourceMediaId: string | null;
  editionId: string | null; timelineId: string; positionMs: number; order: number | null;
};
export function resolveSource(db: SqliteDatabase, sourceMediaId: string, asOfMs: number) {
  const row = db.prepare(`SELECT m.id,m.work_id,m.edition_id,m.timeline_id,m.resolution_status,
      m.provenance_json,w.kind,w.series_work_id,w.canonical_order,
      s.source_local_timeline_id,t.work_id AS timeline_work,e.work_id AS edition_work,
      e.timeline_id AS edition_timeline,parent.kind AS parent_kind
    FROM source_media s
    LEFT JOIN provider_media_mapping m ON m.ledger_seq=(SELECT ledger_seq FROM provider_media_mapping
      WHERE source_media_id=s.id AND recorded_at_ms<=? ORDER BY ledger_seq DESC LIMIT 1)
    LEFT JOIN media_work w ON w.id=m.work_id
    LEFT JOIN media_work parent ON parent.id=w.series_work_id
    LEFT JOIN playback_timeline t ON t.id=m.timeline_id
    LEFT JOIN media_edition e ON e.id=m.edition_id
    WHERE s.id=?`).get(asOfMs, sourceMediaId);
  const local = typeof row?.source_local_timeline_id === 'string' ? row.source_local_timeline_id : null;
  const work = typeof row?.work_id === 'string' ? row.work_id : null;
  const scope = row?.kind === 'movie' ? work : row?.kind === 'episode' && row.parent_kind === 'series'
    ? String(row.series_work_id) : null;
  const mapped = typeof row?.timeline_id === 'string' && row.timeline_work === work ? row.timeline_id : null;
  const edition = typeof row?.edition_id === 'string' && row.edition_work === work &&
    (row.edition_timeline === null || row.edition_timeline === mapped) ? row.edition_id : null;
  const provenance = typeof row?.provenance_json === 'string' ? JSON.parse(row.provenance_json) as unknown : null;
  if (row?.resolution_status !== 'resolved' || !work || !scope || (row.edition_id !== null && !edition)) {
    return {status: row?.resolution_status === 'partial' ? 'partial' : 'unresolved',
      timelineId: local, target: null, provenance} as const;
  }
  const timelineId = mapped ?? local;
  const target: Omit<MediaTarget, 'positionMs'> | null = timelineId ? {
    scopeWorkId: scope, workId: work, sourceMediaId, editionId: edition,
    timelineId, order: typeof row.canonical_order === 'number' ? row.canonical_order : null,
  } : null;
  return {status: 'resolved', timelineId, target, provenance} as const;
}
