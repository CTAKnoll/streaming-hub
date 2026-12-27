# M2 audit triage and Terra work

Baseline `123aeea` on `m2`; see [the independent audit](audit.md). Sol built the working tree and reran the ten audit probes: **8 passed, 2 failed** as reported. Whole-launch undo failed to restore the already confirmed Bob pointer after reassignment/exclusion. Manual-history export dropped its only media key. Both are user-visible correctness defects, not Windows blockers or unsupported provider behavior. Neither invalidates the bounded OBS-01 crash results. Test counts do not certify the remaining rows in the acceptance matrix.

## Priority and scope

| WP slice | Disposition / acceptance |
|---|---|
| WP14b corrections | First wave. Repair reassign → exclude → undo, with ordering, repeat/revoke and later independent/manual intent regressions in real SQLite. Do not change raw evidence or treat ambiguous ranges as exact. |
| WP17b export | First wave. Keep the validated manual record/media identity and kind, including unresolved rows and revisions. Do not export arbitrary raw payloads, secrets or paths. |
| WP08b durable delivery | Next wave. Exercise fake-IDB-backed outbox through the **real** loopback bridge and disk SQLite; after commit drop the ACK, reopen queue/DB and retry unchanged, verify one fact and stable IDs. Include an independently testable byte boundary and concurrent-writer / abort cases where practical. This does not stand in for a browser worker kill. |
| WP15b recent-launch handlers | Next wave after WP14b. Actual handler dispatch against private SQLite: busy/stale/newer unobserved launch, entirely reassign at least three segments, preserve unrelated launch and correct selection semantics. Promote the passing transactional rollback probe. No real dialog automation. |
| WP10b/WP12b lifecycle and pointer regressions | Real DB seek-close from an existing pointer, media replay stamps, reordered lifecycle boundaries and older independent stream/manual freshness; distinguish expected conservative evidence from a defect. Keep pointer writes in ingestion transaction. |
| WP07b/WP09b protocol assertions | Sol owns promotion of Node-socket bounds and claim cases to normal integration. Keep installed Edge and tab ownership separate. |
| WP16b/WP17c/WP19b Settings paths | Test real bounded import preview/commit and unknown default, recording settings, native export cancellation, and explicit category entry using injected dialog ports only. Parser 5,000/5,001 unique-row boundary belongs to WP16b. Runtime full post-return milestones/progress snapshot remain WP19 work. |
| WP17d recovery | Promote retention, backup failure, sidecar and policy probes; add injectable stage/failure scheduler and restore coverage without weakening offline preconditions. Documentation now distinguishes one successful UTC-day snapshot from repeated attempts and names the export-format version. |
| WP11/13/14/19 broader implementation | Keep wall/personal rollups, granular causal corrections, and measured eligibility/milestone evaluation as explicit feature slices, not claims derived from the normal suite. |
| WP07/08/09 deployment and WP18 | Trusted deployment design, installed MV3 and app-mode tab proof, commercial normal playback, and any real Plex access need separate target gates. Plex deferral remains separate. No real profiles, device access, credentials, or M3 in the audit repair waves. |

Only direct Terra workers; at most two active, separate detached worktrees, private test databases, integration and acceptance owned by Sol. A listed later slice is not assigned until its launch is logged.
