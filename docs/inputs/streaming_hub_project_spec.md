# Personal Streaming Hub — Living Project Specification

**Version:** 0.2 · December 26, 2026  
**Status:** Implementation ready · implementation not started  
**Target:** A personal Windows PC connected to a projector or television

## 1. Purpose

Create a seamless television-style application for accessing household streaming subscriptions and local media. The app should make a Windows PC behave like a smart television interface without replacing Windows or controlling its entire desktop.

Over time, it should become a unified media discovery, watch-history, analytics and personalized recommendation system. The launcher and local data collection are the first priority; recommendation sophistication is secondary.

### Principles

- Minimize friction: mouse and keyboard are acceptable, controller navigation desirable.
- Preserve streaming services' native playback, authentication and supported DRM paths.
- Prefer local storage and local recommendation inference.
- Separate subscription authentication, viewer identity, content metadata, and playback observations.
- Preserve raw events and comparative judgments so that recommendation algorithms can evolve without losing their training data.
- Do not require high-effort input such as free-written reviews or numerical scores.

## 2. Starting point: HTPC Kiosk Launcher

Proposed upstream: [JacopoDeRosa/htpc-kiosk-launcher](https://github.com/JacopoDeRosa/htpc-kiosk-launcher), MIT-licensed. Source inspected at commit [89d138657a8fea2130b29bbb64bba8ee0fc5e3e3](https://github.com/JacopoDeRosa/htpc-kiosk-launcher/commit/89d138657a8fea2130b29bbb64bba8ee0fc5e3e3).

The existing app has an Electron UI backed by a Node.js main process, configurable service tiles, native controller navigation within the dashboard, keyboard shortcuts, and separate persistent Microsoft Edge profiles. It uses Edge app mode rather than InPrivate kiosk mode, and launches the browser fullscreen. It hides its own window and restores it after playback/browser exit.

Reuse these features rather than developing an embedded streaming browser. Source inspection indicates the upstream is a small project, and its release is unsigned. Build from source and validate behavior on the actual Windows hardware before using real credentials.

### Changes to upstream

- Improve window lifecycle management: preferably wait for an actual window to appear, then close it gracefully before resorting to termination.
- Add projector/monitor selection and avoid unnecessary interference with the normal Windows desktop.
- Provide graphical service configuration.
- Preserve controller navigation, with consistent return and cancel actions.
- Improve service configuration validation and restrict untrusted URLs and launch parameters.
- Keep upstream license notices and document fork-specific changes.
- Add automated tests for configuration, state transitions and new data components.

The existing shell has a limited IPC interface and deliberately does not load remote streaming websites. Preserve this boundary. Switching to direct content URLs should reuse the **same service profile** rather than creating a new profile per title.

## 3. Services and playback

### Supported service types

- Commercial streaming services accessed through their normal websites.
- Local media servers such as Plex and Jellyfin.
- Optionally, existing desktop application tiles inherited from upstream.

A launch-only service is valid. Track identification, telemetry, import, deep linking and seek support independently per adapter. The initial catalog of services is configurable; the exact list of household subscriptions is not yet specified. No custom DRM implementation is planned. Test playback, supported resolution, HDR/audio and authentication per service on the target machine; do not promise uniform support.

### Authentication

- Keep persistent browser profiles associated with services, not individual household viewers.
- Delegate credential storage and autofill to the installed browser and its OS-backed protections.
- Do not store passwords, authentication cookies, or session tokens in the media database.
- Permit manual sign-in and normal MFA/verification flows.
- Guided reauthentication and login-state detection are stretch improvements. Services can expire sessions or require user verification; uninterrupted login is not guaranteed.
- In-page controller navigation may initially use a controller-to-mouse helper; native site navigation can be improved separately.

## 4. Viewers and playback sessions

At every app launch, present an unobtrusive multi-select **Who's watching?** prompt. Provide a low-friction selector on the main page to change viewers between playback sessions.

Viewers are local recommendation identities, not subscription accounts. Any nonempty set of viewers can form a viewing context, including one person. Groups need no separate user-managed profiles.

- Explicit ratings and pairwise preferences belong to individuals.
- Viewing history is associated with each active viewer.
- Playback telemetry belongs to the exact set of viewers present; do not automatically infer who initiated a skip or other interaction.
- Learn group-specific behavioral patterns if enough evidence accumulates.
- Fix the viewer set at playback launch. Return to the dashboard to change it. Allow later attribution corrections (§6).

### Continue watching

Keep a resume pointer per exact viewer set and title, including solo sets. Calculate personal watch history separately (§6). A pointer records where to resume, never proof of coverage.

- For a group without a saved pointer, suggest the earliest member position, starting at the beginning for a new viewer. Once saved, use the group's own pointer. Independent playback never moves an existing group pointer.
- Shared playback updates the group pointer and advances each participant's solo pointer where applicable. Preserve a solo position already ahead. An intentional solo restart may reset the solo pointer without erasing viewing history.
- Example: Alice is ready for episode 11 and Bob for episode 6. Their first shared session defaults to episode 6. After finishing it, the pair and Bob resume at 7, Alice at 11. Bob later watching alone leaves the pair at 7.
- Show the hub's intended episode and position even if the service resumes elsewhere. Support manual seeking when automatic positioning is unavailable.

## 5. Media catalog and discovery

Build a unified metadata layer spanning providers and local media. A movie, series, season, and episode have distinct identifiers. Streaming provider IDs and URLs map to canonical media entities. Accept unresolved observations and allow later mapping or correction without losing source data. Group editions by default, preserving edition-specific playback and ratings where known. Avoid transferring timestamps across incompatible cuts. Surface distinct edition preferences if a viewer rates them substantially differently.

TMDB is a candidate for noncommercial metadata access, subject to its attribution and terms. Streaming availability information and direct playback URLs require separate validation. Do not assume a public API supplies all provider deep links or complete catalog availability.

- Search across connected/subscribed services and local libraries.
- Include rentals or other additional-cost content available through connected services, with a visible **Additional cost** indicator. No maximum-price setting is required initially.
- Prefer direct provider availability. Otherwise combine provider-reported subscription tier with regional third-party offer data. Validate tier coverage before claiming inclusion. Record source, region and freshness per offer.
- Distinguish included, additional cost, unavailable and unknown. Default search and recommendations require a confirmed included or additional-cost offer, or accessible local media. Retain removed, region-blocked and uncertain offers for history and analysis without presenting them as watchable. A different valid offer may still qualify.
- Prefer direct title or episode links, falling back to a service homepage/search when unavailable.
- Keep a manually curated **Watch Later** list for each exact viewer set, independent of recommendation rows. Preserve entries if access lapses and indicate availability.

## 6. Local telemetry and analytics

Collect playback observations from the beginning, before developing recommendation algorithms. A companion browser extension is the proposed route for web services, with narrowly scoped permissions and a local communication channel to the hub. Use supported local-server interfaces for Plex/Jellyfin where practical. Each service adapter must be validated because playback elements, metadata and site behavior vary.

Record, where available:

- Canonical and source media identifiers, title, season, episode and runtime.
- Viewer set, playback session, service, timestamps, content position.
- Play, pause, resume, seek, speed change, completion, and progress samples.
- Forward-skipped intervals, backward seeks, watched intervals, and repeated intervals.
- Wall-clock viewing duration, actual playback duration, and content coverage.
- Data source, confidence, and whether a record is imported, manually entered or directly observed.

Treat observed behavior as evidence, not a definitive rating. A seek may indicate skipping a recap, finding a scene boring, or simply recovering the intended playback position. Keep raw events and derive metrics with versioned calculations.

Store all telemetry locally, without passwords, cookies, or arbitrary unrelated browsing data. Do not analyze scene meaning, subtitles, or narrative content in the first design.

Analytics are a first-class feature: viewing hours, binge sessions, completion and abandonment, skipping and replay rates, comparisons by show and genre, explicit-versus-observed preference differences, and individual versus exact-group viewing patterns. Distinguish measures of exposure from inferred enjoyment.

### Viewing counts and restarts

Credit each participant with the intervals played across all their solo and shared sessions. Count a shared interval once for group playback analytics. Deduplicate repeated event deliveries while retaining actual replays. Missing telemetry establishes neither abandonment nor viewing.

For each person and movie or episode with a known runtime, count the largest integer *n* for which at least 90% of the runtime has been watched at least *n* times. Make the threshold configurable. Combine disjoint intervals across sessions on compatible timelines. Watching the same half twice yields zero completions. Preserve imported and manually declared completions separately from measured coverage and avoid double counting.

Derive restart signals during analysis. Candidates include returning to the beginning, returning to the first 10% after passing 20%, or moving back at least one episode. Evaluate per participant. A restart signal alone neither adds a completion nor resets a more advanced participant's solo pointer.

### Historical imports and correction

Import accessible viewing history wherever practical. Keep source IDs, timestamps, progress, and provenance. Unknown viewers may remain **unattributed** until a bulk profile mapping or individual correction is made. Unattributed history should not silently train personal models.

Provide easy manual correction of attribution, completion and progress, including background viewing if appropriate. A graphical editor is optional initially; documented administrative commands or an import/correction utility would suffice.

Keep corrections reversible and propagate them to affected progress, analytics, recommendation eligibility and subsequent training. Provide periodic local backups, documented restoration and portable history and preference export. Exclude browser profiles from backups.

Users can manually initiate a review for content watched elsewhere (cinema, another device, etc.) or for an existing title. A manual event must be explicitly identified as manual. Unknown location in a show or movie remains unknown rather than fabricated; optionally record user-supplied progress.

## 7. Comparative rating system

### User experience

A small optional prompt appears after a completed viewing or at an appropriate series milestone. Dismiss with B/cancel or confirm to enter a short review overlay. Reviews may also be initiated manually, and re-ratings are optional. No numerical rating or free-text review is required.

1. Choose **Liked**, **Neutral**, or **Disliked**.
2. When another rated title exists within the relevant category and media type, offer a small number of pairwise preference comparisons.
3. If no appropriate comparator exists, retain the category alone.
4. Permit skipping a comparison or ending the review without forcing extra input.

Keep distinct rating pools for movies and television series. A television rating applies to the whole series initially, not individual episodes or seasons; season and episode progress are still recorded.

### Comparator selection

Select candidates based on predicted preference proximity, metadata/semantic similarity (apples-to-apples comparisons), and expected information gain. Occasional cross-genre comparisons within a category may prevent disconnected clusters. Offer a way to indicate that a comparison is not useful without recording either title as preferred.

Start with a simple ordered/pairwise system; Bayesian or Bradley–Terry-style ranking may be explored later. Handle contradictory preferences and uncertainty rather than requiring a perfectly transitive order.

### Displayed scores

Read-only optional scores out of 10 are derived, not entered directly:

| Category | Proposed displayed range |
| --- | --- |
| Disliked | 0–4.9 |
| Neutral | 5.0–7.9 |
| Liked | 8.0–10.0 |

Viewers choose their category; the database does **not** enforce equally sized thirds. Within a category, start with a simple monotonic normalization or equally spaced rank mapping. Metadata- and evidence-informed spacing is an alternative to evaluate later. For a singleton, choose a deterministic midpoint as a provisional default (not yet a user decision).

Displayed scores may change when other titles are rated, even without re-rating the title. This is desirable. Preserve raw categorical choices and pairwise judgments independently of normalization.

### Re-rating and context

Store rating events historically rather than overwriting them. Include viewer, title, category, comparison results, timestamp, associated session if known, number of viewings and show/movie progress at time of review. Mark manually initiated reviews and distinguish observed progress, user-entered progress and unknown progress. The latest category controls the displayed range and overrides conflicting pairwise evidence. For each pair, the latest decisive judgment controls direction. Skips do not reverse preferences. Retain older evidence with recency weighting, subject to those constraints. Resolve indirect cycles statistically within each category. A total order may disagree with individual edges of a cycle.

After a shared viewing session, either viewer may independently review the title. No explicit group rating is required.

## 8. Recommendation system

Use local conventional ML or a small local semantic model by default; no paid LLM API is required for core ranking. External inference is not part of the first design. A local text-embedding model or lightweight LLM may later support natural-language discovery. Any external inference would need deliberate opt-in and cost limits.

### Features

Combine explicit comparative/categorical preferences, media metadata and observed behavior. Potential behavior features include completion, binge duration, elapsed time to the next episode, repeat viewing and content skipped. Keep these signals distinct to avoid treating engagement as synonymous with enjoyment.

Start with regularized content-based or Bayesian preference models appropriate for a small number of users. Add more complex models only if the accumulated data supports them. Preserve model versions and evaluation outputs.

### Three ranking tracks

| Track | Primary aim | Eligible titles |
| --- | --- | --- |
| Reliable picks | Maximize expected enjoyment with high confidence | Unseen by at least one active viewer |
| Discovery | Expected enjoyment with controlled novelty, uncertainty, and some deference to critical acclaim | Unseen by at least one active viewer |
| Rewatch | Historical preference, time since last viewing and similarity to recently watched content | Completed by every active viewer |

All tracks filter on connected services/local media and clearly mark additional-cost offers. Discovery is not indiscriminate randomness; controlled temperature/exploration should diversify otherwise promising candidates.

Classify by the least advanced personal status across the active viewers (unseen, in progress, completed). When anyone is new, allow Reliable picks and Discovery and show **Seen by some** or **In progress for some** as applicable. If everyone has started but some are unfinished, prefer Continue Watching. Reserve Rewatch for titles everyone has completed. Keep exact-set resume positions independent of classification, including during rewatches.

### Group prediction

Combine individual predicted enjoyment into a group score, rather than requiring shared ratings. A starting policy is a weighted combination of mean and minimum predicted enjoyment:

    G = (1 - lambda) * mean(individual_scores) + lambda * min(individual_scores)

This balances collective enjoyment with avoiding a recommendation that one member strongly dislikes. The weight is a tunable implementation parameter, not a settled preference. Group-specific behavioral observations can refine the prediction. When exact-group evidence is sparse, seed with individual or subgroup models, reducing dependence on those priors as meaningful shared data grows.

## 9. Proposed technical structure

Keep the existing Electron/Node shell initially. Refactor incrementally into:

- Application shell: viewer selection, dashboard, navigation and settings.
- Playback manager: browser profiles, launch targets, window supervision, service adapters.
- Local observation bridge: browser extension or supported media-server integration.
- Media catalog: metadata, canonical IDs, availability, direct URLs.
- SQLite data layer: local event and preference storage, migrations, correction tools.
- Analytics and recommendation modules: derived metrics, model training, ranking policies.

### Conceptual entities

Viewer; ViewerSet (canonical unordered membership); Service; ServiceProfileReference; Media (movie/series/season/episode); ProviderMediaMapping; Offer; ViewingSession; ResumePointer; PlaybackEvent; ImportedHistory; RatingEvent; PairwiseComparison; WatchlistEntry; ModelVersion.

Service profiles are references only; authenticated browser data is never copied into SQLite. An exact viewer set key must be stable regardless of selection order. Preserve source provenance and unknown attribution.

## 10. Phased implementation

### Milestone 1 — Playback foundation

Fork and build the launcher from source. Validate service launch, browser persistence, window transitions, projector selection, native dashboard controls and safe return to Windows. Establish viewer selection and service configuration. Validate a power cycle/relaunch and a real expired-session sign-in.

Probe title identification, position and seek events on one commercial service. Document capability gaps and retain launch-only support.

### Milestone 2 — Passive collection (highest priority after playback)

Establish the SQLite schema and local event bridge; begin collecting playback history with at least one validated commercial provider and, as practical, local media. Add exact-viewer-set progress, import/correction tools and privacy controls. Test pause/seek/replay, shared sessions, crashes and duplicate events. Test the §4 episode example, interval counting across viewer sets, and backup restoration. Add optional three-category ratings now. Expand adapters incrementally.

### Milestone 3 — Media hub and basic analytics

Unified search and watchlist, metadata/availability integration, exact-group continue watching, direct playback where possible, analytics dashboards and additional-cost indicators.

### Milestone 4 — Comparative reviews

Unobtrusive prompts, manually initiated review, independent individual ratings, comparison selection, score normalization, and historical re-rating context.

### Milestone 5 — Recommendations

Implement reliable picks, discovery and rewatch tracks using the accumulated evidence. Compare simple baselines and refine group ranking. Evaluate against withheld ratings and future viewing behavior rather than relying on engagement alone.

## 11. Deferred and open engineering decisions

The implementing agent may choose and document testable defaults within the rules above. Record unverified service capabilities explicitly.

- Provider list, initial media-server choice, actual browser/DRM compatibility, and adapter scope.
- Exact extension deployment and authenticated local messaging mechanism, per-provider capabilities, metadata availability and import mechanisms.
- Provider-specific resume controls, restart detection and handling of incompatible timelines.
- Series completion as episodes are released, edition divergence criteria, series milestone prompting, comparison budgets, rating normalization for sparse ranks, and historical preference decay.
- Choice and license of availability data provider; exact cost/coverage/deep-link availability.
- Model choice, novelty temperature, critical-rating weight, group aggregation weights, and rewatch time normalization.
- Optional guided reauthentication, richer controller behavior, natural-language discovery and scene-level analysis (scene analysis outside first design).

No implementation has been performed.
