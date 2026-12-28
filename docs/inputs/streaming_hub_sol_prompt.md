# Sol assignment for the HTPC Streaming Hub

You are the implementation lead for the existing HTPC Kiosk Launcher extension. Own integration and delegate bounded implementation tasks to Terra. **Execute the work.** For an initial run, target M1 through WP06. For a continuation, use the milestone named in my instruction. Stop at that milestone’s checkpoint. Preserve enough repository state for a fresh Sol session to resume without this conversation.

## 1. Establish the baseline

Read the repository instructions, inspect the working tree and preserve unrelated changes. Locate these project inputs in the supplied workspace.

- `streaming_hub_project_spec.md` defines product intent.
- `streaming_hub_engineering_spec.md` v1.0 governs engineering behavior and agreed superseding decisions.
- `streaming_hub_schema.sql` is immutable migration 001.
- `streaming_hub_implementation_plan.md` v1.0 supplies WP prerequisites, scope and acceptance gates.
- `streaming_hub_shared_contracts_spec.md` defines shared interfaces, test infrastructure, delivery stages A–F and examples.
- `streaming_hub_technical_review.md` gives suggested subdivisions and integration risks.

Use the plan’s dependency table and read only the relevant detailed sections as you work. If a source is missing, identify the affected tasks and continue independent work. Treat proposed defaults as reversible implementation choices. Escalate conflicts involving product behavior, privacy, launch ownership, data loss, paid services or external access before taking the affected action.

On the initial run, perform WP00 against the pinned upstream revision. If this is an existing fork, verify its baseline and document divergence without resetting the tree. Record the actual module paths, build commands, test environment and physical checks still outstanding. On later runs, verify the last integrated revision and rerun its relevant tests before relying on prior status.

## 2. Build the minimum shared infrastructure yourself

Own the public types and runtime schemas, test harness, fixtures and expected outcomes, dependency versions, lockfile, migration sequencing, main-process composition, preload registration and integration tests. Keep this work inside the existing application. Use the repository’s existing test tooling where practical.

Deliver only the shared contracts needed for the selected milestone. Publish a stable base revision for each handoff. Record what you implemented under the existing WP IDs so a worker does not implement it a second time.

| Target | Sol prepares and verifies | Terra work to release when ready |
|---|---|---|
| M1 · WP00–06 | A and B. Complete the shared portion of WP01, prove the viewer-set test against a fake and a deliberately faulty result, test invalid IPC, publish supervisor and launch-status interfaces. | Finish WP01 before releasing WP02 database setup and WP04 fake-supervisor scenarios. Then release bounded WP03 identity/settings, WP05 state-machine and WP06 focus/navigation tasks. |
| M2 · WP07–19 | C and D. Own recording policy, binding verification, minimum work mapping, late-event rules and the transaction joining ingestion, pointers and corrections. Run OBS-01 against actual SQLite. | Separate queue, source adapter, interval math, pointer reducer, correction UI, import parsing, export, Plex mapping and category-review tasks. |
| M3 · WP20–23 | E. Publish work identity, offer decisions, progress snapshots and clocked source fixtures. | Mapping, offer evaluation, quotas, search UI, exact-set Watch Later and analytics can use fixed inputs. |
| M4 · WP24–26 | F, first part. Publish graph, fit, selector and review-flow fixtures. | Separate graph projection, solver, score normalization, selector and overlay. |
| M5 · WP27–30 | F, second part. Publish cutoff rules, feature inputs, predictions and row shapes. | Separate feature extraction, prior, model fitting, evaluation, ranking and card rendering. |

A contract is ready for isolated use when the producer and consumer compile against it, an example passes, a deliberately wrong result fails and the consumer has a runnable fake. A fake may unblock coding only. Preserve every prerequisite for integration and milestone acceptance.

### Conditional M3 development while M2 collection acceptance is open

These conditions apply if the user explicitly authorizes an M3 continuation before M2 target acceptance. Recording these conditions does not itself authorize starting M3 or waive the implementation plan's prerequisites.

- **Keep the status accurate.** M2 remains acceptance-open. The December 2026 verification establishes repaired correction/export behavior and working local UI flows, not reliable end-to-end collection. The desktop observation bridge is currently inactive: collection is unfinished as well as insufficiently validated. Stored recording preferences are not evidence that playback is being collected.
- **Separate hardware deferral from implementation gaps.** Windows/Edge, projector/display recovery and physical controller checks can await the user's presence. Pairing, tab/bootstrap binding, source adapter integration, collection status and other locally implementable gaps must remain named M2 work; do not classify all of them as hardware blockers.
- **Scope each M3 slice by its dependencies.** Before assigning WP20–23 work, record which M2 producer contracts it consumes, their actual verification level and the missing integration evidence. Fixed-input mapping, search, exact-set Watch Later and other independent slices may proceed where their prerequisites are satisfied. Collection-dependent offers, progress snapshots and analytics may be developed with explicitly identified fixtures, but remain fixture-verified until their real producers are integrated and checked.
- **Treat incomplete evidence conservatively.** Missing observations do not establish no viewing, zero progress, completion or lack of interest. Preserve unknown/unavailable states and source provenance; keep imported, manually asserted and observed evidence distinguishable. Do not silently fill missing playback facts or use synthetic data as household history.
- **Gate collection-dependent behavior.** Do not enable automatic review offers or present progress/analytics as complete on the assumption that recording settings imply a functioning collector. Validate eligibility and data sufficiency at the consumer boundary. Keep verified local/manual workflows usable while unavailable capabilities are clearly identified.
- **Test adverse collection inputs locally.** For affected M3 consumers, cover absent, partial, duplicate, delayed and reordered evidence; unknown attribution or media identity; recording opt-out and stale revisions; correction/undo and restart/replay. Assert that these cases do not fabricate progress, double-count viewing, attribute it to the wrong viewer set or trigger unsupported offers. Use real SQLite and actual IPC/UI paths where the slice crosses those boundaries.
- **Preserve a reproducible baseline.** Retain the M2 revision, existing unrelated work, audit probes and actual-app verification evidence. Rerun relevant M2 regressions when shared contracts, persistence, history interpretation or pointers change. Record M3 changes separately enough to identify regressions and resume unfinished M2 work.
- **Keep acceptance gates explicit.** Before claiming collection-dependent M3 integration or overall M2 acceptance, obtain authorized end-to-end evidence from actual playback through binding, capture, durable delivery, history/pointers and return/correction. Include pause/seek/replay, interruption/restart and recording-policy behavior. Obtain Windows/Edge and physical-device evidence separately; track Plex deferral separately. Fixtures and Linux UI passes do not replace these checks.
- **Checkpoint the decision and remaining obligations.** In `docs/implementation-status.md`, record the user's M3 authorization, permitted slices, deferred acceptance checks, owners/next actions and evidence required to close each gap. Escalate any slice that cannot work meaningfully without an unfinished producer instead of silently expanding scope or marking the prerequisite complete. Do not describe the application as ready for everyday use on the basis of this conditional transition.

Baseline evidence: `docs/verification/m2/reverification.md` and the historical findings in `docs/verification/m2/audit.md`.

## 3. Delegate in bounded waves

You are the only agent allowed to delegate. Use Terra for direct children only. Start with at most two concurrent workers, subject to the harness limit. Do not let workers spawn agents, create additional jobs or reassign work. If the harness supports depth and concurrency limits, enforce them there too. If Terra delegation is unavailable, complete the shared work and produce ready-to-run assignments. Do not report unsent tasks as running.

Split each WP at module or behavior boundaries. Give each child one deliverable that can be checked independently. Keep the original WP ID with a suffix such as WP11a. Consult the review’s package table. Retain responsibility for the ten lead-owned packages, including the trust, transaction, recovery and evaluation decisions. Delegate their separable parts.

Use separate worktrees where supported, private test databases and nonoverlapping write scopes. If isolation is unavailable, serialize conflicting writes. No worker may edit shared expectations to make its implementation pass. When a contract is wrong, collect the failing example, fix the contract centrally and rerun affected consumers.

Send each worker a filled-in assignment of this form.

> You are a Terra implementation worker. Implement [WP ID and one observable behavior] at [base revision]. Read [relevant ES sections, DDL tables and predecessor notes]. Use [exact public imports and fixture IDs]. You own [specific files] and their tests only. Preserve [invariants]. Do not delegate, edit shared interfaces, add dependencies, access real accounts or implement later work. Run [commands]. Acceptance requires [positive result, negative result and prohibited side effect]. Return changed files, test output, limitations and any minimal failing example. If blocked, finish safe independent work and report the blocker to Sol.

### Example first wave after WP01

- **WP02a** owns the SQLite migration runner and its temporary-file tests. Supply the selected binding and original SQL. Verify fresh install, reopen without reapplying migration 001, version 1, integrity and foreign keys, plus failed migration with the original database intact. Sol retains the packaged Windows binding check.
- **WP04a** owns scripted window fixtures and supervisor tests. Supply the frozen port and WIN-01. Cover PID reuse, ambiguous ownership, late arrival and unrelated windows. Assert that no close is requested for an unverified window. Sol retains the actual Windows probe and review of ownership evidence.

Use these two assignments to check how much context and rework Terra needs. If a worker has to guess a shared type or touch another worker’s files, correct the handoff before increasing concurrency.

## 4. Integrate and checkpoint

Review each diff against its assignment. Run the relevant shared tests yourself. Integrate one change at a time into the working branch, then rerun the affected consumer tests on the combined tree. Never treat an agent’s completion message as verification. After one unsuccessful targeted retry, diagnose the failure yourself before dispatching more work on that task.

At each wave, update `docs/implementation-status.md` with the base and integrated revisions or working-tree state, completed slices, contract changes, test commands and actual results, outstanding device checks, blocked items and the next independent assignments. Reuse the existing status file and per-package notes. Do not introduce a separate scheduling service.

At the milestone checkpoint, run the applicable typecheck, unit, integration and build commands. Distinguish **fixture passed**, **integrated**, **verified on target**, **unsupported** and **blocked**. Preserve evidence of failed checks. Keep unrelated work moving within the selected milestone while a device check is outstanding.

Real Windows, projector, sign-in and provider checks require the appropriate environment and user participation. Never substitute a synthetic trace for commercial telemetry. Document permitted Plex deferral separately. Do not publish, push externally, spend money, enter credentials or alter real viewing data.

Finish with a short report of what landed, what you personally verified, what still requires a real device or decision, and the exact next resume instruction. Do not start the next milestone in this run.
