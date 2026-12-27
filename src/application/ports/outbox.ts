import type {EventAck, RecordingPermission, WireEvent} from '../../domain/observation';

type WithoutDeliveryFields<E> = E extends WireEvent ? Omit<E, 'sequence' | 'eventId' | 'protocolVersion'> : never;
export type Capture = WithoutDeliveryFields<WireEvent>;
export type PendingEvent = {revision: string; event: WireEvent};
export type QueueLimits = {events: number; bytes: number; ageMs: number};
export interface Outbox {
  setPermission(permission: RecordingPermission): Promise<void>;
  capture(observation: Capture): Promise<PendingEvent | null>;
  pending(limit: number): Promise<PendingEvent[]>;
  settle(sent: readonly PendingEvent[], response: unknown): Promise<void>;
  status(): Promise<{pending: number; lost: number}>;
  close(): void;
}
export type QueueAck = {results: EventAck[]};
export const queueDefaults: QueueLimits = {events: 50_000, bytes: 64 * 1024 * 1024, ageMs: 14 * 86_400_000};
