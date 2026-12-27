import type {LocalLibrarySnapshot, LocalPlayerContext, LocalPlayerObservation} from '../../application/ports/local-library';
import {opaqueKey, PROTOCOL_VERSION, wireEvent} from '../../domain/observation';

/*
 * Synthetic, already-verified fixture contract, not a Plex API response contract:
 * inventory: {source: 'local-server', connected: true, items: [
 *   {accessible: true, ratingKey: '123', title: '...', type: 'movie'|'episode',
 *    duration?: integer milliseconds}
 * ]}
 * player: {state: 'playing'|'paused'|'buffering', ratingKey?: '123',
 *          type?: 'movie'|'episode', viewOffset?: integer milliseconds,
 *          duration?: positive integer milliseconds, rate?: positive number}
 * The caller must establish the inventory's local provenance and access, and
 * supply stable event IDs, stream sequences and clock anchors in context. The
 * mapper neither verifies those claims nor manages clocks, transitions or retries.
 */
const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
const ratingKey = (value: unknown): string | null =>
  typeof value === 'string' && /^[0-9]{1,160}$/.test(value) ? value : null;
const nonnegativeMs = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const runtime = (value: unknown): number | null => {
  const n = nonnegativeMs(value);
  return n !== null && n > 0 ? n : null;
};

export function mapPlexLibrary(authority: string, response: unknown): LocalLibrarySnapshot {
  const data = record(response);
  if (!opaqueKey.safeParse(authority).success || !data || data.source !== 'local-server' ||
      data.connected !== true || !Array.isArray(data.items)) {
    return {status: 'unavailable', items: []};
  }
  const items: Extract<LocalLibrarySnapshot, {status: 'accessible'}>['items'][number][] = [];
  for (const value of data.items) {
    const item = record(value);
    if (!item || item.accessible !== true) continue;
    const key = ratingKey(item.ratingKey);
    if (!key || typeof item.title !== 'string' || !item.title.trim() ||
        (item.type !== 'movie' && item.type !== 'episode')) continue;
    items.push({authority, itemKey: key, title: item.title, kind: item.type,
      runtimeMs: runtime(item.duration), access: 'local_accessible'});
  }
  return {status: 'accessible', items};
}

export function mapPlexPlayer(context: LocalPlayerContext, response: unknown): LocalPlayerObservation | null {
  const data = record(response);
  if (!data || (data.state !== 'playing' && data.state !== 'paused' && data.state !== 'buffering')) return null;
  const key = ratingKey(data.ratingKey);
  const kind = data.type === 'movie' || data.type === 'episode' ? data.type : 'unknown';
  const rate = typeof data.rate === 'number' && Number.isFinite(data.rate) && data.rate > 0 && data.rate <= 16
    ? data.rate : null;
  const result = wireEvent.safeParse({
    protocolVersion: PROTOCOL_VERSION,
    ...context,
    launchBindingId: null,
    sourceMedia: key ? {key, kind} : null,
    type: 'PROGRESS',
    payload: {state: data.state, positionMs: nonnegativeMs(data.viewOffset),
      runtimeMs: runtime(data.duration), rate, foreground: 'unknown'},
  });
  return result.success ? {...result.data, launchBindingId: null} : null;
}
