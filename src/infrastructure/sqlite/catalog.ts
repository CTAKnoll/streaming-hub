import type {SqliteDatabase} from './driver';
import type {Service} from '../../domain/contracts';
import {
 eligible,OfferEvidenceSchema,WorkSummarySchema,type CatalogCard,type OfferEvaluator,type OfferEvidence,
} from '../../domain/catalog';

const WORK_COLUMNS='w.id,w.title,w.kind,w.first_release_date';
const WATCHABLE="w.kind IN ('movie','series','episode')";
export const PAGE_SIZE=20;

export function workSummary(w:Record<string,unknown>) {
 const year=typeof w.first_release_date==='string'&&/^[1-9]\d{3}(?:-|$)/.test(w.first_release_date)
  ? Number(w.first_release_date.slice(0,4)):null;
 return WorkSummarySchema.parse({id:w.id,title:String(w.title).trim().slice(0,500)||'Unknown title',kind:w.kind,year});
}

/** Local read model. No transport, no source/profile secrets and no catalog writes. */
export class Catalog {
 constructor(private db:SqliteDatabase,private services:()=>Service[],
  private evaluate:OfferEvaluator,private now=Date.now){}

 private offers(workId:string,seriesId:string|null,editionId:string|null,at:number) {
  const enabled=this.services().filter(s=>s.enabled);
  const decisions=enabled.flatMap(s=>{
   const region=s.region??'US';
   const context=this.db.prepare(`SELECT id FROM entitlement_context WHERE service_id=? AND region=?
    AND service_profile_id IS NULL AND tier_key IS ? AND effective_at_ms<=?
    AND (superseded_at_ms IS NULL OR superseded_at_ms>?) ORDER BY effective_at_ms DESC,id LIMIT 2`)
    .all(s.id,region,s.tier,at,at);
   const contextId=context.length===1?String(context[0].id):null;
   const rows=this.db.prepare(`SELECT id,source_offer_key,source_name,o.work_id,edition_id,entitlement_context_id,
      tier_requirement,addon_requirement,offer_type,availability_evidence,observed_at_ms,received_at_ms,
      expires_at_ms,price_minor_units,currency,provenance_json
     FROM offer_observation o WHERE service_id=? AND region=? AND work_id IN (?,?)
      AND (entitlement_context_id IS NULL OR entitlement_context_id=?)
      AND received_at_ms<=? AND observed_at_ms<=?
      AND NOT EXISTS (SELECT 1 FROM offer_observation newer
       WHERE newer.source_name=o.source_name AND newer.source_offer_key=o.source_offer_key
        AND newer.service_id=o.service_id AND newer.region=o.region AND newer.work_id=o.work_id
        AND newer.entitlement_context_id IS o.entitlement_context_id
        AND newer.edition_id IS o.edition_id AND newer.tier_requirement IS o.tier_requirement
        AND newer.addon_requirement IS o.addon_requirement AND newer.offer_type=o.offer_type
        AND json_extract(newer.provenance_json,'$.authority') IS json_extract(o.provenance_json,'$.authority')
        AND newer.availability_evidence<>'unknown' AND newer.observed_at_ms<=? AND newer.received_at_ms<=?
        AND (newer.observed_at_ms>o.observed_at_ms OR
         (newer.observed_at_ms=o.observed_at_ms AND newer.evidence_seq>o.evidence_seq)))
      AND availability_evidence<>'unknown' ORDER BY observed_at_ms DESC,evidence_seq DESC LIMIT 129`)
    .all(s.id,region,workId,seriesId,contextId,at,at,at,at);
   // Never drop a negative record to make an overfull result look watchable.
   if(rows.length>128)return [];
   const evidence:OfferEvidence[]=rows.flatMap(r=>{
    const provenance:unknown=JSON.parse(String(r.provenance_json));
    const authority=provenance&&typeof provenance==='object'&&'authority' in provenance?provenance.authority:null;
    const parsed=OfferEvidenceSchema.safeParse({
     id:r.id,slot:r.source_offer_key,source:r.source_name,serviceId:s.id,workId:r.work_id,editionId:r.edition_id,
     region,contextId:r.entitlement_context_id,tier:r.tier_requirement,addon:r.addon_requirement,type:r.offer_type,
     evidence:r.availability_evidence,authority:authority??'listing',observedAtMs:r.observed_at_ms,
     receivedAtMs:r.received_at_ms,expiresAtMs:r.expires_at_ms,
     price:r.price_minor_units===null?null:{minorUnits:r.price_minor_units,currency:r.currency},
    });
    return parsed.success?[parsed.data]:[];
   });
   if(evidence.length!==rows.length)return [];
   const ctx={serviceId:s.id,connected:true,region,contextId,tier:s.tier,addons:[],
    asOfMs:at,staleAfterMs:7*24*60*60*1000};
   if(editionId!==null)return this.evaluate({workId,editionId,seriesId},ctx,evidence);
   const ids=new Set(evidence.map(e=>e.editionId).filter((id):id is string=>id!==null));
   const valid=[...ids].filter(id=>this.db.prepare('SELECT 1 FROM media_edition WHERE id=? AND work_id=?').get(id,workId));
   const scopes=[null,...valid];
   return scopes.flatMap(id=>this.evaluate({workId,editionId:id,seriesId},ctx,evidence)
    .filter(decision=>decision.editionId===id));
  });
  return decisions.length>128?[]:decisions;
 }
 card(workId:string,editionId:string|null=null):CatalogCard|null {
  const w=this.db.prepare(`SELECT ${WORK_COLUMNS},w.series_work_id FROM media_work w WHERE w.id=? AND ${WATCHABLE}`)
   .get(workId);
  if(!w||(editionId!==null&&!this.db.prepare('SELECT 1 FROM media_edition WHERE id=? AND work_id=?').get(editionId,workId)))return null;
  return {work:workSummary(w),offers:this.offers(workId,w.kind==='episode'&&typeof w.series_work_id==='string'
   ?w.series_work_id:null,editionId,this.now())};
 }
 detail(workId:string,editionId:string|null) {
  const card=this.card(workId,editionId);
  if(!card)return null;
  const meta=this.db.prepare(`SELECT CASE WHEN json_type(metadata_json,'$.overview')='text'
    THEN substr(json_extract(metadata_json,'$.overview'),1,4000) END AS overview
   FROM media_work WHERE id=? AND metadata_detail='detailed'`).get(workId);
  const editions=this.db.prepare('SELECT id,substr(label,1,300) AS label FROM media_edition WHERE work_id=? ORDER BY id LIMIT 50')
   .all(workId).map(e=>({id:String(e.id),label:String(e.label)||'Unlabeled edition'}));
  return {...card,overview:typeof meta?.overview==='string'?meta.overview:null,editions};
 }
 search(term:string,after:string|null) {
  const literal=term.replace(/[\\%_]/g,'\\$&');
  // A bounded scan can yield a sparse page; next advances over inspected rows, not displayed results.
  const rows=this.db.prepare(`SELECT w.id FROM media_work w WHERE w.id>? AND ${WATCHABLE}
    AND (w.title LIKE ? ESCAPE '\\' OR w.original_title LIKE ? ESCAPE '\\')
    AND EXISTS (SELECT 1 FROM offer_observation o JOIN service s ON s.id=o.service_id
      WHERE s.enabled=1 AND o.work_id IN (w.id,w.series_work_id) AND o.availability_evidence='positive')
    ORDER BY w.id LIMIT ?`).all(after??'',`%${literal}%`,`%${literal}%`,PAGE_SIZE+1);
  const items=rows.slice(0,PAGE_SIZE).flatMap(r=>{
   const c=this.card(String(r.id));
   return c?.offers.some(eligible)?[{...c,offers:c.offers.filter(eligible)}]:[];
  });
  return {items,next:rows.length>PAGE_SIZE?String(rows[PAGE_SIZE-1].id):null};
 }
}
