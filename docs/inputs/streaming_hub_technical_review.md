# Streaming Hub implementation review

27 December 2026 · HTPC Kiosk Launcher extension · Design and delegation review

**Start WP00. Keep the architecture. Rework the handoffs before assigning the remaining packages in batches.** Of WP01–30, I would give Terra 4 whole packages once their prerequisites are satisfied, divide 16 into narrower assignments, and put 10 under an integration lead. WP00 is a separate setup task.

I treated Terra as a junior coding agent working from a checked-out repository, a fixed interface, relevant specification excerpts and runnable acceptance tests. These are planning judgments. I did not benchmark a particular Terra runtime or inspect a completed application. “Lead” can mean an experienced engineer or a stronger orchestrating agent with human help for physical tests and account access.

## Technical scope

**The architecture is proportionate.** One Electron process owning SQLite, a narrowly scoped extension, external browser playback and deterministic domain functions fit the single-household goal. The most valuable complexity is separating what was played, who watched, and where people intend to resume. Removing those distinctions would break the shared-viewing example. Keep independent window ownership and tab attribution checks, durable retries, reversible corrections and backup verification.

**M2 carries the most delivery risk.** The same gate covers a working commercial observer, import reconciliation, administrative corrections, privacy, recovery, optional Plex and categorical review. Introduce an internal checkpoint as soon as one provider can capture, restart, replay without duplication, honor recording preferences, attribute safely and recover a verified backup. Preserve the full M2 acceptance criteria. Finish imports, review prompts and richer correction tools after demonstrating that checkpoint.

**Avoid building abstractions ahead of their first use.** The 45-table schema is broad, but the supplied migration is executable. Keep migration 001 intact and avoid generating 45 repositories during WP02. Use one transaction helper and implement queries with the features that need them. Add no queue service, generic event framework, synchronized read model or extra worker until measurements justify one. Keep derived data disposable.

**Treat recommendation quality as an experiment.** Deliver the general prior and category-only comparator first. Test all three rows with those outputs while the richer model is developed. Keep the planned pairwise model and evaluation, but avoid tuning weak behavior weights to tiny samples. Reuse tested numerical functions between WP25 and WP28. ES §§10.2–10.3 list an intercept feature and a separate bias term. Pick one representation, for example an explicit bias with no constant feature, and test the objective and gradient.

## Decisions to make before parallel implementation

These are small contract decisions with consequences across packages. They do not block the upstream inventory.

1. **Who resolves a work in M2?** WP10 can preserve a source item without canonical resolution. WP12 needs a movie or series ID, and WP19 needs a work for a rating. WP20 first owns broad resolution. Give WP10 a narrow local resolver for verified identities and a fixture mapping for one movie and one series. Retain unresolved events and defer work-level writes when a mapping is unsafe. Keep remote enrichment in WP20. Test a real mapped title and a source-only title, then resolve the latter without duplicating history. See ES §§3.5, 6.5, 9.1 and DDL tables `resume_pointer`, `review_session`.
2. **What happens when the media change arrives late?** Deliver sequence 10 for E6, then 12 with ambiguous media, then 11 announcing E7. An eager assignment of 12 to E6 cannot be updated in place. My first choice is to include a stable segment identifier on each observation when the source can establish one, so 12 identifies its session independently of 11. Otherwise keep the original link and derive effective membership from ordered evidence, with uncertain gaps unattributed. Decide which component owns the effective link, how permanent gaps remain unknown and how replay works. Test both arrival orders, a missing 11 and restart before 11. Require equal effective results when the same evidence is eventually available. See WP08/10/11/14 and ES §§6.2–6.3, 12.3.
3. **How is a delayed launch claim validated after restart?** A consumed nonce cannot prove a fresh claim. Specify where the hub retains the verified source, profile, binding and launch relationship, including an event first delivered after restart. A verified association can be stored alongside existing launch records if unambiguous. An unverifiable association stays unknown. Test an unrelated same-profile tab and a late event after a whole-launch correction. See ES §§11.4–11.6.
4. **When does capture become allowed?** WP08 persists a preference, while WP17 defines the end-to-end control after WP09–10 test real data. Define the setting, offline behavior and queued-event disposition in WP07/08/10, before live trials. Test disabling a service with a disconnected worker and restoring a snapshot from before opt-out. Keep backup and export tooling separate. See ES §12.4.
5. **Which evidence was known at training time?** Specify a single cutoff contract for WP24/27/28. A December import describing a June viewing must be absent from a July training snapshot. Apply the same rule to corrections, category changes, comparisons and later metadata. Store enough input versions to reproduce the split or mark the unavailable portion unevaluable. See ES §§9.3, 10.2, 10.7.

## Actual dependency graph

The plan contains 31 entries including WP00. There are 38 direct prerequisite references inside milestones, counting redundant edges. No cycle exists in the published graph. In this table, a plus means simultaneous eligibility, and an arrow advances one scheduling round. Each group is the earliest start under the plan. Each round assumes equal task durations and unlimited workers. The graph describes ordering, not calendar time.

| Milestone | Earliest start groups with milestone gates | Rounds | Where work can overlap |
|---|---|---:|---|
| M1 | 00 → 01 → 02 + 04 → 03 → 05 → 06 | 6 | 04 can continue while 03 runs. Both must finish before 05. |
| M2 | 07 → 08 → 09 → 10 → 11 → 12 + 18 → 13 → 14 → 15 + 16 → 17 → 19 | 11 | 18 can overlap 12–17. After 14, 15 can continue while 16 feeds 17. |
| M3 | 20 → 21 → 22 → 23 | 4 | No whole-package overlap inside M3. |
| M4 | 24 → 25 → 26 | 3 | No whole-package overlap inside M4. |
| M5 | 27 → 28 → 29 → 30 | 4 | No whole-package overlap inside M5. |

**28 rounds including setup, 27 after WP00.** If milestones are release gates and development follows only the listed prerequisites, the critical path falls to 22 rounds including setup. WP07 can start with WP06 after WP05. WP20 can begin after WP18 and its earlier prerequisites, before M2 closes. WP27 and WP26 can overlap once their respective inputs are ready. WP18 may use the plan's documented deferral path. WP20 should accept that explicit outcome and the mock adapter for local tests. Real Plex support remains unverified. No such exception replaces the M2 commercial provider gate.

## How to run more work concurrently

The following are proposed changes to **start conditions for parts of packages**. They preserve the original acceptance gates. Have the integrator commit the shared types, one normal fixture and one failure fixture for each boundary before assigning its consumers. Run the same contract tests against the fake and real implementation.

| Milestone | Independent work after the interface is published | What must still be tested together |
|---|---|---|
| M1 | WP02 database, WP04 Windows probe, WP05 state table on a fake supervisor, WP06 focus/navigation on fake launch status. WP03 picker can use mock services. | One owner wires WP03–06 and checks provider return, missing display and an unrelated Edge window on Windows. |
| M2 | After WP07 schemas, parallelize WP08 outbox, WP09 provider observations, WP10 transactional ingestion on a fake verified source, and WP11 algorithms on traces. After the interval type is fixed, build WP12/13 pure rules alongside WP14 precedence. WP15 uses fake correction commands. WP16 parsing and WP17 backup tests can start early. | WP09 launch binding needs the real bridge. One writer integrates WP10/12/14/16. Replay one corrected launch across restarts and verify raw records, pointers, privacy and the live provider. |
| M3 | Share work IDs, offer states and a fixed clock. Run WP20 mapping, WP21 offer decisions, WP22 Watch Later, WP23 history queries and UI fixtures concurrently. | Test actual source access, budget, search filters and validated launches together. WP23 analytics need effective history. Only the full gate needs WP22 search. |
| M4 | Share a small graph with a cycle, tie and divergent editions. Implement WP24 graph projection, WP25 solver/selector and WP26 scripted overlay separately. | Verify that a rating changes the next card, cancellation retains the rating, and a binge yields one offer. |
| M5 | Freeze training examples, a prediction containing score and uncertainty, and row output. Run WP27 features, WP28 fit on synthetic inputs, WP29 ranking on predicted values and WP30 rendering on fixed rows concurrently. | Perform chronological evaluation with real feature snapshots. Test fallback and confirm availability, badges and exact-set behavior in the integrated UI. |

### Merge rules

- Give each worker its own worktree, fixture database, deterministic clock and fake ports. Isolate test browser profiles and local ports. Schedule physical projector and authenticated provider tests serially on the target.
- Assign one editor for the lockfile, application composition, preload registration, shared protocol types and migration numbering. Feature agents contribute their own handlers. The integrator registers them. Replace concurrent appends to `docs/implementation-status.md` with per-package notes that the integrator consolidates.
- WP10 owns the ingestion transaction. WP12 supplies a pointer decision, WP13 supplies group effects, and WP14 supplies effective attribution and correction logic. Use the same transaction-aware pointer writer for corrections and WP16 import seeding. A post-commit listener cannot guarantee atomic event and pointer writes.
- WP19 owns category persistence and initial offer policy. WP24 adds comparisons and graph projection. WP26 extends that policy and renders it. WP23 and WP29 should share one eligibility function for Continue Watching versus new and rewatch rows, including active rewatch exceptions.
- A package can pass fixture tests while its integration gate stays open. Keep those outcomes separate in status reports. Supply the named ES fixtures as well as the “Read” sections, especially §6.7 for WP11 and §9.7 for WP25.

## Package-by-package assignment

**Direct** means one Terra assignment with the published predecessors, interfaces and tests available. **Split** means multiple bounded implementation tasks, with normal integration review. **Lead** means a named owner must resolve an uncertainty, control a cross-package invariant or validate an external system. Terra can still implement the listed portions. A milestone sign-off always belongs to the integrator. Dependencies below reproduce the plan before any proposed changes.

### M1 · Playback foundation

| WP | Package | Depends on | Assignment | Recommended boundary and test |
|---|---|---|---|---|
| 00 | Baseline | — | Setup | Inventory and build can go to Terra. A Windows tester verifies the pinned build and disposable profile. Publish the actual path map before distributing file ownership. |
| 01 | Skeleton and config | 00 | Split | Separate build scripts and TypeScript, config parsing and atomic writes, then preload and IPC registration. One maintainer reviews the renderer boundary and owns composition. |
| 02 | SQLite | 01 | Split | Separate the packaged Electron binding check from the migration runner and temporary DB factory. Limit repositories here to common operations. Feature packages implement their own queries. |
| 03 | Viewers and services | 02 | Split | Separate exact-set resolution and archive tests, service/profile validation, and picker/settings UI. Test concurrent resolution of the same unordered pair. |
| 04 | Windows ownership | 00, 01 | Lead | A target-machine owner proves which window belongs to a launch under Edge process reuse. Terra can build the fake supervisor and ambiguity tests. Require a real unrelated window to survive. |
| 05 | Launch and return | 03, 04 | Lead | Terra can implement the state table and log with a fake supervisor. One integrator owns guard release, late callbacks, crash recovery and safe close against the real supervisor. |
| 06 | Dashboard and M1 | 05 | Split | Build navigation and focus, display preference/fallback and the dedicated return command separately. Leave real playback, restart, projector and sign-in verification to the M1 tester. |

### M2 · Passive collection

| WP | Package | Depends on | Assignment | Recommended boundary and test |
|---|---|---|---|---|
| 07 | Protocol and bridge | 02, 05 | Lead | Publish runtime schemas and example messages first. Separate transport, pairing and revocation. Have one reviewer own authentication, trust boundaries and proof on Edge. |
| 08 | Extension outbox | 07 | Split | Isolate the persistent queue and retry policy from service-worker lifecycle, sender validation and capture settings. Test a lost acknowledgment followed by worker restart. |
| 09 | Binding and provider | 06, 08 | Lead | Separate tab binding from commercial player observation. Test an unrelated tab in the same profile. A real service trace determines which adapter Terra can implement from sanitized fixtures. |
| 10 | Ingestion | 07, 08, 09 | Lead | Separate idempotent insertion from session assignment and claim validation. One owner controls the transaction, post-commit acknowledgment and later pointer hook. Test reordered episode boundaries. |
| 11 | Coverage | 10 | Split | Give interval reconstruction, the multiplicity sweep and series rollup separate pure functions and fixtures. Only the final trace comparison needs WP10 and the provider. |
| 12 | Resume confirmation | 02, 11 | Lead | Terra can implement the 15-active-second reducer. One owner integrates event plus pointer commit, pending-state recovery and stale replay protection. Test manual override followed by delayed playback. |
| 13 | Group and next episode | 12 | Direct | Consume confirmed targets and ordered, comparable media. Use the E11/E6 example, 5 versus 15 seconds of autoplay and incompatible cuts. Return proposed writes to the WP12 owner. |
| 14 | Corrections | 11, 13 | Lead | Split effective attribution, range alignment and compensating pointer transitions. One owner proves atomic undo, late arrivals and preservation of later independent edits. Separate the administrative commands. |
| 15 | Correction UI | 06, 14 | Direct | Bind the existing picker and confirmation dialog to the two last-launch commands. Verify selection changes only on reassignment, including cancel and stale-launch rejection. |
| 16 | Imports | 14 | Split | Separate manual format parsing, immutable revisions, unique-match reconciliation, missing-pointer seeding and preview/settings. Reuse the WP14 manual assertion command. Review ambiguity and duplicate rules together. |
| 17 | Privacy and recovery | 02, 10, 14, 16 | Lead | Move capture policy ahead of live observation. Split export, backup and restore. A single owner controls writer shutdown and recovery. Test a bad snapshot, a queued event after opt-out and restoration of older settings. |
| 18 | Plex | 10, 11 | Lead | Keep library listing separate from playback observation. Terra can map recorded responses. A server owner verifies access, credential handling and support. Publish a mock port even when real access is deferred. |
| 19 | Category review and M2 | 15, 16, 17, 18 | Split | Build immediate category persistence and one optional offer separately. Share a single policy and rating writer with WP24/26. Move end-to-end M2 acceptance to the integrator. |

### M3 · Media hub and analytics

| WP | Package | Depends on | Assignment | Recommended boundary and test |
|---|---|---|---|---|
| 20 | Media identity | 02, 10, 18 | Split | Bring minimum local work identity into M2. Separate mapping rules and ambiguous-cut tests from metadata retrieval and enrichment. Validate API access and allowed retention before adopting a source. |
| 21 | Availability | 20 | Split | Separate the pure offer decision table, source adapter and quota/cache scheduler. Test conflicting scopes, partial pages and concurrent credit reservations. A reviewer verifies real plan limits and offer examples. |
| 22 | Search and Watch Later | 06, 13, 20, 21 | Split | Watch Later storage can start from work and set IDs alone. Split results/detail UI from remote querying and validated target resolution. Reuse the WP05 launch boundary. |
| 23 | Continue and analytics | 11, 13, 14, 16, 22 | Split | Separate Continue Watching, history pagination, behavior definitions and analytics UI. Agree on denominators and unknown data first. Run the M3 journey after integration. |

### M4 · Comparative reviews

| WP | Package | Depends on | Assignment | Recommended boundary and test |
|---|---|---|---|---|
| 24 | Rating graph | 19, 20 | Direct | With WP19 owning category writes, add comparison persistence and the effective graph. Supply before/after fixtures for edition split, re-collapse, reversal, skip and duplicate responses. |
| 25 | Comparative ranking | 24 | Split | Separate the solver, tied-score normalization and adaptive card selection. Each has a pure test oracle. Review convergence, numerical stability and the nonconvergence fallback together. |
| 26 | Review overlay and M4 | 23, 25 | Split | Extend the WP19 offer policy once. Build the overlay against scripted comparisons while milestone deduplication is tested separately. Verify cancel-after-category and no retroactive prompt bursts. |

### M5 · Local recommendations

| WP | Package | Depends on | Assignment | Recommended boundary and test |
|---|---|---|---|---|
| 27 | Feature extraction | 21, 23, 25 | Split | Separate vocabulary and missing values, effective label extraction, and general prior. Freeze cutoff and feature snapshot semantics before producing training inputs. |
| 28 | Fit and evaluation | 27 | Lead | Terra can implement the specified loss, finite-difference tests and artifact codec separately. One owner validates temporal splits, fallback, baseline comparisons and reproducibility. |
| 29 | Recommendation rows | 13, 21, 28 | Direct | Use prepared viewer predictions, offer decisions and progress summaries. Keep the formulas pure and deterministic. Test a cold viewer, a newly released episode, active rewatch and unknown recency. |
| 30 | Home and M5 | 26, 29 | Split | Build cards, badges and empty states against fixed rows. Separate documentation and regression scripts. The integrator owns the real Windows journey and capability report. |

## Evidence and limits

Reviewed the saved implementation plan v1.0 §§1–9, engineering specification v1.0 §§1–15, product specification v0.2 including §10, and reference SQL migration 001. The engineering specification controls agreed superseding decisions. The graph calculations use the plan’s explicit dependency table. I treated documented Plex deferral as a resolved dependency when accepted.

I executed migration 001 in a fresh in-memory SQLite 3.55.0 database. It produced 45 application tables, user version 1, an integrity result of `ok` and no foreign-key violations. A synthetic event already attached to one session rejected an attempted change to another session with `playback_event is append-only`. This confirms the storage constraint. The behavior of a future ingestion implementation remains to be tested.

This review does not establish Windows/Electron packaging, projector operation, provider telemetry, current API terms, Plex access or model performance. The recommendations leave the original plan, specs and migration unchanged.
