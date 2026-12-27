# M2 audit triage and Terra work

Baseline `123aeea` on `m2`; see [the independent audit](audit.md). Sol built the working tree and reran the ten audit probes: **8 passed, 2 failed** as reported. Whole-launch undo failed to restore the already confirmed Bob pointer after reassignment/exclusion. Manual-history export dropped its only media key. Both are user-visible correctness defects, not Windows blockers or unsupported provider behavior. Neither invalidates the bounded OBS-01 crash results. Test counts do not certify the remaining rows in the acceptance matrix.

## Priority and scope

| WP slice | Disposition / acceptance |
|---|---|
| WP14b corrections | **Integrated `e7efe80`.** Repair reassign → exclude → undo, plus both orderings, repeat/revoke, range precedence and later explicit intent regressions in real SQLite. Does not synthesize pointers for ambiguous granular ranges. |
| WP17b export | **Integrated `aefa2e3`.** Versioned validated manual identity (record key, media key, kind), including unresolved rows and revisions. No raw payload export or export-format bump. |
| WP08b durable delivery | **Assigned** from `ccc2a31`. Exercise fake-IDB-backed outbox through the **real** loopback bridge and disk SQLite; after commit drop the ACK, reopen queue/DB and retry unchanged, verify one fact and stable IDs. Add byte boundary and concurrent writer/abort cases. This does not stand in for a browser worker kill. |
| WP15b recent-launch handlers | **Assigned** from `aefa2e3` after WP14b. Actual handler dispatch against private SQLite: busy/stale/newer unobserved launch, entirely reassign at least three segments, preserve unrelated launch and correct selection semantics. Promote the passing transactional rollback probe. No real dialog automation. |
| WP10b/WP12b lifecycle and pointer regressions | Real DB seek-close from an existing pointer, media replay stamps, reordered lifecycle boundaries and older independent stream/manual freshness; distinguish expected conservative evidence from a defect. Keep pointer writes in ingestion transaction. |
| WP07b/WP09b protocol assertions | Sol owns promotion of Node-socket bounds and claim cases to normal integration. Keep installed Edge and tab ownership separate. |
| WP16b/WP17c/WP19b Settings paths | Test real bounded import preview/commit and unknown default, recording settings, native export cancellation, and explicit category entry using injected dialog ports only. Parser 5,000/5,001 unique-row boundary belongs to WP16b. Runtime full post-return milestones/progress snapshot remain WP19 work. |
| WP17d recovery | Promote retention, backup failure, sidecar and policy probes; add injectable stage/failure scheduler and restore coverage without weakening offline preconditions. Documentation now distinguishes one successful UTC-day snapshot from repeated attempts and names the export-format version. |
| WP11/13/14/19 broader implementation | Keep wall/personal rollups, granular causal corrections, and measured eligibility/milestone evaluation as explicit feature slices, not claims derived from the normal suite. |
| WP07/08/09 deployment and WP18 | Trusted deployment design, installed MV3 and app-mode tab proof, commercial normal playback, and any real Plex access need separate target gates. Plex deferral remains separate. No real profiles, device access, credentials, or M3 in the audit repair waves. |

Only direct Terra workers; at most two active, separate detached worktrees, private test databases, integration and acceptance owned by Sol. A listed later slice is not assigned until its launch is logged.

Sol reviewed both initial worker diffs, integrated one at a time, reran the affected normal suites and then reran the unchanged independent probes: **10/10 passed** after the two fixes. This is an audit-defect regression result, not M2 sign-off.
