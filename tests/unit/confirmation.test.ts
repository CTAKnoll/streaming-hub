import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {confirmPosition} from '../../src/domain/confirmation';
import {deriveIntervals} from '../../src/domain/played-time';
import {wireEvent, type EvidenceAnchor} from '../../src/domain/observation';
import {evidence, id} from '../support/observation';

function anchor(n: number, time: number, position: number, type = 'PROGRESS', state = 'playing', extra: object = {}): EvidenceAnchor {
  const base = evidence(n);
  return {...base, event: wireEvent.parse({...base.event, type, monotonicMs: time,
    occurredAtMs: 1_800_000_000_000 + time,
    payload: {...base.event.payload, runtimeMs: 10_000_000, positionMs: position, state, ...extra}})};
}
function run(anchors: EvidenceAnchor[], options: {previousEventId?: string | null; intervals?: ReturnType<typeof deriveIntervals>} = {}) {
  return confirmPosition({anchors, intervals: options.intervals ?? deriveIntervals(anchors),
    eventId: anchors[anchors.length - 1].event.eventId, viewerSetId: 'fixture-set',
    previousEventId: options.previousEventId ?? null});
}

test('OBS-01 initial playback confirms at 15 seconds, without duplicate credit', () => {
  const trace = [evidence(1), evidence(2), evidence(3), evidence(4)];
  assert.deepEqual(run(trace), {eventId: id(4), positionMs: 15000});
  assert.equal(run(trace.slice(0, 3)), null);
  assert.equal(run([trace[0], trace[1], trace[1], trace[2]]), null);
});

test('PTR-01 seek landing and close do not confirm; exact threshold after seek', () => {
  const seek = anchor(1, 0, 5_400_000, 'SEEK', 'playing', {beforePositionMs: 1_800_000});
  assert.equal(run([seek]), null);
  assert.equal(run([seek, anchor(2, 1000, 5_400_000, 'STREAM_CLOSED', 'ended')]), null);
  for (const ms of [14999, 15000, 15001]) {
    const trace = [seek, anchor(2, 5000, 5_405_000), anchor(3, 10000, 5_410_000), anchor(4, ms, 5_400_000 + ms)];
    assert.deepEqual(run(trace), ms < 15000 ? null : {eventId: id(4), positionMs: 5_400_000 + ms});
  }
  const second = anchor(3, 10000, 600_000, 'SEEK', 'playing', {beforePositionMs: 5_410_000});
  assert.equal(run([seek, anchor(2, 5000, 5_405_000), second, anchor(4, 15000, 605_000)]), null);
});

test('TIME-02 2x, pause and buffer, background, invalid gaps and epoch resets', () => {
  const double = [0, 5000, 10000, 15000].map((ms, i) =>
    anchor(i + 1, ms, ms * 2, i === 0 ? 'PLAY' : 'PROGRESS', 'playing', {rate: 2, foreground: 'background'}));
  assert.deepEqual(run(double), {eventId: id(4), positionMs: 30000});
  for (const state of ['paused', 'buffering']) {
    const trace = [anchor(1, 0, 0, 'PLAY'), anchor(2, 10000, 10000, state === 'paused' ? 'PAUSE' : 'BUFFERING', state),
      anchor(3, 15000, 10000, 'RESUME'), anchor(4, 20000, 15000)];
    assert.deepEqual(run(trace), {eventId: id(4), positionMs: 15000});
    const gap = [trace[0], trace[1], anchor(3, 26000, 10000, 'RESUME'), anchor(4, 31000, 15000)];
    assert.equal(run(gap), null);
  }
  const reset = double.map((a, i) => i < 2 ? a : {...a, event: {...a.event, clockEpoch: 'epoch-2'}});
  assert.equal(run(reset), null);
});

test('PTR-01 rejects wrong intervals and prior confirmation across discontinuity', () => {
  const trace = [evidence(1), evidence(2), evidence(3), evidence(4)];
  const intervals = deriveIntervals(trace);
  assert.equal(run(trace, {intervals: intervals.map(v => ({...v, activeMs: v.activeMs * 10}))}), null);
  assert.equal(run(trace, {intervals: intervals.map(v => ({...v, segmentId: 'other'}))}), null);
  assert.deepEqual(run(trace.slice(0, 2), {previousEventId: id(1)}), {eventId: id(2), positionMs: 5000});
  const seek = anchor(3, 10000, 200000, 'SEEK', 'playing', {beforePositionMs: 10000});
  assert.equal(run([trace[0], trace[1], seek, anchor(4, 15000, 205000)], {previousEventId: id(1)}), null);
});
