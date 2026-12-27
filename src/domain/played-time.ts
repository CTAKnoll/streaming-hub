import { intervalDefaults, type EvidenceAnchor, type IntervalPolicy, type PlayedInterval } from './observation';

/** Derive only intervals bounded by adjacent, consistent observations. */
export function deriveIntervals(anchors: readonly EvidenceAnchor[], policy: IntervalPolicy = intervalDefaults): PlayedInterval[] {
  const streams = new Map<string, EvidenceAnchor[]>();
  // Conflicting copies of an event ID are not reliable evidence.
  const copies = new Map<string, EvidenceAnchor[]>();
  for (const anchor of anchors) {
    const group = copies.get(anchor.event.eventId) ?? [];
    group.push(anchor);
    copies.set(anchor.event.eventId, group);
  }
  for (const group of copies.values()) {
    const first = group[0];
    if (!group.every(item => JSON.stringify(item) === JSON.stringify(first))) {
      // Keep conflicting sequence slots as barriers, without deriving from either copy.
      for (const item of group) {
        const list = streams.get(item.event.streamKey) ?? [];
        list.push(item, item);
        streams.set(item.event.streamKey, list);
      }
      continue;
    }
    const list = streams.get(first.event.streamKey) ?? [];
    list.push(first);
    streams.set(first.event.streamKey, list);
  }
  const result: PlayedInterval[] = [];
  for (const [, list] of [...streams].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    list.sort((a, b) => a.event.sequence - b.event.sequence || a.event.eventId.localeCompare(b.event.eventId));
    // A duplicated sequence is itself ambiguous, including its adjacent edges.
    const counts = new Map<number, number>();
    for (const a of list) counts.set(a.event.sequence, (counts.get(a.event.sequence) ?? 0) + 1);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i], x = a.event, y = b.event;
      if (counts.get(x.sequence) !== 1 || counts.get(y.sequence) !== 1 || y.sequence !== x.sequence + 1 ||
          !a.timelineId || a.timelineId !== b.timelineId || a.segmentId !== b.segmentId ||
          x.clockEpoch === null || x.clockEpoch !== y.clockEpoch ||
          (x.sourceMedia !== null && y.sourceMedia !== null &&
            (x.sourceMedia.key !== y.sourceMedia.key || x.sourceMedia.kind !== y.sourceMedia.kind)) ||
          x.payload.state !== 'playing' || x.payload.rate === null || x.payload.positionMs === null ||
          ['MEDIA_CHANGED', 'MEDIA_IDENTIFIED', 'NEXT_EPISODE', 'SKIP_CREDITS'].includes(y.type) ||
          ['ENDED', 'STREAM_CLOSED'].includes(x.type)) continue;
      // Never silently switch clock sources within an interval.
      let elapsed: number;
      if (x.monotonicMs !== null && y.monotonicMs !== null) elapsed = y.monotonicMs - x.monotonicMs;
      else if (x.monotonicMs === null && y.monotonicMs === null) elapsed = y.occurredAtMs - x.occurredAtMs;
      else continue;
      if (elapsed <= 0 || elapsed > policy.maxGapMs) continue;
      const endPosition = y.type === 'SEEK' ? y.payload.beforePositionMs : y.payload.positionMs;
      if (endPosition === null) continue;
      // A rate transition must identify the rate in effect before the transition.
      if (y.type === 'RATE_CHANGED' ? y.payload.previousRate !== x.payload.rate :
          !['SEEK', 'PAUSE', 'BUFFERING', 'ENDED', 'STREAM_CLOSED'].includes(y.type) && y.payload.rate !== x.payload.rate) continue;
      const delta = endPosition - x.payload.positionMs;
      const expected = elapsed * x.payload.rate;
      if (delta <= 0 || Math.abs(delta - expected) > Math.max(policy.toleranceMs, expected * policy.toleranceFraction)) continue;
      const runtimes = [x.payload.runtimeMs, y.payload.runtimeMs].filter((v): v is number => v !== null);
      if (runtimes.length === 2 && runtimes[0] !== runtimes[1]) continue;
      const startMs = Math.max(0, x.payload.positionMs);
      const endMs = Math.min(endPosition, runtimes[0] ?? Infinity);
      if (endMs <= startMs) continue;
      const sameAssignment = a.assignment.viewerSetId === b.assignment.viewerSetId && a.assignment.included === b.assignment.included;
      result.push({timelineId: a.timelineId, segmentId: a.segmentId, startMs, endMs,
        activeMs: elapsed * (endMs - startMs) / delta, fromEventId: x.eventId, toEventId: y.eventId,
        assignment: sameAssignment ? {...a.assignment} : {viewerSetId: null, included: false},
        foreground: x.payload.foreground === y.payload.foreground ? x.payload.foreground : 'unknown'});
    }
  }
  return result;
}

/** Measure intervals already filtered by the caller to the desired attribution scope. */
export function measureCoverage(intervals: readonly PlayedInterval[], timelineId: string, runtimeMs: number | null): {
  uniqueMs: number; playedMs: number; activeMs: number; measuredCount: number | null; started: boolean;
} {
  const knownRuntime = runtimeMs !== null && Number.isSafeInteger(runtimeMs) && runtimeMs > 0 ? runtimeMs : null;
  const points = new Map<number, number>();
  let playedMs = 0, activeMs = 0;
  for (const interval of intervals) {
    if (interval.timelineId !== timelineId || !interval.assignment.included ||
        !Number.isSafeInteger(interval.startMs) || !Number.isSafeInteger(interval.endMs) ||
        !Number.isFinite(interval.activeMs) || interval.activeMs < 0 || interval.endMs <= interval.startMs) continue;
    const start = Math.max(0, interval.startMs), end = Math.min(knownRuntime ?? Infinity, interval.endMs);
    if (end <= start) continue;
    playedMs += end - start;
    activeMs += interval.activeMs * (end - start) / (interval.endMs - interval.startMs);
    points.set(start, (points.get(start) ?? 0) + 1);
    points.set(end, (points.get(end) ?? 0) - 1);
  }
  const exact = new Map<number, number>();
  let depth = 0, previous: number | null = null;
  for (const [position, change] of [...points].sort((a, b) => a[0] - b[0])) {
    if (previous !== null && depth > 0) exact.set(depth, (exact.get(depth) ?? 0) + position - previous);
    depth += change;
    previous = position;
  }
  let uniqueMs = 0, cumulative = 0, measuredCount: number | null = knownRuntime === null ? null : 0;
  for (const [multiplicity, length] of [...exact].sort((a, b) => b[0] - a[0])) {
    cumulative += length;
    if (knownRuntime !== null && cumulative * 10 >= knownRuntime * 9 && measuredCount === 0) measuredCount = multiplicity;
  }
  uniqueMs = cumulative;
  return {uniqueMs, playedMs, activeMs, measuredCount,
    started: knownRuntime === null ? uniqueMs >= 60_000 : uniqueMs >= 60_000 || uniqueMs * 20 >= knownRuntime};
}
