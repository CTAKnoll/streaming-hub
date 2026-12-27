# Streaming Hub shared interfaces, data contracts and tests

**Implementation specification 1.0 · 27 December 2026 · Proposed for the integration lead**

## 1. Assignment

Build the shared TypeScript interfaces, runtime validators, deterministic examples, test doubles and acceptance tests that let separate agents implement the launcher, observation pipeline, catalog, review and ranking features in parallel. Deliver one small change at a time in the existing launcher repository. The first consumer should be able to import an interface, run a passing example with a fake, substitute a real implementation, and run the same assertions.

The engineering specification v1.0 (ES) governs behavior. The implementation plan v1.0 (WP) governs existing package acceptance and real-device gates. The SQL file is migration 001. Preserve it. The product specification v0.2 governs intent where ES has not superseded it. The technical review motivates the subdivisions below. This document specifies the handoffs and tests. It does not supersede product decisions, waive prerequisites for acceptance or authorize changes to provider access.

**Scope of this assignment.** Own the public signatures, examples, test harness, shared configuration, integration registration and cross-package tests. Feature implementers own their algorithms, adapters, queries, screens and module tests. Do not implement all 30 features, generate a repository for every table, add a service process, or create a second copy of the business logic inside a fake.

**Proposed implementation defaults.** The file names, test names, assignment sequence and choices marked *Proposed* below resolve details the existing documents leave open. Record adoption or a tested alternative in the relevant contract change. An unresolved storage, privacy or trust decision blocks only the affected live path. Pure fixture work can proceed.

### 1.1 Delivery order and handoffs

| Change | Produce and demonstrate | Work that can start against it |
|---|---|---|
| A · Foundation, alongside WP01 after WP00 | Map paths to upstream, strict compiler, test commands, common values, typed request registry, test factories and one passing viewer-selection example | WP02 infrastructure, WP03 picker and identity rules, WP04 supervisor research |
| B · Playback, before WP05 integration | Supervisor interface, scripted window outcomes, coordinator commands and notifications, selection and safe service targets | WP05 state machine and WP06 dashboard independently |
| C · Observation, before live WP09 | Shared wire schemas, recording policy, source and binding verifier, sample traces, fake transport, fault injection and SQLite test factory | WP07 server, WP08 worker, WP09 source adapter, WP10 ingest and WP11 interval logic |
| D · Evidence, during M2 | Local work resolver, interval and pointer types, correction commands, import records, transaction tests and minimal rating writes | WP12–19 pure rules, UI and adapter work |
| E · Catalog, before M3 parallel work | Mapping, offer and progress snapshots, clocked source fake, quota and row fixtures | WP20–23 mapping, filtering, watchlist and analytics |
| F · Reviews and predictions, in two increments before M4 and M5 | First rating graph, solver result and scripted comparison flow. Then evidence snapshot, prediction and card types | WP24–26 graph, solver and overlay. WP27–30 extraction, fit, ranking and presentation |

These are commits or small pull requests, not extra product milestones. Publish just the interfaces needed by the next consumers. Do not wait for F to begin M1. Unless a row explicitly discusses a fixture, “start” means an isolated implementation can begin. Sign-off still requires all applicable WP predecessors and gates.

### 1.2 Ownership and file boundaries

Use WP00’s directory map. The following paths are logical destinations. Keep existing equivalent locations.

| Location | Contents and owner |
|---|---|
| `src/domain/<area>/` | Pure values and rule signatures. Integration lead owns exported shapes. Feature agents own functions. No Electron, database or provider imports. |
| `src/application/ports/` | Narrow interfaces for queries, transactional writes, window supervisor, observation ingestion, sources and clock. Lead owns signatures. |
| `packages/protocol/` | Browser-safe wire schemas, versions, examples and inferred types. One maintainer for both extension and server. No imports from Electron or SQLite. |
| `src/main/`, `src/preload/` | Main-process composition, sender checks, validated handler registration and narrow preload methods. One integrator. |
| `src/infrastructure/`, `extension/`, `src/renderer/` | Real adapters, worker and screens. Each agent writes within its assigned module and tests. |
| `tests/fixtures/`, `tests/contracts/`, `tests/support/` | Shared immutable inputs, expected outcomes, reusable assertions, scripted fakes, temp DB and clock. Lead reviews changes to expected behavior. |
| `tests/integration/`, `docs/verification/` | Cross-module tests and sanitized evidence of actual runs. Integrator owns milestone results. |

The integrator also owns dependency versions, lockfile, migration numbering and common scripts. Agents submit per-package notes under `docs/verification/WPxx/`. Consolidate results in `docs/implementation-status.md`. Production imports must never resolve to a test adapter. Use explicit test composition and a build check for accidental imports.

## 2. Values and boundary rules

ES §§1–4, 11.6, 12.1–12.4. TypeScript excerpts describe the contract surface. Use runtime schemas at trust boundaries and infer the corresponding types. Do not maintain hand-written duplicate definitions for values already defined by schemas.

```ts
type Id<K extends string> = string & { readonly __kind: K }
type ViewerId = Id<"viewer">
type SetId = Id<"viewerSet">
type WorkId = Id<"work">
type LaunchId = Id<"launch">
type Ms = number
type Members = readonly [ViewerId, ...ViewerId[]]
type ViewerSet = Readonly<{ id: SetId, members: Members }>
type Attribution = SetId | null
type ErrorCode = "INVALID_INPUT" | "NOT_FOUND" | "BUSY" | "UNSUPPORTED"
  | "AUTH_REQUIRED" | "UNAVAILABLE" | "AMBIGUOUS" | "IO_ERROR"
  | "CANCELLED" | "INTERNAL"
type Result<T> = { ok: true, value: T } | {
  ok: false, error: { code: ErrorCode, message: string, retryable: boolean }
}
interface Clock { nowMs(): Ms }
```

- Use opaque UUIDs for app identities, including events. Distinguish source, provider profile, service profile, session, viewer and set IDs. Scope external keys by source namespace and account/library scope as applicable. Never use a label or URL as an internal ID.
- Use safe integer UTC milliseconds for instants, integer milliseconds for positions and durations, finite positive rates and runtimes, nonnegative sequences and positions. Compare monotonic times only within one stream and clock epoch. Ranges are half-open. Reject malformed values before coercion. Unknown is explicit. Zero position is valid.
- Normalize a nonempty selection by deduplicating IDs, sorting ordinally and serializing the complete array as JSON. Resolve the key and membership rows atomically. Existing archived memberships remain readable. Reject archived viewers for new selections. A solo is a set of one. Null attribution, excluded evidence and an empty selection have three different meanings.
- Derive the authenticated source in main. Never allow a web page, wire event or renderer to supply verified ownership, provider entitlement or arbitrary execution authority. Every external message has an input and output validator. Reject unknown fields on commands and wire messages. Return sanitized finite errors and typed notifications. Keep credentials, cookies, profile paths, raw page content and stack traces out of these responses and fixtures.
- Use immutable input snapshots and injected clocks and ID factories. A query that depends on time receives an explicit as-of time. Persist config and algorithm versions where the result must be reproduced. Store selection and DB-referenced settings in SQLite. Keep engineering thresholds in the versioned nonsecret config file. Give each setting one writable authority.

## 3. Application interfaces

### 3.1 Renderer and playback

ES §§4, 11.1–11.6. Define a single internal registry mapping a command name to a strict request schema, response schema and main-process handler. Expose named preload functions with return type `Promise<Result<T>>`. Main checks the sender, validates the request and current state, delegates, then validates and sanitizes the response. No renderer-selected channel, SQL, arbitrary path, raw launch URL, shell arguments or window handle. A caller cannot turn a query into a command.

| Surface | Minimum input → output | Owner and rejection case |
|---|---|---|
| `viewer.list/create/rename/archive`, `viewerSet.resolve/confirmCurrent/getCurrent` | Viewer ID and allowed fields, member IDs or set ID → viewer, canonical set or current selection plus confirmed status | WP03. Last valid selection is preselected on startup. Require explicit confirmation before launch. |
| `service.list/configure`, `display.list/select` | Known setting keys, service/display IDs → sanitized descriptors and capability states | WP03/04/06. Missing display gives primary windowed fallback. |
| `launch.start/return/status` | Service ID and optional resolved target IDs, or active launch ID for return → launch ID, state and safe status | WP05. Second start while active returns BUSY. A stale return cannot close a different window. |
| `correction.changeLastLaunchAttribution/excludeLastLaunch/undo` | Expected launch ID plus set for reassignment, or correction ID for undo → committed correction and current selection | WP14/15. Recheck latest correctable launch at commit. Reject a stale UI action. |
| `import.preview/start/status` | Service, selected provider profile, explicit assignment scope, preview or run ID → preview, job status and counts | WP16. No automatic household assignment from the profile. |
| `settings.get/setKnownKey`, `backup.create/list/restore`, `history.export` | Validated keys or snapshot ID → sanitized result or job ID | WP17. Main owns destination selection and explicit restore confirmation. |
| `media.search/detail`, `availability.refreshTarget`, `watchlist.list/add/remove` | Bounded query and cursor, or work ID and selected set where applicable → page, detail or saved state | WP20–22. Reject stale selection on mutations. Keep inaccessible saved titles. |
| `history.list/detail`, `analytics.query` | Viewer or exact set, time range, page bound and cursor → effective evidence and separated metrics | WP23. Never aggregate unknown observations into a personal report. |
| `review.start/chooseCategory/nextComparator/answer/end` | Explicit viewer, target, context, then session and presentation IDs → committed category, next card or terminal result | WP19/24–26. Reject another viewer’s answer or duplicate response. |
| `recommendation.getRows` | Current exact set and bounded row sizes → typed rows, explanations and availability | WP29/30. Empty or failed model state leaves service tiles usable. |

Publish scoped notifications for launch status, selection, job status, evidence invalidation, recording degradation and optional review offer. Include the relevant entity ID. Return an unsubscribe function. A notification prompts a fresh query. Never depend on observing a notification to reconstruct durable state.

**Window supervisor.** WP04 provides `listCandidateWindows`, `spawnProvider`, `awaitOwnedWindow`, `placeOwnedWindow`, `requestCloseOwnedWindow` and `observeOwnedWindowClosed`. Use ES §11.3 arguments. The returned owned-window reference is opaque and main-only. Recheck identity on each operation. Script verified, ambiguous, timeout, lost-display, process-reuse and manual-close outcomes. The coordinator alone serializes launch state, records transitions and restores the dashboard. A verified tab binding never authorizes an OS close. A browser process ID alone never establishes ownership.

**Service adapters.** Report independent `unverified | supported | unsupported` states for launch, media identity, observation by event type, seek, credits, import, availability and deep links. Separate a temporary failure from unsupported capability. A validated homepage launch works even when telemetry or catalog access is absent. Reuse the service profile for title launches.

### 3.2 Observation transport

ES §§5, 6.2, 11.5–11.6. WP07 owns browser-safe Zod schemas and inference. WP08 and WP10 consume the exact same version. The initial transport is bundled Socket.IO over WebSocket only on IPv4 loopback, default port 45435. Enforce known extension origin, explicit short-lived pairing, a revocable per-profile credential and authenticated reconnects. Bound unauthenticated resources and failed attempts. Limit a batch to 50 records and 128 KiB encoded by default. Test port conflict and reject non-loopback configuration. No production fake acknowledgments.

| Message | Input and output contract |
|---|---|
| `bridge:hello` | Authenticated version and capabilities → compatible version and status. *Proposed* include effective recording permission and policy revision in the response. |
| `bridge:claimLaunch` | One-use launch nonce and binding identifier, from the paired source → verified binding and validated provider target through the extension-controlled bootstrap. Never forward a nonce to a provider. |
| `bridge:events` | Proposed envelope `{recordingRevision: string, events: WireEvent[]}` → `{results: EventAck[]}` in input order. Reject invalid frames as a whole. Within valid frames handle each record independently. |
| `bridge:command` and result | Supported allowlisted action with current binding, stream and typed arguments → status. For seek validate the target, timeline and position. No generic navigation or evaluation. |

Common event fields are shown in §6.1. Define a strict discriminated union on `type`. Use one validated anchor for position, runtime, rate, player state and foreground status. Position, runtime and rate may be null. Use the DDL enumerations for player and foreground states. Preserve known context and explicit unknowns. Freeze exact optionality in the schema and publish one valid and one rejected fixture for each variant.

| Event types | Required semantics and additional payload |
|---|---|
| MEDIA_IDENTIFIED, MEDIA_CHANGED | Source item when known. A change carries previous and new source context. Metadata alone earns no coverage. |
| PLAY, RESUME, PAUSE, BUFFERING, PROGRESS | Anchor with state after the event. State changes bound the previous interval. |
| SEEK, RATE_CHANGED | Separate before/after position or prior/new rate, nullable where unavailable. No interpolation across a jump. |
| ENDED, NEXT_EPISODE, SKIP_CREDITS, CREDITS_MARKER | Recognized signal and relevant item context. Explicit marker position for credits. No inferred completion. |
| STREAM_CLOSED | Explicit termination. Disconnection alone cannot produce this event or ENDED. |

```ts
type EventAck =
  | { eventId: Id<"event">, result: "accepted" | "duplicate-identical" }
  | { eventId: Id<"event"> | null, result: "retryable" | "rejected-permanent",
      code: ErrorCode }
```

**Outbox.** Persist identity, sequence and content together before sending. Remove from pending delivery only on committed success or identical duplicate. Retain permanent rejection as a bounded diagnostic outside the retry loop. Retry transient failures with backoff and unchanged identity. Default bounds are 50,000 events, 64 MiB and 14 days. Report loss and sequence gaps without retaining arbitrary contents. A retry is never new playback.

**Proposed recording handshake.** Give WP07/08/10 the recording policy before collecting real observations. The hub owns global and service preferences. The worker caches the last authorized effective state per paired service for offline operation. Default unpaired or never-configured capture to off. Apply changes on connection and by an authenticated status update while connected. Show pending synchronization when disconnected. The hub rejects disabled collection before insertion. Define queued-before-disable handling explicitly. Proposed rule is a permanent policy rejection for unsent records from a superseded permission period, with only a loss counter retained. Carry an opaque permission revision in the batch envelope, separate batches by revision, and recheck on ingestion. Preserve accepted history. For an authenticated, authorized source retrying an already committed identical event, permit duplicate confirmation without recollection or new writes. Reconcile current preferences before resuming after restore. Test disable, re-enable, offline capture and restore. An offline worker cannot learn a changed setting instantly.

**Proposed binding persistence.** Keep a verified lookup from source, service profile and opaque binding ID to launch ID, with proof of the original successful claim and its lifetime. Persist before acknowledging a claim. Never persist the nonce or credential in observation data. Test a first delivery after hub restart and an unrelated tab using the same profile. If the relationship cannot be verified, preserve authorized playback with unknown attribution. Reject a cross-source identity claim. Decide the durable backing before live WP09. If existing records cannot represent it unambiguously, submit an ordered migration for review. Do not edit 001.

## 4. Evidence contracts and write ownership

ES §§3, 6–7, 12. Separate wire input, verified source context, durable facts and effective query results. The extension never supplies a household viewer set. The authenticated connection supplies source identity. Main assigns receipt time, resolves the stream, verifies any binding and selects the session. Keep these decisions outside the immutable client content used for retry comparison.

### 4.1 Shared domain values

The following are minimum cross-package values. Local records may include additional fields required by ES and the DDL. Unresolved source information stays available until a safe mapping exists.

```ts
type SourceRef = Readonly<{ namespace: string, scope: string, key: string }>
type Target = Readonly<{
  scopeWorkId: WorkId                 // movie or parent series
  editionId: Id<"edition"> | null
  timelineId: Id<"timeline"> | null
  positionMs: Ms | null
}> & (
  | { workId: WorkId, source: SourceRef | null }
  | { workId: null, source: SourceRef }
)
type EffectiveAssignment = Readonly<{
  viewerSetId: Attribution, included: boolean
  attributionCorrectionId: Id<"correction"> | null
  inclusionCorrectionId: Id<"correction"> | null
}>
type PlayedInterval = Readonly<{
  timelineId: Id<"timeline">, startMs: Ms, endMs: Ms, activeMs: Ms
  fromEventId: Id<"event">, toEventId: Id<"event">
  assignment: EffectiveAssignment
  foreground: "foreground" | "background" | "unknown"
}>
type PointerKey = Readonly<{ viewerSetId: SetId, scopeWorkId: WorkId }>
type PointerChange = Readonly<{
  key: PointerKey, previous: Target | null, next: Target | null
  expectedTransitionId: Id<"transition"> | null
  reason: "confirmed_playback" | "shared_advance" | "manual"
        | "import_seed" | "correction" | "mapping_resolution"
  cause: { kind: "event" | "correction" | "import" | "assertion"
                | "manual" | "mapping", id: string }
  launchId: LaunchId | null
}>
```

Use narrow ports between producers and consumers. The example below defines the call direction. Generic parameters stand for concrete inferred schemas or feature types supplied once during composition. Implement only the operations used by that feature. A repository method can report a validation failure by throwing a typed transaction error that forces rollback. Convert it to a sanitized result outside the transaction.

```ts
interface UnitOfWork<Tx> {
  // Synchronous only. Forbid a Promise result in the implementation.
  write<T>(operation: (tx: Tx) => T): T
}
interface IngestionPort<VerifiedSource, ValidBatch> {
  accept(source: VerifiedSource, batch: ValidBatch): Promise<readonly EventAck[]>
}
interface EvidenceRules<OrderedAnchor, Policy, PointerContext> {
  intervals(anchors: readonly OrderedAnchor[], policy: Policy):
    readonly PlayedInterval[]
  propose(context: PointerContext, intervals: readonly PlayedInterval[],
          policy: Policy): readonly PointerChange[]
}
interface PointerWriter<Tx> {
  apply(tx: Tx, changes: readonly PointerChange[]): void
}
interface RowQuery {
  getRows(viewerSetId: SetId, asOfMs: Ms, limitPerRow: number):
    Promise<Result<readonly Row[]>>
}
```

Only the bridge authentication code can construct the verified source context. Transport parsing returns a result per record so malformed items in an otherwise valid envelope never reach domain code. The bridge merges validation failures with ingestion results in original order. The async ingestion boundary wraps a sequence of synchronous transactions. Expose no transaction handle on that interface. Reject thenables before commit and test that rejected callbacks leave no writes. Never let a transaction-scoped repository escape its callback.

**Identity in M2.** WP10 exposes a minimum local mapping query, `resolveSource(source, asOfMs)`, returning unresolved, partial or resolved identity, source-local or compatible timeline, order if known and provenance. Supply one movie and a two-episode series as fixture mappings. Include provenance on every mapping row, even for synthetic data. A real mapping requires reliable evidence. WP20 adds remote lookup and mapping revisions through the same interface. Preserve source facts on remapping. With no reliable scope work ID, keep the evidence, skip canonical pointer and rating writes, then reconcile only safe effects after resolution. Never merge cuts solely by runtime or titles by similarity.

### 4.2 One committed write per accepted event

WP02 exposes a synchronous transaction callback and typed repository operations scoped to its lifetime. One main-process owner enables foreign keys, WAL, durable commits and a bounded busy timeout. Run migration 001 once on an empty database using its own transaction. Check version, integrity and foreign keys. No async provider work inside the write transaction. Keep the underlying connection, transaction handle and generic SQL private.

1. WP10 validates structure, authenticated ownership, recording permission and binding. Use stream identity scoped by source, independent of socket ID. Compute the digest over consistently serialized accepted source content. Exclude receipt time, retries and mutable derived interpretation. *Proposed* sort object keys recursively, preserve array order, retain explicit nulls and compare UTF-8 JSON using one shared implementation. Test key reordering, changed values and different authenticated owners.
2. Inside the serialized write, recheck current authorization and both uniqueness keys, event ID and (stream, sequence). The same owner, IDs, sequence and content yield duplicate-identical. A conflict on either key permanently rejects without overwrite. A failed transaction gives no success acknowledgment.
3. Resolve stream, source item, timeline, viewing segment and verified launch association. Insert the new fact and retain provenance. A change of item or reliable replay after end opens a new viewing session. A simple seek does not.
4. WP11 supplies valid intervals and WP14 supplies effective assignment. WP12 computes confirmation and WP13 supplies group effects. Apply all applicable pointer changes, full previous/next transitions and current projections **inside this same transaction**. Check keys and expected prior transition. Re-evaluate stale proposals, preserving later independent or manual intent. A newly accepted event may have zero pointer effects.
5. Commit, then acknowledge and notify. A retry after commit cannot create another pointer change. Reconstruct pending confirmation from valid evidence after restart. Never use a post-commit subscriber to persist required pointer changes.

**Late media boundary.** *Proposed* use a stable source segment key where the adapter can prove one, with its exact wire representation reviewed in C. Otherwise preserve the initial session association as received and compute effective segment membership from ordered evidence. Leave ambiguous spans unattributed and uncredited until justified. All consumers, including session corrections, must use the same effective membership query. Never update an accepted event to repair a late boundary. Resolve how stable session-targeted corrections survive remapping before allowing those writes. The acceptance case is OBS-04 below.

### 4.3 Pure rules and related commands

| Producer → consumer | Input → output and invariant |
|---|---|
| WP11 → WP12/14/23 | Ordered anchors plus effective boundaries → intervals. Typical cadence 5 s, maximum gap 15 s. Require positive plausible movement within max(500 ms, 10% expected advance). No bridging a lost sequence, seek, incompatible timeline, clock reset or unknown rate. |
| WP11 → WP19/23/27 | Intervals, runtime and release scope → unique coverage, played content time, active time, measured count, started and series status. Count n traversals only when at least 90% has multiplicity ≥ n. Null count for unknown runtime. Started at min(60 s, 5% of known runtime), otherwise 60 s. Keep asserted and measured evidence separate. |
| WP12/13 → WP10/14 | Current key, confirmed target, pending evidence, comparable solo pointers and cause → proposed changes. Require 15 validated active seconds after a seek or new target. Pause suspends. Another seek resets. Manual edits are explicit. Solo playback never moves a group. Shared playback never rewinds an ahead solo. |
| WP13 → WP22/23/29 | Stored target, applicable terminal hints and known episode order → suggested target, reason and uncertainty. Tail default 15 s capped at 10% of runtime. Do not write a suggestion, silently skip an unavailable episode or infer completion. |
| WP14 → WP15/16/23 | Stable target and one operation → committed correction and effective result. Assign, exclude, include and revoke are distinct. Select latest active action per dimension by ledger order. Support launch, viewing, stream or anchored range, event, import run/record and manual assertion. Undo references an action. |
| WP16 → WP11/14/23 | Import run, source scope, identity, row number, revision digest, explicit attribution and reported facts → matched, distinct or ambiguous result. Keep revisions and links. A unique local match retains local attribution and exclusion. Ambiguity adds no viewing. Only credible explicit progress can initialize an absent pointer. |
| WP17 → administrator | Quiesce writers for restore, validate a separate snapshot, retain a verified pre-restore copy, replace while closed, reopen and verify. Failure leaves a usable original. Separate portable export from database backup. Exclude secrets and browser profiles. |

WP14 owns the correction transaction. Append the action, reconcile only causally affected changes through the shared WP12 writer and update remembered selection only for immediate reassignment. A late associated event inherits the launch correction. Preserve later manual or unrelated changes and explicit raters. If evidence is insufficient for a safe reversal, flag the ambiguity. Invalidate derived results after commit. WP16 uses the same writer for import seeding. Keep manual assertions under one command owner.

## 5. Catalog, reviews and recommendation handoffs

ES §§8–10. Consumers may use fixed DTOs until their real producers pass. Keep shapes small and explicit. Do not let UI authors independently decide whether a title qualifies.

```ts
type OfferDecision = Readonly<{
  offerId: Id<"offer">, serviceId: Id<"service">
  access: "confirmed" | "unverified" | "inaccessible" | "no_evidence"
  cost: "included" | "free" | "additional" | "unknown"
  price: { minorUnits: number, currency: string } | null
  reason: string, asOfMs: Ms
}>
type Prediction = Readonly<{
  viewerId: ViewerId, workId: WorkId, editionId: Id<"edition"> | null
  score: number, uncertainty: number
  basis: "prior" | "personal" | "explicit" | "fallback"
  version: string
}>
type RowCard = Readonly<{
  workId: WorkId, intended: Target | null, offers: readonly OfferDecision[]
  seenBySome: boolean, inProgressForSome: boolean
  reasons: readonly string[]
}>
type Row = Readonly<{
  kind: "continue" | "watch_later" | "reliable" | "discovery" | "rewatch"
  cards: readonly RowCard[]
}>
```

| Public operation | Required contract |
|---|---|
| WP20 metadata lookup and WP21 offer evaluation | Scope input by work/edition/episode, source, connected service, region, entitlement and observation/expiry time. Return decisions per offer. A positive unverified offer may qualify. Known denial and no evidence do not. Cost and confidence are independent. Keep validated launch targets private to main. |
| WP21 refresh and WP22 search | Use a clocked source, bounded pages, request coalescing, atomic credit reservation before calls, retained cursors and backoff. Return lightweight candidates and lazy detail. A timeout or partial listing cannot erase positive records. Watch Later is keyed by exact set and work. |
| WP23 progress and WP29 routing | Return personal started/completed/caught-up states, uncertainty, exact-set intent and suggested target. Any unseen → eligible new tracks. All started with unfinished viewer → Continue. All completed/caught up → Rewatch. Active partial rewatch may also continue. Never invent completion from missing metadata. |
| WP19/26 review flow | Store explicit viewer, work, edition, automatic/manual origin and progress snapshot. Commit category immediately. One optional offer per return with independent viewer choices. Consume semantic milestones prospectively. Count presented cards including skipped cards against the default limit of three. |
| WP24 effective graph | Input viewer, movie/series pool, category, cutoff and judgments → stable node IDs, directed weighted edges and evidence counts. Divergent editions split per viewer. Omit ambiguous duplicates and self-edges. Latest decisive direction wins. Skip never reverses. |
| WP25 fit and selection | Graph, parameters and as-of → strengths, tie groups, convergence, uncertainty, provisional status and optional displayed scores. Selector receives eligible unoffered nodes, prior presentations, cooldown and metadata → next card or none. Follow ES §§9.4–9.6 exactly. Never train on displayed quantiles. |
| WP27 → WP28 | A feature snapshot carries viewer/type, cutoff, evidence digest, config and feature versions, stable vocabulary, metadata revisions, sparse rows, weighted category/weak labels and active edges. One bounded weak label per target. Excluded and unattributed data supplies no personal label. |
| WP28 → WP29 → WP30 | Return predictions with finite score and uncertainty in [0,1]. Failed fit uses prior fallback. Group score is (1−λ) × mean + λ × minimum, default λ = 0.5, including cold viewers. Use ES §10.6 for ranking. Send cards with grounded reasons and per-offer badges to the renderer. |

**Proposed reproducibility rule.** Use evidence available at the cutoff, including receipt/commit time, applicable revisions and corrections. A later import of an older viewing must not enter an earlier training split. Freeze features and ordering at the cutoff. If prior metadata cannot be reconstructed, mark that evaluation unavailable. Use one explicit intercept in WP28 and omit the duplicate constant feature. Compare general-prior, category-only and richer baselines on the same split. Report sample size and uncertainty.

## 6. Test system

### 6.1 First executable trace

Use stable aliases in fixture authoring and resolve them to valid deterministic IDs in a factory. Use only synthetic media, service profiles and credentials. This is the first wire event of fixture OBS-01. The test context wraps each event in its own batch with `recordingRevision: "fixture-enabled-1"` and supplies a paired source, recording enabled, a verified binding for Alice’s solo set, a known E6 mapping, runtime 1,200,000 ms and no initial pointer. Do not put those trusted decisions in the message.

```json
{
  "protocolVersion": 1,
  "eventId": "00000000-0000-4000-8000-000000000001",
  "streamKey": "synthetic-player-1",
  "sequence": 1,
  "occurredAtMs": 1800000000000,
  "clockEpoch": "epoch-1",
  "monotonicMs": 0,
  "launchBindingId": "00000000-0000-4000-8000-000000000099",
  "sourceMedia": { "key": "synthetic-episode-6", "kind": "episode" },
  "type": "PLAY",
  "payload": {
    "positionMs": 0, "runtimeMs": 1200000, "rate": 1,
    "state": "playing", "foreground": "foreground"
  }
}
```

Create events 2, 3 and 4 by copying the event, changing the last UUID digit and sequence to the event number, using PROGRESS and advancing all three time/position fields by 5,000 ms per step. Keep the binding, item, clock epoch, rate and state constant. Use separate deliveries so a fault can be injected on event 4.

| Delivery | Durable state visible after commit | Expected client observation |
|---|---|---|
| 1–3 | Three facts, two intervals, 10,000 ms active, no pointer | Three accepted responses |
| 4, fail immediately before commit | Three facts, no transition or pointer | No success. Keep 4 pending. |
| Retry 4, terminate after commit before response | Four facts, one session, one transition, solo E6 pointer at 15,000 ms | No response. Keep 4 pending. |
| Reopen and resend 4 unchanged | Same counts and pointer. 15,000 ms unique coverage, measured count 0, started false | duplicate-identical. Remove 4 from pending. |
| Reuse event 4 ID with altered position, then try another ID at sequence 4 | No mutation in either case | Two permanent rejections |

Repeat with null binding and an unmanaged stream. Source intervals survive, no personal coverage or pointer exists. Also run a clean control without faults. Compare durable facts, effective results and transitions across control and recovery, ignoring only generated receipt times and equivalent opaque ID allocation.

### 6.2 Reusable tests and fakes

Choose the existing runner where possible. WP01 establishes the scripts. The test code below illustrates the boundary between assertions and a driver. The local driver owns setup, seed data and cleanup. The same behavior must be observable through a fake or the actual adapter.

```ts
interface ViewerSetDriver {
  resolve(ids: readonly ViewerId[]): Promise<Result<ViewerSet>>
  close(): Promise<void>
}
async function checkViewerSet(
  make: () => Promise<ViewerSetDriver>, alice: ViewerId, bob: ViewerId
): Promise<void> {
  const d = await make()
  try {
    const [ab, ba, single, empty] = await Promise.all([
      d.resolve([alice, bob]), d.resolve([bob, alice, bob]),
      d.resolve([alice]), d.resolve([])
    ])
    if (!ab.ok || !ba.ok || !single.ok) throw Error("valid selection failed")
    if (ab.value.id !== ba.value.id || ab.value.id === single.value.id)
      throw Error("unstable set identity")
    const expected = JSON.stringify([alice, bob].sort())
    for (const set of [ab.value, ba.value])
      if (JSON.stringify(set.members) !== expected) throw Error("wrong members")
    if (empty.ok || empty.error.code !== "INVALID_INPUT")
      throw Error("empty selection must fail")
  } finally {
    await d.close()
  }
}
```

Register this case twice, once with an in-memory test implementation and once with the actual application service backed by a fresh migrated SQLite file. The SQLite-specific suite additionally checks row counts, constraints, rollback and reopening. A fake is allowed to return scripted outputs. Never generate expected results by calling the production algorithm under test.

| Test support | Required behavior |
|---|---|
| Fixed clock and IDs | Advance wall and monotonic clocks separately. Restart an epoch. Set as-of time, seed and policy version. No sleeps for deterministic tests. |
| SQLite factory | Unique temporary directory and file per test, actual 001, foreign keys on, explicit close/reopen and cleanup. Use disk-backed files for crash, WAL and restore checks. No user database. |
| Fake supervisor | Queue harmless snapshots, timeouts, late windows, display changes and return callbacks. Log requested effects for negative assertions. |
| Fake extension and hub | Persist queue across worker recreation, reorder/drop/duplicate frames and responses, switch binding, reject a revoked source. Use the real schema at both ends. |
| Scripted provider and catalog | Declare capabilities independently, serve sanitized observations and deterministic pages. Record request counts, partial results, quota denial, retry timing and unavailable sources. |
| UI and model drivers | Fixed rows, keyboard/controller events, scripted card responses, cold predictions and failed fits. Verify focus restoration, actual commands and absence of unwanted writes. |

For each assertion group provide a stable case ID, owning WP, ES section, setup, ordered inputs, expected output, forbidden effects and test tier. Keep these in test names and fixture files. A separate test management service is unnecessary. Never let tests change a shared fixture object. Use a new instance per case. A test-only injected failure before commit checks rollback. A separate process termination and reopen test verifies crash behavior.

### 6.3 Acceptance inventory

These are the minimum shared cases. Implement every applicable row of ES §§5.3, 6.7, 7.8, 8.6, 9.7, 10.7 and the ES §§11–12 checks as named tests or explicit hardware checks. Use the case IDs as prefixes with descriptive suffixes. One test may cover several clauses when it asserts each outcome. The WP owner supplies additional algorithm and failure cases.

| ID · WP | Input or fault | Required assertions |
|---|---|---|
| CORE-01 · 01–03 | Reversed/duplicate members, empty selection, archive and reopen | Canonical ID, no empty group, membership retained, archived person unavailable for new selection |
| CORE-02 · 01–02 | Unknown request, arbitrary URL/path, invalid config, broken migration | No privileged effect, sanitized error, original DB recoverable, no silent reinitialization |
| WIN-01 · 04–06 | PID exits, existing unrelated window, cancel before creation, timeout, repeated return, projector loss, crash | No unowned close, single admission, bounded recovery, visible dashboard and focus, no fabricated media end |
| OBS-01 · 08/10/12 | Trace in §6.1 and both failure points | Exact counts, correct acknowledgement and pointer, no duplicated playback |
| OBS-02 · 07–10 | Wrong origin, pairing, version, revoked source, extra fields, batch/frame limit, one malformed member in a valid batch | Unauthorized frames write nothing. Valid siblings of a bad event retain individual outcomes. Test limits exactly and one over. |
| OBS-03 · 08–10/17 | Hub offline, worker restart, overflow, opt-out, older backup, reconnect | Stable retry IDs, bounded queue, observable gaps, no collection against current policy |
| OBS-04 · 09–11/14 | Sequence 10 E6, 12 ambiguous, then 11 E7 boundary. Compare ordered input and restart before 11 | No cross-episode interval or raw update. Equivalent effective results after full evidence. Missing 11 leaves a gap. Delayed bound event inherits launch correction. |
| OBS-05 · 09/10/20 | Two tabs in same profile, unknown title, later verified mapping | Only verified tab inherits launch. No invented work ID or canonical pointer. No duplicate evidence after mapping. |
| TIME-01 · 11 | Runtime 100,000 ms. First half twice, two disjoint 45% spans, two full traversals | Counts 0, 1, 2 respectively. Never combine incompatible cuts. Unknown runtime yields unknown measured count. |
| TIME-02 · 11–12 | 2× for 15 active seconds, pause after 10 then resume for 5, gap over 15 s, epoch reset and background | 30 s content at 2×. Pause adds zero active time. No bridging invalid gaps. Valid background playback counts. |
| PTR-01 · 12–13 | Seek 30:00 → 90:00 then close, confirm after 15 s, second seek at 10 s | Retain 30:00 on close. Confirm 90:15 at 1×. Second seek restarts confirmation. |
| PTR-02 · 13 | Alice E11, Bob E6, pair finishes E6. E7 autoplay 5 s then repeat case with 15 s. Bob later reaches E9 solo | E7 suggested at 5 s with pair still on E6. At 15 s pair and Bob advance to E7+15. Alice stays E11. Later solo leaves pair unchanged. |
| FIX-01 · 14–15 | Reassign preceding three-episode launch, exclude, reassign, undo, overlap a stream range, inject write failure | Assignment and inclusion independent, no raw edits, later manual pointers and explicit raters preserved, full rollback on failure |
| IMP-01 · 16 | Shared profile, identical re-import, revised row, ambiguous match, unique excluded match, absent and present pointer | Unknown by default, one identity with revisions, no duplicate/resurrected count, only absent pointer seeded |
| OPS-01 · 17 | Backup, corrupt copy, failed restore, successful restore, export inspection | Old DB usable on failure. Source counts, transitions and references round-trip. Export excludes secrets and private profile locations. |
| CAT-01 · 18/20–22 | Ambiguous cut, denied subscription plus rental, unverified episode, disconnected local library, no positive evidence | No unsafe merge. Badges independent. Only qualifying offers selectable. Public listing cannot prove local access. Watchlist survives. |
| CAT-02 · 21–23 | Identical searches, partial result, outage, two jobs racing for last credit, shutdown backlog | One required lookup, no mass denial, no overspend or recovery burst. Measured, imported and declared metrics stay distinct. |
| REV-01 · 19/24–26 | Cancel after category, skip, reversal, cycle, disconnected nodes, split and re-collapse editions, three milestones | Preserve explicit evidence. Liked singleton 9.0, ordered pair 8.5/9.5, ties equal. Finite or provisional fit. One automatic offer per return. |
| REC-01 · 27–30 | Cold member, repeated samples, later import, failed fit, divergent editions, same frozen seed | No future leakage, one bounded weak label, no excluded labels, finite prior fallback, reproducible rows |
| REC-02 · 23/29/30 | Scores [1, 0.2] vs [0.7, 0.7], λ = 0.5, new episode, partial group rewatch | 0.4 vs 0.7, solo unchanged. Recompute route on release. Active rewatch can continue. No pointer write. |

For numerical code, test analytic gradients against small finite differences, convergence limits, ties and finite fallbacks. Use fixed tolerances recorded in the fixture. Compare counts, keys, milliseconds and decisions exactly. Do not use an approximate tolerance for a 15,000 ms confirmation threshold. Add 14,999 / 15,000 / 15,001 ms and 89,999 / 90,000 / 90,001 ms coverage boundary cases for a 100,000 ms runtime.

## 7. Running tests and releasing a contract

### 7.1 Commands to establish in WP01

These are required script behaviors for the target repository. The upstream project may not provide them yet. Retain the plan’s four standard commands. A contract-only filter is a proposed convenience.

| Command | Scope and pass condition |
|---|---|
| `npm run typecheck` | Strict compilation of app, extension, inferred schemas, fakes and test drivers. No unchecked adapter cast to force conformance. |
| `npm run test:unit` | Pure rule tests, runtime validators and reusable suites with fakes. Offline, deterministic, no Windows, live account or external API. |
| `npm run test:integration` | Real SQLite, controlled local transport, real handlers and failure/reopen cases implemented so far. No production profile, remote provider or real credentials. |
| `npm run test:contract` | Proposed filter over the same registered suites. Run a named family such as OBS or PTR against each available implementation. No copied assertions. |
| `npm run build` | Build app and extension as applicable, verify production wiring excludes fakes, and preserve upstream license and notices. |

A failing required assertion returns a nonzero status. Report case ID, fixture, driver, expected versus actual result and a sanitized reproduction command. Contract tests should be runnable individually and together in any order. Give concurrent jobs separate worktrees, data directories, DB files and isolated loopback endpoints. Override ports only in tests. Keep the production listener’s fail-closed behavior.

### 7.2 Handoff and change control

1. Publish the producer and consumer imports, accepted and rejected examples, fixture IDs and a command that passes against the fake. Document the exact files a worker owns and which common files remain with the integrator.
2. Mark the boundary **ready for isolated work** when both sides compile against the same named interface, the fake passes and a deliberately wrong response fails the test. This label says nothing about actual provider support.
3. Feature agents implement their side without editing shared expectations. Record new edge cases as failing examples first. For a breaking change, pause only affected consumers, agree on a revised contract, update both sides and rerun all consumers. Preserve old persisted data and pending outbox contents. Version incompatible wire changes, retain a decoder or explicit upgrade path, and never silently discard queued events.
4. Mark **integrated** when the real implementation passes the shared assertions and its storage, transport or UI integration tests. A skipped real driver must be visible in the report. Keep hardware evidence separate.
5. Mark **verified on target** only after the applicable controlled manual run. Record date, build, environment, service, capability, observable outcome, limitations and reproduction steps. Use supported, unsupported, blocked or unverified as appropriate. No secrets or raw household traces.

**Suggested worker handoff**

> Implement the assigned portion of WPxx at the named contract revision. Read the listed ES clauses and fixtures. Change only the assigned module, its tests and your verification note. Use the provided fake for unfinished peers. Run the supplied commands and report fixture IDs, observed results, unverified capabilities and any incompatible requirement. Do not weaken a shared assertion or change the wire format to make a local test pass.

### 7.3 Real acceptance remains separate

| Gate | Evidence that cannot be supplied by a fake |
|---|---|
| M1 · WP06 | Packaged SQLite opens on Windows. Verify the actual display/projector, unrelated Edge window, user-completed sign-in, playback, return and profile persistence across restart. |
| M2 · WP19 | Real Edge worker lifecycle, tab isolation, durable playback observations from at least one commercial service, and tested backup/restore. Document Plex deferral separately when necessary. |
| M3 · WP23 | Verify the chosen data sources, permitted retention, free quotas, actual tier/cost examples and real launch fallback. |
| M4 · WP26 | Controller review, independent viewer responses, cancellation and milestone coalescing. |
| M5 · WP30 | Full Windows journey and local fallback. State actual sample size and limits of any evaluation. |

### 7.4 Definition of done for the shared system

A boundary is complete for handoff when it has a named owner, a single exported shape, runtime checks where needed, a valid and adverse example, a deterministic test command, a fake for unfinished dependencies and an explicit list of remaining real checks. Completion of the overall test system requires a traceable owner and outcome for each applicable ES fixture, no production dependency on test code, and a reproducible report that distinguishes fake, integrated and target results.

**First pull request.** After WP00, deliver A with the viewer-set example, one rejected IPC request, an isolated test directory and the standard scripts. Register the SQLite-backed version when WP02–03 land. The first cross-package integration target is OBS-01. A worker implementing interval logic should be able to reproduce its expected outputs without opening a browser.

## Validation of the examples

During specification review, a temporary SQLite harness exercised migration 001 and the storage portion of OBS-01. Abrupt writer exit before commit left three facts and zero pointer transitions. Exit after commit left four facts, one transition and an E6 pointer at 15,000 ms. The harness classified an identical retry and both identity conflicts without additional writes. A separate execution of the viewer-set assertion accepted a correct in-memory driver and rejected three faulty drivers. These checks validate the examples and anticipated storage outcomes. They do not run the forthcoming TypeScript application, extension, transport or hardware integrations.

## Reference index

| Existing source | Authoritative material to reuse |
|---|---|
| `streaming_hub_engineering_spec.md` v1.0 | §§1–4 boundaries and identities, §§5–7 protocol and evidence, §§8–10 offers and scoring, §§11–12 lifecycle and storage, §§13–15 verification and decisions |
| `streaming_hub_schema.sql` | Executable migration 001, table names, constraints, event and operation vocabularies, immutable guards |
| `streaming_hub_implementation_plan.md` v1.0 | §§1–2 repository workflow and dependencies, §§3–7 WP scopes, §8 regression matrix |
| `streaming_hub_project_spec.md` v0.2 | Product intent and milestone priorities, subject to the superseding ES decisions |
| `streaming_hub_technical_review.md` | Proposed package subdivisions, integration ownership and concurrency recommendations |
