# M2 audit triage and Terra work

Baseline `123aeea` on `m2`; see [the independent audit](audit.md). Sol built the working tree and reran the ten audit probes: **8 passed, 2 failed** as reported. Whole-launch undo failed to restore the already confirmed Bob pointer after reassignment/exclusion. Manual-history export dropped its only media key. Both are user-visible correctness defects, not Windows blockers or unsupported provider behavior. Neither invalidates the bounded OBS-01 crash results. Test counts do not certify the remaining rows in the acceptance matrix.

## Priority and scope

| WP slice | Disposition / acceptance |
|---|---|
| WP14b corrections | **Integrated `e7efe80`.** Repair reassign → exclude → undo, plus both orderings, repeat/revoke, range precedence and later explicit intent regressions in real SQLite. Does not synthesize pointers for ambiguous granular ranges. |
| WP17b export | **Integrated `aefa2e3`.** Versioned validated manual identity (record key, media key, kind), including unresolved rows and revisions. No raw payload export or export-format bump. |
| WP08b durable delivery | **Integrated `6b4038a`**, from `ccc2a31`. Fake-IDB queue → real loopback bridge → disk SQLite; lose ACK after commit, reopen queue/DB, retry identical fact and remove only on duplicate receipt. Exact byte cap and concurrent writers covered. Atomic-abort/performance and installed browser worker lifecycle remain open. |
| WP15b recent-launch handlers | **Integrated `8324a9d`**, with the unrelated-launch fixture strengthened in this follow-up. Real IPC dispatch and SQLite cover busy/stale/newer unobserved launches, three-segment reassignment, exclusion and undo, preservation of a separately attributed launch and its confirmed movie pointer, selection persistence and rollback. No native dialog automation. |
| WP10b lifecycle regressions | **Blocked: Terra usage limit; no deliverable.** Retry from the prepared `/tmp/opencode/m2-audit-wp10` worktree (`4579e1d`). Scope: source-stamped replay, reordered lifecycle boundaries and as-of mapping. |
| WP12b pointer freshness | **Blocked: Terra usage limit; no deliverable.** Retry from the prepared `/tmp/opencode/m2-audit-wp12` worktree (`4579e1d`). Scope: real SQLite seek-close, seek and confirmation after reopen, and freshness against older independent streams and manual intent. |
| WP07b/WP09b protocol assertions | **Integrated `ccc2a31` (Sol).** Node-socket bounds and claim cases in normal integration. Installed Edge and tab ownership separate. |
| WP16b/WP17c/WP19b Settings paths | Sol added the 5,000/5,001 unique-row parser boundary in `143bf23`. Handler coverage remains unassigned: bounded import preview/commit and unknown default, recording settings, native export cancellation, and explicit category entry with injected dialog ports. |
| WP17d recovery | **Partially integrated `4579e1d` (Sol).** Retention, backup failure, sidecars, corrupt retention candidate, cache clearing and separate recording preferences in the normal suite. Scheduler retry and candidate/post-swap restore fault injection remain unassigned. |
| WP11/13/14/19 broader implementation | Unassigned feature slices: wall/personal rollups, granular causal corrections, and measured review eligibility, post-return milestones and progress snapshots. Normal-suite results do not verify these slices. |
| WP07/08/09 deployment and WP18 | Trusted deployment design, installed MV3 and app-mode tab proof, commercial normal playback, and any real Plex access need separate target gates. Plex deferral remains separate. No real profiles, device access, credentials, or M3 in the audit repair waves. |

Only direct Terra workers; at most two active, separate detached worktrees, private test databases, integration and acceptance owned by Sol. A listed later slice is not assigned until its launch is logged.

Sol reviewed both initial worker diffs, integrated one at a time, reran the affected normal suites and then reran the unchanged independent probes: **10/10 passed** after the two fixes. This is an audit-defect regression result, not M2 sign-off.

Final local rerun on `m2` with the pre-existing browser changes present: typecheck and production build passed; **42 unit tests, 35 integration tests, and 10 unchanged independent audit probes passed**. The Electron SQLite and disposable Linux GUI smoke checks passed on the earlier checkpoint, not this final rerun.

**M2 acceptance remains open** pending authorized Windows hardware and package checks, installed Edge/MV3 and app-mode tab verification, and normal commercial playback verification. Plex remains separately deferred. M3 was not started.
