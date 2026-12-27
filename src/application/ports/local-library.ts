import type {WireEvent} from '../../domain/observation';

export type LocalItem = {
  authority: string; itemKey: string; title: string; kind: 'movie' | 'episode';
  runtimeMs: number | null; access: 'local_accessible';
};
export type LocalLibrarySnapshot =
  | {status: 'accessible'; items: readonly LocalItem[]}
  | {status: 'unavailable'; items: readonly []};
export type LocalPlayerContext = {
  eventId: string; streamKey: string; sequence: number; occurredAtMs: number;
  clockEpoch: string | null; monotonicMs: number | null;
};
export type LocalPlayerObservation = WireEvent & {launchBindingId: null};
export interface LocalLibrary {
  list(): Promise<LocalLibrarySnapshot>;
}
