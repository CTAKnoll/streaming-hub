import test from 'node:test';
import assert from 'node:assert/strict';
import {CatalogRefreshCoordinator} from '../../src/infrastructure/sqlite/catalog-refresh';
import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {temporaryDatabase} from '../support/database';
import {CAT_NOW,catOffer,catWork,ScriptedCatalog} from '../support/catalog';
import type {CatalogQuery} from '../../src/application/ports/catalog-source';

const query:CatalogQuery={scope:'US',kind:'search',term:'movie',cursor:null};
const config={creditLimit:3,windowMs:86_400_000,ttlMs:1000,discoverySpacingMs:2000};
const page={works:[catWork],offers:[catOffer],complete:true,nextCursor:null};
const value=<T>(result:{ok:true;value:T}|{ok:false})=>{assert.equal(result.ok,true);if(!result.ok)throw Error();return result.value;};

test('CAT cache normalized query, source and scope isolation and persisted quota',async()=>{
 const t=temporaryDatabase(); let now=CAT_NOW;
 try {
  const source=new ScriptedCatalog('synthetic',[{kind:'page',page},{kind:'page',page},{kind:'page',page}]);
  let coordinator=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},config);
  assert.equal(value(await coordinator.refresh(query)).status,'fresh');
  assert.equal(value(await coordinator.refresh({...query,term:'  movie  '})).status,'fresh');
  assert.equal(source.calls.length,1);
  assert.equal(value(await coordinator.refresh({...query,scope:'GB'})).status,'fresh');
  t.db.close(); const db=openDatabase(t.file);
  try {
   coordinator=new CatalogRefreshCoordinator(db,source,{nowMs:()=>now},config);
   assert.equal(value(await coordinator.refresh(query)).status,'fresh');
   assert.equal(value(await coordinator.refresh({...query,scope:'CA'})).status,'fresh');
   assert.equal(value(await coordinator.refresh({...query,scope:'AU'})).reason,'quota_exhausted');
   assert.equal(source.calls.length,3);
   assert.equal(db.prepare('SELECT credits_reserved FROM catalog_quota_window').get()?.credits_reserved,3);
   now+=config.windowMs;
   const other=new ScriptedCatalog('other',[{kind:'page',page:{...page,offers:[]}}]);
   assert.equal(value(await new CatalogRefreshCoordinator(db,other,{nowMs:()=>now},config).refresh(query)).status,'fresh');
  } finally {db.close();}
 } finally {t.cleanup();}
});

test('CAT partial continuation and failure retain last good evidence without absence eviction',async()=>{
 const t=temporaryDatabase();let now=CAT_NOW;
 try {
  const source=new ScriptedCatalog('synthetic',[
   {kind:'page',page:{...page,complete:false,nextCursor:'p2'}},
   {kind:'error',reason:'transient',retryAfterMs:120_000},
   {kind:'page',page:{works:[],offers:[],complete:true,nextCursor:null}},
  ]);
  let coordinator=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},config);
  assert.equal(value(await coordinator.refresh(query)).status,'partial');
  const stale=value(await coordinator.refresh(query)); assert.equal(stale.status,'stale');assert.deepEqual(stale.page?.offers,[catOffer]);
  t.db.close();const db=openDatabase(t.file);
  try {
   coordinator=new CatalogRefreshCoordinator(db,source,{nowMs:()=>now},config);
   assert.equal(value(await coordinator.refresh(query)).reason,'backoff');assert.equal(source.calls.length,2);
   now+=120_000; const done=value(await coordinator.refresh(query));
   assert.equal(done.status,'fresh');assert.equal(done.retainedStale,true);assert.deepEqual(done.page?.works,[catWork]);assert.equal(source.calls[2].cursor,'p2');
   assert.equal(value(await coordinator.refresh(query)).retainedStale,true);
  } finally {db.close();}
 } finally {t.cleanup();}
});

test('CAT scheduled discovery does not catch up after restart; malformed payload consumes credit',async()=>{
 const t=temporaryDatabase();let now=CAT_NOW;
 try {
  const source=new ScriptedCatalog('synthetic',[{kind:'page',page},{kind:'page',page}]);
  const discover={...query,kind:'discover' as const};
  let coordinator=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},config);
  await coordinator.refresh(discover); now+=30*86_400_000;
  t.db.close(); const db=openDatabase(t.file);
  try {
   coordinator=new CatalogRefreshCoordinator(db,source,{nowMs:()=>now},config);
   await coordinator.refresh(discover);
   assert.equal(value(await coordinator.refresh({...discover,scope:'GB'})).reason,'scheduled');
   assert.equal(source.calls.length,2);
   const bad=new ScriptedCatalog('synthetic',[{kind:'page',page:{...page,offers:[{...catOffer,region:'bad'}]}}]);
   const result=value(await new CatalogRefreshCoordinator(db,bad,{nowMs:()=>now},{...config,creditLimit:3}).refresh({...query,scope:'bad'}));
   assert.equal(result.status,'unavailable');assert.equal(result.reason,'backoff');
  } finally {db.close();}
 } finally {t.cleanup();}
});

test('CAT identical simultaneous lookups coalesce; other lookups are bounded',async()=>{
 const t=temporaryDatabase();
 try {
  let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});let calls=0;
  const source={name:'synthetic',async fetch(){calls++;await gate;return {kind:'page' as const,page};}};
  const coordinator=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>CAT_NOW},config);
  const a=coordinator.refresh(query),b=coordinator.refresh(query);
  const busy=await coordinator.refresh({...query,term:'different'});assert.equal(busy.ok,false);
  release();assert.equal(value(await a).status,'fresh');assert.equal(value(await b).status,'fresh');assert.equal(calls,1);
 } finally {t.cleanup();}
});

test('CAT invalid cursor cannot spend credit; source-wide Retry-After survives another query',async()=>{
 const t=temporaryDatabase();let now=CAT_NOW;
 try{
  const source=new ScriptedCatalog('synthetic',[{kind:'error',reason:'limited',retryAfterMs:120_000},{kind:'page',page}]);
  const coordinator=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},config);
  assert.equal((await coordinator.refresh({...query,cursor:'not-issued'})).ok,false);
  assert.equal(source.calls.length,0);
  assert.equal(value(await coordinator.refresh(query)).reason,'backoff');
  const next={...query,term:'new query'};
  assert.equal(value(await coordinator.refresh(next)).reason,'backoff');
  assert.equal(source.calls.length,1);
  now+=120_000;
  assert.equal(value(await coordinator.refresh(next)).status,'fresh');
  assert.equal(source.calls.length,2);
 }finally{t.cleanup();}
});

test('CAT retention and request deadline do not silently preserve active claims indefinitely',async()=>{
 const t=temporaryDatabase();let now=CAT_NOW;
 try{
  let aborted=false;
  const source={name:'synthetic',fetch(q:CatalogQuery,signal?:AbortSignal){
   if(q.term==='movie')return Promise.resolve({kind:'page' as const,page});
   signal?.addEventListener('abort',()=>{aborted=true;});
   return new Promise<never>(()=>{});
  }};
  const c=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},{...config,retentionMs:2000,timeoutMs:15});
  assert.equal(value(await c.refresh(query)).status,'fresh');
  now+=2001;
  assert.equal(value(await c.refresh({...query,term:'hung'})).status,'unavailable');assert.equal(aborted,true);
  assert.equal(t.db.prepare('SELECT count(*) AS n FROM catalog_cache').get()?.n,0);
 }finally{t.cleanup();}
});

test('CAT weekly pulse chooses one stable scope without replaying missed slots',async()=>{
 const t=temporaryDatabase();
 const week=7*86_400_000;
 let now=Math.floor(CAT_NOW/week)*week;
 try {
  const source=new ScriptedCatalog('synthetic',[{kind:'page',page},{kind:'page',page}]);
  const c=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},config);
  value(await c.discoverDue(['US:hulu','US:prime']));
  assert.deepEqual(source.calls.map(x=>x.scope),['US:hulu']);
  now+=13*week+4*86_400_000;
  const restarted=new CatalogRefreshCoordinator(t.db,source,{nowMs:()=>now},config);
  value(await restarted.discoverDue(['US:prime','US:hulu']));
  value(await restarted.discoverDue(['US:hulu','US:prime']));
  assert.deepEqual(source.calls.map(x=>x.scope),['US:hulu','US:prime']);
 }finally{t.cleanup();}
});
