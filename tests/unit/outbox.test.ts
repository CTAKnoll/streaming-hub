import 'fake-indexeddb/auto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openOutbox} from '../../src/infrastructure/observation/outbox';
import type {Capture} from '../../src/application/ports/outbox';
import {observation, id} from '../support/observation';

function capture(n: number, streamKey = 'stream-1'): Capture {
  const {eventId, sequence, protocolVersion, ...rest} = observation(n);
  void eventId; void sequence; void protocolVersion;
  return {...rest, streamKey} as Capture;
}
const name = () => `outbox-${crypto.randomUUID()}`;

test('opt out, restart, lost ack and scoped acknowledgements', async () => {
  const db = name();
  let box = await openOutbox(db);
  assert.equal(await box.capture(capture(1)), null);
  assert.deepEqual(await box.status(), {pending: 0, lost: 1});
  await box.setPermission({enabled: true, revision: 'r1'});
  const first = await box.capture(capture(1));
  assert.ok(first);
  box.close();
  box = await openOutbox(db);
  assert.deepEqual(await box.pending(10), [first]);
  await box.settle([first], {results: [{eventId: id(55), result: 'accepted'}]});
  await box.settle([first], {results: [{eventId: first.event.eventId, result: 'retryable', code: 'UNAVAILABLE'}]});
  await box.settle([{...first, revision: 'other'}], {results: [{eventId: first.event.eventId, result: 'accepted'}]});
  assert.deepEqual(await box.pending(10), [first]);
  await box.settle([first], {results: [{eventId: first.event.eventId, result: 'duplicate-identical'}]});
  assert.deepEqual(await box.status(), {pending: 0, lost: 1});
  box.close();
});

test('bounded queue, per-stream gaps, retention and rotation', async () => {
  let clock = 100;
  const box = await openOutbox(name(), {limits: {events: 2, ageMs: 100}, maxStreams: 2, now: () => clock});
  await box.setPermission({enabled: true, revision: 'r1'});
  const a = await box.capture(capture(1, 'a'));
  const b = await box.capture(capture(1, 'b'));
  assert.equal(a?.event.sequence, 0); assert.equal(b?.event.sequence, 0);
  assert.equal(await box.capture(capture(2, 'a')), null);
  assert.equal(await box.capture(capture(2, 'c')), null);
  assert.ok(a);
  await box.settle([a], {results: [{eventId: a.event.eventId, result: 'accepted'}]});
  const next = await box.capture(capture(3, 'a'));
  assert.equal(next?.event.sequence, 2);
  await box.setPermission({enabled: true, revision: 'r2'});
  assert.deepEqual(await box.status(), {pending: 0, lost: 4});
  const fresh = await box.capture(capture(4, 'a'));
  assert.equal(fresh?.revision, 'r2'); assert.equal(fresh?.event.sequence, 3);
  clock += 100;
  assert.deepEqual(await box.status(), {pending: 0, lost: 5});
  box.close();
});

test('invalid capture does not enter queue; permanent rejection is counted', async () => {
  const box = await openOutbox(name());
  await box.setPermission({enabled: true, revision: 'r'});
  await assert.rejects(box.capture({...(capture(1) as object), unexpected: 'secret'} as Capture));
  const item = await box.capture(capture(1)); assert.ok(item);
  await box.settle([item], {results: [{eventId: item.event.eventId, result: 'rejected-permanent', code: 'INVALID_INPUT'}]});
  assert.deepEqual(await box.status(), {pending: 0, lost: 1});
  box.close();
});
