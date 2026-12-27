# Personal Streaming Hub — Engineering Specification

**Version:** 1.0 (implementation specification)  
**Date:** 2026-12-26  
**Product requirements:** `streaming_hub_project_spec.md`, version 0.2.  
**Status:** High-level design approved; implementation can begin in the dependency order of the companion work plan. Reference schema validated. Actual Windows and provider integration capabilities require the explicit validation gates in the plan. No application has been implemented.

The product specification remains the source of product intent except where this document explicitly records a subsequently agreed superseding decision (notably the revised positive-evidence availability filter). This document translates it into implementable engineering contracts. Companion files: `streaming_hub_schema.sql` (reference migration 001) and `streaming_hub_implementation_plan.md` (bounded work packages and acceptance gates). Start with the plan, and load only the spec sections and schema tables named by the active package. “MUST” denotes a requirement, “SHOULD” denotes a default that can be departed from with a documented justification, and “MAY” denotes optional behavior. Draft engineering defaults are subject to a proof of concept and review. Unresolved sections are not authorization to invent behavior.

## 1. Architecture and constraints

### 1.1 Agreed architecture

- A modular monolith: one Electron application, with browser-based streaming playback outside the renderer.
- Reuse the upstream HTPC Kiosk Launcher at the pinned commit in the product specification. Build from source and preserve its MIT license.
- Use strict TypeScript for new code; migrate upstream JavaScript incrementally. Use Node.js for application logic and SQLite for local persistence. Python is permitted only for isolated machine-learning integrations if subsequently justified.
- Target one Windows PC and a single household initially. Avoid unnecessary infrastructure, networking, accounts or synchronization. Do not encode a single household machine or one active playback session as a fundamental database/domain limitation.
- Target one active hub-managed provider launch in the MVP. Enforce this in application policy, not through a global singleton constraint in the storage or domain model.
- Do not embed streaming sites, implement custom DRM, acquire credentials or intercept protected media bytes. Use normal browser profiles and provider playback.
- The application remembers the most recently selected viewer set locally and asks the user to confirm or change it at startup.
- Provider support is capability-based. Valid launch-only services must remain usable. Initial configured services: Amazon Prime Video, Crunchyroll, Hulu, Apple TV, Netflix, Plex. Capability claims require verification on the actual target machine.
- The browser extension may collect observations outside hub-owned launches, but must mark their viewer attribution unknown. Support future correction of attribution as part of the data model; a minimal preceding-launch reattribution/exclusion interface is included; granular history editing is deferred.

### 1.2 Component boundaries

| Component | Responsibility | Prohibited responsibility |
| --- | --- | --- |
| Renderer | Dashboard, settings, viewer selection, reviews, analytics presentation | Direct database access, raw browser credentials, arbitrary OS execution |
| Preload / IPC | Typed, validated requests and responses; narrowly scoped notifications | Exposing generic filesystem, shell, database or Node execution |
| Application services | Use case orchestration, application policy, transactions | UI rendering or provider-specific DOM selectors |
| Domain modules | Identities, sessions, attribution, progress, preference and recommendation rules | Electron APIs, provider networking, database driver imports |
| Persistence | SQLite repositories, migrations, transactional writes, backup/restore | Product policy decisions |
| Playback adapters | Service launch, media identification and optional service-specific capabilities | Assigning household viewers or computing preference metrics |
| Observation bridge | Extension protocol, authentication, validation, buffering integration | Direct writes bypassing ingestion use case |
| Catalog integration | Canonical media mapping, metadata and offer retrieval | Treating unknown availability as confirmed |
| Analytics / recommendation | Deterministic derived metrics and model/ranking policies | Mutating raw evidence or independent resume pointers |

Dependency direction: renderer → preload/IPC → application services → domain contracts. Storage, system, and provider adapters implement contracts defined at the application/domain boundaries. Dependencies must not flow from domain modules back to UI or infrastructure. The main process owns composition and process lifecycle.

Provisional repository organization:

```text
src/
  main/                    # Electron composition and lifecycle
  preload/                 # typed bridge
  renderer/                # UI
  application/             # use cases; repository/adapter ports
  domain/                  # pure types, rules, algorithms
  infrastructure/
    sqlite/                # repositories and migrations
    playback/              # Windows + browser lifecycle
    providers/             # provider-specific implementations
    observation/           # local transport server
    catalog/               # metadata and availability sources
packages/
  protocol/                # shared extension/server runtime schemas
extension/
  background/              # service worker, transport, outbox
  content/                 # narrow provider-specific observations
tests/
  unit/
  integration/
  fixtures/
```

This layout is an implementation default; adapt to upstream's existing structure rather than introducing a large rewrite solely to match directory names.

## 2. Storage and source of truth

Use a single local SQLite application database. Maintain schema versions and ordered migrations. Open SQLite from the main process/infrastructure only. Raw observations, imports, ratings, pairwise judgments and correction records are preserved as source evidence. Corrections supersede or reattribute source evidence without silently rewriting or discarding it.

### 2.1 Data authority

| Data | Authority | Persistence policy |
| --- | --- | --- |
| Viewer and service configuration | Current configuration | Persist mutable state |
| Viewer-set membership | Canonical immutable identity | Persist |
| Launch and viewing session identities | Recorded lifecycle/source facts | Persist |
| Playback observations | Original accepted events | Append-only, idempotent ingestion |
| Attributions and corrections | Recorded assignments and superseding instructions | Preserve history |
| Imports and rating/comparison judgments | Original source records and historical decisions | Preserve history |
| Resume pointers | Current intentional resume state | Persist independently of coverage |
| Viewing counts, behavior metrics | Derived from current effective evidence | Compute on demand by default |
| Recommendation results | Derived from evidence, model and availability | Compute on demand by default |
| Model artifacts/version metadata | Explicit model training outputs | Persist when required for reproducibility |

Non-authoritative caches MAY be introduced after performance measurement. They must be invalidated when relevant evidence, configuration or algorithm versions change. They must not become the only copy of information needed to rebuild an answer. Do not implement event sourcing for ordinary settings merely for consistency with playback events.

Resume pointers are explicit user/application state, not evidence of watched intervals. Persist changes atomically with the relevant accepted observations when the application decides to advance a pointer; an observed seek, a restart signal or an unknown completion must not automatically imply the same update for all participants. Detailed pointer algorithms are specified in §6.

The media database MUST NOT store provider passwords, browser cookies or provider authentication tokens. Browser profiles remain separate from the database and backups. Locally provisioned bridge credentials are application-specific secrets, not streaming credentials; store them outside raw observations and logs.

## 3. Core domain model (identity and session foundation)

Use stable opaque IDs; generate application IDs as UUIDs (Node crypto.randomUUID or the browser platform equivalent for source observations). Do not use user-visible names, browser window handles or provider URL strings as domain primary keys. Foreign keys and identity uniqueness are required. The physical schema is supplied in the companion reference migration and §12; the following concepts and invariants are already established.

### 3.1 Viewer identity

- `Viewer`: a local person/recommendation identity, not a streaming account.
- `ViewerSet`: a canonical, immutable, nonempty, unordered collection of Viewer IDs.
- Selecting the same members in any order MUST resolve to the same ViewerSet ID. Selecting a different membership MUST resolve to a different ViewerSet ID.
- A solo viewer is a one-member ViewerSet. Groups need no separately managed profiles.
- Unknown attribution is represented by an explicit unknown/null assignment, never an empty ViewerSet, the last selected group, or a fabricated viewer.

Suggested canonicalization: deduplicate member IDs, sort using a stable ordinal comparison, and enforce the uniqueness of the complete ordered canonical membership key transactionally. Keep relational membership rows for queries and referential integrity. The key construction must be unambiguous (for example, serialize the sorted ID array). Tests must cover order independence and duplicate selection.

### 3.2 Service identity

- `Service`: a configured provider/integration.
- `ServiceProfileReference`: an opaque reference to a provider-specific browser profile, never browser authentication data.
- Direct content launches use the same configured service profile as a homepage launch.
- Provider account/profile labels are not household viewer identities. Any mapping between them must be explicit and correctable.

### 3.3 Session identity

Separation of lifecycle, media observation, and individual events is mandatory.

| Entity | Definition |
| --- | --- |
| LaunchSession | A hub-managed invocation of a playback provider and associated launcher/window lifecycle. It may produce zero, one or several viewing sessions. |
| ViewingSession | An identifiable observation stream for playback of one media item; may originate without a hub launch. A change to a different media item creates a different viewing session. |
| PlaybackEvent | One observation, with unique identity, source, session reference, media context if known, event time, and type-specific payload. |

A viewing session can exist before canonical media resolution. Never discard valid observations merely because title identification is incomplete. A source media identifier or later resolution must be preserved with provenance. Record a provider viewing-profile ID on a viewing session when it is reliably observed and distinct from the browser service-profile reference. It is useful for historical reconciliation but never establishes household attribution by itself.

A viewing session has an optional LaunchSession association. Association must be established by a verified hub launch context; a matching provider name, browser profile or overlapping timestamp alone does not prove the app initiated playback. If association cannot be established, preserve the observations without assigning hub-managed viewers.

The launch's selected ViewerSet is the default attribution. In the MVP, every viewing session within a verified launch inherits it. The initial UI requires returning to the dashboard before changing viewers.

**Model agnosticism:** Do not make immutable membership a property of the lifetime of a ViewingSession, LaunchSession, browser connection, or device. Design attribution independently from these lifetimes so future changes of viewer membership during an active launch can be represented without splitting the launch or altering source playback observations. Use effective attribution intervals or event-range assignments, with a ViewerSet or unknown attribution. The detailed attribution interval semantics and correction precedence are specified in §7; physical schema is supplied in the companion reference migration and §12.

The domain must support multiple launches or streams existing at once, even though the MVP application layer admits only one concurrent hub-managed launch. Unknown/unmanaged observations must not be rejected because a hub-managed launch is active.

### 3.4 Session acceptance conditions

- Open a service homepage and return without playing: a launch can exist without a viewing session.
- Play episodes 6, 7, and 8 via autoplay in one launch: three media viewing sessions, one common launch association, same effective viewer set in the MVP.
- Observe playback in an already configured profile without hub launch context: retain the history with unknown attribution and no launch association.
- Switch to a different title without closing the provider: create a different viewing session.
- A synthetic future fixture with two simultaneous launch records must be valid in the domain/persistence model. The MVP launch coordinator must decline a second hub-managed launch until the first is finalized.
- A synthetic future fixture with a viewer set changing midway through one media viewing session must be representable with separate effective attribution ranges and no mutation of playback facts.

Observation lifecycle, pause/restart, navigation, sleep and crash evidence policy are specified in §6; the Windows window-supervision state machine is specified in §11. A browser transport disconnection alone is not evidence that playback ended.

### 3.5 Canonical media, editions, timelines and source mappings

Separate conceptual media identity, playable editions, compatible timelines and provider offerings. An identifier from one service is not a canonical media identifier.

| Entity | Meaning |
| --- | --- |
| MediaWork | Canonical movie, series, season or episode. Includes stable identity and kind. |
| MediaEdition | A particular playable version of a movie or episode (e.g. theatrical versus extended cut); belongs to one MediaWork. |
| PlaybackTimeline | A compatible coordinate system for positions and durations. Independent of a provider and capable of being shared by editions when position compatibility is established. |
| ProviderMediaMapping | Maps source-native media identity to a work and, where known, an edition and timeline. Preserves provenance and resolution confidence. |
| Offer | Availability of a media work/edition through an identified service, region and subscription/access context; distinct from identity and mapping. |

Relationship invariants:

- A movie is a standalone work; a series contains seasons, and episodes belong to a series, normally via a season. Preserve stable canonical IDs when episode ordering or metadata changes. Season membership and episode ordering are metadata, not identity. Model exceptional or initially unknown season assignments explicitly.
- Only playable media items (movies and episodes) have playback editions/timelines. Series and seasons are aggregation scopes rather than playback timelines.
- One work may have multiple editions. Multiple provider offerings may resolve to one edition. Multiple versions may share a timeline if their positions are compatible (for example, an audio-language change that does not alter the cut).
- Alternate edits, materially different runtimes, and unknown position alignment must not be treated as automatically compatible. Runtime similarity alone is not sufficient proof. If timeline identity is unresolved, retain source observations and compute only the coverage justified within that source timeline. Do not merge incompatible timelines or manufacture normalized timestamps.
- Source IDs, URL aliases, original metadata, observed runtime, mapping provenance and mapping changes must be recoverable. A mapping correction changes the effective interpretation, not the original observations. Support unresolved source media and later resolution.
- Catalog listings group editions under their work by default. Distinct editions can be offered separately when selected or relevant to availability, timeline, or viewer preference.

Availability is separate from media identity. Preserve region/source/tier context, observation time and offer status. Revised agreed policy: positive evidence of availability is sufficient for an explicitly unverified listing when exact entitlement is uncertain. Known inaccessible offerings and titles with no positive availability evidence are excluded from ordinary search/recommendations. Never present unverified availability as confirmed. See §8 for the catalog policy.

### 3.6 Viewer-specific edition preference projection

Ratings normally collapse to the MediaWork level, even when the observed or reviewed item was a particular edition. Preserve V1 raw ratings at their actual scope and capture the edition context whenever known. Effective display/ranking scope is a projection, not a destructive rewrite.

- **Default:** a viewer's ratings for editions of the same work contribute to the shared work preference.
- **Divergence:** when the same viewer has explicitly rated two editions of the same work in different active Liked/Neutral/Disliked categories, distinguish those editions in that viewer's preferences. This uses category divergence as the initial test of substantial difference.
- Divergence is specific to the viewer, not a global change to catalog grouping, canonical identity or another person's preference model.
- Preserve original explicit work-level and edition-level ratings, timestamps, and pairwise judgments. Do not replace historical work-level opinions with fabricated edition-specific ratings.
- Re-evaluate the projection after re-ratings. Where active categorical preferences no longer differ, collapse presentation/ranking scope by default; historical divergent evidence remains available.
- If preference is not known for a different edition, do not impute a confident rating from one of the conflicting editions. Detailed work-level fallback, pairwise comparison projection and normalization when collapsed or divergent are specified in §9. A collapsed comparison whose endpoints resolve to the same work must not become a meaningful self-comparison.

Acceptance example: Viewer A likes the extended cut and dislikes the theatrical cut. A receives distinct effective preferences. Viewer B likes both cuts: B has a single default work-level preference. Coverage timelines are still separate for all viewers if incompatible, regardless of rating collapse.

### 3.7 Series progress semantics

For each viewer, derive series status from current known released mainline episodes and effective viewing/declaration evidence. The status is not the exact ViewerSet's resume pointer.

| Status | Meaning |
| --- | --- |
| Unseen | No qualifying evidence of starting the series. |
| In progress | Started, but completion of every currently released required episode has not been established. |
| Caught up | Ongoing series with completion of all currently released required episodes established. |
| Completed | Finished series with completion of its required episodes established. |

A new released mainline episode can move a previously caught-up viewer back to In progress without invalidating anything already watched. Caught up is equivalent to completed for recommendation track eligibility until a subsequent required release. Do not assert a finished-series status based only on absence of future episode metadata.

For required-episode determination:
- Include normal mainline episodes.
- Exclude confidently identified supplementary material (specials, recaps, bonuses) from series completion requirements while tracking its viewing history independently.
- Default to inclusion when reliable differentiation is unavailable. Do not exclude an episode solely because of odd numbering, ambiguous naming or uncertain classification.
- Store the reason/source for classifications and allow later correction. Evaluate the actual metadata provider's coverage before claiming accurate differentiation.

Unknown series lifecycle or incomplete release metadata must be carried as uncertainty rather than fabricated closure. Started evidence threshold is specified in §6.

Deterministic series aggregation default: evaluate the set of confidently known required episodes released on or before the as-of date, prioritizing reliable regional release evidence in the configured region (or confirmed availability/release there); if only original air/release information exists, retain its provenance and qualify the status as needed. Do not treat an already released but unavailable-to-this-tier episode as unreleased. Unknown release/classification data that could change whether the viewer is caught up is an uncertainty, not authority to falsely declare closure. An episode qualifies completed if a measured completion exists or distinct attributable completion evidence establishes it, with each evidence class separate. A series-level completion declaration can establish completion at its recorded release scope/as-of date without asserting individual episode completions; require additional newly released required episodes to be completed before treating that viewer as caught up again. If the exact declared release snapshot is not known, preserve the dated declaration and compare only reliably established release additions, showing uncertainty instead of inventing an episode list. A user-supplied last-episode pointer alone is not completed-series evidence. For a series known ongoing and every required released episode accounted for, report Caught up; for reliably finished and all required episodes accounted for, report Completed. If all known episodes appear completed but lifecycle or relevant catalog completeness is uncertain, report that uncertainty rather than declaring a finished series; equivalent recommendation eligibility is safe only when completion of its currently released required scope is established.

### 3.8 Manual series declarations

Support both a series-level completion declaration and supplying the last episode watched.

- A series-level declaration is a distinct source record, explicitly user-entered and time-stamped. It can establish series-level completion as of the declaration's known release context without generating synthetic episode-level playback events, measured coverage or completion counts for every episode.
- Record the relevant known release context where available so future releases can be distinguished from prior declaration scope; preserve uncertainty if the historical episode set is unknown.
- A user-supplied last watched episode is an explicit progress assertion and can inform the intended resume pointer, without inventing measured playback intervals or per-episode replay counts.
- Keep declarations separate from measured evidence, imported provider records and resume pointers. Corrections are reversible. Resolve overlap in later analytics without double counting.

Acceptance examples: declaring a series complete creates a declaration, not a playback event for each episode. Declaring episode 12 as last watched does not automatically assert each of episodes 1–12 was played. A confidently classified bonus episode does not prevent a caught-up status; a newly released required episode does.

## 4. Provider capability contract

A provider has a stable Service ID and advertises independently verified capabilities. A capability is not inferred from the presence of a UI tile or from a provider brand. An unsupported capability is a normal state and must not cause launch to fail.

Provisional capability names:

- `launch` — open a provider's normal playback path.
- `identifyMedia` — report provider media identifiers/metadata where accessible.
- `observePlayback` — emit supported observations, with per-event type capability detail.
- `seek` — seek via a supported playback interface.
- `observeCredits` — expose reliable credits markers or recognized skip-credits/next-episode actions, independently optional.
- `importHistory` — import available historical records and provenance.
- `queryAvailability` — obtain provider or tier/region availability information.
- `resolveDeepLink` — resolve a media-specific launch target.

Implement a shared adapter interface with optional capabilities, capability discovery, and typed error/status results. Unsupported, temporarily unavailable, authentication-required and unresolved outcomes are distinct. Do not simulate success for unsupported operations. The observation interface accepts source-native identifiers and does not depend on a resolved canonical media ID.

Plex is the initial candidate for a structured local-server integration. Select and validate one commercial browser provider for the first web reference adapter; no commercial service's telemetry, seek, deep-link or history-import support has been verified yet.

## 5. Observation transport (provisional implementation default)

Preferred stack: Socket.IO server in Electron main, socket.io-client in the extension service worker, Zod shared runtime schemas, idb for a durable browser outbox, and Node crypto for locally provisioned bridge credentials. Validate the stack on the installed Edge version before finalizing. Socket.IO is the framed application protocol carried over WebSockets, not a raw WebSocket-compatible endpoint. Bundle the extension client locally; do not load remote executable code.

### 5.1 Security and trust boundary

- Restrict listener to loopback only and use WebSocket transport only. No external network listener in the MVP.
- Admit only the known extension origin(s) and require an independently provisioned, revocable credential. Origin verification is not authentication; CORS is not WebSocket access control.
- Require authentication at every connection/reconnection; do not bypass authentication through connection recovery.
- Credentials must not appear in URL parameters, extension content-script messages, SQLite observation records or logs. Limit extension content scripts to configured provider origins. Authentication and network communication belong to the trusted extension background context.
- Restrict message types, payload sizes, allowed commands and per-connection resource use. Validate every untrusted payload at runtime using versioned schemas. Extension and server share protocol definitions, but each independently checks inbound data.
- Restrict commands to provider operations explicitly associated with a verified launch and supported capability. No arbitrary application IPC or shell execution.
- Document the threat model: the local bridge protects against unrelated sites and unauthorized clients, not against malicious software already running with the same Windows user's privileges. Reassess encryption, authentication and network exposure before any remote or multi-device use.

### 5.2 Reliable ingestion

For each valid captured observation:
1. Generate a stable unique event ID, source identifier and source sequence information before transmission.
2. Persist the event in the extension IndexedDB outbox before attempting to send it.
3. Authenticate and transmit using Socket.IO acknowledgements and reconnection. Retry unacknowledged events without changing their identity.
4. Validate the event and its source/association server-side. Ingest using a database transaction and a uniqueness constraint on event identity. Treat a duplicate with the identical accepted payload as an idempotent success; a conflicting payload for an existing ID is an error, not an overwrite.
5. Acknowledge success only after SQLite commits, including idempotent success.
6. Remove the event from the outbox only after a successful acknowledgement.

This is at-least-once retry with effectively once-only accepted database ingestion, not a guarantee against all event loss. The outbox needs a defined size/retention limit, failure handling and observable loss reporting. Do not claim lossless collection if the browser stops before a capture is persisted, the queue is exhausted, the extension is removed, or storage fails.

Delivery order within one live connection is distinct from chronological source order across reconnects and delayed imports. Persist event time, receipt time, source sequence and stable IDs; never depend on receipt order alone for viewing interval calculations. Do not derive coverage during missing intervals unless supported by evidence.

Use Socket.IO's heartbeat and reconnection facilities. Verify background service-worker behavior and resume after suspension or restart on real Edge. Keep the application protocol version distinct from the library's own protocol. A launch/session association must survive transient transport reconnects; a socket ID is not a domain identity.

### 5.3 Transport proof-of-concept acceptance tests

- Authenticate the intended extension; refuse unrelated browser origins, unauthenticated clients and incorrect credentials.
- The listener is unreachable via non-loopback interfaces.
- Reject malformed, oversized and unsupported-version messages without writing observation data.
- Deliver an event successfully; deliberately drop its acknowledgement and retry; exactly one source record exists.
- Stop the hub; queue an event; restart the browser/service worker and hub; deliver the previously persisted event.
- Simulate hub termination before commit and after commit but before acknowledgement; both recover without treating a transport retry as a replay.
- Both a verified launch-associated observation and an unmanaged unknown-attribution observation can be recorded.
- Test credential revocation and reconnection, and demonstrate that no provider credentials are collected.
- Test compatibility with actual Edge profile setup and provider pages; document any unsupported observations, connection limitations and deployment steps.

### 5.4 Documentation references

- Socket.IO delivery guarantees: https://socket.io/docs/v4/delivery-guarantees/
- Socket.IO middleware: https://socket.io/docs/v4/middlewares/
- Socket.IO server options: https://socket.io/docs/v4/server-options/
- Chromium extension WebSocket/service worker guidance: https://developer.chrome.com/docs/extensions/how-to/web-platform/websockets
- Zod: https://zod.dev/
- idb: https://github.com/jakearchibald/idb

## 6. Playback evidence, coverage and resume policy

The agreed product rules are defined below. Sampling cadence, tolerance, schema names, and similar engineering values are proposed testable defaults, not promises of commercial provider capability. Each adapter must declare what it actually observes.

### 6.1 Independent state and concepts

- **Raw observation:** source evidence accepted via the observation bridge or another supported integration. Neither a provider progress value nor a resume pointer is independently proof of coverage.
- **Measured coverage:** content-coordinate intervals supported by observed playback. Replays contribute multiplicity. A seek itself contributes no coverage.
- **Measured completion:** derived from sufficient coverage multiplicity on a compatible timeline.
- **Resume pointer:** durable intentional resume state for an exact ViewerSet and movie or series; independent of coverage and start/completion classification.
- **Suggested playback target:** computed from the pointer and applicable terminal/credits evidence. May be the next episode while the stored pointer remains at the preceding episode.

Preserve time measurements separately: elapsed session wall time, confirmed active playback wall time, summed content-time played (including replays and rate-adjusted traversal), and unique content coverage. Unknown time is unknown, not zero duration or confirmed viewing. Background playback counts toward measured coverage when observed; retain foreground/background/unknown as a separate behavior attribute where the adapter can determine it. Do not equate playback, focus, coverage or duration with viewer attention or enjoyment.

### 6.2 Common observation contract

An accepted source observation has the following logical fields before physical database mapping:

| Field | Requirement |
| --- | --- |
| event_id | Stable unique ID assigned before the first delivery; unchanged on retry |
| protocol_version | Supported shared protocol schema version |
| source_instance_id | Stable observation-source identity used for deduplication, provenance and attribution association |
| source_stream_id | Identity of an individual player/media observation stream; independent of socket ID and launch ID |
| source_sequence | Monotonically increasing sequence within the source stream |
| occurred_at | Source wall-clock timestamp |
| monotonic_time_ms | Elapsed-time anchor within the source clock epoch when available; not compared across epochs or devices |
| received_at | Hub receipt timestamp, assigned by ingestion |
| service / profile reference | Verified against configured source identity; no provider credentials |
| launch context reference | Optional; validated by ingestion, not trusted solely because supplied by the client |
| source_media reference | Source-native media identity and allowed metadata if known; canonical resolution may be absent |
| event type and payload | Versioned discriminated union; validate before ingestion |
| source provenance | Direct browser/server observation, import or manual evidence, with relevant confidence/limitations |

Event positions and durations use integer milliseconds internally. Use explicit null/unknown rather than inventing a position, runtime, rate or viewer set. Capture only allowlisted metadata, not arbitrary page contents, provider credentials, subtitles or media audio/video. Normalize accepted source records without discarding the original supported payload and provenance.

Initial event taxonomy:

| Event | Evidence |
| --- | --- |
| MEDIA_IDENTIFIED / MEDIA_CHANGED | Source media ID/metadata or an observed transition; identity may be unresolved |
| PLAY / RESUME | Player enters active playback |
| PAUSE / BUFFERING | Playback inactive or stalled |
| PROGRESS | Position and playback state sample; include observed rate, runtime and foreground state when available |
| SEEK | Explicit observed discontinuity; include pre/post position when source supports it |
| RATE_CHANGED | Playback rate transition with observed position, if available |
| ENDED | Reliable source-reported end of playback |
| NEXT_EPISODE / SKIP_CREDITS | Reliably recognized provider action/transition; distinguish a recognized action from an inferred arbitrary seek |
| CREDITS_MARKER | Provider-reported start of credits for a particular edition/timeline |
| STREAM_CLOSED | Explicit player/page/window/source termination; not inherently a completion |

For state/position-bearing events record the observed player position and state after the event, plus a pre-transition anchor when available. Metadata-only events do not prove playback. Not every provider supports all event types. Missing optional fields must never be filled by pretending the provider reported them.

A playback stream begins when a player or reliably observable item is identified, including when canonical metadata is unresolved. A media-item change ends the old viewing session and opens a new one under the same launch context when verified. Pause/resume and seek within one item normally remain in one viewing session. A reliably ended item starting again creates a new observation session (an ordinary seek backwards before an end is still a replay within the existing session). Retain lifecycle evidence; a transport disconnection, application crash, sleep or absence of samples is not itself proof of playback ending or abandonment. Mark inactive/unresolved observation streams stale or interrupted until new evidence resolves them. Preserve the last observed position.

### 6.3 Derive played intervals

Provisional engineering defaults: sample active playback approximately every 5 seconds, additionally emit meaningful state/seek/media transitions immediately where supported. Make sample cadence, maximum evidence gap (initially 15 seconds), and position tolerance configurable in the non-UI application configuration. Validate adapter feasibility before relying on these values.

Use source observation order and timestamps, not delivery order. Reconstruct sorted stream segments; de-duplicate by event identity. Within an observation stream and clock epoch:

1. Form adjacent position/time anchors. A state-change anchor separates the interval before the change from the state after it. If a seek exposes pre- and post-seek anchors, end the preceding segment at the pre-seek position and start a new segment at the post-seek position. Never interpolate across the jump itself.
2. Require reliable evidence that the intervening segment was playing, not paused/buffering/seeking, and that the positions are on the same known-compatible or same source-local timeline. Do not bridge across media changes, explicit seeks, unknown rate changes, clock resets, missing source sequence evidence or evidence gaps larger than the configured limit. Apply timestamps from a consistent source clock.
3. Compute positive elapsed time and forward content-position delta. Require a known positive playback rate and plausible progression against elapsed time multiplied by rate (provisional tolerance: the greater of 500 ms or 10% of expected position advance). Treat implausible jumps or reversals as a discontinuity/unknown interval, not played content.
4. Record a half-open played content interval [start_position, end_position). Clamp valid intervals to [0, runtime] when runtime is known. Exclude zero-length intervals. Record the supporting observation IDs, timeline, effective attribution, measured active playback duration and quality/provenance.
5. Split an interval at a known effective attribution boundary using reliable matching time/position evidence; if the boundary cannot reliably be aligned, leave the ambiguous portion unattributed. Never credit the same ambiguous segment to all potential viewer sets.

An adapter with additional validated evidence may provide explicit intervals using the same invariants. Estimated coverage must be distinguishable from direct evidence. Do not extrapolate after the last valid anchor on a crash/close or assume coverage merely from a later progress point. Missing intervals are gaps in knowledge.

### 6.4 Derive coverage, viewing counts and started status

Each interval is credited to all members of its effective ViewerSet. For exact-group analytics count the shared interval once; unknown attribution is retained without contributing to personal coverage or preferences. Deduplicate repeated deliveries, not distinct replayed intervals. Multiple sessions combine only if playback timelines are compatible.

For a viewer and playable timeline with known runtime D > 0:
1. Collect all valid attributed intervals. Clip each to [0, D] and represent it as a start (+1) and end (-1) sweep event.
2. Sort sweep event positions. Aggregate all deltas at the same coordinate; maintain current traversal multiplicity. Accumulate length at each multiplicity over the space between consecutive coordinates.
3. For integer n >= 1, compute L(n), total content time whose multiplicity is at least n.
4. Measured viewing count is max n for which L(n) >= completion_threshold * D; zero if no such n. Default completion_threshold = 0.90, configurable.
5. Unique coverage is L(1); played content time is the sum of each accepted interval length. Do not add manually declared or imported completions as if they were measured repeated intervals. Preserve those distinct evidence sources for reconciliation.

Use integer milliseconds and deterministic boundary comparisons. Unknown runtime means no numerical measured completion count for that timeline yet; retain the intervals and re-evaluate after reliable runtime resolution. Do not combine partial coverage across incompatible timelines. A work-level completion exists when at least one compatible timeline establishes a completion, or distinct higher-level declaration/import evidence establishes it. Work-level rollup of measured counts can sum independently established full traversals of separate, confirmed distinct timelines, but must not add duplicated representations of the same observation. Rating collapse does not imply timeline compatibility.

The agreed started threshold for a movie or episode is the lesser of 60 seconds of unique valid content coverage or 5% of known runtime. Use the configured 60-second value when runtime is unknown; keep both settings configurable. An explicit progress/completion declaration can establish started status without fabricating measured coverage. A series is started when there is qualifying evidence of starting a required episode or an explicit series/progress declaration. Series completion/caught-up rules are in §3.7. Pointer existence or a provider launch alone is not qualifying started evidence. A title may have a confirmed pointer despite not yet meeting the started threshold; preserve both facts.

Restart signals (returning to the beginning, returning to the first 10% after passing 20%, or moving back at least one episode) are derived behavior evidence, configurable/versioned, not measured completions. Evaluate them per participant. A restart signal alone neither resets another person's pointer nor proves the viewer intends to rewatch.

### 6.5 Stored resume pointers

Logical key: (exact canonical ViewerSet ID, movie or series MediaWork ID). A pointer stores its playable target identity (movie or episode, edition/timeline where known), content position, update time, update reason and source/provenance. Track explicit manual edits separately and retain sufficient update/correction history to explain changes. It must be possible to represent an unresolved source target while catalog mapping is pending. A pointer can never serve as proof of watched coverage.

**Initial target, no stored group pointer:** consider each member's solo pointer (or beginning if no solo pointer), and propose the earliest comparable target. For a movie compare positions only on compatible timelines. For a series compare canonical episode order, then compatible within-episode position. If order or timeline alignment is unresolved, indicate the ambiguity; do not compare arbitrary provider timestamps or guess a cross-edition position. Merely suggesting a target does not persist a pointer. Existing group pointers take priority over later independent personal activity.

**Normal advancement:** update the active exact-set pointer to the latest confirmed observed playback position. Use validated intervals/anchors; do not infer a position after loss of evidence. Update durable state transactionally with accepted triggering observations. Periodically persist confirmed progress during continuous playback. The following application policy applies:

- A seek/position discontinuity or switch to another playable item creates a pending target. A newly initialized pointer also uses the confirmation policy as a conservative default.
- Commit the pending target only after 15 seconds of actual, validated active playback on that target without a further seek/media discontinuity. Update to the position reached at confirmation, not merely the seek landing position. The active-time threshold is configurable.
- Pausing or buffering contributes zero confirmation time; it can suspend the pending period without flushing confirmed active time if continuation on the same target is established. A further seek/media change or a gap that invalidates evidence of continuity starts a new confirmation period.
- If the session ends before confirmation, discard the pending pointer advancement; the observed played intervals still count as coverage.
- An explicit user-directed resume-pointer edit can bypass the playback confirmation period. Preserve its manual provenance. Do not equate an ordinary seek with an explicit pointer edit.
- Continued playback after a confirmed seek can move that exact-set pointer forward or backward. Intentional solo restart may reset that solo pointer after confirmation or explicit pointer adjustment, without erasing personal coverage.
- Shared confirmed playback updates the exact group's pointer and advances each member's solo pointer only when the confirmed target is ahead of that member's current comparable solo pointer, or a solo pointer is absent. Never rewind an already advanced solo pointer because another group member rewatched it. If the targets' timeline/order is not comparable, preserve the existing solo pointer rather than guessing.
- Independent solo playback does not mutate any existing multi-viewer pointer. Unknown viewer attribution never updates a personal or group pointer automatically.

Fixture: Alice is at E11, Bob at E6. The first Alice+Bob target is E6. They finish E6 and start E7 for 15 validated active seconds. The pair and Bob are at E7+15s; Alice stays at E11. Bob continues alone to E9, leaving the pair at E7+15s. Both shared and Bob's solo played intervals contribute to his personal exposure; no pointer itself contributes coverage.

### 6.6 Suggested next episode (not a stored pointer mutation)

For a series whose stored pointer is in episode E, compute a suggested playback target independently of stored pointer persistence. Suggest the known immediate chronological successor episode at position zero if any of the following current, applicable evidence exists:
- The confirmed pointer is within the last configured 15 seconds of E's known runtime.
- The provider reliably reported E ended.
- A reliable credits marker on E's timeline was reached by observed playback.
- The provider reliably transitioned from E to its immediate next episode, including autoplay or a recognized next-episode action.
- A provider recognizes a genuine skip-credits action indicating terminal navigation from E.

Use a conservative bound on the tail window for unusually short media (provisional cap: 10% of runtime; do not automatically advance from position zero). Both the configured tail duration and cap are deterministic engineering settings. A near-tail pointer or skip record changes only the suggested target, not completion/coverage or stored episode identity. An arbitrary seek near the end or 90% accumulated unique coverage alone does not trigger a next-episode suggestion. A seek directly to the tail cannot set a confirmed pointer there without satisfying §6.5 or an explicit manual pointer edit.

A hint must be tied to the relevant episode/edition and exact ViewerSet's latest applicable playback/intent context. Subsequent intentional earlier playback or a manual restart/pointer edit can supersede an older terminal hint; do not use unrelated solo or earlier rewatch hints to advance an existing group pointer. Preserve raw terminal evidence and derive the suggestion reproducibly.

If no reliable credits signal is available and the user exits during credits outside the near-tail window, resume the confirmed position rather than guessing a credits boundary. Present a conveniently accessible Next Episode action where a successor is known. Do not silently skip over an unavailable successor; show the intended episode and its availability. Fall back to manual service navigation if no deep link or seek capability is available.

A successor becomes the stored pointer only after at least 15 validated active seconds of playback on that episode (or explicit pointer edit), even if terminal evidence suggested it earlier. A natural ended event may update the old confirmed playback position to its end when supported by evidence; it never bypasses the successor confirmation gate.

### 6.7 Required playback fixtures and acceptance tests

| Scenario | Expected result |
| --- | --- |
| Same first 50% watched twice | Zero measured completions |
| Two disjoint 45% segments | One measured completion at a 90% threshold |
| Runtime D; whole episode covered twice | Two measured completions |
| Partial coverage in incompatible cuts | Not combined toward a measured completion |
| Duplicate network delivery | One accepted observation and no duplicated coverage |
| 2x playback for 15 active seconds | About 30 content seconds covered; 15 active seconds for pointer confirmation |
| Background playback with valid progression | Counts toward coverage; background flag retained if known |
| Progress gap or implausible jump | No fabricated interval across the gap |
| Play briefly below started threshold | Does not automatically mark Started |
| Seek at 30:00 to 90:00 and close | No coverage across the jump; pointer stays at its previous confirmed position |
| Seek at 30:00 to 90:00 and play 15 active seconds | Confirm pointer at approximately 90:15 at 1x; cover only observed post-seek interval |
| Seek, play 10s, pause/buffer, resume 5s at same target | Confirm after 15 total validated active seconds, if continuity is established |
| Seek, play 10s, seek again | First pending target never commits; confirmation starts over |
| E6 ends; E7 autoplays 5s then closes | Stored pointer remains on E6; suggestion E7 at 00:00; only 5s valid E7 coverage |
| E7 plays 15 validated active seconds | Stored target becomes E7 at 00:15 (at 1x) |
| Confirmed pointer at E6's final 10s | Suggest E7 without asserting completion |
| Known credits marker reached 3 minutes before end | Suggest E7; do not mark unplayed credits covered |
| Recognized skip credits transitions to E7 with <15s played | Suggest E7; do not move stored target |
| Exit during apparent credits, no provider evidence and outside tail | Resume confirmed position; next-episode action offered |
| Bob and Alice shared/solo fixture | Exact group advances only on its own playback; ahead solo pointer preserved |
| Unknown viewers | Retain source coverage; no personal analytics/pointer mutation |

These tests complement transport fixtures in §5.3. Physical SQLite schema and Windows launch state machine are specified in §§11–12; actual provider field verification remains an explicit integration gate; correction and import policies are specified in §7; they are not gaps in the agreed playback product policy.

## 7. Historical imports, effective attribution and corrections

### 7.1 User-initiated import flow (MVP)

Historical imports are user-initiated, not continuous or scheduled synchronization. A provider must first advertise verified history import capability. Do not prompt for an import that the configured adapter cannot perform; incomplete/unverified availability is not capability support.

On the first solo launch by a local Viewer of a history-capable service, offer an optional one-time import when a provider profile can be identified or selected (which may be after successful provider authentication). Track the offer/decline per local viewer and service so that a decline does not repeatedly interrupt playback. A settings action allows subsequent user-initiated imports and re-imports. Do not block playback on this offer or assume access to history merely because playback is signed in.

Import workflow:
1. Identify the service and explicitly select or identify the provider's viewing profile. A browser service-profile reference, provider account, and provider viewing-profile ID are distinct identifiers.
2. Ask whether the selected profile's historical data belongs solely to the local viewer, to an explicitly known exact viewer set, or is shared/uncertain. Only create an attribution rule based on the user's explicit assertion about the historical records being imported; default to unknown.
3. If different viewers use a shared account or profile, do not presume the selected local viewer was the historical viewer. For a profile used by multiple changing ViewerSets, import unattributed records unless the user explicitly assigns the relevant records/range to a known set or verified local evidence already identifies them.
4. Preview available import scope and any known limitations (provider date range, missing media IDs, incomplete progress/completion evidence). Import using a supported access/export mechanism and preserve source provenance.
5. Reconcile with existing direct observations using §7.3. Show imported, matched, ambiguous/unattributed, invalid and failed counts. Never silently attribute or count an ambiguous record as an added personal viewing.
6. Make subsequent user-initiated imports idempotent. If the provider profile was previously imported or mapped differently, show the existing mapping/conflict and preserve prior attribution until the user explicitly corrects it.

A profile mapping is a historical import assignment, not a default viewer selection for live playback. A manual/unmanaged viewing observed in a matching service/browser/provider profile is still unknown unless a verified hub context or explicit correction establishes attribution. Support mapping rules restricted to a particular profile, import run or known time/record range; do not globally identify a local Viewer by a provider account label.

### 7.2 Historical record provenance and identity

Record an ImportRun (run ID, provider, source profile identifier if available, requested scope, started/completed timestamps, outcome, importer version and mapping decision) and immutable ImportedHistory source records. A record retains the source-native identifier, source profile, original media identity, source event time/precision, reported watched/completed status, reported progress/runtime where available, and source metadata/provenance. Keep missing/ambiguous fields as unknown. Provider-reported progress is not measured coverage.

Use a provider's stable historical record ID within its source scope for idempotency where available. Otherwise use a versioned conservative identity/fingerprint based on the available exact source fields and their precision; keep ambiguous duplicate rows/observations visible as uncertain rather than inventing separate viewings or merging demonstrably distinct ones. Do not identify records solely by title strings or a date. Import re-runs may add evidence and missing fields using provenance-preserving records, not overwrite or delete previously imported raw data. A failed/partial import is explicitly reported and retryable.

ImportedHistory can express observed evidence such as a provider-reported completed title, a provider-reported position, or a history entry with insufficient status. Those are not equivalent. Map only a provider-supported explicit completion indicator to a completion assertion. Never derive measured intervals, measured counts, definite attention, or intermediate episode completions from an imported resume position, series label or unexplained history entry.

### 7.3 Reconcile imported and directly collected evidence

Keep every accepted source record. Reconciliation creates versioned links between records representing the same underlying activity; it does not erase either record or assign a person simply because the provider account is the same.

- Prefer a common stable provider activity/session ID if both sources genuinely expose it. Otherwise require a unique, high-confidence compatible match using the same configured provider/profile when known, canonical or source media identity, timestamp interval and precision, and compatible progress/edition if relevant. Use evidence only when those fields are actually available. Record the match method, confidence and version.
- A uniquely established direct observation match retains the direct observation's effective attribution, coverage and associated session (including unknown/excluded status), while preserving imported evidence. Do not create an additional viewing count. Do not let an imported duplicate resurrect excluded local history.
- A plausible but ambiguous match is unresolved; preserve both sources, and do not automatically create an additional personal viewing count or copy viewer attribution from a fuzzy/time-only match. A later manual resolution can link or distinguish the records.
- Explicitly mapped, nonduplicate imported completion assertions can establish personal/series completion for product eligibility even without measured coverage. Unattributed imports cannot establish personal completion or train individual preference models.
- Present measured viewing counts and historical import/manual completion assertions separately. Where a total is useful, count distinct asserted completions only when distinctness is established, avoiding overlap with directly observed sessions or other assertions. A series-level manual declaration is not a collection of synthetic episode completions.

A manual review initiated outside the hub may target a work and optionally provide progress/completion. Preserve its manual origin, time, supplied progress (or unknown), and release context where available. It is not an observed playback session or measurement. See §9 for review context and rating persistence.

### 7.4 Initial pointer from imported or asserted progress

When the exact destination ViewerSet and relevant title have no existing confirmed resume pointer, a credible, explicitly attributable imported progress record (known episode/movie and trustworthy position on an identifiable timeline) can seed that initial pointer with historical-import provenance. If the source only gives a known last episode without exact position, preserve the episode assertion and suggest a conservative episode-level target; do not fabricate a timestamp or coverage. Explicit user-supplied manual progress may set a pointer through the manual action.

Never automatically overwrite an existing confirmed or manually set pointer using imported history. Unattributed or ambiguous records cannot seed a personal/group pointer. If several reliable imports are available for a missing pointer, choose the most recently reported intentional progress by reliable source chronology; do not infer the intended position solely as the furthest episode ever observed. If order is ambiguous, ask for or display unresolved/manual selection. These rules also prevent a later import from silently moving a previously seeded/confirmed pointer.

### 7.5 Correction source records and effective attribution

Corrections form an immutable ledger superimposed on source observations/import records. The original source event, observed provider association and original default attribution remain recoverable. A correction may:
- assign a nonempty canonical ViewerSet to a target (or explicitly unknown via administrative tools);
- exclude a target from effective history and recommendation evidence, independently of its attribution;
- undo/supersede a previous correction, restoring the remaining effective evidence;
- record explicit manual progress/completion separately; reset/adjust a pointer through the appropriate explicit pointer command.

Represent targets by stable IDs and unambiguous event/time boundaries: LaunchSession, ViewingSession, imported record/run, entire observation stream, or an observation/time/position range where supported. Do not embed correction semantics in mutable provider profile names or directly alter individual accepted events. Launch-wide correction scope includes all qualifying associated viewing observations, including valid delayed observations delivered after the correction.

Provisional deterministic precedence: assign a monotonically ordered ledger sequence at database commit time; evaluate the latest applicable non-revoked action per dimension (attribution and inclusion are independent). An undo appends a revocation referencing the original action rather than destroying it. Original source attribution/inclusion is the fallback when no active correction applies. A later broad correction may replace earlier narrower ones in the same dimension; document this behavior in administrative tools. A later narrow correction may override a portion of an earlier broad correction without altering unaffected portions. Revocations and reconciliation must be traceable to their reason and source.

Effective attribution is a ViewerSet or explicit unknown, scoped to effective observation intervals. Exclusion is a separate status, not an empty ViewerSet and not identical to unknown attribution. Excluded observations remain in raw diagnostic evidence but do not contribute to effective personal or group viewing metrics, started/completion status, exposure, recommendation eligibility or training; do not claim they were watched. Changing only attribution does not implicitly re-include previously excluded data. An explicit re-inclusion/undo is required.

On correction, invalidate affected derived results or caches (history, individual and exact-group analytics, ratings/review context where derived from corrected evidence, recommendation eligibility/training features). Preserve explicit rating judgments unless explicitly corrected; do not transfer one person's rating to another solely because the playback attribution changed. Recompute affected coverage using interval and timeline rules in §6. Expose updated effective history; retain original evidence and correction history for audit/reversibility.

### 7.6 Immediate preceding-launch corrections (small MVP UI)

On return to the dashboard, surface a low-friction action for the most recently finalized hub-managed LaunchSession. This is optional, not a mandatory post-playback prompt. The two immediate actions apply to **the whole preceding launch**, including all associated movies/episodes, rather than just the last media item.

| Action | Interaction/result |
| --- | --- |
| Change attribution | Open the normal multi-select viewer picker; after confirmation assign that ViewerSet to the whole preceding launch and set the dashboard's currently selected ViewerSet to the corrected selection (also update the locally remembered last selection). |
| Do not include in history | Confirm exclusion of all associated viewing evidence for that launch from effective history/metrics/training; keep raw records; do not change the current viewer selection. |

Show enough identifying context (service, media/episodes if known, time, actual attribution) to prevent correcting the wrong launch. Disable or omit correction if there is no relevant recorded launch. Render an appropriate confirmation/success/error message and provide reversible correction records. No immediate correction may affect unrelated launches or independently collected observations merely because they used the same provider/browser profile.

Provide granular media-item/partial-interval correction at the model/administrative level as needed; defer a generalized timeline editing GUI. Potential later quick actions: exclude the last 5/15/30 minutes or correct an individual episode within a multi-episode launch. These are not required MVP controls. Do not introduce mandatory frequent attribution prompts.

### 7.7 Resume pointer reconciliation (limited, causal policy)

Pointer state is independent intentional state, not a projection of all historical coverage. Only reconcile pointers directly affected by the corrected evidence; preserve unrelated pointers and later intentional changes.

Retain pointer transition/update provenance (old value or absence, new value, responsible observation/launch/correction/manual command, exact ViewerSet and title, commit order). A correction can retract a current pointer update directly attributable to invalidated/re-excluded/reassigned playback and restore/recompute the appropriate previous valid pointer using those transition records and the normal §6 confirmation/order rules. Do not reconstruct an intentional pointer merely as the latest/furthest measured coverage across the entire history.

For the immediate whole-launch attribution correction, proposed engineering default: reconcile the erroneous set's directly affected pointer transitions and apply that just-ended launch's valid playback/confirmation effects to the corrected viewers as if the corrected set had been selected at launch, but only where no newer independent/manual changes would be overwritten. Respect the rule preserving an ahead solo pointer during shared playback. A historical reassignment not made as part of this immediate workflow does not move an otherwise-unaffected existing pointer simply because new historical evidence now belongs to the viewer. Absent pointers may be initialized from trustworthy explicit progress under §7.4. If provenance cannot justify a safe reconciliation, retain existing intentional state and flag the ambiguity for explicit pointer correction rather than guessing.

Reconcile a correction transactionally with pointer history and ledger updates so no partial correction is visible. Recompute suggested next-episode targets from applicable effective evidence; excluded/unattributed invalidated terminal/credits events cannot independently advance a personal/group suggestion. Keep correction effects reversible without erasing subsequent unrelated history.

### 7.8 Acceptance fixtures

| Scenario | Required result |
| --- | --- |
| First solo launch, supported import, explicitly exclusive provider viewing profile | Offer user-initiated import; user-confirmed attribution; decline remembered; settings can initiate later |
| Shared account and shared provider profile, unknown historic viewers | Import remains unattributed except explicitly resolved records; no personal preference or pointer updates |
| Two local viewers use one service profile | No automatic attribution from browser/auth profile; no duplicate history on re-import |
| Import matches unique existing local observed viewing | Link provenance, retain effective local attribution/coverage, no second count |
| Ambiguous imported completed record overlaps local evidence | Preserve unresolved evidence without automatically adding a distinct personal completion |
| Unambiguous attributable historic completion with no time samples | Completion assertion affects eligibility; no invented played intervals/measured count |
| Reliable imported episode+position, no existing pointer | Seed initial pointer with provenance, no measured coverage |
| Repeat import after a confirmed existing pointer | No pointer overwrite |
| Wrong viewers, launch played episodes 6, 7, 8 | Change attribution for all three associated sessions; update current viewer selection; unrelated launch unchanged |
| Playback arrived late after launch-wide correction | Effective correction still applies to associated event |
| Entire launch left unattended | Exclusion removes it from personal/group effective evidence, preserves raw observations; reimport duplicate does not resurrect it |
| Correct/undo a partial administrative assignment | Effective range changes only as targeted; raw records untouched; undo exposes preceding effective assignment |
| Reattribute last completed launch with pointer effects | Reconcile causally affected pointer transitions; respect newer manual/independent changes and ahead solo pointers |
| Reattribute old history unrelated to current pointer | Correct metrics/eligibility; preserve current pointer |
| Exclude a launch that created the current pointer | Reconcile to previous applicable valid pointer or no pointer; preserve newer intentional changes |
| Reassign historically reviewed shared playback | Analytics/context updated; explicit individual rating judgments not silently reassigned |

## 8. Catalog, availability and low-cost refresh

**Superseding product decision:** The v0.2 product specification excludes unconfirmed availability by default. The agreed revised behavior allows results supported by positive availability evidence, even when the household's exact service tier/entitlement cannot be confirmed. Display an Availability unverified badge. Exclude offerings known to be inaccessible and titles for which no connected offering has positive availability evidence. This applies to both ordinary search and recommendation candidate eligibility.

### 8.1 Integration boundaries and source selection

Keep canonical identity/metadata separate from service identity, offering evidence, local library and actual playback/adapters. Implement replaceable integration ports:

- MetadataSource: title search, canonical external ID lookup, movie/series/season/episode details, lightweight discover results and release metadata when provided.
- AvailabilitySource: provider/region catalog discovery, per-work/edition/episode offers, links and availability changes where supported.
- LocalLibrarySource: enumerated accessible personal local media and their positions/identifiers where provided (Plex first).
- ProviderAdapter: verified service-specific launch/playback capabilities and first-party account/offer/access evidence when accessible through supported interfaces.

Provisional sources after documentation review:
- TMDB for canonical metadata, IDs and candidate discovery; developer use is noncommercial with required attribution. Its discover filters include region/provider/monetization type; its watch-provider data can serve as positive candidate evidence where supported, but cannot prove exact household entitlement or universally supply direct playback deep links.
- Movie of the Night Streaming Availability API for commercial offer types and direct links; documentation lists US Netflix, Prime Video, Hulu, Apple TV and Crunchyroll and describes subscription/free/rental/purchase/add-on distinctions and episode-level offerings. Verify actual plan-tier coverage, API free quota and caching/attribution/license terms before adopting it; do not assume all listed services or individual titles provide reliable episode fields or exact tiers.
- Watchmode is an alternative with noncommercial free tier, attribution and limited credits; app/episode deep links are not provided by its currently documented free plan. Re-evaluate only if needed.
- Plex personal libraries use the local-library integration. A public provider's Plex on-demand listings are not evidence that the household owns or can access a particular local file.

Use free tiers only initially; no paid plan enrollment or overage spending without explicit approval. Respect licensing, attribution, actual quota/terms and cache retention limits. A service-specific capability can remain unsupported; the launcher, observed telemetry, local library and existing history must function without metadata/availability keys or a working external API. Store application-provided API keys securely outside observation/history records and never bundle a private credential in distributable source. Do not send household ratings, viewing history or viewer identities to catalog providers; send only necessary catalog/offer queries.

Implement a small integration verification work package before committing to a source: test a known included title, a known inaccessible tier/title if available, an additional-cost Prime/Apple rental or add-on, a Crunchyroll title and at least one series/episode; compare reported US offers and links with the actual configured account and record supported/unsupported details. Do not collect streaming credentials or bypass provider protections.

Documentation references (verify current terms before implementation):
- TMDB API terms/attribution FAQ: https://developer.themoviedb.org/docs/faq
- TMDB movie discover: https://developer.themoviedb.org/reference/discover-movie
- TMDB TV discover: https://developer.themoviedb.org/reference/discover-tv
- Streaming Availability API documentation: https://docs.movieofthenight.com/
- Availability fields: https://docs.movieofthenight.com/resource/shows
- Countries and services: https://docs.movieofthenight.com/guide/countries-and-services
- Watchmode plans: https://api.watchmode.com/

### 8.2 Lightweight catalog and detail enrichment

Do not attempt a full continuous mirror of all commercial streaming catalogs. Maintain a sparse, durable lightweight candidate index, enough to identify and discover plausible watchable works. Expand detailed records on demand.

- Lightweight record: canonical or source ID, media kind, title, year/release date if known, minimal genre/discovery fields if cheaply available, and link to offer evidence. Preserve source provenance and unresolved links.
- Detailed metadata: overview, genres/keywords, cast/crew, artwork references, detailed release/episode hierarchy and other fields needed by display/analytics/recommendation. Fetch when a work is watched, rated, saved, opened in detail, or shortlisted for a ranking operation that needs those features. Do not request rich metadata or artwork for the entire index. Cache lawful responses/assets and retain compact meaningful metadata for durable history where terms allow.
- Ordinary search queries: consult local cached records and local library first, then query supported remote sources on demand when needed. Debounce or explicitly submit queries to avoid one network request per keypress; cache normalized query results and per-ID details with distinct freshness policy and negative-result lifetimes. Deduplicate concurrent equivalent requests.
- Candidate discovery: periodically obtain bounded batches from provider/region catalog listings, change feeds or available discover filters. Use rotating/paginated sampling or continuation tokens and configured per-service budgets; do not claim the pool is exhaustive unless the source and complete scan establish that fact. Enrich only the bounded promising candidate set as needed. Detailed ranking/scoring models are specified in §10.
- Metadata resolution: prefer exact external/source IDs; preserve source titles and aliases; distinguish movies from series, year/edition ambiguities and season/episode identity. Require sufficiently reliable mapping before merging two records; do not silently merge on a fuzzy title alone. Keep uncertain works/observations separately resolvable through a correction flow.

### 8.3 Offering observation and evaluation

Record source evidence separately from its effective evaluation. An OfferObservation logically contains:

| Field group | Meaning |
| --- | --- |
| Identity | Source and source offer ID if available; canonical work and applicable edition/episode/season scope; normalized service ID and original provider IDs |
| Access context | Region, service account/entitlement context as applicable, tier/add-on requirements and known plan information; no authentication credentials |
| Offer type | Subscription, ads/free, rental, purchase, add-on, local access, or unknown; known price and currency if available |
| Link | Provider-specific direct URL or service search/homepage fallback with provenance |
| Evidence | Positive availability, scoped negative restriction, removal/expiry, unresolved; confidence, source, observation/receipt times, known expiry |
| Resolution | Mapping confidence and effective status derived for current configured region/entitlement, not a timeless global fact |

Use configured region (default United States, changeable by user) and configured connected services. Obtain tier/add-on information from a verified provider-supported mechanism where possible; otherwise allow explicit local configuration or unknown. Never infer personal subscription entitlement from title availability alone. A subscription profile and household ViewerSet are unrelated; connected service/entitlement context is independent of viewer membership in the MVP.

Effective evaluation is per offering, not a global title Boolean:

| Status | Evidence and treatment |
| --- | --- |
| Included / free / accessible local | Positive evidence and sufficient confirmation of applicable access at the current context; eligible, no known additional cost |
| Additional cost | Positive evidence that the user can obtain access by rent, purchase or extra add-on through a connected service; eligible; always visibly mark Additional cost and known price/currency where available |
| Availability unverified | Positive relevant evidence, but exact entitlement/tier, episode scope or freshness cannot be confirmed; eligible in search and recommendations, visibly mark Availability unverified; do not claim included access |
| Known inaccessible | Reliable evidence denies access in this specific context (region/tier/removed, confirmed user/empirical entitlement denial); exclude that offering |
| No positive evidence | Metadata identity alone, unrelated-region listing, an unconnected service, or unresolved/failed lookup without cached positive evidence does not qualify; exclude that offering from ordinary watchable results |

Cost and confidence are independent dimensions: a known additional-cost offer with an unverified detail can display both indicators. Never imply an unverified price or that an item is included if the cost class is unknown. A work is eligible if at least one connected offering qualifies; one inaccessible offering does not disqualify a different valid offering. Local media may qualify through independently verified accessible personal library records, not an external public listing.

Evaluate evidence using scope specificity, authority and recency: prefer relevant first-party/provider or actual verified access evidence over generic third-party observations, then suitably fresh and specific third-party records. Do not let a generic positive subscription listing silently override a known current tier/region-specific denial. A later successful playback in the relevant context, changed entitlement/region, explicit correction, or a sufficiently relevant refreshed provider observation can supersede stale denial. Preserve provenance and history to explain the current evaluation. An expired configured entitlement, known explicit removal/end date, or authoritative covered catalog removal is negative evidence; an API timeout, expired browser login, launch/DRM failure, transient network failure, incomplete search page or absence from a non-exhaustive candidate pool is not proof of unavailable content. Keep those operational failures distinct. Allow manual confirmed availability corrections to be reversible and re-evaluated on fresh evidence/context changes.

An episode-level target requires relevant evidence for that target. A series-level positive listing may be shown as unverified for a specific next episode when the provider lacks episode granularity; never assert availability of every episode merely from show-level metadata. When an actual target is known inaccessible, indicate that fact and offer other valid providers, not a false promise or skipped chronological episode.

### 8.4 Cache, scheduling and quota policy

Default refresh target is approximately seven days per connected commercial service, staggered across the week. Regional/tier context changes invalidate affected evaluations; explicit user search/opening may trigger targeted refresh on request within quotas. Detailed catalog information can be fetched lazily. No requirement for near-real-time availability.

Use one in-process refresh coordinator, not service processes or an unbounded poller. Persist last successful update, next scheduled due time, cursor/continuation when needed, per-source usage and error state. Development default: assign stable service-specific offsets within the seven-day cadence; resume due work on launch without bursting all missed updates. Enforce configurable per-provider request/credit budgets, modest concurrency, deduplication, documented cache TTLs and API terms. Honor rate limits/Retry-After, exponential backoff with jitter and bounded retry attempts for transient errors; pause gracefully on authentication/credit exhaustion and expose nonblocking status. No paid overages or plan upgrades.

Prefer incremental changes/deltas when available. If full candidate listings must be paged, keep a bounded rotating index and continuation rather than repeatedly scanning the whole catalog. Refresh known relevant titles and bounded recommendation pools with priority over broad discovery. Retain valid cached evidence across transient failure; mark stale/uncertain cached positive evidence unverified rather than claim a current confirmed entitlement. A known expiry/removal is excluded. Record freshness and support configurable staleness policy consistent with provider cache limits; do not treat a failed or partial refresh as an authoritative empty catalog. Only an explicitly complete, authoritative result for the previously indexed scope may justify a removal based on absence.

### 8.5 User-facing policy and launch

- Ordinary search and all recommendation tracks filter on at least one positive eligible connected offering (confirmed, additional-cost or unverified). A metadata-only title with no positive availability evidence is not shown as watchable or recommended. An unverified offer receives a clear badge in both search and recommendation results. A known inaccessible offer is suppressed from selectable watch targets; another eligible offer may still qualify the work.
- History, ratings, intentionally saved Watch Later entries, and explicitly invoked external/manual review lookup may retain/display unrelated or unavailable media as historical/catalog identity, clearly distinguish access status, and never claim it is watchable. Ordinary search is not a global metadata database.
- Watch Later is user-maintained per exact ViewerSet, separate from recommendations; preserve its entries when offers lapse, show access/unknown state, and do not auto-remove them.
- Prefer verified direct title/episode URLs; validate provider-specific allowed schemes/origins and launch parameter constraints. Reuse existing service profile and safe playback manager. A provider homepage/search fallback carries the intended title and resume/episode target, not an assertion of successful navigation. Additional-cost launches must remain visibly distinguished; the hub does not automatically rent, purchase or subscribe on the user's behalf.
- Use direct service access observations to improve offer evidence only when they reliably indicate the title, region/entitlement context and result. Successful playback does not itself prove the subscription included it (it might be a rental); separate cost evidence from accessibility.

### 8.6 Acceptance fixtures

- No evidence for title T on connected services: T absent from ordinary search/recommendation candidates even if TMDB has metadata.
- Generic positive Prime subscription offer with exact tier unknown: T eligible and Availability unverified marked. Confirmed tier denial: that offer hidden; a distinct available rental offer can qualify with Additional cost marked.
- A known region-blocked offer does not remove historical ratings or an existing Watch Later entry, nor suppress a valid local Plex copy.
- Expired login or API outage does not turn every service offer into known inaccessible. Cache retained with honest freshness; no bulk deletion on partial result.
- Staggered weekly scheduling respects per-source free-tier quota, even after a long shutdown; no catch-up request burst or chargeable upgrade.
- Opening a shortlisted item's detail fetches/caches rich metadata; broad candidate discovery stores only lightweight information.
- Two identical queries within cache validity perform at most one necessary external lookup; no per-keypress query storm.
- A verified relevant subsequent success/refresh can replace stale denial, but generic subscription evidence does not erase explicit plan-specific restriction.
- Series-level evidence with no episode granularity displays unverified for specific episode target; known inaccessible current episode is not automatically skipped.
- User's local Plex library is independent of public Plex streaming availability.
- A direct launch uses the appropriate persistent browser profile and rejects an arbitrary or untrusted URL; no automatic purchases.

## 9. Comparative review and ranking

The agreed rating system is individual, categorical and comparative. Do not request numerical scores or free-written reviews. Explicit judgments and rating history are durable; effective categories, latent rankings, displayed scores and uncertainties are derived on demand. A shared viewing never creates a group rating.

### 9.1 Review lifecycle and context

A ReviewSession represents one viewer's optional review of a movie work or television series work, with edition context when relevant. It may be initiated from a post-viewing prompt or explicitly by the user at any time. Validate rater identity explicitly; a multi-viewer launch may offer review to all its participants, but each person's review, comparisons and cancellation are independent.

Review flow:
1. Select Liked, Neutral, or Disliked (always show these categories in that order or a consistent UI order; do not force equal thirds).
2. Commit a RatingEvent immediately on category confirmation. A cancellation before category confirmation creates no rating; a cancellation afterward keeps the category and any already committed decisive comparisons.
3. Offer up to three pairwise comparisons by default against distinct eligible already-rated targets in the same effective rating pool. The budget is the number of comparison cards presented, including skipped/unsuitable comparisons. Never force three. Select each comparator using evidence from previous completed comparisons; stop if there are no candidates, budget exhausted or viewer cancels.
4. Allow preference for either title, Skip, Not a useful comparison, or End review. Skip/unsuitable do not record a decisive preference, do not reverse a previous decision, and do not require an additional card. Record skip/unsuitable presentation feedback separately for comparator avoidance/evaluation.
5. Complete or abandon the review session; retain all previously committed explicit judgments. Offer later manual reviews or re-ratings. Do not silently infer a preference from time spent in the overlay.

Movies and series occupy separate pools. Series ratings apply to the series, not individual seasons/episodes. For movies preserve playable edition context and rate the observed edition when known, projecting to work-level by default as in §3.6. Treat other metadata presentation or rating scope changes as explicit user actions, never construct a judgment for an unseen edition.

Logical RatingEvent fields: stable event ID, Viewer ID, target work ID, optional specific edition ID, explicit category, occurred/commit time, optional ReviewSession and viewing/launch references, initiation source (automatic offer/manual), and a review-context snapshot. Context includes measured view count and distinct imported/manual completion evidence known at review time, current series/episode/media progress if reliably known, associated viewing context, source/provenance of position, and recorded progress classification. Manually initiated reviews must be marked manual. Unknown progress remains unknown; optional user-supplied progress is explicitly manual and never a measured coverage event. Do not fabricate a viewing count or timeline position simply to complete a review. Keep the historical snapshot even if evidence is corrected later; any corrected derived interpretation must be distinguishable from what was known at review time.

PairwiseComparison fields: stable event ID, Viewer ID, two distinct raw target references (work/edition known), displayed category and media pool at judgment time, decisive preferred target or skip/unsuitable outcome, timestamp/commit sequence, and associated ReviewSession. Store order/presentation context for de-biasing and comparator evaluation where useful. Enforce rater and pool consistency on new comparisons at acceptance, and retain original judgments if categories change later.

### 9.2 Automatic review offers and configurable milestones

Review prompts are optional, nonblocking and can be dismissed by the standard B/cancel action. Present at most one automatic review offer per dashboard return; offer a single relevant title and allow the actual viewers to independently choose whether to review it. Do not crowd a binge return with a queue of mandatory reviews. Other titles remain manually reviewable. No automated prompt should appear merely because older data was imported, corrected, reclassified, or a milestone policy was changed.

Default milestone policy (configuration-driven, independently enable/disable rules):
- Movie: a newly established completed viewing for a viewer from the just-finished launch, including later measured rewatch completions where appropriate. Raw end/credits hints are not by themselves measured completions.
- Television: first three distinct completed required/mainline episodes (or first season completion if that season is shorter); subsequent season completions; first newly reached caught-up or completed status, or newly achieved caught-up status after additional required releases.
- Do not generate a separate series rating for a specific episode or season. Multiple milestones reached during one launch coalesce into a single series review opportunity.
- Manual review is available regardless of eligibility, previous prompts or cooldown; manual progress may be supplied or remain unknown.
- Track milestones per individual Viewer and work, not per group. Unknown attribution/excluded playback cannot generate participant review offers. A title can be relevant to multiple viewers without requiring everyone to review it.

Represent milestone evaluation as a versioned policy module and configurable values (first-episode count, enabled milestone types, review comparison budget, optional re-offer cooldown). A policy change applies prospectively to newly qualifying playback, not a retroactive burst of prompts. Use semantic milestone keys for deduplication (e.g. first-establishment, viewer/work/season ID, known release-context membership, measured completion ordinal on a movie/timeline), not policy version alone. Do not prompt again for the same consumed/dismissed milestone merely because the threshold/configuration changes. Track actual offers and decisions, not implicit ratings. Provisional default cooldown: 24 hours per viewer and work for automated re-offers; manual review bypasses it. If several works qualify, prioritize most recent relevant playback/milestone and issue one optional prompt; maintain manual access to other works. Prompt thresholds must be editable through configuration without code changes.

### 9.3 Effective rating targets, categories and pairwise graph

Build effective nodes independently per viewer:
- If no edition divergence exists, project all explicit events about editions of the movie and the general work to one work node. Latest valid categorical judgment by commit order controls its active category. Preserve all raw edition events.
- Evaluate divergence by the latest explicit categorical rating per specifically rated edition. If at least two editions have different current categories, create separate effective nodes for the specifically rated editions of that work for this viewer. Preserve any explicit general work rating as general fallback/context for an unrated edition, without treating it as a third ranked duplicate of the differentiated editions. If no general rating exists, another unreviewed edition's preference is uncertain, not a confident selection of one conflicting edition. These fallbacks are engineering defaults.
- If subsequent explicit edition ratings eliminate category divergence, re-collapse to work node without loss of history.
- TV series has a series-level node. Never project ratings to another viewer or merge movies and series into one pool.
- A comparison raw target maps to a current effective node by these rules. When a work is collapsed, its edition endpoints map to that work node. When divergent, a comparison explicitly made about a specific rated edition maps to its edition node; an ambiguous general-work endpoint must not be copied to every edition. Keep ambiguous comparisons in history but omit them from the current divergent rank graph.
- Omit effective self-comparisons and edges between different current categories/media pools. Category choice governs the displayed score range and takes precedence over conflicting historical cross-category comparisons. Keep raw comparisons if an item later changes category and the edge can become eligible again.

For each unordered pair of distinct effective nodes in the same current pool, the latest decisive valid comparison controls the direction of the active edge (timestamp/commit order resolves ties deterministically). Skips and unsuitable results do not change direction. Keep contradictory and superseded judgments in history. Provisional recency weighting: use the latest decisive edge plus agreeing judgments since the last opposing decisive judgment, exponentially decayed from a supplied as-of time with configurable half-life (initially 365 days), and cap total agreeing weight per pair at 3. Opposing earlier evidence is retained but cannot outvote the latest decisive direction for that pair. Do not allow repeated comparisons to dominate the whole graph merely because they were repeatedly offered. Use no future comparisons in an as-of calculation.

### 9.4 Regularized Bradley–Terry ranking

Fit each independent Viewer × media type (movie or TV series) × active category pool. No cross-viewer or cross-category latent score comparison is required. Include every effective rated target in its appropriate pool even if it has no edges. A pool with no comparisons is still valid, but relative preferences are unknown/tied.

For each node i, fit real-valued latent strength theta_i. For an active directed edge i preferred over j, model P(i > j) = sigmoid(theta_i - theta_j), with edge weight w_ij from §9.3. Minimize the negative weighted logistic log-likelihood with positive L2 regularization:

    L(theta) = sum_edges w_ij * softplus(theta_j - theta_i)
               + lambda/2 * sum_i theta_i^2

Default lambda = 1.0, configurable and versioned. Positive regularization anchors disconnected nodes and makes the fit well-defined even for separable or cyclic judgments. A soft statistical ranking may disagree with an individual edge in a contradictory cycle. Do not alter any raw comparison to enforce a transitive ordering. Strengths are relative latent model values, not calibrated probabilities of enjoying a title or raw scores out of 10.

Implementation default: a pure strict-TypeScript function taking sorted node IDs, active edges, effective as-of time and model parameters. Deterministically optimize using zero initialization, stable softplus and sigmoid, analytic gradients and backtracking gradient descent (or another tested deterministic convex solver). For each edge:
- q = sigmoid(theta_j - theta_i)
- gradient[i] -= w_ij * q
- gradient[j] += w_ij * q
- initialize gradient[i] with lambda * theta_i for every node.

Choose steps that reduce the objective (e.g. Armijo backtracking, starting step=1, halve on failure, sufficient-decrease constant=1e-4). Initial tolerance: max absolute gradient <= 1e-6; maximum 500 iterations with a documented bounded line search; check finite inputs/outputs. Return solver diagnostics (converged status, parameters, iteration count, objective residual) with derived results. A nonconverged/invalid fit must not fabricate high-confidence rank: fall back to category-only or the last valid compatible result with an explicit provisional status. A no-edge pool produces zero strengths without optimization. The optimizer can be replaced only with compatible behavior/versioned results and regression fixtures.

Keep evidence-confidence metrics separate: decisive unique partner count, active edge weight, graph connectivity, and optionally approximate uncertainty from the local Hessian diagonal. Uncompared or disconnected sparse results must not be interpreted as highly certain. Fit and scores are derived; optional disposable per-pool caches are invalidated by category/edition projection, comparison, correction or policy changes and take as-of/recency into account. No paid external inference.

### 9.5 Displayed score normalization

Displayed scores are optional read-only derived ranks (not prompt inputs, not absolute judgments). Preserve the agreed category ranges:

| Category | Score range |
| --- | --- |
| Disliked | 0.0–4.9 |
| Neutral | 5.0–7.9 |
| Liked | 8.0–10.0 |

Within a pool of n rated effective nodes, order ascending by fitted latent strength (worst to best within that category). Assign zero-based rank r. Treat numerically equal strengths within a configurable numerical tolerance (default 1e-6) as tied and use the mean rank of all members of the tie group; do not use an arbitrary ID tie-break to invent a score difference. A stable ID tie-break may order equally ranked cards in the UI only. Map ranks to interior quantiles:

    score = lower + (upper - lower) * (r + 0.5) / n

Round to nearest tenth deterministically and clamp to the category range; no display-category crossing due to rounding. Singleton and fully tied pools map to their category midpoint, explicitly provisional if no comparative evidence. For Liked: n=1 produces 9.0; two distinctly ordered titles produce 8.5 and 9.5; five distinctly ordered titles produce 8.2, 8.6, 9.0, 9.4, 9.8. Do not force endpoints after a small number of ratings. Adding/re-rating another title may change other displayed scores without altering their explicit judgments. A different pool/category always maps to its own range. Ranking algorithms may use category, strength and evidence directly rather than feeding the quantized display score back as if it were a training label.

### 9.6 Adaptive comparator selection

After each category/decisive comparison, update the effective graph/fit (or current approximation) for this review. Candidate targets must be different effective nodes in the viewer's same current category and media pool; do not offer the same work twice under collapsed edition aliases. Do not re-offer a card already offered in that review, including skipped/unsuitable cards. For a new rating with no other eligible title, store category only. Prefer comparison candidates with related metadata and probable similar preferences; allow some cross-genre comparisons to avoid isolated clusters. Metadata gaps must not block review or spawn a large enrichment/model call.

Provisional deterministic selection algorithm:
1. Enumerate eligible rated targets. If none, finish review.
2. Prefer pairs not recently decisively compared or marked unsuitable (initial configurable cooldown 30 days; relax if necessary and appropriate for an explicit re-rating). Avoid recently marked unsuitable pairs unless user explicitly requests them.
3. Compute probability p = sigmoid(theta_target - theta_candidate) using current strengths, or 0.5 where unknown. Approximate basic closeness/information using 4*p*(1-p) (peaks at 0.5); increase priority for poorly connected/uncertain targets where a comparison would add a new edge, or where it connects known separate comparison components.
4. Compute metadata similarity from available genres/keywords (e.g. Jaccard; if unavailable, use neutral 0.5 rather than zero). Prefer a blend of closeness, comparability, novelty/connectivity and usable comparator evidence. Initial deterministic scoring weights: 0.55 closeness, 0.35 similarity, 0.10 novelty/connectivity indicator; stable tie-break by evidence and node ID. Recompute after each decisive comparison; validate with synthetic preference fixtures rather than requiring a complex active-learning model first.
5. Permit occasional cross-genre comparisons among sufficiently close candidates (configurable schedule, e.g. one among every five eligible comparisons where a useful cross-component edge exists); skip if no reasonable candidate. This is an optional selection path, not an additional forced card.
6. Present one card and persist the result/presentation. Stop at the configured budget (three default), cancellation or exhaustion. Do not make an unsuitable/skip outcome into a numerical preference.

Keep the selection policy, solver and display normalization independently versioned. The implementing engineer may tune numerical weights, tolerance and cooldowns against the acceptance fixtures without changing the core user-agreed rating UX. Never conflate ranking strength with the recommendation model's absolute predicted enjoyment.

### 9.7 Acceptance tests

| Scenario | Required result |
| --- | --- |
| First Liked movie; no other Liked movie | Persist category; no comparison required; optional score midpoint 9.0 |
| Two Liked movies, one decisively preferred | Winner 9.5, loser 8.5 (default normalization); no forced 10.0 |
| Two Liked titles with no decisive comparisons | Equal provisional score; stable display order does not turn tie into distinct scores |
| Add a new title to a ranked pool | Derived scores may shift; no mutation of raw judgments |
| Cancel after category selection and one card | Category and prior accepted decisive result retained |
| Skip or unsuitable comparison | No reversal of old decisive result; no fabricated tie/preference |
| A > B then B > A | Active edge B > A; both judgments retained |
| A > B, B > C, C > A | Fit terminates deterministically; contradictory raw edges preserved |
| Disconnected comparison components / no edges | Finite regularized strengths, uncertainty reflected; no fabricated evidence |
| Change a title to a different category | Displayed range changes; cross-category active comparisons omitted; raw edges retained |
| Same work's two editions: viewer A Liked/Disliked, viewer B Liked/Liked | A has distinct edition rating nodes; B collapsed; no cross-viewer effect |
| Re-rate divergent edition into same category | Collapse effective scope where appropriate; historical differences preserved |
| Shared movie completion | One optional prompt opportunity; each participant independently reviews or dismisses; no group rating |
| Complete first three mainline episodes or shorter first season | Configured initial series milestone is eligible; no episode-specific rating created |
| Complete several milestones in one launch | At most one automatic offer after return; manual access remains |
| Change milestone threshold/configuration or import old history | No retroactive prompt burst; manual review remains available |
| Manual review unknown viewing location | Store manual source and unknown progress; do not fabricate episode/context |
| Correction changes viewing attribution after review | Recalculate derived context as appropriate, preserve the original viewer's explicit rating |
| Unsupported/invalid optimizer input | Reject or return documented provisional/category-only result rather than NaN/rank fabrication |

## 10. Local recommendations

The following are agreed product principles: explicit preferences initially dominate weaker behavioral signals; combine individual enjoyment predictions using a configurable mean/minimum blend with lambda=0.5 by default; use general acclaim, popularity and diversity for cold start with no mandatory onboarding; for group rewatches emphasize time since the most recent meaningful viewing by any participant and use shared recency as secondary evidence. Model formulas, weights, priors, feature vocabulary and thresholds below are provisional, versioned engineering defaults to provide an implementable baseline, not empirically calibrated claims.

### 10.1 Input and independence contracts

The recommendation use case receives current exact ViewerSet, as-of time, requested row/track sizes, current eligible catalog, applicable active evidence and model/configuration version. Return ordered candidate IDs, selected eligible offering(s), internally explainable score components, availability/seen badges and relevant uncertainty. Derive results on demand from accepted effective data; optional ephemeral cache keyed by viewer set, candidate/evidence/config/model versions and freshness, invalidated when relevant inputs change. Persist explicit model artifacts/version diagnostics where necessary; do not make stored recommendation rows an authoritative source.

Do not send personal history/preferences or model features to external inference. Use local regularized conventional ML first. Strict TypeScript is sufficient for the baseline; an isolated Python ML worker is optional if a later validated model/library warrants it. Never require a paid LLM API. Model use is downstream of availability and attribution filtering, not a source of provider truth or an operation that changes resume pointers.

Use separate personal prediction models for each viewer, with distinct movie and series training pools by default. Shared viewing contributes exposure evidence to participants per the effective attribution model; shared skips/replays must not be attributed to a specific decision-maker. Do not train an individual model using episodes unattributed to them, excluded playback, another viewer's explicit ratings or an assumed provider-profile identity.

### 10.2 Feature and evidence construction

A recommendation candidate is a canonical movie or series with an eligible connected offering; resolve edition-specific preference context when relevant. Keep the media work identity stable even when offers change. Use bounded feature extraction from the lightweight index and permissible cached detailed metadata. No bulk metadata calls for every candidate.

Version a deterministic sparse metadata feature vocabulary and coding:
- intercept (unpenalized or weakly regularized as specified below);
- multi-hot genre, selected keywords/themes, language, origin region, release decade, media type where useful;
- movie runtime / series characteristics when reliably known;
- bounded frequent creative contributors (cast/director/creator) or other verified metadata features as the catalog supports them;
- explicit missing/unknown feature categories rather than fabricating missing values. Normalize multi-valued groups to avoid a title having a high magnitude simply because it has many tags; deterministic L2 normalization of non-intercept feature groups is an initial default. Use sorted stable feature IDs and an out-of-vocabulary policy.
- Later optional local embeddings can add semantic similarity, but the baseline must function with ordinary metadata alone.

Retain the feature schema version, vocabulary and metadata revision used by each fitted model. Avoid title ID memorization as a predictor for unseen works. Edition-specific contextual features may be added when available; divergent explicit edition preferences remain distinct, and do not generate confident generalizations to other cuts from one contradictory edition judgment.

Generate one effective category label per viewer / rated target, based on §9 (preserve older raw evidence). For the first model use fixed ordinal/soft targets: Disliked=0.25, Neutral=0.65, Liked=0.90 (configurable anchors, not user-entered numerical ratings). Weight each latest explicit category label 1.0 initially; pairwise raw/effective edges contribute relative preference loss, not translated into fabricated category judgments. Do not use the displayed quantile score as an absolute ground-truth training label. Use recency weights/active-edge policy from §9, capped by the effective pairwise model to prevent repeat comparisons overwhelming each distinct title.

Build behavior summaries from directly supported effective evidence by viewer and work; retain independent features for completed exposure, measured counts, repeat views, binge behavior, recency, skip/replay rates and position/state uncertainty. Distinguish imported/manual completion evidence from measured intervals and do not manufacture skip, binge or wall-time features from a declaration. A gap, expired login, partial import or loss of telemetry is not an abandonment signal. Background playback counts as exposure but is not certain attention. Avoid coding a skip or scene replay as liking/disliking its subject.

Initial weak behavior labels (engineering defaults until validated):
- Credible completed movie or caught-up/completed series: weak positive target 0.65.
- Credible repeated completion/rewatch of a work: weak positive target 0.75, taking precedence over rather than stacking the first positive label.
- Verified binge of several completed mainline episodes in one launch may be a weak positive signal, target 0.65. Default binge label requires at least three distinct completed episodes in that launch, configurable; no inferred binge from a long paused session.
- Started/in-progress but uncompleted is not an automatic negative, and skip/replay frequency alone is not a categorical label. Preserve these features for later learned influence/evaluation. A user-excluded observation has no positive or negative behavior training effect.
- At most one aggregate weak label per viewer/work/edition context; cap its initial weight at 0.25 versus a unit explicit label. If explicit preference is already available for that target, further downweight weak behavior to 0.10 so it cannot routinely override a clear category. Where behavior provenance is less reliable (e.g. a manual/import declaration), use conservative lower confidence or no behavioral label; do not equate a completion declaration with a confirmed repeated traversal.
- Exact-group behavior evidence describes that group's exposure, not one member's preference. It can later support group-specific refinement after sufficient data and withheld-evidence validation, but the initial model must work entirely from individual models and the aggregate score.

These numerical weights are configurable, observable in model evaluation and explicitly provisional. Do not silently learn risky behavior-to-liking relationships or treat engagement as synonymous with satisfaction. Add/change signal weights only through versioned evaluation; explicit judgments remain the primary preference evidence.

### 10.3 Cold-start prior and personal model

For a candidate x, define a general prior p0(x) in [0,1] from normalized broad rating/acclaim and popularity; use meaningful critical/expert acclaim if available with provenance, otherwise label aggregate public rating honestly rather than calling it critical consensus. Use confidence-adjusted acclaim (shrink sparse ratings toward neutral using count/coverage if available) and a normalized popularity statistic within a stable candidate snapshot/type. If either value is missing, use a neutral 0.5 for that component, not zero quality. Example initial monotonic baseline:

    p0(x) = clamp(0.45 + 0.30 * acclaim(x) + 0.15 * popularity(x), 0, 1)

Catalog/genre diversity is achieved through selection, not a requirement that new viewers complete an onboarding questionnaire. Do not attribute existing household preferences to a new viewer merely because they are in the same household.

Proposed baseline personal model: regularized soft-label logistic content model. Let f(x) be the versioned feature vector, a(x)=b+theta·f(x), q(x)=sigmoid(a(x)). Fit the sum of weighted binary cross-entropy soft-label losses for explicit categories and weak behavior, plus weighted pairwise logistic losses using the active preferences in §9 projected into the same viewer/type model, and positive L2 regularization:

    loss = sum_label w * BCE(soft_target, sigmoid(a(x)))
         + pairwise_scale * sum_preferred_edge w * softplus(a(loser) - a(winner))
         + regularization/2 * ||theta||^2
         + bias_regularization/2 * (b - logit(0.65))^2

Use defaults pairwise_scale=0.5, regularization=1.0, bias_regularization=1.0, configurable. Implement a deterministic convex optimizer with stable sigmoid/softplus, analytic gradients and convergence/provisional fallback as in §9's solver conventions. A small dataset requires no GPU. Source data and feature extraction remain reproducible; a failed or invalid fit falls back to the general prior and clearly lower confidence rather than random high scores. For empty training data the prior alone determines enjoyment.

Let effective evidence mass N be the sum of distinct effective category-label and behavior-label weights, plus a small bounded contribution from distinct active comparative edges (default 0.25 per unique comparable pair, capped to avoid repeated comparisons swamping category labels). Define personal blend alpha=N/(N+8) by default. For an unrated candidate use:

    p_viewer(x) = alpha * q(x) + (1-alpha) * p0(x)

This ensures prior influence drops gradually as personal evidence grows. An explicitly rated candidate has direct evidence; for recommendation scoring use its explicit category anchor with bounded within-category relative-position adjustment derived from effective comparisons (not rounded displayed score), blended predominantly toward direct explicit preference (initial direct weight 0.8). If edition preferences diverge, use the relevant explicit edition or documented general fallback, not the conflicting rating of an unrelated edition. The direct score never creates a new explicit rating or measured viewing. Scores are model estimates, not calibrated guarantees about enjoyment.

Compute prediction confidence using evidence mass and metadata proximity/coverage: a default simple measure combines alpha with maximum meaningful similarity to independently rated/weak-label works (e.g. cosine on shared known metadata groups); absent comparable metadata yields conservative low confidence. Explicitly rated targets can receive stronger direct-evidence confidence while respecting recency and graph quality; numerical confidence mapping is a versioned engineering parameter. Return score and uncertainty/confidence separately. No-data or missing-feature cases remain valid and low confidence.

Fit/update only as needed after evidence/feature/config changes or explicit scheduled/manual evaluation. Do not continuously retrain on position samples that don't change relevant effective features; keep raw data regardless. Store ModelVersion records with Viewer ID/type, training cutoff and evidence snapshot digest or references sufficient to reproduce, feature schema and vocabulary, model/algorithm version, hyperparameters, fitted parameters, convergence and evaluation diagnostics. Model artifacts may be discarded/rebuilt if evidence preserved; recommendation lists themselves need not persist.

### 10.4 Group prediction

Let exact ViewerSet contain N>=1 local viewers and each personal estimate p_i(x) in [0,1]. Compute:

    G(x) = (1 - lambda) * mean_i(p_i(x)) + lambda * min_i(p_i(x))

Default lambda=0.5, configurable within [0,1]. Solo score equals the individual's estimate for any lambda. No hard veto solely because one individual is predicted to dislike a candidate; direct dislike should decrease expectation and the minimum term should penalize a bad fit. Do not average only the known/rated viewers: a cold-start member still contributes their general-prior estimate and low confidence. Aggregate reliability conservatively (e.g. max individual uncertainty for reliable picks; mean uncertainty for discovery exploration). Use the exact ViewerSet for group context; viewing group identity remains independent of membership order.

Illustrative estimates on a 0–10 scale: [10,2] give 4.0 with lambda=.5, [7,7] give 7.0, [9,6] give 6.75. Rankings should prefer a stable broadly appealing candidate over a highly divisive one when group score says so. No predicted score is a household rating.

Later exact-group refinements may learn group-specific residuals from reliable shared behavior once the group has sufficient independent evidence; fallback remains individual aggregate for new/sparse groups. Any residual must be bounded, shrink toward zero on sparse data, retain source distinction and improve held-out predictions or subsequent evaluation before being enabled. Never infer which participant initiated a skip. Do not introduce a separate group review requirement.

### 10.5 Eligibility and rows

First evaluate §8 availability and exclude candidates lacking any eligible connected offering. Include positively evidenced unverified offers with badge and additional-cost offers with cost badge, never inaccessible or no-evidence offers. Group personal statuses are derived from §6 and §3.7; caught-up counts as completed for eligibility until a subsequent required episode release.

| Active viewer statuses | Primary recommendation route |
| --- | --- |
| At least one unseen | Reliable Picks and Discovery; badge Seen by some or In progress for some when appropriate |
| All started and at least one unfinished | Continue Watching (using exact-set intended/suggested target) rather than the two new-to-some recommendation tracks |
| All completed or caught up | Rewatch |

The exact ViewerSet resume pointer and active rewatch/resume intent are independent of recommendation eligibility. An active shared rewatch with a confirmed partial pointer may appear in Continue Watching even though the work also qualifies for Rewatch. A confirmed pointer may predate the started threshold; do not rewrite personal status for this reason. If an all-started group lacks a saved pointer, suggest earliest comparable solo target per §6.5; don't infer a new exact-set pointer from coverage. Display correct edition/episode/position and badges. A specified intended episode that is unavailable remains identified honestly; do not silently jump forward. Watch Later remains an exact-group manually curated list and is not filtered away when access lapses.

### 10.6 Ranking track baseline

Use normalized group expected enjoyment G in [0,1], uncertainty U in [0,1], and traceable score components. The following initial ranking formulas are configurable engineering baselines, not empirically established optimal weights.

Reliable Picks:

    reliable = G - 0.10 * max_individual_uncertainty

Prefer high expected enjoyment with high confidence. When all viewers are cold-start, shared uniform uncertainty cannot distinguish candidates; use the general prior and diversify presentation. Avoid starving new viewers of candidates just because personalized confidence is low. Do not put an all-completed title into Reliable Picks merely because it is highly liked.

Discovery:
- Novelty(x) measures metadata dissimilarity from a bounded set of recent meaningfully viewed works per viewer (default 10 works; use 1 - maximum comparable cosine similarity, group average; neutral 0.5 when unavailable). Controlled novelty is a complement to expected enjoyment, not a license for indiscriminate randomness.
- acclaim(x) uses the credible/shrunk general quality signal and honest provenance from the cold-start prior.

    discovery = 0.65*G + 0.15*novelty + 0.10*mean_individual_uncertainty + 0.10*acclaim

Remain grounded in promising enjoyment. Diversify the selected bounded row (e.g. greedy maximum marginal relevance with small similarity penalty against already selected works) using configurable weighting. Optional seeded temperature-based exploration among a high-scoring shortlist, not arbitrary low-score titles; keep stable browsing order during a dashboard session and reproducible evaluation. Default deterministic selection acceptable initially. Where two rows have the same canonical candidate, presentation may avoid duplicate visible cards by taking the next relevant qualifying item without altering track eligibility. If evidence too sparse, do not fabricate novel genres or offer inaccessible media.

Rewatch: only candidates completed/caught up by every active viewer. Use direct prior explicit preferences where known, otherwise individual prediction. Let recency_any be time since the most recent qualifying actual viewing/exposure for any member (use reliable imported/declaration time only when it actually indicates viewing, not import date); unknown time yields neutral uncertainty, not fictitious very old exposure. Let shared_recency use the exact group's last meaningfully shared viewing when known, else neutral. Transform known elapsed days d with a saturating increasing function (default recency=1-exp(-d/90), configurable 90-day timescale). Similarity_recent measures proximity to recently watched content where available, neutral when unknown; do not make recent similarity a replacement for historical enjoyment.

    rewatch = 0.65*G + 0.20*recency_any + 0.05*shared_recency + 0.10*similarity_recent

Recent viewing by any member depresses the recency component even when the group has not watched together recently or one member's last viewing was years ago. No hard time veto. Individual and exact-group history remain distinguishable. Same exact-set pointer rules continue to govern resume.

Use deterministic tie-breaks with confirmed accessible offering favored over less certain offer when otherwise equivalent; never silently hide known additional cost or unverified access. Do not interpret recommendation score as user rating out of ten. Explain row purpose and relevant badges; optionally show concise grounded reason such as genre overlap or long time since last viewed, not fabricated psychological explanations.

### 10.7 Evaluation and acceptance

Maintain lightweight baselines: general-prior ordering, simple regularized category-only content model, and the content-plus-relative-and-weak-behavior proposed model. Evaluate on withheld later explicit category judgments and decisive pairwise comparisons using time-based splits; train only on evidence available before held-out review time (respect late arrival/import/correction provenance). Record category prediction calibration/classification/ordinal error, pairwise accuracy (ties explicit), ranking quality and candidate/availability coverage. Evaluate whether adding behavior and exploration improves held-out explicit predictions, discovery and subsequent viewing choices; engagement alone is not established enjoyment. Sparse datasets yield uncertain evaluation; report sample size and do not assert a model is superior without sufficient evidence. Do not treat absent telemetry as disapproval. Future group-specific models should be compared against aggregate baseline with observed individual judgments and shared-choice evidence, not fabricated group ratings.

Mandatory fixtures:
- No local history: eligible candidates returned by general priors with diversity, no questionnaire and low personal confidence.
- Explicit Liked/Disliked evidence remains dominant over weak conflicting behavior; one work's many sampled events do not create hundreds of labels.
- Unknown/excluded data never trains personal model. Imported assertions do not produce measured skip/binge features.
- Category rank score changes without new explicit preferences do not become new training labels.
- Separate divergent edition preferences preserved in direct scoring; an unrated edition is not assigned a contradictory strongly confident score.
- Group [10,2] versus [7,7] with default lambda ranks the balanced candidate higher; changing lambda changes the group score, solo invariant.
- A group including a cold-start viewer incorporates that viewer's prior/uncertainty, not someone else's rating or omission.
- Unseen by some/started by all/caught-up by all routes correctly; a newly released required episode can shift rewatch eligibility without changing measured history.
- Known unavailability/no positive offer excludes recommendation candidates; eligible uncertain and extra-cost offerings flagged.
- A recent viewing by one group member depresses rewatch recency despite another member's old viewing; no known date does not manufacture a decades-old rewatch.
- Discovery remains bounded/diversified among promising candidates; Reliable prefers higher-confidence enjoyment; both remain within eligible pool.
- Repeated calls with same inputs/model version/as-of/seed produce reproducible rankings; correction invalidates affected results; failure uses general-prior fallback without compromising launch or data collection.

## 11. Application shell, controller and Windows lifecycle

### 11.1 Approved navigation and interaction

The app is an original television-oriented dashboard, not a recreation of a provider's proprietary UI. Optimize for large-screen readability and keyboard/controller focus. Initial layout uses a stable primary navigation plus content rows/panels; mouse remains supported. Use accessible labeled controls, visible focused state, readable contrast, appropriate scaling and no hover-only required operations. Do not implement a desktop shell replacement or obstruct normal Windows use.

| Route | Content and actions | Availability by phase |
| --- | --- | --- |
| Home | Current viewers, service tiles/quick access, Continue Watching, Watch Later, Reliable Picks, Discovery, Rewatch, recent-launch correction | Service launch/viewers first; rows appear only once implemented |
| Search | Unified connected-service/local-library search, offer status, result detail/launch | Catalog phase |
| Services | Launch enabled provider tiles, profile/sign-in status if verifiable, supported configuration | Initial launcher |
| History & Analytics | Effective individual/exact-group history, measured and asserted completions, playback/behavior metrics, rating history | Passive collection/basic analytics phase |
| Settings | Viewer management, service configuration, region/tier, display, input, bridge setup, import, privacy, backup/export, optional scores and correction/admin access | Incrementally |

Do not present placeholder recommendation rows as working recommendations or invent data about an empty history. A service remains direct-launchable even without catalog or telemetry support; indicate known capability and connection issues without falsely asserting authentication state. Home prioritizes low-friction viewing: service quick access always reachable; viewer selector prominent; Continue Watching visible when genuine progress exists. Watch Later is the current exact viewer set's list, not an individual merged list. Availability and additional cost badges appear per offer in search/detail/recommendation, not as misleading work-wide cost claims. Existing unavailable watchlist/history entries remain visible as such.

Startup viewer selection: show nonempty multi-select prompt, preselect last valid exact ViewerSet, permit add viewer through Settings or onboarding. Confirm before opening a managed launch; no automatic inference from profile labels. Saving current selection updates remembered configuration. Between launches, allow changing it without modifying historical attribution. During active launch the MVP does not offer mid-launch member changes; the domain supports future separate attribution intervals. On return, immediate launch-wide correction actions in §7.6 use the same picker.

Navigation default:
- D-pad/arrow keys move visible focus predictably through rows/grid/sidebar; A/Enter activates; B/Escape backs out or cancels within dashboard; controller repeat debounced; mouse click/touch does not strand controller focus.
- Modal focus is contained; cancel restores focus to the invoking visible control. Store route and focused item per navigation stack; when an item disappears, choose nearest valid focus target. Scrolling follows focused row/card. No focus trap that prevents exit.
- In playback sites retain normal browser input; controller-to-mouse support may be provided via the existing helper or documented compatible utility. Do not intercept provider-specific B actions globally. Dedicated configurable return keyboard shortcut/controller chord (initial suggestions Ctrl+Shift+F12 and held View+Menu, subject to actual device availability/conflicts) is active only during a managed launch. If optional chord unavailable, keyboard return and ordinary browser/window close remain functional.
- A single optional post-launch review offer follows §9; B dismisses without judgment. User-directed correction remains separately available. On any error/path that returns to dashboard, restore a visible actionable focus target and tell the user what failed.

Initial UI acceptance: using controller alone, select viewers, select service, launch, return, correct attribution, cancel, navigate back to Home without needing a mouse. Provide keyboard alternatives for all actions; use real provider controls or mouse helper for in-page actions. In later phases search an available title, inspect alternatives/cost/uncertainty, choose correct provider, save/remove Watch Later, view progress and complete/dismiss an optional review.

### 11.2 Display targeting

Persist a display selection using the OS/Electron display ID plus available non-sensitive geometry/label or stable hardware hint; do not assume a numeric ID remains stable across reconnection or reboot. If the remembered display can be identified unambiguously, put dashboard fullscreen there and request provider window placement on that display. Validate provider fullscreen/window positioning on physical Windows/projector hardware; don't claim success based on a spawn PID.

If the configured display is missing, open ordinary windowed dashboard on the primary display, offer display selection, and do not fullscreen-seize the primary screen. Reconnection does not forcibly move/focus windows mid-playback; offer reselect/apply or apply at the next launch. If display is lost during launch, restore a usable dashboard when possible and report display loss; don't globally manipulate unrelated windows. Test DPI/multiple monitors, unplug/reconnect, projector power-cycle and application restart.

### 11.3 Playback manager boundary

Build incrementally on the pinned upstream Electron/Edge app-mode launcher. Before changing it, build/run and inspect actual existing scripts, navigation, config and launch implementation. Preserve license notices and viable upstream behavior. Do not recreate an embedded streaming browser or affect other Edge profiles.

Define a narrow Windows window supervisor interface:

- `listCandidateWindows()`: current top-level windows with ephemeral handles, PID/process-start identity, geometry/display and other verifiable ownership context.
- `spawnProvider(validatedLaunchCommand)`: spawn a known browser/executable with allowlisted argument array, no shell command string and no user-supplied arbitrary parameters.
- `awaitOwnedWindow(launchContext, beforeSnapshot, deadline)`: return verified new owned window or ambiguous/timed-out result. A spawn PID may exit or route to an existing Edge process; process name/title/profile alone is not sufficient proof of window ownership.
- `placeOwnedWindow(ownedHandle, selectedDisplay)`: verify identity at time of use; return success/unsupported/failure; retain normal desktop.
- `requestCloseOwnedWindow(ownedHandle)`: graceful close only after rechecking exact handle/process-start identity and current ownership.
- `observeOwnedWindowClosed(ownedHandle, deadline)`: resolve actual closure, not just process exit. Handle normal manual closure and app crashes safely.

Provisional implementation approach: reuse existing Windows integration where it can establish per-launch ownership; if a small native helper is necessary, use tightly scoped, audited known operations (Windows API or fixed packaged helper with typed arguments), not arbitrary PowerShell/command execution exposed through IPC. Never use global process termination by browser executable name, close all windows in a profile, or treat window title as authority. Permit bounded forced termination only if the process is unequivocally exclusive to this launch, normal close failed and the user explicitly authorizes it; otherwise offer manual close and restore dashboard. An unproven ownership path is launch-only/monitor-placement-limited, not permission to guess.

Service config validates normal HTTPS provider targets or explicitly allowed local-media server URL/desktop application targets. Persist a stable per-service Edge user-data-directory reference under controlled app profile root; do not create one per viewer or media item. Normalize and reject path escapes, unsafe schemes and arbitrary arguments. For local HTTP media interfaces allow only configured, validated intended local server endpoints; no general URL execution. Provider redirects/MFA stay in the browser's normal isolated authentication flow. Preserve existing sign-in state, and never read/store browser cookies, passwords, session tokens or DRM internals.

### 11.4 Launch coordinator state machine

Use one coordinator mutex/admission guard in application main process; MVP accepts at most one managed LaunchSession at a time. One active launch is not a global uniqueness constraint in SQLite/domain. Electron's single-instance app guard should prevent accidental duplicate coordinator processes on the same machine; independently collected unmanaged observations are still valid. All state transitions serialized; write launch row and transition log transactionally, with timestamps/reason codes. Trace state transitions, not credential-bearing URLs.

| Current | Trigger | Next | Action |
| --- | --- | --- | --- |
| Dashboard / idle | Valid launch request, nonempty viewers confirmed | preparing | Acquire guard, create LaunchSession, snapshot windows, resolve intended target/profile and display |
| preparing | Valid executable/arguments, process invocation accepted | waiting_window | Start bounded monitor; dashboard remains visible until success |
| waiting_window | Verified owned window appears | active | Place/request fullscreen on selected display; once window is usable, hide/minimize dashboard as appropriate; keep main/bridge running |
| preparing / waiting_window | Error, timeout, cancel | restoring | Record failure/cancel, close only a verified owned candidate if appropriate, restore dashboard and guard |
| active | Dedicated return request | return_requested | Stop accepting additional managed launches; request graceful close of owned window |
| return_requested | Close request made | waiting_close | Wait for actual closure within grace period |
| active / waiting_close | Verified manual or requested window close | restoring | Finalize lifecycle based on observed source evidence, never fabricate playback end |
| waiting_close | Ambiguous identity or grace timeout | restoring | Report window not safely closed; allow user manual close, no global kill |
| active | Failed/lost window, provider crash, display loss, app interrupt | restoring / interrupted | Preserve accepted history, display actionable status, don't infer completed playback |
| restoring | Dashboard restored | completed / failed / interrupted → idle | Finalize launch row, release guard, show recent-launch corrections and optional eligible review |

Provisional configurable deadlines: 20 seconds window appearance, 5 seconds graceful close, bounded restore retries. Let the user extend/retry/manual-close rather than freezing the state machine. Repeated launch/return commands are idempotent: decline a second launch while guarded and ignore duplicate close requests. Dashboard restoration occurs in a finally path on all exceptions. A browser network authentication prompt is not a launcher failure. If a user exits/returns while a launch remains manually open, surface the unresolved owned window state; do not silently terminate unrelated instances. On crash/restart, mark stale managed launch records interrupted; do not silently reattach or terminate windows using saved handles, and do not infer completion or clear browser profiles. Offer normal dashboard recovery; any late durable observation keeps its already verified source launch association and effective attribution, subject to correction ledger.

### 11.5 Bind browser observations to a managed launch

A provider-specific browser profile is necessary for session persistence but not sufficient for viewer attribution. Implement a verifiable launch association as part of the browser telemetry proof of concept, rather than assuming all events during an active launch are attributable. Default proposed handshake:
1. Create a short-lived, one-use random correlation nonce for the LaunchSession in the hub. It is not a streaming credential and is never sent to a streaming site or logs.
2. When extension-assisted launch is verified to work in Edge app mode, launch a bundled extension-controlled bootstrap page with nonce (fragment or other local-only mechanism); service worker authenticates with hub, claims the nonce for its trusted source/profile and binds the specific browser tab to the launch. Hub supplies only the validated provider target. Then navigate the same tab/app window to the target.
3. Extension maintains tab/player binding independent of Socket.IO connection ID; authenticated messages reference launch association and source stream. Validate association again on hub ingestion. A new media item in the bound player still inherits the launch's default ViewerSet in MVP. Only verifiably related child tab/window contexts may inherit; no unrelated tab in a shared profile inherits from timing or service name. Reconnect, reload and normal service navigation must preserve or explicitly re-establish the association without duplicating launch/viewing IDs.
4. If bootstrap/association cannot be established on a service, direct launch through normal browser URL still works; observations lacking verified context are stored with unknown attribution. Validate alternative typed launch association mechanism during the proof of concept if required, preserving the same security constraints.

This browser binding establishes the source observation's attribution context, not direct authority to operate arbitrary Windows handles. Window ownership must be independently verified for graceful close/placement. A launched browser can have zero viewing sessions. A transport disconnection is not an end-of-playback event.

### 11.6 Typed IPC and extension message surface

Do not expose a generic IPC bridge or pass renderer-supplied arbitrary file paths, URLs, executables or SQL. Enable Electron's isolated preload, disabled renderer Node integration, suitable sandbox/CSP and local trusted renderer content. Keep raw provider pages in Edge. Validate renderer requests in main with shared TypeScript/Zod schemas; derive service/ViewerSet/user selections from stable IDs. Return a discriminated result `{ok:true,value:...}` or `{ok:false,error:{code,message,retryable}}`. Error codes are finite (INVALID_INPUT, NOT_FOUND, BUSY, UNSUPPORTED, AUTH_REQUIRED, UNAVAILABLE, AMBIGUOUS, IO_ERROR, CANCELLED, INTERNAL); sanitize diagnostics. Unexpected exception should be caught at boundary, not returned as raw stack or credential-bearing error. Notifications are separately typed and scoped.

Suggested named IPC use cases (group by package; each handler validates authorization/context and delegates to application service):
- `viewer.list/create/rename/archive`, `viewerSet.resolve/confirmCurrent/getCurrent`.
- `service.list/configure`, `display.list/select`, `launch.start/return/status` (start takes service ID and optional canonical/resolved target IDs, not shell or arbitrary URL).
- `media.search/detail`, `watchlist.list/add/remove`, `availability.refreshTarget`.
- `history.list/detail`, `analytics.query`, `correction.changeLastLaunchAttribution/excludeLastLaunch/undo` (explicit launch ID verified as correctable last launch); admin correction commands share domain use cases.
- `import.preview/start/status` (explicit service/provider viewing profile and mapping); `review.start/chooseCategory/nextComparator/answer/end`; `recommendation.getRows`.
- `settings.get/setKnownKey`, `backup.create/list/restore`, `history.export` with explicit validated destination/OS dialog; never generic filesystem.
- Main-to-renderer notifications: current launch state, import/backup/catalog job status, current viewer set change, optional pending review offer, typed data invalidation/status.

Local extension protocol defaults (Socket.IO over loopback, protocol version 1):
- Authenticate connection as pre-paired source. Use locally provisioned random 256-bit bridge secret; server stores nonreversible verifier using Node crypto/authentication policy, compare safely, support revocation. Credential is limited to this bridge, not streaming service credentials. Provision once per service browser profile via extension settings/local pairing. A short-lived single-use pairing code shown by hub and entered in extension can bootstrap a secret; restrict pairing to explicit pairing mode, known extension origin, short expiry, bounded failed attempts and no privileged telemetry/commands before authentication. Keep secret in trusted background storage inaccessible to content scripts. Configure fixed local port (provisional 45435, loopback 127.0.0.1 only); on conflict fail closed with setup guidance rather than searching arbitrary ports. Validate actual Edge origin/permissions and MV3 lifecycle. The MVP does not expose the bridge remotely.
- `bridge:hello`: protocol/source metadata and declared capabilities, return supported version/connection status. Reject incompatible protocol for ingestion with an actionable upgrade status.
- `bridge:claimLaunch`: authenticated source, one-use nonce and binding identifier, response verified launch context/validated target; never use arbitrary user-entered URLs.
- `bridge:events`: bounded batch (default max 50 records / 128 KiB encoded payload) of the observation union (§6.2). Individual stable source ID/event ID; response per event: accepted, duplicate-identical, retryable, rejected-permanent (sanitized reason), with success only after SQLite commit. Invalid payloads rejected; do not allow one bad item to erase valid committed data. Conflict of same ID/sequence with different identity/payload is an error, not a replay. Socket.IO transport retries are not durable guarantees.
- `bridge:command` / result: allowlisted supported action, verified launch/tab/stream binding and typed arguments, e.g. `seek(position_ms)`; validate timeline/target and require positive capability. No generic DOM eval, shell, navigation to arbitrary targets, cross-profile access or credential extraction.
- Local outbox: persist before send, drain on reconnect, delete only accepted/duplicate-identical; terminal rejection preserved as bounded diagnostic and flagged to operator, don't retry forever. Retryable failure backs off. Provisional bounded policy: 50,000 events or 64 MiB, 14-day maximum pending age (configurable); capacity/storage loss/eviction records a durable count and sequence-gap diagnostic where possible, report when connected, and never infer coverage across lost samples. Avoid unbounded retries and data in logs. Keep source-side monotonic sequence/clock epoch through reconnect or start a distinct epoch/stream with explicit boundary. Prefer durable IDs independent of browser socket lifetime.
- Limit resource use: enforce max frame/batch sizes, connection/unauthenticated timeout, known origin allowlist, pairing retry cap and backpressure; use schema validation for every message. No subscription passwords/cookies/session tokens or arbitrary browsing history. Transport is local-loopback only; any remote transport requires a new threat model, TLS and authentication design.

Reference wire event shape (illustrative JSON with synthetic values; shared Zod schemas are normative for wire acceptance, server assigns receipt time, resolves source/session and verifies launch association; do not allow the client to select an arbitrary household ViewerSet):

```json
{
  "protocolVersion": 1,
  "eventId": "00000000-0000-4000-8000-000000000001",
  "streamKey": "player-stream-1",
  "sequence": 10,
  "occurredAtMs": 1800000000000,
  "clockEpoch": "document-epoch-1",
  "monotonicMs": 15000,
  "launchBindingId": null,
  "sourceMedia": { "key": "synthetic-episode-6", "kind": "episode" },
  "type": "PROGRESS",
  "payload": {
    "positionMs": 15000,
    "runtimeMs": 1200000,
    "rate": 1,
    "state": "playing",
    "foreground": "unknown"
  }
}
```

`bridge:events` request wraps an array of such events; the source identity is bound to the authenticated socket, not accepted as an arbitrary client field. A successful per-event response identifies eventId, result (accepted or duplicate-identical) and optional sanitized diagnostic; a permanent or retryable failure identifies eventId when recoverable and an error code. Use a canonical serialization of accepted source content for digest comparison, excluding server receipt timestamp, socket/transport retry metadata and derived canonical/attribution state. Payload discriminator rules: position-bearing events carry nullable known position/state/rate/runtime; SEEK carries separate before/after positions when known; MEDIA_CHANGED carries previous/new source media context; RATE_CHANGED carries prior/new rate if observed; CREDITS_MARKER contains a source-reported start position; ENDED/NEXT_EPISODE/SKIP_CREDITS carries recognized signal and source/target media context where reliable. All type-specific schemas reject arbitrary extra page contents and negative/nonfinite numeric positions; values missing at source are null/omitted explicitly. Clock time/sequence is scoped to the trusted source stream; receipt/server order does not establish content traversal.

These endpoints define allowed functionality; exact internal method naming may adapt to upstream conventions provided the contract and tests remain equivalent.

## 12. SQLite persistence contract and reference migration

The companion `streaming_hub_schema.sql` is an executable reference migration 001 for an empty database (SQLite >=3.38 with STRICT tables and JSON checks). It defines the initial physical table names, columns, foreign keys, unique/check constraints, indexes, migration metadata and guards on the critical append-only ledgers. Use this as the shared schema contract rather than letting separate agents invent tables. Additional migrations are additive/versioned and require reviewed rationale and regression fixtures; do not silently reset a populated DB. Package all 45 tables in the baseline migration; later feature packages may leave unused tables empty, not make their UI functional prematurely. Derivable coverage, viewing counts, effective ranks and recommendation rows are intentionally not materialized as permanent tables.

### 12.1 Connection and transaction rules

Engineering default: use `better-sqlite3` in Electron main/infrastructure, pin dependency and validate native module ABI/rebuild and packaged Windows startup in the first persistence gate. If the actual upstream runtime cannot support it, choose a compatible local SQLite binding through a documented decision rather than changing the domain/schema. Use a single main-process database owner, enable foreign keys for each connection, WAL mode, durable commit settings (initial synchronous FULL), busy_timeout=5000 ms, and serialized transactional writes. Do not use the synchronous driver for unbounded read/training/analytics work on the UI-critical main thread; page queries and move measured expensive pure computations to a bounded worker if needed. Rendering and external adapters never directly open the DB. Parameterized SQL, typed repository inputs/outputs, validated JSON and stable UTC-ms/opaque ID representations only.

Migration runner: consult schema_migration and PRAGMA user_version; migration 001 is executed once on empty DB and includes its own transaction. Ensure foreign_keys ON before migration transaction, verify SQLite version/JSON support, migration version and integrity. Before upgrading an existing database, take a verified database backup; apply each subsequent ordered migration atomically, record version/name and retain immutable migration files/reviewed checksums in repository provenance, and check foreign keys/integrity. Abort with clear operational error on failed migration, incompatible newer schema, identity conflict or corruption; never automatically delete/reinitialize data. Enforce exactly one appropriate database owner and avoid concurrent upgrades.

### 12.2 Entity-to-table/authority map

| Domain boundary | Physical tables in migration 001 | Authority/invariant |
| --- | --- | --- |
| Settings and identities | app_setting, viewer, viewer_set, viewer_set_member | Stable archived viewer identity; membership immutable and canonical, current selection a setting |
| Service/profile/access | service, service_profile_reference, provider_viewing_profile, service_capability, entitlement_context | No provider auth secrets; versioned entitlement scope/verification |
| Catalog identity | media_work, media_edition, playback_timeline, source_media, provider_media_mapping, media_metadata_observation | Raw source metadata/mapping ledger retained; current canonical projection correctable |
| Lifecycle | launch_session, launch_transition, observation_source, source_stream, viewing_session | One managed launch enforced in coordinator, not DB; verified association and unknown distinction |
| Observations | playback_event | Unique event ID and source stream sequence, append-only, accepted payload digest; no source interval fabricated |
| Import/reconciliation | import_offer_state, import_run, import_record, import_record_revision, import_run_record, reconciliation_link | Stable identity + revision history; link evidence, never double count ambiguous duplicates |
| Manual/corrections | manual_assertion, correction | Append-only effective attribution/inclusion dimensions, targeted scope and revocation |
| Pointer | resume_pointer_transition, resume_pointer | Causal durable transition log plus mutable exact-set/scope projection |
| Offers/cache/watchlist | offer_observation, catalog_cache, catalog_refresh_state, catalog_quota_window, watchlist_entry | Versioned offering evidence, lawful disposable cache, bounded quota; manual exact-set list |
| Ratings | review_offer, review_milestone, review_session, rating_event, comparison_presentation, pairwise_comparison | Raw individual judgments, consumed milestone keys, independent adaptive presentation |
| Models | model_version, model_evaluation | Versioned fit/feature/diagnostics, not persisted ranking rows |

`media_work` represents all four kinds; series/season/episode relationships and canonical ordering are validated semantically, not inferred from provider number. For unresolved identity hold `source_media` and observations with optional source-local timeline, map later via append-only provider_media_mapping. A canonical resume pointer keyed by movie/series scope cannot be committed until that scope is reliably known; preserve the unresolved source target/progress and reconcile it when a mapping is confirmed, rather than inventing a canonical work. When a known scope has an unresolved specific target, `target_source_media_id` retains it. No normalization across unknown/incompatible coordinate systems.

### 12.3 Repository/use-case invariants and query guidance

SQL constraints protect local storage shape; cross-row business rules require transaction-level validation/tests.

- `resolveViewerSet(memberIds)`: deduplicate sorted ordinal IDs, require nonempty valid nonarchived viewers for new selection, serialize exact sorted JSON key, atomically get-or-insert viewer_set and relational members; verify count and key agree. Existing archived viewer IDs remain in historical membership/analytics. Do not mutate membership or hard-delete historical identities.
- Media graph: validate movie/series/season/episode parent kinds and acyclic relationships, episode and season belong to the recorded series, edition and resolved timeline refer to the work. No provider-media alias merge based on title alone. Effective mapping is latest applicable mapping ledger record, excluding explicitly retracted associations, not a destructive update to original source_event.
- `startLaunch`: coordinator admission, selected service and exact viewer set verified, create launch row + transition atomically. Domain can store concurrent launches. Source/stream/viewing session/launch/profile consistency and source sequence/media-boundaries validated at ingestion; only authenticated source owns its stream. Existing session association must be supported by verified claim, never matching profile/timestamp alone.
- `ingestObservation`: schema/auth validation, canonical authorized payload digest excluding receipt timestamp and transport retries; if matching ID/stream sequence+same canonical payload, success duplicate; if conflicting identity/payload, reject without overwrite. Insert source event and applicable causally safe pointer transition/projection in one transaction when new evidence confirms progress. Acknowledge only after commit. Order by source sequence/clock epoch, not receipt. Delayed/out-of-order events can fill known observation gaps and change derived coverage; do not let replayed old events override newer intentional pointer state. If pointer update requires recomputation, use applicable causal provenance/correction policy and reject ambiguous overwrites rather than blindly using most recent received event. Pending pointer confirmation can be reconstructed from accepted source evidence; it is not durable truth. Keep launch association and observation lifecycle distinguishable.
- Derive played intervals using a source stream/session sequence scan, split by effective correction ranges; retrieve corrections by indexed target IDs plus ledger order. For each dimension, apply latest applicable non-revoked action; exclude revoked correction IDs. Revocation targets an existing action, not arbitrary scopes; redo is an explicit new correction. Reject contradictory target/range combinations. Scope stream range [start_sequence,end_sequence_exclusive) with stable boundary anchors; resolve partial timestamps into verified anchors (unresolvable fraction unknown). Retain raw source/initial default assignment for replay. No inclusion mutation on raw event rows.
- `applyCorrection`: append ledger action, determine affected launch/views/import/assertions, reconcile affected pointer transitions/projection in the same transaction, invalidate affected derived caches/model evidence after commit. Immediate last-launch correction also updates remembered dashboard selection after confirmation (attribution only). Replay all causally relevant effects for a corrected just-ended launch only if no later intentional changes would be overwritten. Preserve unrelated subsequent state. Read back committed result before claiming success. Imported evidence resolution links reference actual record/session and record confidence; explicitly ambiguous links cannot create additional personal viewings.
- Pointer transitions use full typed previous/next snapshots (null means absent); validate key, playable target scope/edition/timeline and position. `resume_pointer.last_transition_id` points to latest applicable committed transition for the same key. Rebuild projection from ordered transitions for recovery, ignoring revoked or superseded causal effects via explicit new compensating transitions; do not rebuild from max playback position. Manual edits have manual provenance; source import seeds only absent pointer, unknown never updates. Offer suggestion determined by applicable evidence, not persisted as separate authoritative pointer.
- Import dedup base identity + immutable revisions; fingerprint uncertainty remains explicit. Rerun links source row to existing revision on identical payload; record distinct changed payload as new revision without claiming another viewing. Effective import assignment stays unless user explicitly corrects. Evidence link match must be unique/sufficiently scoped; application enforces reconciliation consistency and invalidation.
- Availability evaluate scoped offer evidence by relevant identity, source, region, entitlement and as-of freshness; append new observations, retain conflicting provenance. Reserve estimated request credits atomically against configured quota prior to network request (do not exceed free budget even on concurrent jobs); update/resume job state conservatively on failure. Cache lawful and removable response material separately. Not all services display one offer per work; query eligible work if any qualifying connected offering.
- Rating writes validate viewer matches review/presentation and target current relevant work/edition; commit category once per action; comparison presentation belongs to exactly one review card, unique ordinal enforces presentation count and unique comparison response prevents duplicate decisive judgment. Validate two projected distinct nodes in same current pool before showing; keep raw endpoints if category diverges. Persist explicit events independently of review status, apply latest valid category and pairwise decisions in derived projection, do not update previous judgments. Version optimizer and model input digest.
- Raw snapshots, ledger and judgments use insert/append APIs only. Playback/correction triggers additionally reject accidental updates/deletes. Ordinary archived viewers/service settings, source/effective metadata and pointer projection use conventional updates. For user-directed full data reset/purge, require explicit confirmation, backup/export choice and a documented new DB/controlled migration procedure rather than silently bypassing append-only guards. No sensitive provider credentials in exports/logs.

### 12.4 Configuration, privacy, backup and export

Retain upstream service-config compatibility as validated; create one versioned app configuration JSON file under application data for engineering settings (INI-equivalent editability without requiring graphical settings for thresholds). Zod validate on load/change. Known keys only; invalid optional nonsecurity setting may use documented default and report, invalid security/launch/profile settings fail closed for that capability. Keep stable defaults and schema upgrade; write atomically via validated temp + replace. Never allow config file strings to become raw executable flags or generic IPC. Viewer selection, watchlist, evidence and authoritative settings referencing DB IDs are stored transactionally in SQLite (app_setting); avoid two writable authorities for same value. Config-file thresholds are used for derived/calculation policy with version/as-of; keep config digest/version in model evaluations and exports so changes are explainable.

Recommended initial settings namespaces (all defaults described in sections above): `display` selected monitor, fullscreen/fallback; `input` return shortcut/chord; `launch` deadlines; `bridge` port/batch/buffer/pairing limits; `coverage` cadence/evidence_gap/tolerance/completion/started; `pointer` active_confirmation_ms/episode_tail_ms; `catalog` region/refresh/quota/cache; `review` enabled_milestones/first_episode_count/comparison_budget/cooldown/ranking; `recommendation` model/feature parameters/group_lambda/row scoring and recency; `backup` enabled/interval/retention; `privacy` enable/disable telemetry and per-service recording. Keep application profile paths, ordinary local settings, database, and backup directories conceptually separate. Store bridge/catalog credentials via OS-backed secure local storage where supported (verify Electron safe-storage/paths on Windows), not in source/JSON history/logs. Never include browser profiles or provider authentication material in backup/export.

Telemetry settings: user can disable capture globally/per configured service and see whether recording/queue is degraded. Apply disable both at extension observation collection (including when hub is offline; persist local preference) and hub ingestion policy; no arbitrary unrelated browsing. Preserve previously collected evidence unless user explicitly requests data reset/export. Record only sanitized diagnostics with correlation IDs, reason codes and counts.

Backups: configurable default one successful daily local database snapshot when app is running, retain 7 daily snapshots, allow explicit creation. Use SQLite online backup mechanism/driver backup (or cleanly closed database snapshot), not copying a live WAL database file without its state. Validate generated copy with integrity_check and foreign_key_check before reporting success; keep existing good backup on failed backup or disk-full condition. Record schema/app version, date and nonsecret config/policy information in backup manifest. Restore requires explicit user/admin action, stop launch/ingestion/writers first, validate snapshot/version in separate path, preserve a verified pre-restore backup, atomically replace DB while closed, reopen/migrate as applicable, revalidate, rebuild derived data and display status. On failure retain old working DB or recover pre-restore snapshot; never reset silently. At least one manual backup→restore validation on test database and Windows target.

Portable export: versioned manifest plus JSON/NDJSON tables or equivalent portable records of viewer identities/set memberships, media mappings, source playback/import/manual evidence, effective correction ledger, resume transitions/current pointer, rating/pairwise records and Watch Later; include nonsecret policy versions and timestamps. Distinguish raw versus derived values; use documented stable IDs, units and nullable fields. No browser profile, cookies/passwords, bridge secret, service credentials, API keys, arbitrary page data or unrelated device history. Export is user-directed and may contain private media viewing history, clearly identify this before sharing. Importing a portable whole database/export is a future migration tool unless explicitly implemented/tested; ordinary service history import is separate.

### 12.5 Schema verification criteria

Before implementation packages depending on schema, run migration 001 against fresh local SQLite, verify user_version=1, integrity_check=ok, foreign_key_check empty. Run fixture inserts for nonempty canonical ViewerSets, same membership order independence through repository, two simultaneous domain launches (coordinator still refuses second active managed launch), unknown default attribution, duplicate ID/sequence event rejection, payload conflict rejection/no overwrite, protected raw update/delete failure, correction target constraint, revocation chain, pointer transition/current-key consistency, foreign link/type validations, idempotent imports, exact-group watchlist uniqueness and rating comparison duplicate prevention. Execute rollback/failure tests for ingestion commit-before-ack, correction + pointer transaction, migration failure, and backup restore. The companion SQL DDL was executable and smoke-checked here with SQLite; this is not equivalent to testing Electron packaging, repositories, or actual playback.

## 13. Implementation and verification conventions

Engineering defaults pending implementation: pin dependency versions and commit a lockfile; define typed public module contracts; keep product algorithms independent of Electron and SQLite; validate external inputs; use deterministic fixture clocks and source events in domain tests; inject repository and provider ports for independent component testing. Keep unit tests separate from hardware/provider integration tests. Provider integration tests involving real accounts or DRM must be documented manual validation runs, rather than storing credentials in test fixtures.

The companion implementation plan specifies prerequisites, allowed modules, concrete acceptance criteria, unit/integration fixtures, failure paths, and forbidden scope. Work is complete only when the listed tests pass and documented manual capability tests either pass or are marked unsupported with evidence. A smaller implementing agent must not silently fill unresolved product requirements with guessed behavior.

## 14. Delivery sequencing and open validation gates

The companion `streaming_hub_implementation_plan.md` is the dependency-ordered work package specification. Each package names exact spec sections/tables, expected code/contracts and acceptance tests. Execute one bounded package per implementing agent task; pass relevant extracts rather than expecting a small agent to reconcile this entire document in one prompt. Record decisions, tests and provider capability findings in the repository. Use the baseline first and do not implement a later feature merely because its table exists.

Milestone order follows the product specification: (1) playback launcher and real Windows validation, (2) passive collection and durable local data, (3) media hub and basic analytics, (4) comparative review, (5) local recommendations. Early launcher and telemetry remain independently useful if later integrations are delayed. No inferred or unverified provider capability is allowed to block the launcher unnecessarily.

Open validation/engineering gates rather than open product decisions:
- Actually build and inspect pinned upstream; record dependencies/license, existing controller and profile behavior; validate Edge fullscreen/window ownership, display targeting, graceful return, normal sign-in/MFA and reboot on real Windows/projector before private credential use.
- Verify chosen SQLite binding, Electron ABI and packaging, migration and backup on target.
- Prove extension install, local auth/pairing, MV3 lifecycle, launch binding, durable event delivery, authorized provider-scoped observation on one commercial service; pick reference provider based on actual reliable evidence among configured subscriptions (do not guess support). Probe other adapters incrementally; mark launch-only when unsupported. Validate Plex via actual local-server access.
- Verify catalog source licensing, free quotas, service data and actual entitlement/tier coverage, special-episode classifications, deep links and media timeline mappings before claiming completeness. Remain useful in offline/unknown states.
- Validate model/threshold defaults with observed data and acceptance fixtures; tune/version numerical choices, retain original evidence. Do not claim an empirical ranking or behavior relationship before evaluation.
- Advanced granular history UI, in-launch viewer changes, multi-device sync/accounts, remote bridge, richer ML/semantic discovery, scene analysis and guided reauthentication are deferred or out of scope.

The design is complete enough to begin implementing the bounded packages. Exact provider DOM details/native window behavior must be discovered through allocated proof-of-concept tasks and documented; implementing agents may decide low-level mechanics within these contracts but must escalate unsupported requirements, architectural changes, data-loss risks, paid upgrades or trust-boundary deviations. Do not invent missing service features.

## 15. Decision and assumption ledger

| Decision | Status |
| --- | --- |
| Modular monolith, strict TypeScript, Node.js, SQLite | Agreed |
| Python only for ML integrations | Agreed |
| Preserve source evidence; compute most derived data on demand; persist resume pointers | Agreed |
| Single machine initially; do not preclude future portability/sync | Agreed |
| Capability-based provider adapters | Agreed |
| One concurrent hub-managed launch as MVP application policy, not a domain invariant | Agreed |
| Collect unmanaged observations as unknown attribution | Agreed |
| Preserve last selected viewers and prompt for confirmation | Agreed |
| Separate launch, per-media viewing session and playback events | Agreed |
| Inherit launch viewer set for MVP; domain agnostic to future mid-launch changes | Agreed |
| Authenticated local WebSocket transport; Socket.IO, Zod, idb | Provisional recommendation; validate on Edge |
| Proposed source layout, canonical key construction, durable outbox and proof-of-concept testing | Engineering defaults, revisable |
| Media works, independent playable editions/timelines, work-level default rating scope | Agreed |
| Viewer-specific edition divergence when explicit active categories differ | Agreed (initial criterion) |
| Ongoing caught-up vs finished-series completion distinction | Agreed |
| Exclude supplementary episodes when confidently identified; otherwise include | Agreed direction; metadata feasibility unverified |
| Manual series-level declaration and last-episode progress assertion; no fabricated episode coverage | Agreed |
| Actively playing background content counts; focus signal separate | Agreed |
| Started threshold: min(60 seconds, 5% runtime), configurable without MVP UI | Agreed |
| Seek/media-change pointer confirmation after 15 actual active seconds; coverage independent | Agreed |
| Stored pointer separate from suggested next target; near-end window 15 seconds configurable | Agreed direction (15 seconds chosen as default) |
| Reliable end, credits and chronological next-episode signals may suggest successor; no fabricated coverage | Agreed |
| Playback taxonomy, cadence, tolerances, interval sweep, short-media guard and exact confirmation mechanics | Engineering defaults; validate and revise against evidence |
| Historical import only user-initiated; optional first solo launch and settings | Agreed |
| No assumed local viewer identity from provider account/profile; explicit historical mapping or known existing local evidence | Agreed |
| Reconcile duplicate history; distinguish measured and imported/manual completion evidence | Agreed |
| Import credible explicit progress only to initialize a missing pointer | Agreed |
| Corrections reversible, exclusion independent of attribution, limited causal pointer reconciliation | Agreed |
| Immediate whole-launch Change attribution (also changes current viewer selection) and Do not include in history | Agreed |
| Granular UI deferred, domain supports interval correction | Agreed direction |
| Ledger precedence, import identity/matching approach and last-launch causal pointer reconciliation mechanics | Engineering defaults; verify against fixtures |
| Free catalog API tiers only; neighborly cached staggered weekly refresh | Agreed |
| Lightweight rotating/bounded candidate index; detailed catalog data on demand | Agreed |
| Revised availability filter: positive but unverified entitlement listings allowed in search and recommendations; known inaccessible or no positive offering evidence excluded | Agreed; supersedes original product spec |
| TMDB + Streaming Availability API + local Plex, evidence precedence/cache mechanics | Provisional source and engineering defaults; verify coverage, cost/terms and exact tiers |
| Regularized Bradley–Terry per viewer/type/category | Agreed |
| Interior quantile rank-to-score mapping; categories independent | Agreed |
| Up to three adaptive pairwise comparisons; allow early exit/skip | Agreed |
| First three completed episodes (or shorter season), subsequent season, caught-up/completed review milestones; configurable; one offer per return | Agreed |
| Solver numerical defaults, recency weighting, ties, comparator heuristics, prompt cooldown and edition fallback | Engineering defaults; independently tune/version |
| Explicit evidence primary; weaker initial behavior evidence, refine locally | Agreed |
| Group mean/min blend, lambda=0.5 configurable; no hard dislike veto | Agreed |
| General acclaim/popularity/diversity cold start; no mandatory questionnaire | Agreed |
| Rewatch recency emphasizes most recent individual viewing, shared recency secondary | Agreed |
| Local regularized content/pairwise baseline, behavior anchors, prior/confidence and ranking-track weights | Engineering defaults; version/evaluate; no claims of empirical calibration |
| Home, Search, Services, History & Analytics, Settings; quick service access on Home | Agreed |
| Dedicated configurable provider return action; close only owned window | Agreed |
| Remember configured display; disconnected fallback ordinary primary window | Agreed |
| SQLite reference schema, typed contracts, coordinator/state machine, config/backup/security defaults | Engineering specification; validated DDL, integration gates remain |
| Actual initial commercial provider, reliable window/extension binding, supported capability and API verification | Explicit proof-of-concept gates; not guessed |
