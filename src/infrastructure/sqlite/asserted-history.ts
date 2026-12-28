import {AssertedHistoryPageSchema,type HistoryScope} from '../../domain/catalog';
import type {SqliteDatabase} from './driver';
import {effectiveImport} from './history-import';

/** Separate assertions from measured playback. Unknown/excluded claims do not enter personal history. */
export function assertedHistory(db:SqliteDatabase,scope:HistoryScope,after:string|null) {
 const member=db.prepare('SELECT 1 FROM viewer_set_member WHERE viewer_set_id=? AND viewer_id=?');
 const matches=(id:unknown)=>typeof id==='string'&&(scope.kind==='exact'?scope.setId===id:!!member.get(id,scope.viewerId));
 const manual=after?.startsWith('m:');
 const imports=manual?[]:db.prepare("SELECT 'i:'||id AS cursor,id,'imported' AS source FROM import_record WHERE id>? ORDER BY id LIMIT 21")
  .all(after?.startsWith('i:')?after.slice(2):'');
 const rows=imports.length===21?imports:[...imports,...db.prepare(
  "SELECT 'm:'||id AS cursor,id,'manual' AS source FROM manual_assertion WHERE id>? ORDER BY id LIMIT ?")
  .all(manual?after!.slice(2):'',21-imports.length)];
 const items:unknown[]=rows.slice(0,20).flatMap(r=>{
  if(r.source==='imported'){
   const effective=effectiveImport(db,String(r.id));
   if(!effective?.included||!matches(effective.viewerSetId))return [];
   const row=db.prepare(`SELECT w.id AS work_id,v.occurred_at_ms,v.reported_status,
      substr(COALESCE(w.title,s.title_hint),1,500) AS title
     FROM reconciliation_link l JOIN import_record_revision v ON v.id=json_extract(l.evidence_json,'$.revisionId')
     LEFT JOIN source_media s ON s.id=v.source_media_id
     LEFT JOIN provider_media_mapping m ON m.resolution_status='resolved' AND m.ledger_seq=(
      SELECT MAX(ledger_seq) FROM provider_media_mapping WHERE source_media_id=s.id)
     LEFT JOIN media_work w ON w.id=m.work_id
     WHERE l.import_record_id=? ORDER BY l.ledger_seq DESC LIMIT 1`).get(r.id);
   return row?[{workId:row.work_id,title:row.title,atMs:row.occurred_at_ms,source:'imported',reported:row.reported_status}]:[];
  }
  const row=db.prepare(`SELECT w.id AS work_id,m.viewer_set_id,m.user_supplied_viewed_at_ms,
    m.assertion_kind,substr(w.title,1,500) AS title FROM manual_assertion m JOIN media_work w
    ON w.id=COALESCE(m.target_work_id,m.work_id) WHERE m.id=?`).get(r.id);
  if(!row)return [];
  const edits=db.prepare(`SELECT c.operation,c.assigned_viewer_set_id FROM correction c
   WHERE c.assertion_id=? AND NOT EXISTS (SELECT 1 FROM correction undo WHERE undo.revoked_correction_id=c.id)
   ORDER BY c.ledger_seq DESC`).all(r.id);
  const assign=edits.find(c=>c.operation==='assign_attribution'),include=edits.find(c=>c.operation==='include'||c.operation==='exclude');
  return include?.operation!=='exclude'&&matches(assign?assign.assigned_viewer_set_id:row.viewer_set_id)
   ?[{workId:row.work_id,title:row.title,atMs:row.user_supplied_viewed_at_ms,source:'manual',reported:row.assertion_kind}]:[];
 });
 return AssertedHistoryPageSchema.parse({items,next:rows.length>20?rows[19].cursor:null});
}
