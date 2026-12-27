import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openOutbox} from '../../src/infrastructure/observation/outbox';
import {observation} from '../support/observation';

const name = () => `durability-${crypto.randomUUID()}`;
const capture = () => {
  const {eventId, sequence, protocolVersion, ...rest} = observation(1);
  void eventId; void sequence; void protocolVersion;
  return rest;
};

test('WP08 OBS-03 byte limit accepts exact UTF-8 size and reports one byte overflow', async () => {
  const sample = await openOutbox(name());
  await sample.setPermission({enabled: true, revision: 'revision'});
  const item = await sample.capture(capture());
  assert.ok(item);
  const bytes = new TextEncoder().encode(JSON.stringify(item)).byteLength;
  sample.close();
  for (const [limit, accepted] of [[bytes, true], [bytes - 1, false]] as const) {
    const box = await openOutbox(name(), {limits: {bytes: limit}});
    try {
      await box.setPermission({enabled: true, revision: 'revision'});
      assert.equal((await box.capture(capture())) !== null, accepted);
      assert.deepEqual(await box.status(), {pending: Number(accepted), lost: Number(!accepted)});
    } finally { box.close(); }
  }
});

test('WP08 OBS-03 concurrent outbox writers allocate unique sequential identities', async () => {
  const db = name();
  const first = await openOutbox(db);
  const second = await openOutbox(db);
  try {
    await first.setPermission({enabled: true, revision: 'r1'});
    const items = await Promise.all([first.capture(capture()), second.capture(capture())]);
    assert.ok(items[0]); assert.ok(items[1]);
    assert.notEqual(items[0].event.eventId, items[1].event.eventId);
    assert.deepEqual(items.map(item => item!.event.sequence).sort(), [0, 1]);
    assert.equal((await first.pending(10)).length, 2);
  } finally { first.close(); second.close(); }
});
