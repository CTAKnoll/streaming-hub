import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
export const MAX_BATCH = 50;
export const MAX_FRAME_BYTES = 128 * 1024;
export const opaqueKey = z.string().regex(/^[A-Za-z0-9_.:-]{1,160}$/);
const ms = z.int().nonnegative();
const nullableMs = ms.nullable();
export const mediaRef = z.strictObject({
  key: opaqueKey,
  kind: z.enum(['movie', 'series', 'season', 'episode', 'unknown']),
});
const common = z.strictObject({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  eventId: z.uuid(),
  streamKey: opaqueKey,
  sequence: ms,
  occurredAtMs: ms,
  clockEpoch: opaqueKey.nullable(),
  monotonicMs: nullableMs,
  launchBindingId: z.uuid().nullable(),
  sourceMedia: mediaRef.nullable(),
  // Trusted adapter marks a new segment on a proven boundary or replay, not on seek.
  segmentKey: opaqueKey.optional(),
});
const anchor = z.strictObject({
  positionMs: nullableMs,
  runtimeMs: z.int().positive().nullable(),
  rate: z.number().positive().max(16).nullable(),
  state: z.enum(['playing', 'paused', 'buffering', 'seeking', 'ended', 'unknown']),
  foreground: z.enum(['foreground', 'background', 'unknown']),
});
const variant = <T extends string, P extends typeof anchor | z.ZodType>(type: T, payload: P) =>
  common.extend({type: z.literal(type), payload});
export const wireEvent = z.discriminatedUnion('type', [
  variant('MEDIA_IDENTIFIED', anchor),
  variant('MEDIA_CHANGED', anchor.extend({previousMedia: mediaRef.nullable()})),
  variant('PLAY', anchor), variant('RESUME', anchor), variant('PAUSE', anchor),
  variant('BUFFERING', anchor), variant('PROGRESS', anchor),
  variant('SEEK', anchor.extend({beforePositionMs: nullableMs})),
  variant('RATE_CHANGED', anchor.extend({previousRate: anchor.shape.rate})),
  variant('ENDED', anchor),
  variant('NEXT_EPISODE', anchor.extend({nextMedia: mediaRef.nullable()})),
  variant('SKIP_CREDITS', anchor),
  variant('CREDITS_MARKER', anchor.extend({creditsStartMs: ms})),
  variant('STREAM_CLOSED', anchor),
]);
export type WireEvent = z.infer<typeof wireEvent>;
export const batchEnvelope = z.strictObject({
  recordingRevision: opaqueKey,
  events: z.array(z.unknown()).min(1).max(MAX_BATCH),
});
export const bridgeHello = z.strictObject({protocolVersion: z.literal(PROTOCOL_VERSION)});
export const launchClaim = z.strictObject({nonce: z.uuid(), bindingId: z.uuid(), streamKey: opaqueKey});
export const eventAck = z.union([
  z.strictObject({eventId: z.uuid(), result: z.enum(['accepted', 'duplicate-identical'])}),
  z.strictObject({
    eventId: z.uuid().nullable(),
    result: z.enum(['retryable', 'rejected-permanent']),
    code: z.enum(['INVALID_INPUT', 'UNAUTHORIZED', 'RECORDING_DISABLED', 'CONFLICT', 'UNAVAILABLE']),
  }),
]);
export type EventAck = z.infer<typeof eventAck>;
export const batchAck = z.strictObject({results: z.array(eventAck).max(MAX_BATCH)});
export type ValidBatch = {recordingRevision: string; events: readonly WireEvent[]};
export const recordingPermission = z.strictObject({enabled: z.boolean(), revision: opaqueKey});
export type RecordingPermission = z.infer<typeof recordingPermission>;

export type EvidenceAnchor = {
  event: WireEvent;
  timelineId: string | null;
  segmentId: string;
  assignment: {viewerSetId: string | null; included: boolean};
};
export type PlayedInterval = {
  timelineId: string;
  segmentId: string;
  startMs: number;
  endMs: number;
  activeMs: number;
  fromEventId: string;
  toEventId: string;
  assignment: EvidenceAnchor['assignment'];
  foreground: WireEvent['payload']['foreground'];
};
export type IntervalPolicy = {maxGapMs: number; toleranceMs: number; toleranceFraction: number};
export const intervalDefaults: IntervalPolicy = {maxGapMs: 15_000, toleranceMs: 500, toleranceFraction: 0.10};
