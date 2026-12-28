# Independent M2 checkpoint audit

**27 December 2026 — acceptance remains OPEN.**

The reported build/test counts are reproducible. The checkpoint correctly says that live collection and target acceptance are incomplete. **The stronger conclusion “the required work is done and well tested” is not supported:** two additional behavioral probes fail, and several mandatory local acceptance cases lack tests.

## Scope and results

Reviewed the active M2 section of `docs/implementation-status.md` (original lines 1–52), `docs/M2-operations.md`, WP07–19 acceptance requirements, corresponding implementation, and **all 18 unit/integration test files** (12 unit, 6 integration), including their assertion bodies and relevant fixtures. Report line references below refer to the checkpoint before the audit notice was inserted. The archived M1 section is historical context, not a current M2 completion claim.

Audited both:

- Preserved working tree at `123aeea` on `m2`, including the seven pre-existing browser-work files.
- Independently extracted **`f33e6198d3e021ed9d879e8ba2a241fb9ac73af6`**, installed from its lockfile in `/tmp/opencode/m2-audit-clean.LkZX61`.

| Check | Working tree | Clean `f33e619` |
|---|---|---|
| Dependency installation | Existing installation used | `npm ci` passed |
| Typecheck | Pass | Pass |
| Existing unit tests | **39/39** | **39/39** |
| Existing integration tests | **21/21** | **19/19** |
| Build / production import / migration digest checks | Pass | Pass |
| Electron SQLite migrate/reopen | Pass, schema 2 | Pass, schema 2 |
| MV3 lab build | Pass | Pass |
| Linux GUI smoke | Pass, source app | Pass, packaged app |
| Linux packaging | Not repeated in working tree | Pass |
| ASAR inspection | — | Migration 002 present; docs, tests, profiles and extension-lab output excluded |
| Additional audit probes | **8 pass, 2 fail** | **8 pass, 2 fail** |

Runtime: Node **24.24.0**, Electron **43.10.1**, SQLite **3.54.1**. Production npm audit returned zero vulnerabilities; full audit returned **10** (4 moderate, 5 high, 1 critical), including the documented transitive `cross-spawn` issue.

Evidence: [working-tree checks](audit-worktree.log), [source smoke](audit-smoke.log), [clean package checks](audit-clean-package.log), [working-tree probes](audit-probes.log), [clean-checkpoint probes](audit-probes-clean.log).

## Findings

### 1. Whole-launch undo can leave the reassigned viewer without a resume pointer

**Priority: high — reproduced on both trees.**

`src/infrastructure/sqlite/corrections.ts:75–87,90–103`

Reproduction:

1. Commit the standard four-event, 15-second Alice playback fixture.
2. Reassign the whole launch to Bob: Bob correctly gets the 15,000 ms pointer.
3. Exclude that same launch: Bob's pointer correctly disappears.
4. Undo the exclusion: attribution/inclusion are restored, but **Bob's pointer remains absent**.

The reverse scan skips prior same-launch correction transitions; the subsequent reattribution pass only seeds when `prior.id === null`, which is false after the pointer-deleting correction. Raw events remain intact.

This is a simple supported Home action sequence, not a granular range or ambiguous-boundary case. It qualifies the checkpoint's WP14/WP15 “undo” claims and the operations guide's correction instructions. Existing FIX-01 tests do **exclude → reassign → undo exclusion**, not **reassign → exclude → undo exclusion**; the DOM test mocks the entire backend.

Required regression: both orderings, repeated reassignment/undo, exclusion/include/undo, and preservation of later manual or independent pointer intent, through real handlers and SQLite.

### 2. Export loses the identity of manually imported, unmapped media

**Priority: medium — reproduced on both trees.**

`src/infrastructure/sqlite/data-operations.ts:100–103,115–128`; `src/main/history.ts:92–93`

The supported Settings import deliberately omits `verifiedMediaScope`. Its imported rows therefore have `source_media_id = NULL`; the supplied media key and kind survive in `import_record_revision.source_payload_json`.

The export allowlist omits that payload and does not project its safe `mediaKey`/`kind` fields. It also omits the import's original record key. The resulting export contains the import row and viewing timestamp, but **no identity for what was watched**. The audit imports `audit-unmapped-manual-movie`, exports it, and confirms that the key is absent from the entire JSON.

This falls short of WP17's portable history/source-provenance acceptance requirement. It is not a request to make export re-importable or expose arbitrary raw JSON. A validated projection of the already allowlisted manual fields would preserve the missing evidence.

Existing OPS-01 exports only synthetic *observed playback*, not a manual import, so it cannot detect this.

### 3. Important local acceptance coverage is still missing

**Priority: medium — test-completeness finding.**

Passing fixture names do not cover every clause of their corresponding acceptance fixture. In particular:

- **WP08:** no outbox → real bridge → SQLite → lost ACK → reconnect/restart test. Queue reopening uses `fake-indexeddb`, not a killed browser worker. No worker/popup tests, byte-limit boundary assertion, concurrent outbox writers, transaction-abort injection or maximum-size performance evidence.
- **WP10/12:** process-kill atomicity is genuinely tested, but seek-close with an existing SQLite pointer is tested only at reducer level. Source-stamped replay, reordered lifecycle/end boundaries, second streams with older timestamps, and manual/independent-pointer freshness deserve explicit integration cases.
- **WP14:** no launch/session/stream-range/event precedence matrix, unknown reassignment matrix, include/revoke matrix, or range-boundary integration tests. The new whole-launch failure demonstrates why these cannot be inferred from one FIX-01 test.
- **WP15:** no real `historyHandlers` tests for immediate-preceding-launch selection, newer unobserved launch, busy/stale request rejection, three episodes in one launch, or an unaffected unrelated launch. The audit adds transactional selection rollback evidence, but not the full handler path.
- **WP16/17/19 UI:** no DOM/handler coverage for import preview/cancel/commit/default-unknown assignment, recording settings, export dialogs, or category entry. GUI smoke checks empty/read-only results and one invalid export request; it does not exercise these writes.
- **WP17:** the original suite does not test seven-day retention, backup failure, or sidecar rejection. New audit probes pass those specific cases. Scheduler timing/failure retry, corruption among retention candidates, candidate-stage/post-swap restore failure, cache clearing with seeded cache data, and preservation of differing per-service choices remain untested.
- **WP19:** optional offer persistence is tested, but no post-return eligibility/milestone evaluator or contextual progress snapshot exists. This is correctly disclosed as unfinished in the checkpoint.

These are local work items, not all blocked on Windows or provider access.

### 4. Small operations wording correction

`docs/M2-operations.md:27` says backup is attempted “at most once per UTC day.” `src/main/backup-schedule.ts:20–26` records `lastDay` only after success and retries failures on subsequent hourly ticks. The accurate description is **one successful daily snapshot, with hourly retries after failure**. Startup is scheduled after two seconds, and smoke mode disables the scheduler.

## Checkpoint claim ledger

“Verified” below means the stated local behavior was checked; it does not mean the entire WP passed acceptance.

| Report reference / claim | Verdict and evidence |
|---|---|
| Lines 3–5: engineering checkpoint, M2 open, desktop live collection disabled | **Verified current implementation.** `composition.ts` does not construct a bridge, observer or binding bootstrap; `recording.get` reports `bridgeActive:false`; extension contains synthetic lab samples only. |
| Line 5: no real accounts/history/devices/app-data used, no pushes | **Historical assertion not independently provable from this checkout.** This audit used synthetic disposable stores and did not access provider accounts or production data. Repository absence is not proof of all past activity. |
| Line 5: M3 not started | No M3 application feature path found in the reviewed tree/history. Pre-existing later-feature schema tables do not establish M3 implementation. Cannot certify activity outside this repository. |
| Lines 9–10: branch, revisions, ancestry, preserved seven files, clean archive excludes edits | **Verified.** `m2`, HEAD `123aeea`, implementation `f33e619`; both `6f47126` and `d735339` are ancestors. Dirty-file list matches. Clean revision has 19 integration tests versus working-tree 21. Original browser changes were not modified by this audit. |
| Line 11: seven inputs, immutable migration 001, migration 002 and pre-upgrade snapshot | **Verified.** Seven files present; `cmp` against supplied DDL and SHA-256 match (`d0e09d…3b3e7c`). Migration tests check fresh/reopen/version and exactly one preserved v1 backup with data. Migration 002 is packaged. |
| Line 12: Node engine, pinned Electron, no new provider permissions/remote listener | **Verified.** Engine is `>=24.18.1 <25`; runtime/pin match. Manifest has storage/alarms and loopback access, no provider content scripts. Bridge refuses other hosts. |
| WP07: strict schema, local authenticated WebSocket, per-record ACK, revocation, port failure | **Verified for synthetic Node clients.** Existing OBS-02 covers origin/auth/hello/malformed siblings/revocation/port conflict. Audit additionally verifies over-count rejection and oversized-frame disconnect before insertion. Rate limits/connection exhaustion remain code-reviewed, not stress-tested. |
| WP08: IndexedDB transactions, sequence persistence, retry identity, bounded loss, lab bundle/alarm | **Verified at fake-IDB/source/build level.** Three outbox tests assert reopen, mismatched/retry ACK retention, identical ACK deletion, stream limits, event limits, revision/age purge and gaps. Worker bundle and alarm are present. Installed worker lifecycle and full transport recovery remain unverified. |
| WP09: one-use bounded claims, durable source/profile/stream/launch binding, no raw nonce/secret in binding rows | **Verified locally.** `seedBinding` exercises claim success/reuse, then observation tests use new app instances. Audit adds expiry/wrong-source/existing-stream/terminal-launch/offer-count checks. Persisted schema has no nonce/secret fields. Real tab proof/bootstrap is absent as disclosed. |
| WP10 and lines 43–44: OBS-01 crash points, raw immutability, conflicts, unknown attribution, late boundary, as-of mapping | **Verified within fixture scope.** Real SIGKILL subprocesses occur before commit and after acceptance before response. Assertions compare raw facts, sessions, transitions, coverage and pointer against clean control. Late-boundary/restart test preserves raw row and compares ordered result. Audit separately exercises mapping cutoff. Broader lifecycle is not covered. |
| WP11: half-open intervals, active/played/unique, plausible progression, timelines, multiplicity, series helper | **Verified pure fixtures.** `played-time`, `confirmation`, `continuation` tests inspect values and boundaries. Wall duration, personal rollups and full production series queries remain unfinished as stated. |
| WP12: reducer, causal pointer/event atomicity, rollback/idempotency, manual adjustment | **Verified for existing scenarios.** Four reducer tests plus actual crash/rollback/idempotency and manual-intent tests. Not a complete integrated seek/freshness matrix. |
| WP13: exact-set propagation, solo-ahead protection, suggestion helpers distinct from writes | **Verified fixture/helper scope.** PTR-02 checks Alice E11 versus Bob E6, E7 at 5s/15s and independent solo update. Hint tests cover ended/stale intent/near-tail/incompatible cut/unavailable successor; credits/skip/next variants are not all asserted. No enabled resume command or verified link capability. |
| WP14: append-only corrections, dimensions, revoke, late effects, compensation | **Partly verified; reproduced undo defect above.** Ledger immutability and specific rollback/late/manual-intent cases pass. Conservative/incomplete ranges are disclosed, but do not account for the simple whole-launch failure. |
| WP15: recent terminal launch UI, reassignment/selection atomicity, exclusion/cancel/undo | **UI wiring and mocked DOM fixture verified; backend action coverage incomplete.** `recent()` selects newest launch before checking terminal/observed status. Atomic selection rollback now passes the independent probe. Undo pointer failure remains. |
| WP16: strict CSV/JSON, preview/commit, unknown default, revisions/reconciliation/seed/assertions | **Parser/repository fixtures and UI wiring verified.** Actual handler passes no verified scope. Existing IMP-01 supplies verified scope, so its matching/seeding success must not be described as GUI matching/seeding. Manual imports retain original rows in SQLite; export loses identity as above. |
| WP17: opt-in/revision rejection, online backup/retention, verified restore, native allowlisted export | **Substantial local evidence; export incomplete.** Audit verifies all four global/service opt-in combinations, retention/failure/sidecar behavior. Original OPS-01 checks corrupt restore, original preservation, pointer/event counts, removed bindings/credentials and rotated permission. Scheduler and several failure branches lack regression tests. |
| WP18: Plex deferred, normalized fake mapper and negative access fixture | **Verified as fixture-only.** Two unit tests check explicit local access and public/disconnected/no-access negatives; mapper emits strict unknown fields. No real server client/collector is enabled. |
| WP19: individual category writer/manual UI, offer/dismissal persistence, no numeric/pairwise ratings | **Verified repository fixtures and source wiring.** Two REV-01 tests check independent raters, eligibility, duplicates, dismissal, bad targets and transactional rollback. Automatic evaluator/context snapshot remains absent. |
| Lines 34–40: six original/integrated worker commits and named ownership | Referenced original/integrated commits exist with matching subjects. **Cannot independently verify six assignments, maximum concurrency, every diff review, personal ownership or all interim test runs from Git alone.** Current renderer/preload/IPC expose no generic file, SQL, shell or transport endpoint. |
| Line 42: historical M1 baseline and initial dirty-tree checks | Archived `docs/verification/sol/` supports the 18-unit/8-integration baseline, Electron versions and historical GUI failure. Those historical revisions/runs were not replayed here; the exact original dirty-tree run is not certified by today's run. |
| Lines 45–46: final worktree/clean counts, build, DB, lab, Linux smoke/package, ASAR | **Independently reproduced**, as listed above. No GPU warning occurred in this audit's successful smoke. A prior transient-warning assertion cannot be inferred from today's run. |
| Line 47: retained logs and npm audit counts | **Verified.** Original logs remain, and current audit results reproduce the stated counts and production-only zero. |
| Line 48: failed checks retained, no Windows/commercial sign-off | **Verified that the file and historical failure evidence exist.** Present target limitations remain open. |
| Line 52: next-session instructions | Action plan, not evidence that those future tasks passed. Real-device/provider work was not authorized or performed by this audit. |

## Operations guide cross-check

- **Lab boundary (lines 3–15):** separate bundle, restricted manifest, fixed loopback port, ephemeral in-memory verifier, no provider scripts/bootstrap/commands are present. Lab runner requires a TTY, uses a temporary synthetic DB, and cleans up on SIGINT/SIGTERM. Installed Edge origin behavior, suspension, navigation, app-mode tab ownership and commercial capability checks are still instructions, not verified results.
- **Privacy (line 15):** default-off conjunction and revision rotation are implemented; identical authorized retries precede policy rejection, while revocation precedes duplicate handling. Both patterns are asserted. Outbox revision changes purge/count loss and retain sequence gaps. Live synchronization is not enabled in the desktop app.
- **Manual history (lines 19–23):** parser formats, 2 MiB/5,000-row limits, opaque keys, duplicate rejection and revised-row storage are present. Unknown/unverified GUI scope is deliberate. The correction panel and selection semantics are wired, but the undo sequence in finding 1 needs repair.
- **Backup/restore (lines 27–36):** daily verified snapshots, retention, separate v1 upgrade snapshot, explicit offline restore flag, sidecar refusal, original preservation, current-policy rotation, source revocation and cache clearing are present. The two administrative CLI forms match their implementation; underlying functions were exercised rather than the CLI wrapper. Daily retry wording needs the correction above. Packaged Windows execution remains unverified.
- **Export (line 38):** native save dialog, exclusive create, milliseconds and versioned JSON are present; sentinels confirm credential/profile paths are omitted. Finding 2 limits the claim of exported history/provenance. The top-level `version:1` is an **export-format** version; no separate database schema version is emitted, so “schema version” should be clarified rather than assumed to mean SQLite's schema 2.

## All existing test files: assertion-level review

| File under `tests/` | What the assertions establish / important limit |
|---|---|
| `unit/config.test.ts` | Deterministic config, no overwrite on invalid extra fields, corrupt JSON and unsafe legacy authority rejection. |
| `unit/core.test.ts` | Shared viewer fixture plus deliberately faulty implementation; IPC rejects invalid/untrusted/unknown requests and invalid handler output. |
| `unit/supervisor.test.ts` | Independent ownership evidence and scripted placement/close, unrelated/ambiguous windows, timeout, cancellation, identity reuse/display loss. No OS implementation evidence. |
| `unit/launch-coordinator.test.ts` | Admission, duplicate/stale returns, late callback cancellation, timeouts, restore, crash and journal-failure lockout. Uses short wall timers, not hardware. |
| `unit/dashboard.test.ts` | Startup confirmation, dirty selection, keyboard/modal focus and mocked correction calls. No Settings import/export/recording/review assertions; fake reassign itself changes selection. |
| `unit/observation-contract.test.ts` | All event variants accept known fields and reject extra payloads; rejects untrusted viewers/version; MAX_BATCH boundary. Transport-size behavior added by audit. |
| `unit/outbox.test.ts` | Fake-IDB reopen, stable pending facts, ACK scoping, retry/delete, event/stream/age limits, revision loss/gaps, malformed input and permanent rejection. No real browser/process/transport round trip. |
| `unit/played-time.test.ts` | Ordered/duplicate evidence, half-open coverage, 90% multiplicity, started threshold, timelines, rate/background/pause/gap/epoch, seek pre-anchor, ambiguity and clipping. No personal/group query aggregation. |
| `unit/confirmation.test.ts` | 14,999/15,000/15,001 ms thresholds, seek-close, second seek, 2x, pause/buffer/background/gaps, epoch reset and invalid supplied intervals. Most seek cases are pure only. |
| `unit/continuation.test.ts` | Earliest member, incompatible cuts, unavailable next, stale hint, near tail; release-time/bonus/catalog-confidence/declaration. Not every hint or series status boundary. |
| `unit/history-parser.test.ts` | JSON/CSV preview, nulls, malformed/extra/unsafe input, duplicate IDs and size rejection. 5,001-row inputs repeat a key: improve with unique rows and a valid 5,000-row boundary to isolate the row-limit contract. |
| `unit/plex-mapping.test.ts` | Explicit accessible local inventory only; strict player normalization, unknowns and invalid inputs. Synthetic response shape, not Plex protocol integration. |
| `integration/migration.test.ts` | Real file migration/reopen, v1 pre-upgrade snapshot, failed SQL rollback, incompatible version, FKs and immutable event/correction guards. Does not inject failure during migration 002 after snapshot. |
| `integration/viewers.test.ts` | Canonical exact sets, invalid identities, explicit confirmation/reopen, archival and historical membership. Shared “concurrency” uses one connection; no independent-process contention. |
| `integration/playback.test.ts` | Actual journal recovery/failed terminal path without telemetry, service/profile persistence, display fallback; two dirty-tree browser/default/symlink tests. No physical Windows ownership. |
| `integration/observations.test.ts` | Five substantial tests: SIGKILL durability/control equivalence; unknown/privacy/revocation; late boundary; actual socket; pair/solo pointer propagation. Assertions substantiate their bounded scenarios, not all OBS/PTR requirements. |
| `integration/history.test.ts` | Three broad tests: one correction ordering, import reconciliation/revisions/seed/rollback/assertions, backup/restore/export sentinels. Failing audit probes expose missing alternate ordering and manual-import export. |
| `integration/category-reviews.test.ts` | Individual categories, offer eligibility/dedup/independent raters, dismissal, target validation and rollback. No real post-return evaluator or Settings UI. |

## Required follow-up

1. Repair the two reproduced failures and move their regressions into the normal integration suite.
2. Promote the passing boundary probes into their owning suites; fill the local acceptance gaps listed above, prioritizing real history handlers, correction order/precedence and outbox-to-bridge recovery.
3. Complete the already disclosed local implementation gaps: deployment pairing/bootstrap, source adapter, wall/personal rollups, granular correction semantics/admin support, and review evaluator/context. Keep scope-specific deferrals explicit.
4. Obtain actual authorized Windows/Edge, projector/controller, commercial observation and applicable Plex evidence. M2 cannot be accepted from this Linux fixture audit.

The audit changes only documentation, runnable audit probes and captured logs. Production code and the original unit/integration suites are unchanged.

### Reproduce the audit probes

With the supported Node on `PATH`, from repository root:

```sh
npm run build
node --test docs/verification/m2/audit-probes.cjs
```

Expected at this checkpoint: **10 tests, 8 pass, 2 fail; exit status 1**. These are intentionally failing acceptance assertions, not skipped tests, and are separate from `npm run test:contract`. Set `M2_AUDIT_ROOT` to a built independent extraction to test that revision with the same probes.

Audit setup notes: host `node` was initially absent from `PATH`; the existing documented Node 24.24.0 installation was used. Initial ASAR inspection used an unsupported absolute package-directory import; rerunning against its exported `lib/asar.js` succeeded. Neither was an application failure. Clean installation warned about an unapproved esbuild install script, but build and bundle checks passed. Original historical evidence files were preserved.
