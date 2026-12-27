import {type ConfirmationInput, type ConfirmedPosition} from './history';
import {intervalDefaults, type EvidenceAnchor, type PlayedInterval} from './observation';
import {deriveIntervals} from './played-time';

/** Propose a position only from an uninterrupted tail of validated playback. */
export function confirmPosition(input: ConfirmationInput): ConfirmedPosition | null {
  const maxGapMs = input.maxGapMs ?? intervalDefaults.maxGapMs;
  const required = input.requiredActiveMs ?? 15_000;
  if (!Number.isFinite(maxGapMs) || maxGapMs <= 0 || !Number.isFinite(required) || required <= 0) return null;
  const matches = input.anchors.filter(a => a.event.eventId === input.eventId);
  if (matches.length !== 1) return null;
  const target = matches[0];
  if (target.event.type === 'SEEK' || target.event.payload.positionMs === null ||
      !target.timelineId || !target.assignment.included || target.assignment.viewerSetId !== input.viewerSetId) return null;

  const anchors = input.anchors.filter(a => a.event.streamKey === target.event.streamKey)
    .slice().sort((a, b) => a.event.sequence - b.event.sequence);
  const index = anchors.indexOf(target);
  const derived = deriveIntervals(anchors, {...intervalDefaults, maxGapMs});
  const same = (a: PlayedInterval, b: PlayedInterval) =>
    a.fromEventId === b.fromEventId && a.toEventId === b.toEventId &&
    a.timelineId === b.timelineId && a.segmentId === b.segmentId &&
    a.startMs === b.startMs && a.endMs === b.endMs && a.activeMs === b.activeMs &&
    a.assignment.viewerSetId === b.assignment.viewerSetId && a.assignment.included === b.assignment.included &&
    a.foreground === b.foreground;
  const eligible = (a: EvidenceAnchor) => a.timelineId === target.timelineId &&
    a.segmentId === target.segmentId && a.assignment.included && a.assignment.viewerSetId === input.viewerSetId;
  let active = 0;
  let progressed = false;
  let previousReached = false;
  for (let i = index; i > 0; i--) {
    const a = anchors[i - 1], b = anchors[i], x = a.event, y = b.event;
    if ((i > 1 && anchors[i - 2].event.sequence === x.sequence) ||
        (i + 1 < anchors.length && anchors[i + 1].event.sequence === y.sequence) ||
        !eligible(a) || !eligible(b) || y.sequence !== x.sequence + 1 ||
        x.clockEpoch === null || x.clockEpoch !== y.clockEpoch ||
        x.streamKey !== y.streamKey || y.type === 'SEEK' ||
        ['MEDIA_CHANGED', 'MEDIA_IDENTIFIED', 'NEXT_EPISODE', 'SKIP_CREDITS'].includes(y.type) ||
        (x.sourceMedia !== null && y.sourceMedia !== null &&
         (x.sourceMedia.key !== y.sourceMedia.key || x.sourceMedia.kind !== y.sourceMedia.kind))) break;
    const elapsed = x.monotonicMs !== null && y.monotonicMs !== null
      ? y.monotonicMs - x.monotonicMs
      : x.monotonicMs === null && y.monotonicMs === null ? y.occurredAtMs - x.occurredAtMs : NaN;
    if (!(elapsed > 0 && elapsed <= maxGapMs)) break;
    const interval = derived.find(v => v.fromEventId === x.eventId && v.toEventId === y.eventId);
    if (interval && input.intervals.some(v => same(v, interval)) && interval.assignment.included &&
        interval.assignment.viewerSetId === input.viewerSetId) {
      active += interval.activeMs;
      progressed = true;
    } else if ((x.payload.state === 'paused' || x.payload.state === 'buffering') &&
        x.payload.positionMs !== null && x.payload.positionMs === y.payload.positionMs &&
        !['ENDED', 'STREAM_CLOSED'].includes(x.type)) {
      // A stationary, bounded pause or buffer preserves accumulated active time.
    } else break;
    if (x.eventId === input.previousEventId && progressed) previousReached = true;
    if (x.type === 'SEEK') break;
  }
  if (!progressed || (active < required && !previousReached)) return null;
  return {eventId: input.eventId, positionMs: target.event.payload.positionMs};
}
