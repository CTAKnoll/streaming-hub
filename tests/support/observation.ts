import { wireEvent, type EvidenceAnchor, type WireEvent } from '../../src/domain/observation';

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const observation = (n: number): WireEvent => wireEvent.parse({
  protocolVersion: 1, eventId: id(n), streamKey: 'synthetic-player-1', sequence: n,
  occurredAtMs: 1_800_000_000_000 + (n - 1) * 5000, clockEpoch: 'epoch-1',
  monotonicMs: (n - 1) * 5000, launchBindingId: id(99),
  sourceMedia: {key: 'synthetic-episode-6', kind: 'episode'}, segmentKey: 'fixture-e6',
  type: n === 1 ? 'PLAY' : 'PROGRESS',
  payload: {positionMs: (n - 1) * 5000, runtimeMs: 1_200_000, rate: 1,
    state: 'playing', foreground: 'foreground'},
});
export const evidence = (n: number): EvidenceAnchor => ({
  event: observation(n), timelineId: 'fixture-timeline', segmentId: 'fixture-segment',
  assignment: {viewerSetId: 'fixture-set', included: true},
});
