import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { deriveIntervals, measureCoverage } from '../../src/domain/played-time';
import { wireEvent, type EvidenceAnchor, type PlayedInterval } from '../../src/domain/observation';
import { evidence } from '../support/observation';

function change(a: EvidenceAnchor, fields: Record<string, unknown>, payload: Record<string, unknown> = {}): EvidenceAnchor {
  return {...a, event: wireEvent.parse({...a.event, ...fields, payload: {...a.event.payload, ...payload}})};
}
function interval(startMs: number, endMs: number, timelineId = 't'): PlayedInterval {
  return {timelineId, segmentId: 's', startMs, endMs, activeMs: endMs - startMs,
    fromEventId: 'a', toEventId: 'b', assignment: {viewerSetId: 'v', included: true}, foreground: 'foreground'};
}

test('OBS-01 ordered four anchors and duplicate delivery', () => {
  const a = [1, 2, 3, 4].map(evidence);
  const result = deriveIntervals([a[3], a[1], a[0], a[2], a[3]]);
  assert.deepEqual(result.map(i => [i.startMs, i.endMs, i.activeMs]), [[0, 5000, 5000], [5000, 10000, 5000], [10000, 15000, 5000]]);
  assert.deepEqual(measureCoverage(result, 'fixture-timeline', 1_200_000), {uniqueMs: 15000, playedMs: 15000, activeMs: 15000, measuredCount: 0, started: false});
});

test('TIME-01 multiplicity, boundaries, compatible timelines and unknown runtime', () => {
  const count = (v: PlayedInterval[], runtime: number | null = 100000) => measureCoverage(v, 't', runtime);
  assert.equal(count([interval(0, 50000), interval(0, 50000)]).measuredCount, 0);
  assert.equal(count([interval(0, 45000), interval(55000, 100000)]).measuredCount, 1);
  assert.equal(count([interval(0, 100000), interval(0, 100000)]).measuredCount, 2);
  for (const n of [89999, 90000, 90001]) assert.equal(count([interval(0, n)]).measuredCount, n >= 90000 ? 1 : 0);
  assert.equal(count([interval(0, 50000), interval(50000, 100000, 'other')]).measuredCount, 0);
  assert.equal(count([interval(0, 100000)], null).measuredCount, null);
  assert.equal(count([interval(0, 4999)]).started, false);
  assert.equal(count([interval(0, 5000)]).started, true);
  assert.deepEqual(count([{...interval(0, 100000), assignment: {viewerSetId: 'v', included: false}}]), {uniqueMs: 0, playedMs: 0, activeMs: 0, measuredCount: 0, started: false});
});

test('TIME-02 rate, background, pause, gap and epoch', () => {
  const first = change(evidence(1), {}, {rate: 2, foreground: 'background'});
  const second = change(evidence(2), {monotonicMs: 15000}, {rate: 2, positionMs: 30000, foreground: 'background'});
  const out = deriveIntervals([first, second]);
  assert.equal(out[0].foreground, 'background');
  assert.equal(out[0].activeMs, 15000);
  assert.equal(out[0].endMs, 30000);
  assert.equal(deriveIntervals([first, change(second, {monotonicMs: 15001})]).length, 0);
  assert.equal(deriveIntervals([first, change(second, {clockEpoch: 'new'})]).length, 0);
  const pause = change(evidence(2), {type: 'PAUSE', monotonicMs: 10000}, {positionMs: 10000, state: 'paused'});
  const resume = change(evidence(3), {type: 'RESUME', monotonicMs: 20000}, {positionMs: 10000});
  const progress = change(evidence(4), {monotonicMs: 25000}, {positionMs: 15000});
  assert.equal(deriveIntervals([evidence(1), pause, resume, progress]).reduce((n, i) => n + i.activeMs, 0), 15000);
});

test('discontinuities, seek pre-anchor, assignment and clamping', () => {
  const a = evidence(1), b = evidence(2);
  assert.equal(deriveIntervals([a, evidence(3)]).length, 0);
  assert.equal(deriveIntervals([a, change(b, {}, {positionMs: 50000})]).length, 0);
  assert.equal(deriveIntervals([a, {...b, timelineId: 'other'}]).length, 0);
  assert.equal(deriveIntervals([a, {...b, segmentId: 'other'}]).length, 0);
  assert.equal(deriveIntervals([a, change(b, {}, {rate: null})]).length, 0);
  const seek = change(b, {type: 'SEEK'}, {positionMs: 90000, beforePositionMs: 5000});
  assert.equal(deriveIntervals([a, seek])[0].endMs, 5000);
  assert.equal(deriveIntervals([a, change(seek, {}, {beforePositionMs: null})]).length, 0);
  const ambiguous = deriveIntervals([a, {...b, assignment: {viewerSetId: 'other', included: true}}]);
  assert.deepEqual(ambiguous[0].assignment, {viewerSetId: null, included: false});
  assert.equal(measureCoverage(ambiguous, 'fixture-timeline', null).uniqueMs, 0);
  const clipped = deriveIntervals([change(a, {}, {runtimeMs: 4000}), change(b, {}, {runtimeMs: 4000})]);
  assert.equal(clipped[0].endMs, 4000);
  assert.equal(clipped[0].activeMs, 4000);
  assert.equal(deriveIntervals([a, b, change(b, {}, {positionMs: 6000})]).length, 0);
});
