import {z} from 'zod';
import {opaqueKey, type EvidenceAnchor, type PlayedInterval} from './observation';

export type ConfirmationInput = {
  anchors: readonly EvidenceAnchor[];
  intervals: readonly PlayedInterval[];
  /** Expected triggering event. The caller filters the trace to one authorized stream. */
  eventId: string;
  viewerSetId: string;
  /** A prior automatic confirmation in this uninterrupted playback can continue to advance. */
  previousEventId: string | null;
  requiredActiveMs?: number;
  maxGapMs?: number;
};
export type ConfirmedPosition = {eventId: string; positionMs: number};

// Manual history files never choose household viewers or provider profile associations.
export const manualHistoryRow = z.strictObject({
  recordKey: opaqueKey, mediaKey: opaqueKey, kind: z.enum(['movie', 'episode', 'unknown']),
  viewedAtMs: z.int().nonnegative(), completed: z.boolean().nullable(),
  positionMs: z.int().nonnegative().nullable(), runtimeMs: z.int().positive().nullable(),
}).refine(row => row.positionMs === null || row.runtimeMs === null || row.positionMs <= row.runtimeMs);
export type ManualHistoryRow = z.infer<typeof manualHistoryRow>;
export const manualHistoryFile = z.strictObject({
  version: z.literal(1), records: z.array(manualHistoryRow).min(1).max(5000),
});
export type HistoryPreview =
  | {ok: true; rows: readonly {number: number; data: ManualHistoryRow}[]}
  | {ok: false; code: 'INVALID_INPUT' | 'TOO_LARGE' | 'DUPLICATE_KEY'; row?: number};
export const historyMaxBytes = 2 * 1024 * 1024;
