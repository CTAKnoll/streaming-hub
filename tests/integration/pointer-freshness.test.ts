import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp, seedObservation, seedBinding, observed, sourceId} from '../support/observation-db';
import {id, observation} from '../support/observation';
import {wireEvent, type WireEvent} from '../../src/domain/observation';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';
import {Observations, effectiveTrace} from '../../src/infrastructure/sqlite/observations';
import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {pointer} from '../../src/infrastructure/sqlite/pointer-writer';
import {assertProgress} from '../../src/infrastructure/sqlite/manual-assertions';
import {deriveIntervals} from '../../src/domain/played-time';

async function send(db: SqliteDatabase, events: WireEvent[]) {
  const {app,source}=fixtureObservationApp(db);
  const acks=await app.accept(source,{recordingRevision:app.permission(source).revision,events});
  assert.deepEqual(acks.map(a=>a.result),events.map(()=> 'accepted'));
}
function seek(n: number, positionMs: number, beforePositionMs: number): WireEvent {
  const event=observation(n);
  return {...event,type:'SEEK',payload:{...event.payload,positionMs,beforePositionMs}};
}
function at(n: number, positionMs: number): WireEvent {
  const event=observation(n);
  return wireEvent.parse({...event,payload:{...event.payload,positionMs}});
}
function intervals(db: SqliteDatabase) {
  const stream=String(db.prepare('SELECT id FROM source_stream').pluck().get());
  return deriveIntervals(effectiveTrace(db,stream,observed+100_000).map(x=>x.anchor));
}

test('confirmed pointer survives seek and close; raw seek persists without coverage across jump',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);seedBinding(t.db);
    await send(t.db,[1,2,3,4].map(observation));
    const prior=pointer(t.db,'alice-solo','series');
    assert.equal(prior.target?.positionMs,15000);
    const jump=seek(5,90000,20000), close=at(6,90000);
    await send(t.db,[jump,{...close,type:'STREAM_CLOSED',payload:{...close.payload,state:'paused'}}]);
    assert.deepEqual(pointer(t.db,'alice-solo','series'),prior);
    assert.equal(t.db.prepare('SELECT event_type FROM playback_event WHERE event_id=?').pluck().get(jump.eventId),'SEEK');
    assert.deepEqual(intervals(t.db).map(x=>[x.startMs,x.endMs]),[[0,5000],[5000,10000],[10000,15000],[15000,20000]]);
  } finally {t.cleanup();}
});

test('seek confirmation survives reopen and commits exactly at 15 active seconds',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);seedBinding(t.db);
    await send(t.db,[1,2,3,4].map(observation));
    const prior=pointer(t.db,'alice-solo','series');
    await send(t.db,[seek(5,90000,20000),at(6,95000),at(7,100000)]);
    assert.deepEqual(pointer(t.db,'alice-solo','series'),prior);
    t.db.close();
    const db=openDatabase(t.file);
    try {
      await send(db,[at(8,105000)]);
      const current=pointer(db,'alice-solo','series');
      assert.equal(current.target?.positionMs,105000);
      assert.equal(current.eventId,observation(8).eventId);
      assert.equal(current.reason,'confirmed_playback');
      assert.deepEqual(intervals(db).map(x=>[x.startMs,x.endMs]),[[0,5000],[5000,10000],[10000,15000],[15000,20000],[90000,95000],[95000,100000],[100000,105000]]);
    } finally {db.close();}
  } finally {t.cleanup();}
});

function bindIndependent(db: SqliteDatabase) {
  const otherLaunch=id(181), otherBinding=id(199), streamKey='independent-player';
  db.prepare(`INSERT INTO launch_session(id,service_id,service_profile_id,initial_viewer_set_id,state,started_at_ms)
    VALUES (?,'fixture','profile','alice-solo','active',?)`).run(otherLaunch,observed-1000);
  const {source}=fixtureObservationApp(db);
  const app=new Observations(db,()=>observed-100);
  const nonce=app.bindings.offer(sourceId,otherLaunch,'https://example.invalid/');
  assert.ok(app.claim(source,{nonce,bindingId:otherBinding,streamKey}));
  return {otherLaunch,otherBinding,streamKey};
}
function attribution(db: SqliteDatabase, eventId: string, launch: string) {
  assert.deepEqual(db.prepare(`SELECT v.launch_id,v.default_viewer_set_id FROM playback_event e
    JOIN viewing_session v ON v.id=e.viewing_session_id WHERE e.event_id=?`).get(eventId),
    {launch_id:launch,default_viewer_set_id:'alice-solo'});
}

test('older verified independent stream cannot replace a fresher automatic pointer',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);seedBinding(t.db);
    const independent=bindIndependent(t.db);
    const fresh=[1,2,3,4].map(n=>{const e=observation(n);return {...e,occurredAtMs:e.occurredAtMs+40000};});
    await send(t.db,fresh);
    const prior=pointer(t.db,'alice-solo','series');
    assert.equal(prior.eventId,fresh[3].eventId);
    const older=[1,2,3,4].map(n=>{const e=observation(n);return wireEvent.parse({...e,eventId:id(200+n),
      streamKey:independent.streamKey,launchBindingId:independent.otherBinding,payload:{...e.payload,positionMs:100000+(n-1)*5000}});});
    await send(t.db,older);
    attribution(t.db,older[3].eventId,independent.otherLaunch);
    assert.deepEqual(pointer(t.db,'alice-solo','series'),prior);
  } finally {t.cleanup();}
});

test('older verified independent and delayed observations preserve a manual pointer',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);seedBinding(t.db);
    const independent=bindIndependent(t.db);
    await send(t.db,[observation(1),observation(2),observation(4)]);
    assertProgress(t.db,{setId:'alice-solo',scopeWorkId:'series',kind:'progress',workId:'e6',timelineId:'line-e6',positionMs:400000},observed+50000);
    const prior=pointer(t.db,'alice-solo','series');
    assert.equal(prior.reason,'manual');
    assert.equal(prior.target?.positionMs,400000);
    await send(t.db,[observation(3)]);
    const older=[1,2,3,4].map(n=>{const e=observation(n);return {...e,eventId:id(300+n),
      streamKey:independent.streamKey,launchBindingId:independent.otherBinding};});
    await send(t.db,older);
    attribution(t.db,older[3].eventId,independent.otherLaunch);
    attribution(t.db,observation(3).eventId,id(81));
    assert.deepEqual(pointer(t.db,'alice-solo','series'),prior);
  } finally {t.cleanup();}
});
