import test from 'node:test';
import assert from 'node:assert/strict';
import {batchEnvelope, MAX_BATCH, wireEvent} from '../../src/domain/observation';
import {observation} from '../support/observation';

test('OBS-02 strict variants share a validated trace and reject unknown data and versions', () => {
  const base = observation(1);
  const variants = {
    MEDIA_IDENTIFIED: {}, MEDIA_CHANGED: {previousMedia: null},
    PLAY: {}, RESUME: {}, PAUSE: {}, BUFFERING: {}, PROGRESS: {},
    SEEK: {beforePositionMs: null}, RATE_CHANGED: {previousRate: 1},
    ENDED: {}, NEXT_EPISODE: {nextMedia: null}, SKIP_CREDITS: {},
    CREDITS_MARKER: {creditsStartMs: 5}, STREAM_CLOSED: {},
  };
  for (const [type, extra] of Object.entries(variants)) {
    const event = {...base, type, payload: {...base.payload, ...extra}};
    assert.equal(wireEvent.safeParse(event).success, true, type);
    assert.equal(wireEvent.safeParse({...event, payload: {...event.payload, cookie: 'no'}}).success, false, type);
  }
  assert.equal(wireEvent.safeParse({...base, viewerSetId: 'not-trusted'}).success, false);
  assert.equal(wireEvent.safeParse({...base, protocolVersion: 2}).success, false);
  const events = Array.from({length: MAX_BATCH}, () => base);
  assert.equal(batchEnvelope.safeParse({recordingRevision: 'fixture', events}).success, true);
  assert.equal(batchEnvelope.safeParse({recordingRevision: 'fixture', events: [...events, base]}).success, false);
});
