import test from 'node:test';
import assert from 'node:assert/strict';
import type {BrowserWindow} from 'electron';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp,seedObservation,seedBinding,observed,launchId,sourceId} from '../support/observation-db';
import {id,observation} from '../support/observation';
import {Viewers} from '../../src/infrastructure/sqlite/viewers';
import {assignment,eventContext} from '../../src/infrastructure/sqlite/corrections';
import {Observations} from '../../src/infrastructure/sqlite/observations';
import {pointer} from '../../src/infrastructure/sqlite/pointer-writer';
import {dispatch,type Handlers} from '../../src/main/ipc';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';
import type {WireEvent} from '../../src/domain/observation';

// No dialog path is exercised. Electron's binary is intentionally not installed by npm ci --ignore-scripts.
const electronPath=require.resolve('electron');
require.cache[electronPath]={id:electronPath,filename:electronPath,loaded:true,exports:{dialog:{}},children:[],paths:[]} as unknown as NodeModule;
const {historyHandlers}=require('../../src/main/history') as typeof import('../../src/main/history');

async function fixture(db:SqliteDatabase) {
  seedObservation(db);
  const viewers=new Viewers(db,()=>observed);
  const a=viewers.create('A'), b=viewers.create('B'); assert.ok(a.ok && b.ok);
  const alice=await viewers.resolve([a.value.id]), bob=await viewers.resolve([b.value.id]); assert.ok(alice.ok && bob.ok);
  assert.ok(viewers.confirm(alice.value.id).ok);
  db.prepare('UPDATE launch_session SET initial_viewer_set_id=? WHERE id=?').run(alice.value.id,launchId);
  db.exec(`INSERT INTO media_work(id,kind,title,series_work_id,canonical_order,created_at_ms,updated_at_ms) VALUES ('e8','episode','Episode 8','series',8,1,1);
    INSERT INTO playback_timeline(id,work_id,scope_kind,runtime_ms,created_at_ms,updated_at_ms) VALUES ('line-e8','e8','compatible',1200000,1,1);
    INSERT INTO source_media(id,source_namespace,source_scope_key,source_media_key,service_id,media_kind_hint,created_at_ms) VALUES ('sm-e8','fixture','profile','synthetic-episode-8','fixture','episode',1);
    INSERT INTO provider_media_mapping(id,source_media_id,work_id,timeline_id,resolution_status,provenance_json,recorded_at_ms) VALUES ('map8','sm-e8','e8','line-e8','resolved','{}',1);`);
  seedBinding(db);
  const {app,source}=fixtureObservationApp(db);
  const events:WireEvent[]=[];
  for(let n=1;n<=12;n++) {
    const episode=6+Math.floor((n-1)/4);
    events.push({...observation(n),sourceMedia:{key:`synthetic-episode-${episode}`,kind:'episode'},segmentKey:`episode-${episode}`,
      payload:{...observation(n).payload,positionMs:((n-1)%4)*5000}} as WireEvent);
  }
  assert.ok((await app.accept(source,{recordingRevision:app.permission(source).revision,events})).every(x=>x.result==='accepted'));
  db.prepare("UPDATE launch_session SET state='completed' WHERE id=?").run(launchId);
  const other=id(200), otherBinding=id(201);
  db.prepare("INSERT INTO launch_session(id,service_id,service_profile_id,initial_viewer_set_id,state,started_at_ms) VALUES (?,'fixture','profile',?,'active',?)").run(other,alice.value.id,observed-2000);
  const otherApp=new Observations(db,()=>observed-200);
  const nonce=otherApp.bindings.offer(sourceId,other,'https://example.invalid/');
  assert.ok(otherApp.claim(source,{nonce,bindingId:otherBinding,streamKey:'other-player'}));
  const otherEvents=[1,2,3,4].map(n=>({...observation(n),eventId:id(210+n),streamKey:'other-player',launchBindingId:otherBinding,sourceMedia:{key:'synthetic-movie',kind:'movie'},segmentKey:'other-movie'} as WireEvent));
  assert.ok((await app.accept(source,{recordingRevision:app.permission(source).revision,events:otherEvents})).every(x=>x.result==='accepted'));
  db.prepare("UPDATE launch_session SET state='completed' WHERE id=?").run(other);
  let busy=false,changes=0;
  const handlers=historyHandlers(db,{} as BrowserWindow,viewers,()=>busy,()=>{changes++;},false) as Handlers;
  const call=(key:'history.recent'|'history.reassign'|'history.exclude'|'history.undo',input:unknown,trusted=true)=>dispatch(handlers,key,input,trusted);
  return {viewers,alice:alice.value,bob:bob.value,bobId:b.value.id,events,otherEvents,other,call,setBusy:(v:boolean)=>{busy=v;},changes:()=>changes};
}
const facts=(db:SqliteDatabase)=>db.prepare('SELECT * FROM playback_event ORDER BY event_id').all();
const effective=(db:SqliteDatabase,events:WireEvent[])=>events.map(e=>{const c=eventContext(db,e.eventId);assert.ok(c);return assignment(db,c);});
const snapshot=(db:SqliteDatabase)=>({facts:facts(db),corrections:db.prepare('SELECT * FROM correction ORDER BY ledger_seq').all(),
  pointers:db.prepare('SELECT * FROM resume_pointer ORDER BY viewer_set_id,scope_work_id').all(),transitions:db.prepare('SELECT * FROM resume_pointer_transition ORDER BY seq').all(),
  settings:db.prepare('SELECT * FROM app_setting ORDER BY key').all(),sets:db.prepare('SELECT * FROM viewer_set ORDER BY id').all(),
  members:db.prepare('SELECT * FROM viewer_set_member ORDER BY viewer_set_id,viewer_id').all(),
  viewings:db.prepare('SELECT * FROM viewing_session ORDER BY id').all()});

test('recent launch IPC reassigns all episodes, excludes and undoes without changing raw or unrelated evidence',async()=>{
  const t=temporaryDatabase();try{
    const f=await fixture(t.db), raw=facts(t.db), unrelated=effective(t.db,f.otherEvents),
      unrelatedPointer=pointer(t.db,f.alice.id,'movie');
    for(const event of f.otherEvents)assert.equal(eventContext(t.db,event.eventId)?.launchId,f.other);
    assert.ok(unrelated.every(x=>x.viewerSetId===f.alice.id && x.included));
    assert.equal(unrelatedPointer.target?.positionMs,15000);
    assert.deepEqual(await f.call('history.recent',{}),{ok:true,value:{id:launchId,label:'Synthetic',startedAtMs:observed-1000}});
    assert.equal(new Set(f.events.map(e=>eventContext(t.db,e.eventId)?.viewingId)).size,3);
    const assigned=await f.call('history.reassign',{id:launchId,members:[f.bobId]});assert.ok(assigned.ok);assert.equal(typeof assigned.value,'string');
    assert.ok(effective(t.db,f.events).every(x=>x.viewerSetId===f.bob.id && x.included));
    assert.deepEqual(f.viewers.current(),{ok:true,value:{set:f.bob,confirmed:true}});
    assert.deepEqual(new Viewers(t.db).current(),{ok:true,value:{set:f.bob,confirmed:false}});
    assert.equal(pointer(t.db,f.bob.id,'series').target?.workId,'e8');
    const excluded=await f.call('history.exclude',{id:launchId});assert.ok(excluded.ok);assert.equal(typeof excluded.value,'string');
    assert.ok(effective(t.db,f.events).every(x=>x.viewerSetId===f.bob.id && !x.included));
    assert.equal(pointer(t.db,f.bob.id,'series').target,null);
    assert.deepEqual(f.viewers.current(),{ok:true,value:{set:f.bob,confirmed:true}});
    const undone=await f.call('history.undo',{id:launchId,correctionId:excluded.value});assert.deepEqual(undone,{ok:true,value:true});
    assert.ok(effective(t.db,f.events).every(x=>x.viewerSetId===f.bob.id && x.included));
    assert.equal(pointer(t.db,f.bob.id,'series').target?.workId,'e8');
    assert.deepEqual(f.viewers.current(),{ok:true,value:{set:f.bob,confirmed:true}});
    assert.deepEqual(effective(t.db,f.otherEvents),unrelated);assert.deepEqual(pointer(t.db,f.alice.id,'movie'),unrelatedPointer);
    assert.deepEqual(facts(t.db),raw);assert.equal(f.changes(),3);
  }finally{t.cleanup();}
});

test('busy, stale, untrusted and newer unobserved launch requests have no side effects',async()=>{
  const t=temporaryDatabase();try{
    const f=await fixture(t.db), before=snapshot(t.db), selection=f.viewers.current();
    f.setBusy(true);
    assert.deepEqual(await f.call('history.recent',{}),{ok:true,value:null});
    for(const [key,input] of [['history.reassign',{id:launchId,members:[f.bobId]}],['history.exclude',{id:launchId}],['history.undo',{id:launchId,correctionId:id(301)}]] as const){
      const result=await f.call(key,input);assert.ok(!result.ok);assert.equal(result.error.code,'BUSY');
    }
    f.setBusy(false);
    for(const [key,input] of [['history.reassign',{id:f.other,members:[f.bobId]}],['history.exclude',{id:f.other}],['history.undo',{id:launchId,correctionId:id(301)}]] as const){
      const result=await f.call(key,input);assert.ok(!result.ok);assert.equal(result.error.code,'NOT_FOUND');
    }
    const untrusted=await f.call('history.exclude',{id:launchId},false);assert.ok(!untrusted.ok);assert.equal(untrusted.error.code,'INVALID_INPUT');
    assert.deepEqual(snapshot(t.db),before);assert.deepEqual(f.viewers.current(),selection);assert.equal(f.changes(),0);
    t.db.prepare("UPDATE launch_session SET state='active' WHERE id=?").run(launchId);
    assert.deepEqual(await f.call('history.recent',{}),{ok:true,value:null});
    t.db.prepare("UPDATE launch_session SET state='completed' WHERE id=?").run(launchId);
    t.db.prepare("INSERT INTO launch_session(id,service_id,service_profile_id,initial_viewer_set_id,state,started_at_ms) VALUES (?,'fixture','profile',?,'completed',?)").run(id(300),f.alice.id,observed+1000);
    const withNew=snapshot(t.db);
    assert.deepEqual(await f.call('history.recent',{}),{ok:true,value:null});
    for(const [key,input] of [['history.reassign',{id:launchId,members:[f.bobId]}],['history.exclude',{id:launchId}],['history.undo',{id:launchId,correctionId:id(301)}]] as const){
      const stale=await f.call(key,input);assert.ok(!stale.ok);assert.equal(stale.error.code,'NOT_FOUND');
    }
    assert.deepEqual(snapshot(t.db),withNew);assert.deepEqual(f.viewers.current(),selection);assert.equal(f.changes(),0);
  }finally{t.cleanup();}
});

test('selection persistence failure rolls back the entire correction and current selection',async()=>{
  const t=temporaryDatabase();try{
    const f=await fixture(t.db), before=snapshot(t.db), selection=f.viewers.current();
    t.db.exec("CREATE TRIGGER fail_selection BEFORE UPDATE ON app_setting WHEN NEW.key='current_viewer_set' BEGIN SELECT RAISE(ABORT,'injected failure'); END;");
    const result=await f.call('history.reassign',{id:launchId,members:[f.bobId]});assert.ok(!result.ok);assert.equal(result.error.code,'IO_ERROR');
    assert.deepEqual(snapshot(t.db),before);assert.deepEqual(f.viewers.current(),selection);assert.equal(f.changes(),0);
  }finally{t.cleanup();}
});
