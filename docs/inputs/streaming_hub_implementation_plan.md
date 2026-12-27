# Personal Streaming Hub — Implementation Work Plan

**Version:** 1.0 · 2026-12-26  
**Status:** Ready to begin at WP00. No application code has been implemented; real Windows/provider capability gates are required.  
**Companions:** `streaming_hub_engineering_spec.md` v1.0 (authoritative engineering rules, denoted **ES**), `streaming_hub_schema.sql` (reference migration 001, denoted **DDL**), `streaming_hub_project_spec.md` v0.2 (original product intent; ES records superseding agreed decisions).

## 1. How to use this plan

The intended implementation worker is a junior programmer or smaller coding agent. **Assign one bounded work package at a time.** Supply the work package below, its cited sections of ES, relevant DDL tables, actual upstream repository instructions and output of completed predecessor packages. Do not ask a worker to independently implement the entire project or reread unrelated recommendation equations while building a launcher.

### Work-package contract

For each package the worker MUST:

1. Confirm its prerequisite package(s) and inspect the actual repository layout. Read the named ES sections and table definitions in DDL. Follow repository AGENTS.md if present.
2. Implement only the named functionality, contract interfaces and tests. Preserve previous behavior, license, type safety and data invariants. Do not bypass errors or invent unsupported capabilities. Do not add unrelated global dependencies or change architectural boundaries silently.
3. Add or update the explicit fixtures, run applicable automated checks and record results. Do not claim a hardware/provider integration passed from a mock alone. A failed or unverified manual capability gate stays a failure/unverified, with a precise reason and reproducible steps.
4. Record in `docs/implementation-status.md`: package ID, commit/changed files, dependencies, tested commands/results, unverified tests, provider capabilities, deviations/defaults and unresolved blockers. If a prerequisite is incomplete, do the safe separable portion and mark blocked rather than guessing.
5. Obtain review before proceeding to a package that depends on an unverified security, data-integrity or provider capability assumption.

Use the repo directory mapping produced in WP00. Expected logical locations: `src/domain`, `src/application`, `src/infrastructure`, `src/main`, `src/preload`, `src/renderer`, `packages/protocol`, `extension`, `tests`, `docs`. Adapt to actual upstream tree rather than needlessly moving existing code. Scope changed files accordingly. The named test commands below are to be established in WP01, not assumed to exist upstream.

**Standard package checks** (WP01 establishes scripts): `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `npm run build` (when applicable); Windows package/build and manual checks where specified. Use fixture databases and synthetic observations in unit/integration tests, never real streaming credentials or profile data. Network/provider tests are explicit manual or gated integration tests, not required for every unit test run.

### Agent task template

> Implement WPxx only, using the cited ES sections and DDL tables. Read the current code, predecessor status and repo instructions. Use the stated defaults unless evidence requires a documented deviation. Do not implement later packages. Write the specified acceptance tests; run the relevant commands; report changes, test output, unsupported/manual gates and blockers. Do not claim support for any unverified service capability. Preserve raw records, distinct unknown attribution, safe launches and profile/security boundaries.

Escalate to the senior engineer when a requested operation is unsafe or unverified, a design requirement appears contradictory, a major library/API cannot be used within free/licensed terms, a provider requires unsupported browser/DRM or authorization behavior, a migration risks data loss, or the work cannot fit its package without changing shared contracts. Routine names/layout/default tuning are delegated. New costs, remote bridge, sync, credentials, invalid launch ownership or new external inference are not delegated.

## 2. Delivery overview

| Milestone | Packages | Gate |
| --- | --- | --- |
| M1 — Playback foundation | WP00–WP06 | Real Windows launcher, remembered viewers/display, controller/keyboard return, safe profiles/window ownership and persistence smoke test |
| M2 — Passive data collection | WP07–WP19 | Durable validated telemetry from at least one commercial provider; measured/pointer/correction/import rules; backup tested; optional category review; Plex as practical |
| M3 — Media hub and basic analytics | WP20–WP23 | Unified permitted search/cost/unverified badges, exact-set Watch Later and Continue Watching, basic local analytics, bounded API use |
| M4 — Comparative reviews | WP24–WP26 | Individual adaptive pairwise review, configurable prompts, deterministic statistical rank and score projection |
| M5 — Local recommendations | WP27–WP30 | Cold-start/learned group and three track ranking; eligibility/uncertainty, evaluated baselines, presentation and regression gate |

Each milestone is independently useful. A provider unsupported for telemetry stays launch-only. Catalog/ML failures do not prevent direct launch or safe observation ingestion. Do not wait until M5 to deploy the useful launcher and passive collection. Earlier milestone builds may have empty tables and hidden/unimplemented navigation areas; never claim later features are complete prematurely.

Dependency map (packages may run separately only after all dependencies, coordinate shared interfaces):

| WP | Name | Depends on |
| --- | --- | --- |
| 00 | Upstream baseline and verification map | — |
| 01 | Typed application skeleton and config | 00 |
| 02 | SQLite, migrations and repository base | 01 |
| 03 | Viewer/ViewerSet and services settings | 02 |
| 04 | Windows window/display ownership probe | 00, 01 |
| 05 | Safe launch coordinator and return | 03, 04 |
| 06 | Dashboard/controller and M1 acceptance | 05 |
| 07 | Protocol and authenticated bridge | 02, 05 |
| 08 | MV3 extension, durable outbox | 07 |
| 09 | Launch binding and reference provider probe | 06, 08 |
| 10 | Observation ingestion/replay | 07, 08, 09 |
| 11 | Pure time/coverage/started algorithms | 10 |
| 12 | Resume confirmation and pointer persistence | 02, 11 |
| 13 | Exact-set propagation and next target | 12 |
| 14 | Effective attribution/correction ledger | 11, 13 |
| 15 | Recent launch two-action correction UI | 06, 14 |
| 16 | Historical import and reconciliation | 14 |
| 17 | Privacy, backup, restore and export | 02, 10, 14, 16 |
| 18 | Plex/local-library reference adapter | 10, 11 |
| 19 | Category-only review and M2 gate | 15, 16, 17, 18 (Plex as practical) |
| 20 | Metadata identity and resolution | 02, 10, 18 |
| 21 | Availability sources/quotas/evidence | 20 |
| 22 | Search, detail, Watch Later/launch targets | 06, 13, 20, 21 |
| 23 | Continue Watching, analytics, M3 gate | 11, 13, 14, 16, 22 |
| 24 | Rating graph and edition projection | 19, 20 |
| 25 | Bradley–Terry, scores, comparator selection | 24 |
| 26 | Full review UI/milestones, M4 gate | 23, 25 |
| 27 | Model feature/evidence extraction and prior | 21, 23, 25 |
| 28 | Fit, model versioning and evaluation | 27 |
| 29 | Group score, rows, exploration, recency | 13, 21, 28 |
| 30 | Recommendation presentation and M5 acceptance | 26, 29 |

WP18 may be marked documented unavailable/deferred if the user's local Plex server is temporarily unreachable; M2 commercial observation must still be actually validated. WP16 cannot promise import from a specific provider if no sanctioned/source export is available; support the import contract and validated manually supplied fixture/export path, with unsupported capability documented. WP09/WP10 commercial telemetry failure is a real M2 blocker requiring senior review, not silently substituted by synthetic or Plex-only observations. Other browser providers are independent optional extension packages after the reference adapter; repeat the WP09 adapter acceptance checklist rather than copy another provider's DOM assumptions.

## 3. M1 — Playback foundation

### WP00 — Upstream baseline and verification map

**Read:** ES §1, §11.3; product §2–3/§10, pinned upstream reference.  
**Scope:** Repository/fork, documentation, existing build only. No broad rewrite.

- Obtain authorized upstream repository `JacopoDeRosa/htpc-kiosk-launcher` at commit `89d138657a8fea2130b29bbb64bba8ee0fc5e3e3`; retain MIT and notices. Inspect existing actual configuration schema, launch arguments, Electron/Node versions, renderer and input handlers, profile root, close/return behavior, tests and packaging. Record actual paths in `docs/implementation-map.md`.
- Build from source using lockfile and inspect/explain unsafe launch/termination or config paths. Document actual runtime requirements, baseline build invocation, any warnings. Verify on target Windows with mock/test harmless URL and test profiles before real credentials.
- Produce initial capability matrix for Amazon Prime Video, Crunchyroll, Hulu, Apple TV, Netflix, Plex: launch baseline/unknown, playback/DRM resolution/HDR/audio/telemetry/deep link/seek/import/credits/entitlement separately unverified unless observed. No real provider login automation.

**Acceptance:** Upstream builds and opens on target Windows; baseline service tile/controller/return behavior observed with safe test profile or explicitly blocked with root cause. License preserved, fork commit known, directory mapping, prerequisites and manual verification steps supplied. If hardware unavailable, code work may proceed but M1 physical gate remains open.

### WP01 — Typed application skeleton and configuration

**Read:** ES §§1.2, 11.6, 12.4, 13.  
**Scope:** Main composition, preload/renderer types, config schemas, tests/build tooling.

- Add strict TypeScript for new code, typed Error/Result envelope and validation package, pure domain/application port boundaries. Migrate only required upstream files; renderer no Node/DB/arbitrary OS execution. Pin dependency versions, lockfile and scripts listed above. Use Electron isolated preload, local renderer content and CSP/security settings; verify no break in baseline controller.
- Add versioned validated nonsecret config-file loader and atomic writer; default namespaces from ES, fail closed on unsafe launch/security config. Define configuration test fixtures and sanitized logger. Establish app data/profile directory references, not credentials.
- Add application service/adapter composition and mock ports, shared Zod schemas; default IPC registration allowlist and unknown channel rejection.

**Acceptance:** strict typecheck passes; valid/invalid config loads deterministically; arbitrary renderer request/URL/path cannot reach raw execution; existing dashboard still builds; test scripts and documented Windows environment reproducible.

### WP02 — SQLite schema, migrations and repository base

**Read:** ES §§2, 3.1–3.3, 12; DDL all tables.  
**Scope:** infrastructure/sqlite, application repository ports, migration fixtures.

- Install and pin candidate better-sqlite3, verify actual Electron ABI/rebuild and packaged Windows launch; if incompatible, escalate binding choice before implementing dependent DB code. Apply DDL migration 001 exactly as reference to a fresh DB; enable FK/WAL/durable settings; migrate once, verify version/integrity, on failure stop without reset.
- Provide parameterized repositories, write transaction wrapper, typed ID/date/JSON codecs and test fixture DB factory. Enforce renderer isolation. Establish archive rather than deletion for referenced viewers.
- Implement reusable backup-before-future-migration hook interface (full backup/restore WP17). Document how to add migrations, not modify existing applied SQL.

**Acceptance:** Fresh DDL installs, reopen idempotently, version/checks verified; invalid/missing FKs, duplicate event identity/sequence, immutable raw guards, invalid correction targets fail. A failed migration leaves test DB intact. Actual Windows packaged module opens/query/test DB successfully or gate explicitly blocked. Schema already smoke-validated against SQLite reference, but repository/Windows tests still required.

### WP03 — Viewer/ViewerSet and service configuration

**Read:** ES §§3.1–3.2, 4, 11.1, 12.3; DDL viewer, viewer_set, viewer_set_member, app_setting, service, service_profile_reference, service_capability, entitlement_context.  
**Scope:** domain identities, repos, app use cases, settings UI/picker.

- Create/list/rename/archive Viewer. Resolve unordered membership deterministically and atomically; no empty set, preserve historical archived memberships. Confirm/current selection setting, preselect last valid set after app restart.
- Enable/disable configured provider tiles; controlled profile directory refs and safe service allowlist config, capability registry defaults unverified. Service identities independent of the viewer set. Use stable service IDs and documented initial known providers; validate configured URLs and separate local/desktop app types.
- Add settings for provider/tier/region (manual or unknown, don't assume auth). No provider secrets in DB. Seed safe defaults without logging credentials.

**Acceptance:** {Alice,Bob} and {Bob,Alice} same ID; solo sets distinct; concurrent resolve unique; zero members invalid; archived historical membership intact; remember and re-confirm selection across restart; unverified service launch remains allowed, unsafe URL/arguments/path rejected.

### WP04 — Windows display/window ownership probe

**Read:** ES §§11.2–11.5; no media logic.  
**Scope:** infrastructure/playback Windows supervisor port and proof of concept.

- In safe test configuration inspect Edge app-mode process/window lifecycle (including reuse), enumerate windows, capture pre/post observations, test provable owned window placement and graceful close on target. Do not read browser auth data. Implement bounded typed window supervisor methods from ES or record unsupported functions. Validate display selection/fallback, handle identity changes before close, and test independent normal Edge windows.
- Test process-spawn PID exit vs actual app window, launch failure, unexpected/manual close and ambiguous ownership. Never close by process name or kill entire browser/profile.

**Acceptance:** Physical projector/monitor test and a real unrelated window remain untouched; verified owned window appears in intended location, close affects only ownership-proven window, ambiguous candidate returns safe failure/manual-close path. Document APIs/helper, timeout, supervisor fixtures. If ownership or placement not validated, mark capability limitation; preserve direct launch/manual return path pending escalation.

### WP05 — Managed launch coordinator

**Read:** ES §§3.3, 4, 11.2–11.5, 12.3; DDL launch_session, launch_transition, service/profile.  
**Scope:** application launch/return use cases, main/Windows adapter, IPC.

- Implement state machine and single active managed launch guard (not SQL global uniqueness). Validate service IDs/targets, reuse same profile for direct title vs homepage. Spawn with known argument array; verify actual window, hide dashboard only after usable launch; graceful return and restoration on all paths, independent browser unaffected.
- Transactional transition log/recovery: mark crash-interrupted launch after restart, never claim ended playback or kill by saved handle.
- Typed request/status and notifications; manual close and safe fallback remain usable where ownership/display capability limited. Add configurable deadlines.
 
**Acceptance:** State-machine fixtures cover normal, timeout, failure, duplicate start/return, return before window creation, unexpected close, crash/restart, unverified/ambiguous handle and late window; no concurrent start by MVP app but concurrent domain fixtures valid. Hardware regression on test profile proves safe return or records explicit limitation.

### WP06 — Dashboard, controller, display and M1 gate

**Read:** ES §§11.1–11.4; prior packages.  
**Scope:** renderer UI/keyboard/controller, current viewer selection/display/service config.

- Implement approved Home/Services/Settings navigation, service quick tiles, initial and in-between viewer selection, remember target display; windowed fallback on missing display. Later routes/rows hidden or clearly unavailable, not fake content. Preserve mouse/keyboard/controller accessible focus. Configurable dedicated provider return shortcut/chord, not global B; ordinary close still returns.
- Validate real Windows target/projector and sign-in on at least one normal service with user completing credential/MFA manually. Build from source before using real auth. Restart/power cycle profile persistence and test an actually expired session/manual reauth if available; no forced login automation.
- Record service playback/auth/DRM/resolution/HDR/audio capability matrix as actual observed, unsupported or unverified. Do not promise uniform maximum resolution or in-site controller support.

**M1 gate:** launch and return safely, choose/remember viewers, projector target and ordinary fallback, safe profile persistence through restart, no unrelated window/desktop interference, no credentials stored. Confirm normal manual provider sign-in and one actual authenticated playback on hardware; expired-session flow may be documented test scenario if not naturally reproducible yet, must be marked outstanding. User may use direct launch even if observation bridge is not built.

## 4. M2 — Passive observation and local history

### WP07 — Versioned protocol, auth and local bridge

**Read:** ES §§5, 6.2, 11.5–11.6, 12.3; DDL observation_source, source_stream.  
**Scope:** packages/protocol and infrastructure/observation.

- Use Socket.IO server, WebSocket-only loopback listener, Zod discriminated event schemas, strict origin validation and credential verification; define typed hello/claim/events/command with limits. Pairing mode/nonce, revocation, credential reference only, no streaming creds/logged secrets. User-provisioned local extension profile.
- Add fake ingestion port and stub acknowledgements explicitly test-only until WP10; do not acknowledge durable acceptance from fake port in production. Validate port conflict/error and unsupported protocol.
- Prove browser client on actual supported Edge version with local test extension, validate background permissions/heartbeat/reconnect, no site-origin socket access. Bound failed auth/unauthenticated connection resources.

**Acceptance:** Refuse non-loopback listener, unrelated origin, incorrect/revoked credential, incompatible versions, malformed/oversized messages; authorized valid messages reach only ingestion port; no remote listener or generic IPC. Document extension packaging/pairing and actual Edge constraints.

### WP08 — Browser extension and durable outbox

**Read:** ES §§5.2–5.3, 6.2, 11.5–11.6.  
**Scope:** bundled MV3 extension service worker, scoped content script interface, idb outbox, Socket.IO client.

- Stable event IDs/source sequences per stream, monotonic clock epoch, validated allowlisted messages from limited content scripts; trusted background stores credential, appends to durable outbox before send, retries without ID change, only removes accepted/idempotent ack. Terminal rejections/loss diagnostics, bounded queue and backoff. Persist capture preference. No remote code or arbitrary browsing data.
- Unit/integration fake hub test harness for page/player synthetic events; test extension restarts with queued events. Connect/reclaim binding independently of socket ID.

**Acceptance:** crash/reload/reconnect and lost acknowledgement fixtures; queue drains after server restarted; limits enforced with reported loss; malformed events rejected; no provider auth/credential leakage to page. Verify actual installed Edge extension worker suspension behavior; record unverified aspects.

### WP09 — Verified launch association and commercial reference probe

**Read:** ES §§3.3, 4–6.2, 11.3–11.6.  
**Scope:** provider adapter probe, extension bootstrap binding and capability report; no generalized unsupported site code.

- Test one-time nonce bootstrap/claim and tab binding through Edge app-mode using harmless player. Prove that managed and independently opened same-profile tab cannot be confused, that normal navigation/episode change/reconnect rebinds only verified context. If bootstrap unsupported, investigate equally narrow association preserving trust boundary and document decision; fall back unknown attribution rather than guessing.
- Probe actual normal playback on configured commercial subscription(s) with user-authorized authenticated browser profile. Select the first commercial reference adapter by demonstrated stable source media identity, position/state/seek/progress and runtime where available. Probe credits/deep links/import separately; partial support acceptable. Content script observes only allowed metadata/accessible player signals, not cookies, protected buffers or unrelated browsing. Do not inspect/implement DRM or bypass provider protections.
- Implement source adapter for verified capability subset; simulate provider DOM/state snapshots for regression, document selectors/observable behavior and fragility. Keep other providers launch-only until verified.

**Acceptance:** actual Edge normal playback on >=1 commercial service demonstrates reliable observation subset and unknown versus verified launch attribution separation. Evidence-based capability matrix. If no reliable commercial provider can observe, M2 is blocked pending senior review; do not claim fake telemetry as production or attach profile-wide viewer labels.

### WP10 — Observation ingestion, idempotency, session persistence

**Read:** ES §§3.3, 5–6.2, 11.5–11.6, 12.3; DDL observation_source, source_stream, viewing_session, playback_event, source_media, playback_timeline, mappings.  
**Scope:** main authorized ingest use case, repositories, source session manager; real ack.

- Validate source/stream/association, create or resolve session/segment on media changes/ended replay; unresolved media/source-local timeline preserved. Record original eligible payload/provenance, accepted digest and normalized known facts; unknown timestamps/position/rate not fabricated. Stale/disconnect not ended.
- Ingest transactionally, reject conflicting ID/sequence, identical retry success; ack after commit; secure binding asserted by verified claim. Batch bounds and sanitized per-record ack. Tests late/reordered events and actual crash/retry.
- Event-to-pointer hook initially no-op until WP12, explicit nonproduction test stub only.

**Acceptance:** Same observation delivered twice → one committed row; duplicate mismatched payload rejected; crash before commit then retry works; after commit before ack then retry duplicate; media transitions create separate ViewingSession with common LaunchSession; unmanaged views retained unknown; no unrelated source IDs accepted. Reference adapter observations persist across actual controlled playback, hub/browser restarts as supported.

### WP11 — Pure time, coverage, started and completion algorithms

**Read:** ES §§6.1–6.4, 3.7; DDL playback_event/source/media; pure domain modules.  
**Scope:** interval reconstruction, gap handling, sweep algorithm, derived queries.

- Implement deterministic source order/clock anchors, positive plausible progression, configurable 5s sample/15s gap/tolerance, paused/rate/seek/media boundaries. No extrapolation, unknown runtime unresolved. Split at attributable range if known (corrected range integration later).
- Implement half-open interval sweep and 90% nth-count, unique/played/active/wall duration, min(60s,5%) started status, background flag separate, compatible timelines only, viewer personal and exact-group counting.
- Unit pure fixtures from §6.7: halves, replay, disjoint, seek, rate, buffer, clock gap, lost event, unknown attribution/runtime, duplicate observations, different editions. Status aggregation required episodes/series caught-up, metadata confidence and future episode release tested with synthetic metadata.

**Acceptance:** All coverage/started/unknown/gap tests deterministic; no DB write/cache authority required; measured count distinct from imported/manual assertions. Validate actual recorded provider sample trace against expected intervals and document any unsupported fields rather than guess.

### WP12 — Confirmed resume pointer and causal transition log

**Read:** ES §§6.5, 12.3; DDL resume_pointer, resume_pointer_transition, playback_event.  
**Scope:** pure pointer policy + transaction-backed repo/ingestion hook.

- Key exact ViewerSet and movie/series scope; pending target at seek/media change/new pointer, commit after 15 actual active seconds without discontinuity, pause suspend, further seek or evidence gap reset; store prior/next transition with source event/launch, manual pointer action explicit. Do not auto-create canonical pointer for unresolved work scope.
- Wire pointer transition and triggering accepted observation into one transaction; idempotent retries no second transition, delayed events cannot overwrite newer independent/manual state. Reconstruct pending evidence if process restarts; no stored pointer inferred solely from coverage.

**Acceptance:** 30→90 seek-close retains 30; play 15s confirms 90:15 at 1x; 2x 30 content seconds after 15 active; pause/buffer excluded from 15; second seek resets; manual edit bypass with provenance; rollback/duplicate tests preserve pointer consistency.

### WP13 — Exact-group continuation and suggested next episode

**Read:** ES §§3.1, 6.5–6.6; DDL pointers/media/timelines.  
**Scope:** group propagation, resolved target use case, terminal evidence.

- Initial absent group pointer suggests earliest member or beginning if new; persist only confirmed playback/manual. Shared advance preserves ahead individual solo pointers; solo playback never changes existing group. Compare compatible timelines/series order, otherwise manual/ambiguous.
- Distinguish stored pointer and suggested target; 15s near-end window (short-media cap), reliable ended/credits/next sequential evidence suggests next episode without committing it. 15 active seconds in successor gate still required; unrelated/stale terminal evidence not used. Manual Next Episode action available when supported, unavailable target reported not skipped.
 
**Acceptance:** Alice E11/Bob E6 fixture, Bob subsequent solo leaves pair, E7 autoplay 5s vs 15s, ordinary seek to credits no coverage, credits marker/skip/ended suggests new episode, missing marker resumes confirmed position, incompatible timeline preserves safe pointers. Group launch/solo view IDs and explicit restart effects correct.

### WP14 — Effective attribution and correction ledger

**Read:** ES §§3.3, 6.3–6.6, 7.5–7.7, 12.3; DDL correction, pointers, viewing_session, playback_event, manual_assertion.  
**Scope:** immutable correction commands and pure effective evidence resolution, transactional pointer reconciliation.

- Implement correction targets, latest active per-dimension rule, explicit unknown, exclude/reinclude and revoke/undo; launch scope includes late associated observations. Split intervals via verified source sequence anchors; ambiguous boundary unknown. Recompute metrics, no direct data rewrite. Provide documented admin/CLI use cases for granular/session/range corrections and explicit progress/manual completion.
- Implement limited causal pointer correction: retract directly affected transition effects only, preserve later manual or unrelated pointer, immediate launch reattribution reconciles corrected viewers where supported. Transactionally commit ledger + compensating pointer transitions/projection; invalidate only relevant derived caches. Do not move explicit review rater.
 
**Acceptance:** launch/session/range override precedence, independence of exclude vs assign, undo, unknown excludes personal training, late deliveries inherit launch correction, partial range ambiguity no fabricated attribution, existing advanced solo protected, rollback on correction failure; raw immutable. No broad GUI required.

### WP15 — Recent-launch correction UI

**Read:** ES §7.6, §11.1, §11.6; WP14 ports.  
**Scope:** Home return correction action.

- Entire preceding launch only: Change attribution (multi-select picker, updates current/remembered selection, correct all episodes); Do not include in history (confirm, retains raw, current viewers unchanged). Show identifying launch context and undo feedback, no mandatory prompt. Disable if no correctable launch. No partial timeline editor.

**Acceptance:** three episodes in one launch all reattributed; current selection changes only on attribution action; exclusion removes effective history/metrics but retains observations; unrelated source/launch not touched; cancel no write, reversible through admin/UI as supported; controller/keyboard flow.

### WP16 — User-initiated historical imports and reconciliation

**Read:** ES §§3.8, 7.1–7.4, 7.5, 12.3; DDL import_*, reconciliation_link, manual_assertion, provider_viewing_profile, pointer.  
**Scope:** import port, manual source/export fixture and one verified accessible history path if available, import UI/settings.

- First solo launch prompt once for history-capable provider; defer if no verified capability, explicit provider viewing profile and assignment/range choice, shared/uncertain default unknown. Settings re-import; no background polling. Idempotent identity/revision/run/row mapping, preview/status counters. Preserve data, no assumed account→Viewer identity.
- Reconcile unique high-confidence source matches to local observation, ambiguous unresolved (no additional count or auto viewer alias). Distinct attributable completion assertions affect eligibility without measured intervals; seed credible imported position only if pointer absent. Explicit manual series declaration and last episode assertion separate.
- Use supported authorized export/interface only; if no provider history access, implement manual documented JSON/CSV import format with fixture, mark provider ImportHistory unsupported/unverified. No speculative scraper needing credentials.

**Acceptance:** shared profile unknown, mapped explicit records, identical reimport idempotent, revised payload raw history, ambiguous rows preserved, matched events not duplicate or resurrect exclusion, import run failure/retry, initial pointer seed and no overwrite, manual series/last episode no synthetic episode intervals. Prompt decline remembered and settings re-entry. At least supported manually provided/fixture history pipeline functioning; document real-source validation status independently.

### WP17 — Privacy controls, backup, restore and export

**Read:** ES §§2, 5.1–5.2, 12.1, 12.4.  
**Scope:** data ops and local settings, not external sharing.

- Implement explicit global/per-service recording preference, propagate validated setting to extension and hub; persist extension setting for offline capture. On restore/setting changes ensure late data does not bypass currently effective privacy rules. Provide sanitized status for queue loss/recording degraded; no unrelated browsing/credentials.
- SQLite consistent online backup (daily default 7 retention), verify integrity/FK, explicit path and restore procedure preserving pre-restore backup, migrations and cache rebuild. Config/export manifest with IDs/time units/version, portable JSON/NDJSON history/evidence/ratings/pointer transitions/watchlist (empty tables fine). Exclude browser profiles/auth secrets/API/bridge credentials, disclose viewing privacy. Document admin reset with user confirmation, no silent destructive operations.
 
**Acceptance:** test DB snapshot restore exact source counts/pointers/auth-free settings; failed backup/restore keeps original; verify package on Windows; export parses, source provenance retained and credential/profile paths absent as required; recording disabled test no new effective collection and trusted background preference respected; no arbitrary paths through renderer.

### WP18 — Plex structured adapter / local library

**Read:** ES §§4, 6.2, 8.1–8.4; DDL source_media, playback_timeline, offer_observation, observation_source, viewing_session, events.  
**Scope:** Plex adapter via supported local-server interfaces, actual personal server test.

- Validate user-configured local server access, list accessible media and stable library item IDs, map source-local timeline/editions, collect playback observations via supported interface where possible. Separate local accessible offering from public Plex streaming listings. Use auth only via approved local server mechanism, no token in DB/logs/export. Route all normalized events through common ingestion, unknown attribution unless verified launch context.
- Record capability matrix for launch/media identity/progress/import/seek/deep link etc; do not assume server availability or every field.
 
**Acceptance:** actual user-authorized test server accessible title → local eligible offer, normalized observation fixture and real observation if supported; no false access when server inaccessible, no public catalog mistaken for local owned media; source-state/seek unsupported acknowledged. If server unavailable, document deferred actual test while providing mock adapter/port verification; do not misrepresent as validated.

### WP19 — Category-only review and M2 gate

**Read:** ES §§9.1–9.2 (category-only), 6–7, 12.3; DDL review_session, rating_event, review_offer, review_milestone.  
**Scope:** optional category review trigger/manual action, no pairwise UI until M4.

- Persist independent viewer categorical rating, edition/context/provenance; no invented numeric score. Offer basic reviewed/dismissed behavior after eligible viewing, manual access, allow first usable 3-category collection while comparative UX deferred. Coalesce one post-return offer; no mandatory prompts or fake rating on dismissal.
- Validate full M2 fixture suite including transport dedup/outbox, reference provider actual playback pause/seek/replay, shared/solo, crash, late events, backup restore and correction as above. Run user-authorized actual commercial provider plus Plex when available, preserving original/known limitations.

**M2 gate:** real commercial observation subset verified, committed local evidence survives reconnect/restart, unknown vs managed attribution works, correct measured coverage and pointer confirmation under fixtures, raw source preserved, whole-launch correction and reversible admin operations, privacy/backup/export tested. Log provider capability gaps and unsupported import/seek. Do not wait for comparative/ML catalog features to start collecting. If commercial telemetry missing, escalate; launch remains available but M2 is not complete.

## 5. M3 — Media hub and analytics

### WP20 — Metadata resolution and lightweight candidate index

**Read:** ES §§3.5, 8.1–8.2, 12.2–12.3; DDL media_work, edition, timeline, source_media/mappings, media_metadata_observation.  
**Scope:** catalog metadata source port, TMDB candidate integration, canonical resolver and sparse cache.

- Verify actual free/noncommercial terms, attribution and permissible retention, use user-provisioned key if needed. Test exact media IDs, provider title ambiguity, episode/season relation/version, runtime/edition/timeline compatibility, mainline/supplementary classification evidence. Unknown metadata not fabricated; no fuzzy-title-only merge.
- Keep lightweight IDs/kind/title/year/genre when cheap, enrich details on demand; preserve history and unresolved sources. Use versioned mappings and corrective resolution; no playback fact mutation. Support source-ID normalization and metadata failures/offline.
 
**Acceptance:** exact-ID mapping, ambiguous same-title/year or cut not merged, later metadata correction preserves raw and reinterprets derived coverage, series/season hierarchy valid, confidently supplementary excluded from required episodes else included; local Plex mapping, no rich scan of full catalog. Document actual source restrictions/attribution and access key setup, no cost.

### WP21 — Availability source adapters and bounded refresh

**Read:** ES §8; DDL offer_observation, entitlement_context, catalog_cache, catalog_refresh_state, catalog_quota_window.  
**Scope:** source adapter, evidence evaluator, scheduler/cache, quotas.

- Verify Streaming Availability API free-tier terms and US coverage, exact tiers, add-on vs subscription, rental/purchase, episode metadata/deep links. Prefer direct provider proof where available and local Plex; use TMDB discover hints appropriately. Document tested included/extra-cost/known inaccessible/unverified cases, no guess for unsupported provider.
- Implement positive-evidence eligibility and scoped negative precedence, expiry/stale badge, complete vs partial refresh distinction, configured region/entitlement. Offer cost/confidence separately. Implement staggered weekly refresh, bounded cursor candidate pulls, atomic free-tier quota reservation, cache/dedup/backoff Retry-After, no paid upgrade/overages.
 
**Acceptance:** §8.6 fixtures, including unavailable vs unverified vs no evidence, operational error not denial, alternative provider qualifies, credits quota after shutdown no burst, unchanged queries cached, partial results don't remove records, unverified episode scope, price badges. Real source quota and selected-provider findings recorded; unsupported fields fail gracefully.

### WP22 — Search, detail, Watch Later and validated launch targets

**Read:** ES §§8.2–8.5, 11.1, 11.6; DDL watchlist_entry, media/offer, pointers.  
**Scope:** Search and media detail route, on-demand cache/enrichment, exact-set Watch Later, provider launch target resolver.

- Search local cache/library first and bounded remote search on explicit/debounced query; positive evidence only, display unverified/additional cost and accessible service alternatives. Details lazy fetch allowed data and attribution. Existing saved/history unavailable entries retained; manual metadata lookup for external review does not imply watchable.
- Add/remove Watch Later per current exact ViewerSet. Resolve validated provider direct URL using same service profile, fallback service search/homepage with intended title/episode, no automated purchase. Guard URLs/path/scheme. Support manual next/seek guidance.
 
**Acceptance:** search excludes metadata-only known no positive offering, displays uncertain and extra cost correctly; watchlist exact order and survives lapse; same work multiple editions/provider choices; launch existing profile, unsafe link rejected, no silent purchase or wrong episode, no repeat per-keystroke remote calls. Controller/mouse navigation usable.

### WP23 — Continue Watching, history and analytics; M3 gate

**Read:** ES §§3.7, 6–8, 11.1.  
**Scope:** application query ports, renderer dashboard/status and local analytics.

- Continue Watching for active exact-set using pointer/suggested target, initialization and solo/advance fixture, visible intended episode/position even if provider progresses elsewhere. Show availability and Seen by some/In progress for some as applicable. Separate active rewatch intent from personal completed status. No pointer inferred from coverage.
- History & Analytics query by viewer/exact group: observed wall time/active playback/content-time/coverage/count, distinct imports/manual assertions and confidence, genres, meaningful binge/skip/replay/restart rates (where valid), completion/unfinished without assuming missing telemetry means abandonment. Separate exposure vs inferred preference; unknown/excluded provenance/admin views; group intervals once and individuals credited independently; meaningful correction refresh.
- Use bounded paginated queries, clear labels, chart/table only when useful. No always-on expensive retraining.

**M3 gate:** search/offer verification, exact-set watchlist/continue, detailed launch target fallback; dashboards correct under synthetic mixed solo/shared/import/correction fixture, actual reference provider/local media where verified. API quota/cache/resolution and unavailable behavior tested. All M1/M2 regressions still pass.

## 6. M4 — Comparative review

### WP24 — Effective ratings graph and edition projection

**Read:** ES §§3.6, 9.1, 9.3, 12.3; DDL review_*, rating_event, comparison_presentation, pairwise_comparison.  
**Scope:** rating/judgment persistence, projection, comparative evidence API.

- Persist raw contextual category events and pairwise presentation/outcomes independently; distinct user/movie-vs-series pools, latest category and decisive direction, skip not reversal, recency/capped agreeing weights. Preserve edition-specific scope; collapse default and split per viewer if active categories diverge; ambiguous work/edition comparison omitted rather than cloned, no self comparison. Re-rating historical context stored; corrections do not reassign explicit rater.

**Acceptance:** scope, cross-category filtering, divergence/re-collapse, latest-direction and skip fixtures, duplicate response rejection, abandon-after-category persistence, manual unknown progress. No hard-coded group rating or exact media score invented.

### WP25 — Bradley–Terry ranking, score normalization and adaptive comparator selection

**Read:** ES §§9.4–9.6; pure domain modules.  
**Scope:** deterministic regularized model and policy.

- Implement weighted convex objective and stable solver with convergence diagnostics and bounded fallback. Tie grouping, interior quantile score mapping in category ranges, one-decimal deterministic rounding, no arbitrary score distinction for ties. Latest graph and as-of/recency from WP24; no forced order or external inference.
- Adaptive up-to-three card selector using eligible same category/type, proximity/information, metadata similarity and novelty/connectivity, skip/unsuitable/cooldown, no duplicate card. Configuration and versioning; category-only if no candidates. Test against known directed graph and cycles.

**Acceptance:** n=1 9.0, n=2 8.5/9.5, ties same, category boundaries no crossing, A>B>B>C>C>A finite, disconnected graph uncertain, reversal latest controls edge, no raw mutation/NaN; adaptive selection updates after answer, budget counts skipped cards, no self comparison, deterministic as-of/versions.

### WP26 — Full review overlay, configurable milestones, M4 gate

**Read:** ES §§9.1–9.2, 9.7, 11.1; WP24–25.  
**Scope:** renderer controller/keyboard overlay, app milestone evaluation and offer dedup.

- Individual category then up to three adaptive comparisons, optional skip/unsuitable/cancel, work/edition display, manual re-rating. Distinct viewing count and review-context provenance; optional display scores, no numerical entry. One post-return prompt, shared viewer can independently decide; first 3 distinct completed episodes or shorter first season, later season and caught-up/completed, config toggles/thresholds/cooldown, semantic dedup/no retroactive bursts.
- Test cancellation mid-review, shared binge, multiple milestones, config change, imported/corrected old history, rating context correction vs explicit opinion.

**M4 gate:** full contextual review loop usable by controller/keyboard, scores reproducible and optional, no forced review, latest active judgment/edition logic handles real fixtures. No requirement for recommendation model before collecting ratings.

## 7. M5 — Local recommendation baseline

### WP27 — Feature/evidence extraction and cold-start priors

**Read:** ES §§8.2, 10.1–10.3; data/domain and feature interfaces.  
**Scope:** sparse versioned metadata features, effective evidence projections, prior.

- Build deterministic vocabulary/type pools and unknown features, bounded enrichment shortlist, normalized metadata groups. Extract category anchors + active comparisons, weak behavior at bounded per-work weights (completed/rewatch/binge as defined), do not treat starts/skips/missing telemetry as disliking; no unattributed/excluded data; imports separate. General prior from popularity/credible acclaim with count confidence and neutral missing defaults, no onboarding questionnaire.
- Preserve version/evidence cutoff/digest. No paid inference, external personal data or full catalog detail scan.

**Acceptance:** cold-start score valid with missing metadata, no fabricated person tags, thousands of events don't create thousands of labels, explicit weights dominate weak, excluded/unattributed ignored, category score rank changes not new training label, real cached feature gaps supported.

### WP28 — Local fit, uncertainty, model artifacts and evaluation

**Read:** ES §§10.3, 10.7; DDL model_version, model_evaluation.  
**Scope:** pure regularized content + pairwise local learner, versioning and diagnostics.

- Implement deterministic soft-label logistic/relative preference loss and regularization/optimizer bounded fail-safe, blend decaying prior influence with personal evidence, direct already-rated preference and edition-specific handling; evidence-based confidence separate. Persist model artifact/versions/digest/diagnostics when inputs change, not recommendation rows. Run local TS first; isolated Python ML only if documented and justified.
- Time-split evaluation against prior-only and category-only baselines, prevent future leakage; report sample size/category/pairwise accuracy/ranking coverage/uncertainty. Do not claim calibrated gains without enough evidence; keep baseline fallback and model upgrade configurable.

**Acceptance:** synthetic learned signal/control, explicit vs weak conflict, cold/new viewer fallback, version reproducibility, failed fit finite prior fallback, repeated calculation unchanged on same inputs; holdout evaluation script/fixture and report actual sparse-data limitations.

### WP29 — Group prediction, eligibility and three ranking tracks

**Read:** ES §§6.5–6.6, 8.5, 10.4–10.6; WP28.  
**Scope:** pure/app recommendation output use case, eligibility/row formulas, recency and diversity.

- Group mean/min lambda=.5 configurable, include cold member prior, no hard dislike veto, reliable uncertainty penalty, discovery bounded novelty/acclaim/uncertainty/diversification, rewatch time since most recent member and exact-group secondary. Implement separate recommendation/Continue Watching classification, all-caught-up eligibility, new release transition, precise badges and positive evidence filter. Watch Later separate, no automatic pointer move.
- Deterministic candidate tie-break, explainable components, optional stable seed for shortlist exploration. Existing exact-group behavior remains exposure; group-specific residual deferred until adequate validation.
 
**Acceptance:** [10,2] vs [7,7] default favors balanced, solo invariant, configurable lambda, cold participant counts; unseen-by-some/new episode/caught-up status routing, existing partial rewatch continue, most recent member suppresses recency, unknown date not magically old, inaccessible/no-evidence absent/unverified and cost marked, bounded diversity and stable reproducible output. Corrections invalidate effective rankings.

### WP30 — Recommendation UI and final integration gate

**Read:** ES §§10.1, 10.5–10.7, 11.1; all previous status reports.  
**Scope:** Home rows, availability/seen badges, optional reasons and end-to-end user journey. No new model architectures.

- Connect Reliable Picks/Discovery/Rewatch and Continue Watching/Watch Later/service quick access with current exact ViewerSet; no duplicate album-like work cards within row, avoid redundant new tracks as feasible. Show grounded brief reasons/availability/cost and intended media/episode; no deceptive prediction as user rating. Handle empty cold/error/offline states while direct service launch remains usable.
- Document final build/run/setting paths, local backups/restore/export, extension setup and troubleshooting, provider matrix, limitations, configuration tuning and evaluation results. Set up regression suite and fixture commands.
 
**M5 acceptance:** reviewer can use actual Windows app to confirm viewers, launch/return, collect/restart/reconcile observations, correct preceding launch, search/watchlist and see appropriate availability, review individually, then get meaningful eligible recommendation rows with local fallback and correct group distinctions. Validate complete prior milestone gates and record outstanding unavailable/deferred provider capabilities; don't silently claim all services are implemented. No paid services without approval, no remote transport or unsupported protected playback access. Mark project complete only relative to verified MVP criteria and documented unsupported features.

## 8. Cross-cutting regression matrix and definition of done

The acceptance tables in ES §§5.3, 6.7, 7.8, 8.6, 9.7, 10.7, 11–12 are mandatory fixtures as applicable, not optional examples. Assign them to owning packages above; use pure unit fixtures for deterministic algorithms and temp SQLite DB integration for transactions/constraints. At milestone gates also run small end-to-end synthetic launch/observation/review scenarios plus separately documented physical Windows/provider tests.

| Concern | Unit/integration fixture | Real target verification |
| --- | --- | --- |
| Launch/window safety | Mock pre/post enumeration, ambiguity, timeout, state/recovery | Projector, primary fallback, non-owned Edge window preserved, authenticated playback/manual return, restart |
| Transport/security | Origin/token/size/version, duplicate/commit crash, cursor, queue bound/replay | Extension install + trusted profile, Edge worker lifecycle, verified launch tab vs unmanaged tab |
| Media/coverage | Gap/seek/rate/replay/compatible timelines, threshold counts | Actual source sample trace matched to visible playback, unsupported data recorded |
| Pointer/correction | Shared E11/E6, 15s confirmation, credits suggestion, causal rollback, unknown/excluded | Multi-viewer selection/return/correction on target UI |
| Imports | Explicit profile mapping, unknown, high-confidence dedup, ambiguity | Real supported provider export if available, no profile assumptions |
| Catalog | Offer scope, cache/quota, missing data and costs, no-evidence exclusion | Paid/available/restricted example offers per verified adapter, licensed/free plan |
| Ratings/models | Cycle/tie, historical scope, prompts/config, cold/behavior/group/recency | Real review/controller flow and sparse household evaluation only when data available |
| Privacy/ops | Schema/FK rollback, backup/restore/export, hidden secret fields | Actual Windows packaged SQLite/backup and safe browser profile independence |

A work package is done when its implemented scope, tests and documented manual gates match its contract; a failed/unverified required integration remains visibly blocked. No agent should equate "code compiled" with "streaming provider works." Product-level readiness refers to agreed design plus explicit work/validation, not already implemented functionality.

## 9. Validation performed when authoring this plan

The supplied DDL was executed on fresh local SQLite 3.55.0, creating 45 application tables, schema version 1; integrity_check returned ok and foreign_key_check returned no errors. A separate fixture verified nonempty and unique canonical set keys, foreign key rejection, concurrent domain launch records, null unknown attribution, event ID and stream-sequence duplicate rejection, guarded source/correction updates/deletes and valid/invalid correction/revocation targets. This validates DDL execution and selected structural constraints only. It does not validate the TypeScript repositories, actual Electron packaging, Windows window behavior, API coverage, provider observation or model quality. Those remain the work package gates above.

