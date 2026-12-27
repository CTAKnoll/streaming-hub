import type {WindowCandidate} from '../../application/ports/playback';

/** Evidence supplied by a trusted per-launch ownership mechanism, independent of PID,
 * title, process name, profile, or browser telemetry. This module provides no OS probe. */
export interface WindowIdentityEvidence {
  launchId: string;
  candidate: WindowCandidate;
  independentLaunchProof: string | null;
}
export function sameWindow(a: WindowCandidate, b: WindowCandidate): boolean {
  return a.handle === b.handle && a.pid === b.pid && a.processStart === b.processStart;
}
export function provesNewWindow(evidence: WindowIdentityEvidence, launchId: string, before: readonly WindowCandidate[]): boolean {
  return evidence.launchId === launchId && !!evidence.independentLaunchProof?.trim() &&
    !!evidence.candidate.handle && Number.isInteger(evidence.candidate.pid) && evidence.candidate.pid > 0 &&
    !!evidence.candidate.processStart && !before.some(w => sameWindow(w, evidence.candidate));
}
export function stillOwned(original: WindowIdentityEvidence, current: WindowIdentityEvidence | undefined): boolean {
  return !!current && !!original.independentLaunchProof?.trim() &&
    current.independentLaunchProof === original.independentLaunchProof &&
    current.launchId === original.launchId && sameWindow(original.candidate, current.candidate);
}
