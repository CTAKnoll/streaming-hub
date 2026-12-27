import test from 'node:test';
import assert from 'node:assert/strict';
import {io} from 'socket.io-client';
import {MAX_BATCH,MAX_FRAME_BYTES} from '../../src/domain/observation';
import {startBridge} from '../../src/infrastructure/observation/bridge';
import {Observations} from '../../src/infrastructure/sqlite/observations';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp,launchId,observed,seedObservation,sourceId} from '../support/observation-db';
import {id,observation} from '../support/observation';

test('WP07 OBS-02 exact batch bound reaches ingest, oversize frame and over-count write nothing', {timeout:10_000},async context=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);
    const {app,credentials,auth,source}=fixtureObservationApp(t.db);
    const origin=`chrome-extension://${'a'.repeat(32)}`;
    const bridge=await startBridge({port:0,origin,credentials,app});
    const socket=io(`http://127.0.0.1:${bridge.port}`,{transports:['websocket'],
      reconnection:false,extraHeaders:{Origin:origin},auth});
    try {
      const request=(name:string,value:unknown)=>socket.timeout(2000).emitWithAck(name,value);
      assert.equal((await request('bridge:hello',{protocolVersion:1})).ok,true);
      const events=Array.from({length:MAX_BATCH},(_,i)=>({...observation(i+1),launchBindingId:null}));
      const recordingRevision=app.permission(source).revision;
      assert.deepEqual(await request('bridge:events',{recordingRevision,events:[...events,observation(MAX_BATCH+1)]}),
        {ok:false,code:'INVALID_INPUT'});
      const factCount=()=>t.db.prepare('SELECT count(*) FROM playback_event').pluck().get();
      assert.equal(factCount(),0);
      assert.deepEqual((await request('bridge:events',{recordingRevision,events})).results,
        events.map(event=>({eventId:event.eventId,result:'accepted'})));
      const disconnected=new Promise<void>((resolve,reject)=>{
        socket.once('disconnect',()=>resolve());
        context.signal.addEventListener('abort',()=>reject(context.signal.reason),{once:true});
      });
      socket.emit('bridge:events',{recordingRevision,events:[observation(MAX_BATCH+1)],padding:'x'.repeat(MAX_FRAME_BYTES+1)});
      await disconnected;
      assert.equal(factCount(),MAX_BATCH);
    } finally {socket.close();await bridge.close();}
  } finally {t.cleanup();}
});

test('WP09 OBS-05 claim provenance, expiry and limits; existing and terminal context cannot be claimed',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);
    const {source,credentials}=fixtureObservationApp(t.db);
    let clock=observed-100;
    const app=new Observations(t.db,()=>clock);
    const offer=()=>app.bindings.offer(sourceId,launchId,'https://example.invalid/');
    const claim=(nonce:string,bindingId=id(600),streamKey='claim-fixture')=>({nonce,bindingId,streamKey});
    const otherId=id(601);
    const other=credentials.authenticate({sourceId:otherId,secret:credentials.provision(otherId)});
    assert.ok(other);
    const nonce=offer();
    assert.equal(app.claim(other,claim(nonce)),null);
    clock+=30_000;
    assert.equal(app.claim(source,claim(nonce)),null);
    const fresh=offer();
    assert.deepEqual(app.claim(source,claim(fresh)),{target:'https://example.invalid/'});
    assert.equal(app.claim(source,claim(fresh)),null);
    assert.deepEqual(t.db.prepare('SELECT id,source_id,launch_id,stream_key FROM observation_binding').all(),
      [{id:id(600),source_id:sourceId,launch_id:launchId,stream_key:'claim-fixture'}]);
    const event={...observation(1),streamKey:'already-exists',launchBindingId:null};
    assert.equal((await app.accept(source,{recordingRevision:app.permission(source).revision,events:[event]}))[0].result,'accepted');
    // A second launch is otherwise admissible, so a unique launch index
    // cannot be what prevents this retroactive claim.
    const another=id(602);
    t.db.prepare(`INSERT INTO launch_session(id,service_id,service_profile_id,initial_viewer_set_id,state,started_at_ms)
      VALUES (?,'fixture','profile','alice-solo','preparing',?)`).run(another,clock);
    const offerAnother=()=>app.bindings.offer(sourceId,another,'https://example.invalid/');
    assert.equal(app.claim(source,claim(offerAnother(),id(603),'already-exists')),null);
    t.db.prepare("UPDATE launch_session SET state='completed',ended_at_ms=? WHERE id=?").run(clock,another);
    assert.equal(app.claim(source,claim(offerAnother(),id(604),'new-terminal-stream')),null);
    const bounded=new Observations(t.db,()=>clock);
    for(let n=0;n<16;n++)bounded.bindings.offer(sourceId,launchId,'https://example.invalid/');
    assert.throws(()=>bounded.bindings.offer(sourceId,launchId,'https://example.invalid/'),/Too many pending claims/);
    assert.equal(t.db.prepare('SELECT count(*) FROM observation_binding').pluck().get(),1);
  } finally {t.cleanup();}
});
