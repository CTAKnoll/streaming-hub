import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {io} from 'socket.io-client';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp, seedObservation, seedBinding, observed, launchId, sourceId, bindingId} from '../support/observation-db';
import {id, observation} from '../support/observation';
import {deriveIntervals, measureCoverage} from '../../src/domain/played-time';
import {effectiveTrace} from '../../src/infrastructure/sqlite/observations';
import {correct} from '../../src/infrastructure/sqlite/corrections';
import {startBridge} from '../../src/infrastructure/observation/bridge';
import type {WireEvent} from '../../src/domain/observation';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';
import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {pointer,writePointer} from '../../src/infrastructure/sqlite/pointer-writer';

const count = (db: SqliteDatabase, table: string) => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

test('OBS-01 on disk: kill before commit, kill after commit before ack, recover, and compare clean control', async () => {
  const t = temporaryDatabase();
  const clean = temporaryDatabase();
  try {
    for (const {db} of [t,clean]) { seedObservation(db); seedBinding(db); }
    const send = async (db:SqliteDatabase,events:WireEvent[]) => {
      const {app,source} = fixtureObservationApp(db);
      return app.accept(source,{recordingRevision:app.permission(source).revision,events});
    };
    assert.deepEqual((await send(t.db,[1,2,3].map(observation))).map(a=>a.result), ['accepted','accepted','accepted']);
    t.db.close();
    const crash = join(__dirname,'../support/observation-crash.js');
    const before = spawnSync(process.execPath,[crash,t.file,'before'],{timeout:10000});
    assert.equal(before.signal,'SIGKILL',before.stderr.toString());
    let recovered = openDatabase(t.file);
    try {
      assert.equal(count(recovered,'playback_event'),3);
      assert.equal(count(recovered,'resume_pointer_transition'),0);
      const stream = String(recovered.prepare('SELECT id FROM source_stream').pluck().get());
      const prefix = deriveIntervals(effectiveTrace(recovered,stream,observed+100_000).map(r=>r.anchor));
      assert.equal(prefix.length,2);
      assert.equal(prefix.reduce((sum,interval)=>sum+interval.activeMs,0),10000);
    } finally { recovered.close(); }
    const after = spawnSync(process.execPath,[crash,t.file,'after'],{timeout:10000});
    assert.equal(after.signal,'SIGKILL',after.stderr.toString());
    recovered = openDatabase(t.file);
    try {
      assert.equal((await send(recovered,[observation(4)]))[0].result,'duplicate-identical');
      const original = observation(4);
      assert.deepEqual((await send(recovered,[{...original,payload:{...original.payload,positionMs:16000}} as WireEvent,
        {...original,eventId:id(333)}])).map(x=>x.result),['rejected-permanent','rejected-permanent']);
      assert.deepEqual((await send(clean.db,[1,2,3,4].map(observation))).map(a=>a.result),
        ['accepted','accepted','accepted','accepted']);
      const snapshot = (db:SqliteDatabase) => {
        const stream = String(db.prepare('SELECT id FROM source_stream').pluck().get());
        const intervals = deriveIntervals(effectiveTrace(db,stream,observed+100_000).map(x=>x.anchor));
        return {
          facts:db.prepare('SELECT event_id,payload_json,accepted_payload_digest FROM playback_event ORDER BY source_sequence').all(),
          pointer:db.prepare('SELECT viewer_set_id,target_work_id,position_ms FROM resume_pointer').all(),
          coverage:measureCoverage(intervals,'line-e6',1200000),
          sessions:count(db,'viewing_session'),
          transitions:db.prepare('SELECT event_id,reason_code FROM resume_pointer_transition').all(),
        };
      };
      const result = snapshot(recovered);
      assert.deepEqual(result,snapshot(clean.db));
      assert.equal(result.facts.length,4);
      assert.equal(result.sessions,1);
      assert.equal(result.transitions.length,1);
      assert.deepEqual(result.pointer,[{viewer_set_id:'alice-solo',target_work_id:'e6',position_ms:15000}]);
      assert.deepEqual(result.coverage,{uniqueMs:15000,playedMs:15000,activeMs:15000,measuredCount:0,started:false});
    } finally { recovered.close(); }
  } finally { t.cleanup();clean.cleanup(); }
});

test('OBS-03/05 unknown same-profile stream, changed policy window, duplicate after disable and revocation',async()=>{
  const t = temporaryDatabase();
  try {
    seedObservation(t.db); seedBinding(t.db);
    const {app,source} = fixtureObservationApp(t.db);
    const revision = app.permission(source).revision;
    const events = [1,2,3,4].map(n=>({...observation(n),streamKey:'unrelated-tab'}));
    assert.ok((await app.accept(source,{recordingRevision:revision,events})).every(a=>a.result==='accepted'));
    const stream = String(t.db.prepare('SELECT id FROM source_stream').pluck().get());
    const intervals = deriveIntervals(effectiveTrace(t.db,stream,observed+100_000).map(x=>x.anchor));
    assert.equal(intervals.length,3);
    assert.ok(intervals.every(x=>x.assignment.viewerSetId===null));
    assert.equal(count(t.db,'resume_pointer'),0);
    app.policy.replace(false,{fixture:true});
    assert.equal((await app.accept(source,{recordingRevision:revision,events:[events[0]]}))[0].result,'duplicate-identical');
    const fresh = {...observation(5),launchBindingId:null};
    assert.equal((await app.accept(source,{recordingRevision:revision,events:[fresh]}))[0].result,'rejected-permanent');
    app.policy.replace(true,{fixture:true});
    assert.equal((await app.accept(source,{recordingRevision:revision,events:[fresh]}))[0].result,'rejected-permanent');
    t.db.prepare('UPDATE observation_source SET revoked_at_ms=? WHERE id=?').run(observed,sourceId);
    assert.equal((await app.accept(source,{recordingRevision:revision,events:[events[0]]}))[0].result,'rejected-permanent');
    assert.equal(count(t.db,'playback_event'),4);
  } finally {t.cleanup();}
});

test('OBS-04 late boundary fills ordered evidence without rewriting raw membership; late bound data inherits correction',async()=>{
  const one=temporaryDatabase(), two=temporaryDatabase();
  try {
    for(const f of [one,two]) {seedObservation(f.db);seedBinding(f.db);}
    const a={...observation(10),segmentKey:undefined};
    const prior=observation(11);
    const b={...prior,type:'MEDIA_CHANGED',sourceMedia:{key:'synthetic-episode-7',kind:'episode'},segmentKey:undefined,
      payload:{...prior.payload,positionMs:0,previousMedia:prior.sourceMedia}} as WireEvent;
    const c={...observation(12),sourceMedia:null,segmentKey:undefined,payload:{...observation(12).payload,positionMs:5000}} as WireEvent;
    const apply=async(db:SqliteDatabase,event:WireEvent)=>{
      const {app,source}=fixtureObservationApp(db);
      assert.equal((await app.accept(source,{recordingRevision:app.permission(source).revision,events:[event]}))[0].result,'accepted');
    };
    const intervals=(db:SqliteDatabase)=>deriveIntervals(effectiveTrace(db,String(db.prepare('SELECT id FROM source_stream').pluck().get()),observed+100_000).map(x=>x.anchor))
      .map(({timelineId,startMs,endMs,assignment})=>({timelineId,startMs,endMs,assignment}));
    await apply(one.db,a);await apply(one.db,c);
    const raw=one.db.prepare('SELECT * FROM playback_event WHERE event_id=?').get(c.eventId);
    assert.deepEqual(intervals(one.db),[]);
    one.db.close();
    const reopened=openDatabase(one.file);
    try {
      for(const db of [reopened,two.db]) correct(db,{operation:'assign_attribution',target:{kind:'launch',id:launchId},viewerSetId:'bob-solo'},observed+100_000);
      await apply(reopened,b);for(const event of [a,b,c])await apply(two.db,event);
      assert.deepEqual(reopened.prepare('SELECT * FROM playback_event WHERE event_id=?').get(c.eventId),raw);
      assert.deepEqual(intervals(reopened),intervals(two.db));
      assert.deepEqual(intervals(reopened),[{timelineId:'line-e7',startMs:0,endMs:5000,
        assignment:{viewerSetId:'bob-solo',included:true}}]);
    } finally {reopened.close();}
  } finally {one.cleanup();two.cleanup();}
});

test('OBS-02 actual loopback websocket: origin, auth, version, malformed siblings, revocation and port conflict', async()=>{
  const t=temporaryDatabase();
  const origin=`chrome-extension://${'a'.repeat(32)}`;
  seedObservation(t.db);seedBinding(t.db);
  const {app,credentials,auth,source}=fixtureObservationApp(t.db);
  await assert.rejects(startBridge({host:'0.0.0.0',origin,credentials,app}),/Invalid local/);
  const bridge=await startBridge({port:0,origin,credentials,app});
  const connect=(header:string,credentialsValue:unknown=auth)=>io(`http://127.0.0.1:${bridge.port}`,{
    transports:['websocket'],reconnection:false,extraHeaders:{Origin:header},
    auth:credentialsValue as Record<string,string>,timeout:1000,
  });
  try {
    await assert.rejects(startBridge({port:bridge.port,origin,credentials,app}),/port unavailable/);
    for (const bad of [connect('https://wrong.invalid'),connect(origin,{...auth,secret:'q'.repeat(43)})]) {
      await new Promise<void>(resolve=>bad.once('connect_error',()=>resolve()));bad.close();
    }
    const client=connect(origin);
    try {
      const emit=(event:string,data:unknown)=>client.timeout(2000).emitWithAck(event,data);
      assert.deepEqual(await emit('bridge:hello',{protocolVersion:2}),{ok:false,code:'INVALID_INPUT'});
      assert.deepEqual(await emit('bridge:events',{}),{ok:false,code:'UNAUTHORIZED'});
      assert.equal((await emit('bridge:hello',{protocolVersion:1})).ok,true);
      const event=observation(1);
      assert.deepEqual(await emit('bridge:events',{recordingRevision:app.permission(source).revision,
        events:[event,{...observation(2),extra:'forbidden'}]}),{results:[
        {eventId:event.eventId,result:'accepted'},{eventId:id(2),result:'rejected-permanent',code:'INVALID_INPUT'}]});
      credentials.revoke(sourceId);
      assert.deepEqual(await emit('bridge:hello',{protocolVersion:1}),{ok:false,code:'UNAUTHORIZED'});
      assert.equal(count(t.db,'playback_event'),1);
      assert.equal(t.db.prepare('SELECT id FROM observation_binding').pluck().get(),bindingId);
    } finally {client.close();}
  } finally {await bridge.close();t.cleanup();}
});

test('PTR-02 shared E6/E7 playback respects confirmation, ahead solo and independent solo pointers',async()=>{
  const t=temporaryDatabase();
  try{
    seedObservation(t.db);
    t.db.exec(`UPDATE launch_session SET initial_viewer_set_id='pair';
      DELETE FROM viewer_set_member WHERE viewer_set_id='bob-solo'; DELETE FROM viewer_set WHERE id='bob-solo';
      INSERT INTO media_work(id,kind,title,series_work_id,canonical_order,created_at_ms,updated_at_ms)
        VALUES ('e11','episode','Episode 11','series',11,1,1);
      INSERT INTO playback_timeline(id,work_id,scope_kind,runtime_ms,created_at_ms,updated_at_ms)
        VALUES ('line-e11','e11','compatible',1200000,1,1);`);
    t.db.transaction(()=>writePointer(t.db,'alice-solo','series',null,{scopeWorkId:'series',workId:'e11',
      timelineId:'line-e11',editionId:null,sourceMediaId:null,positionMs:0,order:11},{atMs:1,reason:'manual'})).immediate();
    seedBinding(t.db);
    const {app,source}=fixtureObservationApp(t.db);
    const send=async(events:WireEvent[])=>assert.ok((await app.accept(source,
      {recordingRevision:app.permission(source).revision,events})).every(a=>a.result==='accepted'));
    await send([1,2,3,4].map(observation));
    const bobId=String(t.db.prepare("SELECT id FROM viewer_set WHERE membership_key='[\"bob\"]'").pluck().get());
    assert.notEqual(bobId,'undefined');
    assert.equal(pointer(t.db,bobId,'series').target?.workId,'e6');
    const later=(n:number):WireEvent=>{
      const ev=observation(n);
      return {...ev,segmentKey:'fixture-e7',sourceMedia:{key:'synthetic-episode-7',kind:'episode'},
        payload:{...ev.payload,positionMs:(n-5)*5000},type:n===5?'MEDIA_CHANGED':'PROGRESS',
        ...(n===5?{payload:{...ev.payload,positionMs:0,previousMedia:ev.sourceMedia}}:{})} as WireEvent;
    };
    await send([5,6].map(later));
    assert.equal(pointer(t.db,'pair','series').target?.workId,'e6');
    await send([7,8].map(later));
    assert.equal(pointer(t.db,'pair','series').target?.positionMs,15000);
    assert.equal(pointer(t.db,bobId,'series').target?.workId,'e7');
    assert.equal(pointer(t.db,'alice-solo','series').target?.workId,'e11');
    const pair=pointer(t.db,'pair','series');
    t.db.transaction(()=>writePointer(t.db,bobId,'series',pointer(t.db,bobId,'series').id,
      {...pointer(t.db,bobId,'series').target!,positionMs:30000},{atMs:observed+100_001,reason:'manual'})).immediate();
    assert.deepEqual(pointer(t.db,'pair','series'),pair);
  }finally{t.cleanup();}
});
