import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {immediateTransaction} from './database';
import type {SqliteDatabase} from './driver';
import {pointer,writePointer} from './pointer-writer';

const id=z.string().min(1).max(160);
const command=z.strictObject({
  setId:id,scopeWorkId:id,kind:z.enum(['completed','started','last_episode','progress']),
  workId:id.optional(),timelineId:id.optional(),positionMs:z.int().nonnegative().optional(),
  knownReleasedWorkIds:z.array(id).max(10000).optional(),viewedAtMs:z.int().nonnegative().optional(),
});

export function assertProgress(db:SqliteDatabase,value:z.input<typeof command>,now=Date.now()) {
  const input=command.parse(value);
  return immediateTransaction(db,()=>{
    const scope=db.prepare(`SELECT kind FROM media_work WHERE id=? AND kind IN ('movie','series')`).get(input.scopeWorkId);
    if(!scope || !db.prepare('SELECT 1 FROM viewer_set WHERE id=?').get(input.setId))throw new Error('Unknown assertion scope');
    const target=input.workId ? db.prepare('SELECT id,series_work_id,kind,canonical_order FROM media_work WHERE id=?').get(input.workId) : null;
    if(input.workId && (!target || !(target.id===input.scopeWorkId&&scope.kind==='movie') &&
      !(target.kind==='episode'&&target.series_work_id===input.scopeWorkId)))throw new Error('Invalid assertion target');
    const timeline=input.timelineId ? db.prepare('SELECT id,work_id,runtime_ms FROM playback_timeline WHERE id=?').get(input.timelineId) : null;
    if(input.timelineId && (!timeline||!target||timeline.work_id!==target.id))throw new Error('Invalid assertion timeline');
    if(input.positionMs!==undefined && (!timeline || (typeof timeline.runtime_ms==='number' && input.positionMs>timeline.runtime_ms)))
      throw new Error('Invalid assertion position');
    if((input.kind==='progress' && (!target||!timeline||input.positionMs===undefined)) ||
      (input.kind==='last_episode' && target?.kind!=='episode') ||
      (input.kind==='completed' && input.workId))throw new Error('Invalid assertion kind for target');
    for(const work of input.knownReleasedWorkIds??[])if(!db.prepare(`SELECT 1 FROM media_work WHERE id=?
      AND series_work_id=? AND kind='episode'`).get(work,input.scopeWorkId))throw new Error('Invalid release context');
    const assertionId=randomUUID();
    db.prepare(`INSERT INTO manual_assertion(id,viewer_set_id,work_id,target_work_id,timeline_id,assertion_kind,
      position_ms,user_supplied_viewed_at_ms,release_context_json,recorded_at_ms) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(assertionId,input.setId,input.scopeWorkId,input.workId??null,input.timelineId??null,input.kind,
        input.positionMs??null,input.viewedAtMs??null,JSON.stringify({knownReleasedWorkIds:input.knownReleasedWorkIds??null}),now);
    if(input.kind==='progress' && target && timeline && input.positionMs!==undefined) {
      const previous=pointer(db,input.setId,input.scopeWorkId);
      writePointer(db,input.setId,input.scopeWorkId,previous.id,{
        scopeWorkId:input.scopeWorkId,workId:String(target.id),sourceMediaId:null,editionId:null,
        timelineId:String(timeline.id),positionMs:input.positionMs,order:typeof target.canonical_order==='number'?target.canonical_order:null,
      },{reason:'manual',atMs:now,assertionId});
    }
    return assertionId;
  });
}
