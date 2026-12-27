import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {wireEvent} from '../../src/domain/observation';
import {mapPlexLibrary, mapPlexPlayer} from '../../src/infrastructure/observation/plex-mapping';

const context = {eventId: 'd6dd6e99-5f6f-4a10-8790-628ba6e14c96', streamKey: 'plex:stream',
  sequence: 1, occurredAtMs: 1000, clockEpoch: 'epoch', monotonicMs: 500};

test('CAT-01: only explicit connected local inventory can establish access', () => {
  for (const response of [null, {}, {source: 'public', connected: true, items: []},
    {source: 'local-server', connected: false, items: []},
    {source: 'local-server', connected: true, items: 'bad'}]) {
    assert.deepEqual(mapPlexLibrary('server', response), {status: 'unavailable', items: []});
  }
  const snapshot = mapPlexLibrary('server', {source: 'local-server', connected: true, items: [
    {accessible: true, ratingKey: '123', title: 'Example', type: 'movie', duration: 12000},
    {accessible: false, ratingKey: '124', title: 'Denied', type: 'movie'},
    {ratingKey: '125', title: 'Unknown access', type: 'movie'},
    {accessible: true, ratingKey: 'not-numeric', title: 'Bad', type: 'movie'},
  ]});
  assert.deepEqual(snapshot, {status: 'accessible', items: [
    {authority: 'server', itemKey: '123', title: 'Example', kind: 'movie', runtimeMs: 12000, access: 'local_accessible'},
  ]});
  assert.equal(mapPlexLibrary('bad authority', {}).status, 'unavailable');
});

test('player emits strict samples without inventing transitions or missing fields', () => {
  for (const state of ['playing', 'paused', 'buffering']) {
    const event = mapPlexPlayer(context, {state, ratingKey: '123', type: 'episode'});
    assert.ok(event);
    assert.ok(wireEvent.safeParse(event).success);
    assert.equal(event.type, 'PROGRESS');
    assert.equal(event.launchBindingId, null);
    assert.deepEqual(event.sourceMedia, {key: '123', kind: 'episode'});
    assert.deepEqual(event.payload, {state, positionMs: null, runtimeMs: null, rate: null, foreground: 'unknown'});
  }
  const event = mapPlexPlayer(context, {state: 'playing', viewOffset: 100, duration: 200, rate: 1});
  assert.ok(event);
  assert.equal(event.payload.positionMs, 100);
  assert.equal(event.payload.runtimeMs, 200);
  assert.equal(event.payload.rate, 1);
  assert.equal(event.sourceMedia, null);
  assert.equal(mapPlexPlayer(context, {state: 'ended'}), null);
  assert.equal(mapPlexPlayer({...context, sequence: -1}, {state: 'playing'}), null);
});
