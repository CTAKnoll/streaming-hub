import type {DBSchema} from 'idb' with { 'resolution-mode': 'import' };
import {batchAck, PROTOCOL_VERSION, recordingPermission, wireEvent, type RecordingPermission, type WireEvent} from '../../domain/observation';
import {queueDefaults, type Capture, type Outbox, type PendingEvent, type QueueLimits} from '../../application/ports/outbox';

type Stored = PendingEvent & {created: number; bytes: number};
type State = {permission: RecordingPermission | null; lost: number};
interface QueueDB extends DBSchema {
  state: {key: string; value: State};
  streams: {key: string; value: number};
  events: {key: string; value: Stored};
}
export type OutboxOptions = {limits?: Partial<QueueLimits>; maxStreams?: number; now?: () => number};

/** Stream counters are never recycled: exhausting maxStreams requires a new outbox/stream namespace. */
export async function openOutbox(name: string, options: OutboxOptions = {}): Promise<Outbox> {
  const limits = {...queueDefaults, ...options.limits};
  const maxStreams = options.maxStreams ?? queueDefaults.events;
  for (const n of [limits.events, limits.bytes, limits.ageMs, maxStreams]) {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Invalid outbox limit');
  }
  const now = options.now ?? Date.now;
  const {openDB} = await import('idb');
  const db = await openDB<QueueDB>(name, 1, {upgrade(database) {
    database.createObjectStore('state');
    database.createObjectStore('streams');
    database.createObjectStore('events');
  }});
  const initial = (): State => ({permission: null, lost: 0});
  const lose = (state: State, count = 1) => { state.lost = Math.min(Number.MAX_SAFE_INTEGER, state.lost + count); };
  const prune = async (store: {getAll(): Promise<Stored[]>; delete(key: string): Promise<void>}, state: State, time: number) => {
    for (const item of await store.getAll()) {
      if (time - item.created >= limits.ageMs) { await store.delete(item.event.eventId); lose(state); }
    }
  };
  return {
    async setPermission(value) {
      const permission = recordingPermission.parse(value);
      const tx = db.transaction(['state', 'events'], 'readwrite');
      const states = tx.objectStore('state');
      const events = tx.objectStore('events');
      const state = (await states.get('current')) ?? initial();
      if (!permission.enabled || state.permission?.revision !== permission.revision) {
        lose(state, await events.count());
        await events.clear();
      }
      state.permission = permission;
      await states.put(state, 'current');
      await tx.done;
    },
    async capture(observation: Capture) {
      // Validate the entire capture, including rejecting supplied transport fields.
      const eventId = globalThis.crypto.randomUUID();
      const event = wireEvent.parse({...(observation as object), protocolVersion: PROTOCOL_VERSION, eventId, sequence: 0});
      if ('sequence' in (observation as object) || 'eventId' in (observation as object) || 'protocolVersion' in (observation as object)) throw new TypeError('Invalid capture');
      const tx = db.transaction(['state', 'streams', 'events'], 'readwrite');
      const states = tx.objectStore('state');
      const streams = tx.objectStore('streams');
      const events = tx.objectStore('events');
      const state = (await states.get('current')) ?? initial();
      const time = now();
      await prune(events, state, time);
      if (!state.permission?.enabled) {
        const previous = await streams.get(event.streamKey);
        if (previous !== undefined && previous < Number.MAX_SAFE_INTEGER) await streams.put(previous + 1, event.streamKey);
        lose(state); await states.put(state, 'current'); await tx.done; return null;
      }
      const previous = await streams.get(event.streamKey);
      if ((previous === undefined && await streams.count() >= maxStreams) || previous === Number.MAX_SAFE_INTEGER) {
        lose(state); await states.put(state, 'current'); await tx.done; return null;
      }
      event.sequence = previous === undefined ? 0 : previous + 1;
      await streams.put(event.sequence, event.streamKey);
      const pending: PendingEvent = {revision: state.permission.revision, event};
      const bytes = new TextEncoder().encode(JSON.stringify(pending)).byteLength;
      const all = await events.getAll();
      const used = all.reduce((sum, item) => sum + item.bytes, 0);
      if (all.length >= limits.events || used + bytes > limits.bytes || limits.ageMs === 0) {
        lose(state); await states.put(state, 'current'); await tx.done; return null;
      }
      await events.add({...pending, created: time, bytes}, event.eventId);
      await states.put(state, 'current');
      await tx.done;
      return pending;
    },
    async pending(limit) {
      if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid pending limit');
      const tx = db.transaction(['state', 'events'], 'readwrite');
      const states = tx.objectStore('state');
      const events = tx.objectStore('events');
      const state = (await states.get('current')) ?? initial();
      await prune(events, state, now());
      const items = await events.getAll();
      await states.put(state, 'current'); await tx.done;
      return items.sort((a, b) => a.created - b.created || a.event.sequence - b.event.sequence).slice(0, limit).map(({revision, event}) => ({revision, event}));
    },
    async settle(sent, response) {
      const parsed = batchAck.safeParse(response);
      if (!parsed.success || sent.length !== parsed.data.results.length) return;
      const tx = db.transaction(['state', 'events'], 'readwrite');
      const states = tx.objectStore('state');
      const events = tx.objectStore('events');
      const state = (await states.get('current')) ?? initial();
      const seen = new Set<string>();
      for (let i = 0; i < sent.length; i++) {
        const item = sent[i]; const ack = parsed.data.results[i];
        if (!item || !wireEvent.safeParse(item.event).success || ack.eventId !== item.event.eventId || seen.has(item.event.eventId)) continue;
        seen.add(item.event.eventId);
        const stored = await events.get(item.event.eventId);
        if (!stored || stored.revision !== item.revision || JSON.stringify(stored.event) !== JSON.stringify(item.event)) continue;
        if (ack.result === 'accepted' || ack.result === 'duplicate-identical' || ack.result === 'rejected-permanent') {
          await events.delete(item.event.eventId);
          if (ack.result === 'rejected-permanent') lose(state);
        }
      }
      await states.put(state, 'current'); await tx.done;
    },
    async status() {
      const tx = db.transaction(['state', 'events'], 'readwrite');
      const states = tx.objectStore('state'); const events = tx.objectStore('events');
      const state = (await states.get('current')) ?? initial();
      await prune(events, state, now());
      const pending = await events.count();
      await states.put(state, 'current'); await tx.done;
      return {pending, lost: state.lost};
    },
    close() { db.close(); },
  };
}
