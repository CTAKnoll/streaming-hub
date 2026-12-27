import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {io} from 'socket.io-client';
import {openOutbox} from '../../src/infrastructure/observation/outbox';
import {startBridge} from '../../src/infrastructure/observation/bridge';
import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp, seedObservation} from '../support/observation-db';
import {observation} from '../support/observation';

test('WP08 OBS-01/03 committed delivery with lost ACK survives queue and hub restart', {timeout: 10_000}, async t => {
  const disk = temporaryDatabase();
  const queueName = `delivery-${crypto.randomUUID()}`;
  let box = await openOutbox(queueName);
  let reopened: ReturnType<typeof openDatabase> | undefined;
  try {
    seedObservation(disk.db);
    const firstApp = fixtureObservationApp(disk.db);
    const permission = firstApp.app.permission(firstApp.source);
    await box.setPermission(permission);
    const {protocolVersion, eventId, sequence, ...capture} = observation(1);
    void protocolVersion; void eventId; void sequence;
    const queued = await box.capture({...capture, launchBindingId: null});
    assert.ok(queued);
    assert.deepEqual(await box.pending(10), [queued]); // Persisted before any transport exists.

    let committed!: () => void;
    const afterCommit = new Promise<void>(resolve => { committed = resolve; });
    let release!: () => void;
    const beforeReply = new Promise<void>(resolve => { release = resolve; });
    const app = firstApp.app;
    const origin = `chrome-extension://${'a'.repeat(32)}`;
    const bridge = await startBridge({port: 0, origin, credentials: firstApp.credentials, app: {
      isAuthorized: id => app.isAuthorized(id),
      permission: source => app.permission(source),
      claim: (source, request) => app.claim(source, request),
      async accept(source, batch) {
        const results = await app.accept(source, batch);
        committed();
        await beforeReply;
        return results;
      },
    }});
    const socket = io(`http://127.0.0.1:${bridge.port}`, {
      transports: ['websocket'], reconnection: false, extraHeaders: {Origin: origin}, auth: firstApp.auth,
    });
    let acknowledged = false;
    try {
      assert.equal((await socket.timeout(2000).emitWithAck('bridge:hello', {protocolVersion: 1})).ok, true);
      socket.emit('bridge:events', {recordingRevision: queued.revision, events: [queued.event]}, () => { acknowledged = true; });
      await Promise.race([afterCommit,new Promise<never>((_,reject)=>{
        t.signal.addEventListener('abort',()=>reject(t.signal.reason),{once:true});
      })]);
      assert.equal(disk.db.prepare('SELECT count(*) FROM playback_event').pluck().get(), 1);
      assert.deepEqual(await box.pending(10), [queued]);
      socket.close(); // The real commit has completed, but the bridge cannot reply yet.
      release();
    } finally {
      release();
      socket.close();
      await bridge.close();
    }
    assert.equal(acknowledged, false);
    box.close();
    disk.db.close();

    box = await openOutbox(queueName);
    reopened = openDatabase(disk.file);
    const secondApp = fixtureObservationApp(reopened);
    const retry = await box.pending(10);
    assert.deepEqual(retry, [queued]); // Includes unchanged event ID, sequence, and revision.
    const bridge2 = await startBridge({port: 0, origin, credentials: secondApp.credentials, app: secondApp.app});
    const socket2 = io(`http://127.0.0.1:${bridge2.port}`, {
      transports: ['websocket'], reconnection: false, extraHeaders: {Origin: origin}, auth: secondApp.auth,
    });
    try {
      assert.equal((await socket2.timeout(2000).emitWithAck('bridge:hello', {protocolVersion: 1})).ok, true);
      const response = await socket2.timeout(2000).emitWithAck('bridge:events', {
        recordingRevision: retry[0].revision, events: retry.map(item => item.event),
      });
      assert.deepEqual(response, {results: [{eventId: queued.event.eventId, result: 'duplicate-identical'}]});
      await box.settle(retry, response);
      assert.deepEqual(await box.status(), {pending: 0, lost: 0});
      assert.equal(reopened.prepare('SELECT count(*) FROM playback_event').pluck().get(), 1);
    } finally {
      socket2.close();
      await bridge2.close();
    }
  } finally {
    box.close();
    if (reopened?.open) reopened.close();
    disk.cleanup();
  }
});
