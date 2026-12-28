import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDatabase} from '../support/database';
import {seedMediaHub} from '../support/media-hub';
import {fixtureTime,launchId} from '../support/observation-db';
import {registry,dispatch,type Handlers} from '../../src/main/ipc';
import {catalogHandlers} from '../../src/main/catalog';
import {ok,type Result} from '../../src/domain/contracts';
import {correct} from '../../src/infrastructure/sqlite/corrections';
import {Viewers} from '../../src/infrastructure/sqlite/viewers';
import {Services} from '../../src/infrastructure/sqlite/services';
import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {commitHistory} from '../../src/infrastructure/sqlite/history-import';
import {parseHistory} from '../../src/domain/history-parser';
import {SqliteLaunchJournal} from '../../src/infrastructure/sqlite/launch-journal';
import {LaunchIdSchema} from '../../src/domain/contracts';
import type {z} from 'zod';

const now=fixtureTime+1000;
const take=<T>(result:Result<T>)=>{assert.ok(result.ok,JSON.stringify(result));return result.value;};
function driver(handlers:Partial<Handlers>) {
 return async <K extends keyof typeof registry>(key:K,value:unknown,trusted=true)=>
  dispatch(handlers as Handlers,key,value,trusted) as Promise<Result<z.infer<(typeof registry)[K]['output']>>>;
}
const noLaunch=()=>{throw new Error('Unexpected launch');};

test('Continue shows the immediate unavailable successor at the tail without advancing or skipping over gaps',async()=>{
 const t=temporaryDatabase();
 try{
  const f=await seedMediaHub(t.db);take(f.viewers.confirm(f.pair.id));
  const call=driver(catalogHandlers(t.db,f.viewers,f.services,()=>false,noLaunch,()=>now));
  const read=async()=>take(await call('continue.list',{setId:f.pair.id,after:null})).items[0];
  assert.equal((await read()).nextEpisode?.suggested,false);
  t.db.exec(`UPDATE playback_timeline SET runtime_ms=16000 WHERE id='line-e6';
   UPDATE service SET enabled=0 WHERE id='netflix'`);
  const atTail=await read();
  assert.deepEqual(atTail.nextEpisode?.card.offers,[]);
  assert.equal(atTail.nextEpisode?.card.work.id,'e7');assert.equal(atTail.nextEpisode.suggested,true);
  assert.equal(atTail.progress.intended?.workId,'e6');assert.equal(atTail.progress.intended.positionMs,15000);
  t.db.exec("UPDATE media_work SET canonical_order=8 WHERE id='e7'");
  assert.equal((await read()).nextEpisode,null);
  assert.equal(t.db.prepare('SELECT target_work_id FROM resume_pointer WHERE viewer_set_id=?').get(f.pair.id)?.target_work_id,'e6');
 }finally{t.cleanup();}
});

test('homepage handoff journals only revalidated exact-set intent, never observed progress',async()=>{
 const t=temporaryDatabase();
 try{
  const f=await seedMediaHub(t.db);
  take(f.viewers.confirm(f.pair.id));
  const id=LaunchIdSchema.parse('00000000-0000-4000-8000-000000000099');
  const call=driver(catalogHandlers(t.db,f.viewers,f.services,()=>false,({serviceId},intent)=>{
   new SqliteLaunchJournal(t.db).begin(id,{serviceId,intent,setId:f.pair.id,profileId:null,display:null,
    command:{executable:'fixture',args:[]}},now);
   return ok({id,state:'preparing',message:'fixture',manualClose:false});
  },()=>now));
  const open={setId:f.pair.id,workId:'e6',editionId:null,offerId:'show',acceptAdditionalCost:false,
   resume:{scopeWorkId:'series',positionMs:15000}};
  assert.equal((await call('catalog.open',{...open,resume:{...open.resume,positionMs:0}})).ok,false);
  assert.equal((await call('catalog.open',{...open,workId:'e7'})).ok,false);
  take(await call('catalog.open',open));
  assert.deepEqual(t.db.prepare(`SELECT intended_work_id,intended_timeline_id,intended_position_ms,initial_viewer_set_id
   FROM launch_session WHERE id=?`).get(id),{intended_work_id:'e6',intended_timeline_id:'line-e6',
   intended_position_ms:15000,initial_viewer_set_id:f.pair.id});
  assert.equal(t.db.prepare('SELECT count(*) AS n FROM playback_event').get()?.n,4);
 }finally{t.cleanup();}
});

test('M3 watchable search, scoped episode and safe paid homepage handoff through validated IPC',async()=>{
 const t=temporaryDatabase();
 try{
  const f=await seedMediaHub(t.db);
  const launches:unknown[]=[];
  const call=driver(catalogHandlers(t.db,f.viewers,f.services,()=>false,data=>{
   launches.push(data);
   return ok({id:null,state:'idle',message:'fixture only',manualClose:false});
  },()=>now));
  f.viewers.confirm(f.solo.id);
  const found=take(await call('catalog.search',{term:'matinee',after:null})).items;
  assert.deepEqual(found.map(c=>c.work.id),['cat']);
  assert.deepEqual(found[0].offers.map(o=>[o.offerId,o.access,o.cost]).sort(),[
   ['rent','confirmed','additional'],['subscription','unverified','unknown'],
  ]);
  assert.deepEqual(take(await call('catalog.search',{term:'%',after:null})).items.map(c=>c.work.id),['%literal']);
  const target=take(await call('catalog.detail',{workId:'e6',editionId:null}));
  assert.equal(target.offers[0].access,'unverified');
  assert.ok(!JSON.stringify(found).includes('file:'));
  const open={setId:f.solo.id,workId:'cat',editionId:'cut-cat',offerId:'rent',acceptAdditionalCost:false};
  assert.equal((await call('catalog.open',open)).ok,false);
  assert.equal((await call('catalog.open',{...open,acceptAdditionalCost:true,url:'https://not-allowed.invalid/'})).ok,false);
  assert.equal((await call('catalog.open',{...open,acceptAdditionalCost:true},false)).ok,false);
  assert.equal((await call('catalog.open',{...open,editionId:'other-cut',acceptAdditionalCost:true})).ok,false);
  assert.deepEqual(launches,[]);
  take(await call('catalog.open',{...open,acceptAdditionalCost:true}));
  assert.deepEqual(launches,[{serviceId:'prime'}]);
  take(f.services.configure({id:'prime',enabled:false,tier:null,region:null}));
  assert.equal((await call('catalog.open',{...open,acceptAdditionalCost:true})).ok,false);
  assert.equal(launches.length,1);
 }finally{t.cleanup();}
});

test('M3 Watch Later is exact-set, durable, and survives offer loss',async()=>{
 const t=temporaryDatabase();
 try{
  const f=await seedMediaHub(t.db);
  const call=driver(catalogHandlers(t.db,f.viewers,f.services,()=>false,noLaunch,()=>now));
  f.viewers.confirm(f.pair.id);
  assert.deepEqual(take(await f.viewers.resolve([f.alex,f.blair])).id,f.pair.id);
  const save={setId:f.pair.id,workId:'cat',saved:true};
  assert.equal((await call('watchlist.change',{...save,setId:f.solo.id})).ok,false);
  assert.equal((await call('watchlist.change',save,false)).ok,false);
  take(await call('watchlist.change',save));take(await call('watchlist.change',save));
  take(f.services.configure({id:'prime',enabled:false,tier:null,region:null}));
  assert.equal(take(await call('catalog.search',{term:'matinee',after:null})).items.length,0);
  assert.deepEqual(take(await call('watchlist.list',{setId:f.pair.id,after:null})).items.map(x=>[x.work.id,x.offers]),[['cat',[]]]);
  f.viewers.confirm(f.solo.id);
  assert.equal((await call('watchlist.list',{setId:f.pair.id,after:null})).ok,false);
  assert.equal(take(await call('watchlist.list',{setId:f.solo.id,after:null})).items.length,0);
  t.db.close();
  const reopened=openDatabase(t.file);
  try{
   const viewers=new Viewers(reopened);
   const resumed=driver(catalogHandlers(reopened,viewers,new Services(reopened),()=>false,noLaunch,()=>now));
   assert.equal((await resumed('watchlist.list',{setId:f.pair.id,after:null})).ok,false);
   viewers.confirm(f.pair.id);
   assert.equal(reopened.prepare('SELECT count(*) AS n FROM watchlist_entry').get()?.n,1);
   take(await resumed('watchlist.change',{...save,saved:false}));
   assert.equal(reopened.prepare('SELECT count(*) AS n FROM watchlist_entry').get()?.n,0);
  }finally{reopened.close();}
 }finally{t.cleanup();}
});

test('M3 mixed evidence IPC keeps group and personal views distinct, respecting exclusion and undo',async()=>{
 const t=temporaryDatabase();
 try{
  const f=await seedMediaHub(t.db);
  const call=driver(catalogHandlers(t.db,f.viewers,f.services,()=>false,noLaunch,()=>now+10));
  const preview=parseHistory(JSON.stringify({version:1,records:[{
   recordKey:'fixture-report',mediaKey:'not-linked',kind:'movie',viewedAtMs:now-100,
   completed:true,positionMs:null,runtimeMs:null,
  }]}),'json');
  assert.ok(preview.ok);
  commitHistory(t.db,{serviceId:'netflix',providerProfileId:null,viewerSetId:f.pair.id},preview,now);
  commitHistory(t.db,{serviceId:'hulu',providerProfileId:null},preview,now);
  const exact=(setId:string)=>({scope:{kind:'exact',setId},after:null});
  take(f.viewers.confirm(f.pair.id));
  const pointer=take(await call('continue.list',{setId:f.pair.id,after:null})).items[0].progress;
  assert.deepEqual(pointer.intended,{workId:'e6',targetTitle:'Episode 6',editionId:null,positionMs:15000,provenance:'observed'});
  assert.equal(pointer.completed,'unknown');
  assert.deepEqual(take(await call('analytics.asserted',exact(f.pair.id))).items.map(x=>[x.source,x.reported]),[['imported','completed']]);
  const observed=take(await call('analytics.observed',exact(f.pair.id)));
  assert.deepEqual(observed.items.map(x=>x.activeMs),[15000]);
  assert.equal(observed.availability,'collection_unavailable');
  const excluded=correct(t.db,{operation:'exclude',target:{kind:'launch',id:launchId}},now+1);
  assert.deepEqual(take(await call('analytics.observed',exact(f.pair.id))).items,[]);
  assert.deepEqual(take(await call('continue.list',{setId:f.pair.id,after:null})).items,[]);
  correct(t.db,{operation:'revoke',correctionId:excluded},now+2);
  assert.deepEqual(take(await call('analytics.observed',exact(f.pair.id))).items,observed.items);
  take(f.viewers.confirm(f.solo.id));
  assert.deepEqual(take(await call('analytics.observed',exact(f.solo.id))).items,[]);
  const personal=(viewerId:string)=>({scope:{kind:'viewer',setId:f.solo.id,viewerId},after:null});
  assert.deepEqual(take(await call('analytics.observed',personal(f.alex))).items,observed.items);
  assert.equal((await call('analytics.observed',personal(f.blair))).ok,false);
  assert.equal((await call('analytics.summary',{scope:personal(f.blair).scope})).ok,false);
  assert.deepEqual(take(await call('analytics.asserted',personal(f.alex))).items.map(x=>x.source),['imported','manual']);
  assert.equal(t.db.prepare('SELECT count(*) AS n FROM review_offer').get()?.n,0);
 }finally{t.cleanup();}
});
