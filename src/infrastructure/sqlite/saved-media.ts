import type {SetId} from '../../domain/contracts';
import {ProgressSnapshotSchema,type CatalogCard} from '../../domain/catalog';
import type {SqliteDatabase} from './driver';
import {PAGE_SIZE,type Catalog} from './catalog';
import {assignment,eventContext} from './corrections';
import {effectiveImport} from './history-import';
import {resolveSource} from './media-resolution';
import {nearTail} from '../../domain/continuation';

/** This projection reads stored intent, not a personal viewing classification. */
export class SavedMedia {
 constructor(private db:SqliteDatabase,private catalog:Catalog,private now=Date.now){}
 change(setId:SetId,workId:string,saved:boolean) {
  if(saved) {
   if(!this.db.prepare("SELECT 1 FROM media_work WHERE id=? AND kind IN ('movie','series','episode')").get(workId))return false;
   this.db.prepare(`INSERT INTO watchlist_entry(viewer_set_id,work_id,added_at_ms)
    VALUES (?,?,?) ON CONFLICT DO NOTHING`).run(setId,workId,this.now());
  } else this.db.prepare('DELETE FROM watchlist_entry WHERE viewer_set_id=? AND work_id=?').run(setId,workId);
  return true;
 }
 watchlist(setId:SetId,after:string|null) {
  const rows=this.db.prepare(`SELECT work_id FROM watchlist_entry WHERE viewer_set_id=? AND work_id>?
    ORDER BY work_id LIMIT ?`).all(setId,after??'',PAGE_SIZE+1);
  const items=rows.slice(0,PAGE_SIZE).flatMap(r=>{
   const card=this.catalog.card(String(r.work_id));return card?[card]:[];
  });
  return {items,next:rows.length>PAGE_SIZE?String(rows[PAGE_SIZE-1].work_id):null};
 }
 continuing(setId:SetId,after:string|null,onlyScope?:string) {
  const rows=this.db.prepare(`SELECT p.*,t.reason_code,t.event_id,t.import_record_id,t.assertion_id,m.kind AS target_kind,
    m.series_work_id AS target_series,m.canonical_order AS current_order
   FROM resume_pointer p
   JOIN resume_pointer_transition t ON t.id=p.last_transition_id
   LEFT JOIN media_work m ON m.id=p.target_work_id
   WHERE p.viewer_set_id=? AND p.scope_work_id>? ${onlyScope===undefined?'':'AND p.scope_work_id=?'}
   ORDER BY p.scope_work_id LIMIT ?`).all(setId,after??'',...(onlyScope===undefined?[]:[onlyScope]),PAGE_SIZE+1);
  const items=rows.slice(0,PAGE_SIZE).flatMap(r=>{
   const base=this.catalog.card(String(r.scope_work_id));
   if(!base)return [];
   let valid=true;
   if(typeof r.event_id==='string'){
    const context=eventContext(this.db,r.event_id);
    const credit=context?assignment(this.db,context):null;
    const sharedSolo=credit?.viewerSetId&&r.reason_code==='shared_advance'&&this.db.prepare(`SELECT 1
     FROM viewer_set solo JOIN viewer_set_member m ON m.viewer_set_id=solo.id
     JOIN viewer_set_member other ON other.viewer_id=m.viewer_id WHERE solo.id=? AND solo.member_count=1
      AND other.viewer_set_id=?`).get(setId,credit.viewerSetId);
    valid=!!credit?.included&&(credit.viewerSetId===setId||!!sharedSolo);
   }
   if(r.reason_code==='confirmed_playback'&&typeof r.event_id!=='string')valid=false;
   if(r.reason_code==='import_seed'){
    const claim=typeof r.import_record_id==='string'?effectiveImport(this.db,r.import_record_id):null;
    valid=!!claim?.included&&claim.viewerSetId===setId;
   }
   if(r.reason_code==='manual'&&typeof r.assertion_id==='string'){
    const edits=this.db.prepare(`SELECT c.operation,c.assigned_viewer_set_id FROM correction c
     WHERE c.assertion_id=? AND NOT EXISTS (SELECT 1 FROM correction r WHERE r.revoked_correction_id=c.id)
     ORDER BY c.ledger_seq DESC`).all(r.assertion_id);
    const assign=edits.find(e=>e.operation==='assign_attribution');
    valid=edits.find(e=>e.operation==='include'||e.operation==='exclude')?.operation!=='exclude'&&
     (!assign||assign.assigned_viewer_set_id===setId);
   }
   if(typeof r.target_source_media_id==='string') {
    const mapped=resolveSource(this.db,r.target_source_media_id,this.now()).target;
    valid=valid&&mapped?.workId===r.target_work_id&&mapped?.timelineId===r.timeline_id&&mapped?.editionId===r.edition_id;
   }
   const target=valid&&typeof r.target_work_id==='string'&&(
    (base.work.kind==='movie'&&r.target_work_id===base.work.id)||
    (base.work.kind==='series'&&r.target_kind==='episode'&&r.target_series===base.work.id)
   )?this.catalog.card(r.target_work_id,typeof r.edition_id==='string'?r.edition_id:null):null;
   const provenance=r.reason_code==='manual'?'manual':r.reason_code==='import_seed'?'imported':
    (r.reason_code==='confirmed_playback'||r.reason_code==='shared_advance'||r.reason_code==='correction')&&r.event_id?'observed':'unknown';
   const progress=ProgressSnapshotSchema.parse({
    availability:'collection_unavailable',started:'unknown',completed:'unknown',caughtUp:'unknown',
    intended:target?{workId:target.work.id,editionId:r.edition_id,targetTitle:target.work.title,positionMs:r.position_ms,provenance}:null,
   });
   const card:CatalogCard={work:base.work,offers:target?.offers??[]};
   let nextEpisode=null;
   if(target&&base.work.kind==='series'&&typeof r.current_order==='number'){
    // A sparse index can omit episodes. Require unique adjacent ordinals, not just the next cached title.
    const neighbors=this.db.prepare(`SELECT id,canonical_order FROM media_work WHERE kind='episode' AND series_work_id=?
     AND canonical_order IN (?,?) ORDER BY canonical_order,id LIMIT 3`).all(base.work.id,r.current_order,r.current_order+1);
    if(neighbors.length===2&&neighbors[0].id===target.work.id&&neighbors[1].canonical_order===r.current_order+1){
     const next=this.catalog.card(String(neighbors[1].id));
     const runtime=this.db.prepare('SELECT runtime_ms FROM playback_timeline WHERE id=? AND work_id=?').get(r.timeline_id,target.work.id)?.runtime_ms;
     if(next)nextEpisode={card:next,suggested:nearTail(progress.intended?.positionMs??null,typeof runtime==='number'?runtime:null)};
    }
   }
   return [{...card,progress,nextEpisode}];
  });
  return {items,next:rows.length>PAGE_SIZE?String(rows[PAGE_SIZE-1].scope_work_id):null};
 }
}
