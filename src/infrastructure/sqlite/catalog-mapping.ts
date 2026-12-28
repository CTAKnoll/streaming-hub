import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {WorkIdSchema} from '../../domain/catalog';
import type {Clock} from '../../domain/contracts';
import type {SqliteDatabase} from './driver';

const keySchema=z.strictObject({
  namespace:WorkIdSchema,scope:z.string().max(160),key:WorkIdSchema,
});
const proofSchema=z.strictObject({
  source:keySchema,workId:WorkIdSchema,editionId:WorkIdSchema.nullable(),
  timelineId:WorkIdSchema.nullable(),evidence:z.string().min(1).max(2000),
  // A canonical timeline requires affirmative position-alignment evidence, not runtime similarity.
  alignmentEvidence:z.string().min(1).max(2000).nullable(),
});
export type SourceIdentity=z.infer<typeof keySchema>;
export type MappingProof=z.infer<typeof proofSchema>;

/** Look up only caller-supplied canonical IDs. No title or year matching, and no implicit choice. */
export function exactMappingCandidates(db:SqliteDatabase,ids:string[]) {
  const parsed=z.array(WorkIdSchema).max(50).parse(ids);
  const lookup=db.prepare('SELECT id,kind,title FROM media_work WHERE id=?');
  const candidates=[...new Set(parsed)].flatMap(id=>{const row=lookup.get(id);return row?[row]:[];});
  return {candidates,unresolved:[...new Set(parsed)].filter(id=>!candidates.some(row=>row.id===id)),ambiguous:candidates.length>1};
}

/** Append a caller-verified correction. No observations, source facts or pointers are rewritten. */
export function appendMappingCorrection(db:SqliteDatabase,clock:Clock,input:MappingProof) {
  const proof=proofSchema.parse(input);
  const now=clock.nowMs();
  if(!Number.isSafeInteger(now)||now<0)throw new Error('Invalid clock');
  return db.transaction(()=>{
    const source=db.prepare(`SELECT * FROM source_media WHERE source_namespace=? AND source_scope_key=? AND source_media_key=?`)
      .get(proof.source.namespace,proof.source.scope,proof.source.key);
    if(!source)throw new Error('Source identity not found');
    const work=db.prepare('SELECT * FROM media_work WHERE id=?').get(proof.workId);
    if(!work)throw new Error('Canonical work not found');
    if(source.media_kind_hint && source.media_kind_hint!=='unknown' && source.media_kind_hint!==work.kind)throw new Error('Source kind mismatch');
    if(work.kind==='season'||work.kind==='episode'){
      const series=db.prepare('SELECT kind FROM media_work WHERE id=?').get(work.series_work_id as string);
      if(series?.kind!=='series')throw new Error('Invalid series hierarchy');
      if(work.parent_work_id!==null){
        const parent=db.prepare('SELECT kind,series_work_id FROM media_work WHERE id=?').get(work.parent_work_id as string);
        const directSeries=work.parent_work_id===work.series_work_id && parent?.kind==='series';
        const matchingSeason=work.kind==='episode' && parent?.kind==='season' && parent.series_work_id===work.series_work_id;
        if(!directSeries&&!matchingSeason)throw new Error('Invalid season hierarchy');
      }
    }
    if((work.kind==='series'||work.kind==='season')&&(proof.editionId||proof.timelineId))throw new Error('Aggregate work cannot have playback mapping');
    let edition:ReturnType<ReturnType<SqliteDatabase['prepare']>['get']>;
    if(proof.editionId){
      edition=db.prepare('SELECT * FROM media_edition WHERE id=?').get(proof.editionId);
      if(!edition||edition.work_id!==proof.workId)throw new Error('Edition not found on work');
      if(edition.timeline_id!==null && edition.timeline_id!==proof.timelineId)throw new Error('Edition timeline mismatch');
    }
    if(proof.timelineId){
      const timeline=db.prepare('SELECT * FROM playback_timeline WHERE id=?').get(proof.timelineId);
      if(!timeline||timeline.work_id!==proof.workId||timeline.scope_kind!=='compatible')throw new Error('Timeline not compatible with work');
      if(!proof.alignmentEvidence)throw new Error('Timeline alignment evidence required');
      if(source.source_local_timeline_id){
        const local=db.prepare('SELECT runtime_ms FROM playback_timeline WHERE id=?').get(source.source_local_timeline_id as string);
        if(local?.runtime_ms!=null && timeline.runtime_ms!=null && local.runtime_ms!==timeline.runtime_ms)throw new Error('Runtime mismatch');
      }
    } else if(proof.alignmentEvidence)throw new Error('Alignment evidence without timeline');
    const latest=db.prepare('SELECT recorded_at_ms FROM provider_media_mapping WHERE source_media_id=? ORDER BY ledger_seq DESC LIMIT 1').get(source.id as string);
    if(latest && now<=(latest.recorded_at_ms as number))throw new Error('Correction must follow latest mapping');
    const id=randomUUID();
    db.prepare(`INSERT INTO provider_media_mapping(id,source_media_id,work_id,edition_id,timeline_id,resolution_status,provenance_json,recorded_at_ms)
      VALUES (?,?,?,?,?,'resolved',?,?)`).run(id,source.id as string,proof.workId,proof.editionId,proof.timelineId,
        JSON.stringify({type:'explicit_canonical_id',source:proof.source,evidence:proof.evidence,alignmentEvidence:proof.alignmentEvidence}),now);
    return {id,sourceMediaId:source.id as string,recordedAtMs:now};
  }).immediate();
}
