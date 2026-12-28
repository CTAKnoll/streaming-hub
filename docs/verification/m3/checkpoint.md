# M3 checkpoint — conditional implementation, acceptance open

**Follow-up:** [independent claim audit, corrections, reruns and spec gaps](claim-audit.md). The tables below describe the original checkpoint.

**28 December 2026 · branch `m3` · M3 application revision `d6718f2` · M2 baseline `9360da8`**

The user explicitly authorized WP20–23 while M2 collection acceptance remained open. M3 adds a Media screen, local positive-evidence search, detail and offer badges, exact-set Watch Later, saved Continue targets, and separate observed versus asserted history. On a database without local offer evidence, ordinary search correctly returns no results. There is no live catalog feed or live desktop collector. No automatic review offers are enabled. Nothing here certifies everyday use.

## Scope and producer gates

| Package | Integrated locally / fixture-passed | Open before acceptance |
|---|---|---|
| **WP20 identity** | Local sparse SQLite read model. Exact-ID candidate lookup and append-only mapping correction validate source namespace/scope, canonical work hierarchy, edition, timeline and alignment evidence. Tests prove same-title ambiguity remains separate and raw playback facts survive correction. Details read local rich metadata only when opened. | No TMDB adapter or remote enrichment; no signed-off retention/attribution or key setup. The correction writer is a main-side repository operation, not exposed as unrestricted IPC or a mapping editor. Source-supplied canonical proof and supplementary classification remain unverified. Plex local inventory is a distinct deferred gate. |
| **WP21 offers** | Clocked fixture evaluator handles scoped denials, independent rental/other service, expiry/staleness, public Plex exclusion, and series evidence for an episode. SQLite search reads the evaluated offer ledger. A separate coordinator against clocked sources tests cache/retention, atomic request-credit reservation, cursor/partial behavior, Retry-After, backoff/deadline and non-bursting discovery pulses. | No remote source is provisioned; the coordinator is not started by the desktop. No verified free-tier limits, cache/retention rights, provider coverage granularity, or connected account access. The fixture cache and the local application offer ledger do not ingest network results. |
| **WP22 browse/save/launch** | Local search requires positive eligible evidence; unavailable saves survive expiry or disconnect. Exact-set authorization checked in main; save/remove is idempotent. Detail shows known edition, availability uncertainty and extra cost. Validated launch admission rechecks set and offer, then calls the existing service-homepage launch path and persistent profile. Raw URLs are never passed to it; UI confirms manual title/episode navigation and additional cost. | Direct playback links and automatic seek/purchase remain unsupported. Browser fallback handoff tested without opening a provider; no target Windows launch, projector or physical controller acceptance. Remote search and enrichment depend on WP20/21 source decisions. |
| **WP23 Continue/history** | Exact-set saved intent preserves the intended episode/edition/position; absent or incompatible evidence does not make a pointer. Attribution and mapping are checked again for displayed intent. Bounded history pages show exact or individual observed active time, played content and unique coverage per stream/timeline; exclude/undo refresh the projection. Imported/manual reports are separate, not measurements. M2 OBS/correction/import/pointer regressions rerun. | Current ledger views are not historical as-of reports. Production personal/series rollups, cross-stream overlap/completions, reliable wall duration, genre and behavioral denominators, active rewatch and release/advance presentation need further implementation and source validation. Unknown/excluded evidence stays out of these personal views; there is no new admin UI. No completion or lack of interest is inferred from absent observations. |

Neither fixture evidence nor persisted recording preferences establishes collection. The real M2 producer gaps remain: desktop bridge/status integration (WP07/17), installed extension lifecycle and source adapters (WP08), user-operated pairing and actual tab/bootstrap proof (WP09), end-to-end verified commercial capture/ingestion/return (WP09/10/15), and incomplete range/pointer reconciliation (WP14). They are not all hardware blockers. Windows safe window ownership/revalidation, projector/disconnect recovery, physical controller, Edge profile and packaging tests require the target setup. Plex is separately deferred; no local server credentials or real Plex evidence were available.

## Source decision record — documentation only

- [TMDB API FAQ](https://developer.themoviedb.org/docs/faq): noncommercial use requires attribution; use an approved logo and the endorsement disclaimer in About/Credits before incorporating its data. The [Watch Providers reference](https://developer.themoviedb.org/reference/movie-watch-providers) also requires JustWatch attribution and explicitly does **not** supply full deep links. The general terms page returned HTTP 403 in this environment; durable retention rights for the planned cache were not established by the FAQ.
- [Streaming Availability API quickstart](https://docs.movieofthenight.com/guide/quickstart) requires an API key. The [US coverage documentation](https://docs.movieofthenight.com/guide/countries-and-services#united-states) lists Netflix, Prime Video, Hulu, Apple TV and Crunchyroll. The docs are not evidence that a free plan exposes current exact-tier or relevant episode/link information. The pricing console did not provide verifiable plan text here; resource pages exceeded the fetch size limit. No quota, caching license, exact-tier scope or no-overage guarantee was inferred. No signup, API requests, secrets, price checks or payment.
- Next: obtain user authorization for a specific documented no-overage plan, review current retention/attribution and provisioning, then probe an included offer, a known tier/region denial, an independent runtime-priced rental/add-on, Crunchyroll and one specific episode with the account owner. Store only necessary queries and compliant catalog data; no household viewing/preferences or viewer IDs go to a source. With no approved plan, retain local mode. Do not enable direct links without provider-specific path/origin/edition and account checks.

## Revision and worker handoff

| Direct Terra delivery | Stable base | Worker → integrated |
|---|---|---|
| WP21a pure scoped offer policy | `f860d3f` | `7db9573` → `3b5c213` |
| WP21b fixture refresh/cache/quota coordinator | `f860d3f` | `f351f5a` → `4560c7a` |
| WP20a exact mapping | `3d8a354` | `e09c909` → `37f0a7d` |
| WP23a effective observed history | `3d8a354` | `444d379` → `70b0718` |

Sol owned Stage E runtime schemas (`src/domain/catalog.ts`), source port and fakes, offer and refresh hardening, local read models, asserted history, the existing launch composition, allowlisted IPC/preload, dashboard and integration checks. No dependency, lockfile or migration change. At most two direct Terra workers at once with separate worktrees. The application commit includes only the M3 additions in `src/main/composition.ts`; pre-existing changes to browser selection/launch/profile behavior, README and the M2 audit/assignment remain in the original working tree, not in the M3 commits.

## Verification performed by Sol

| Configuration | Actual results |
|---|---|
| Preserved pre-M3 tree at `9360da8` | **42 unit / 35 integration**, all **10 M2 audit probes**. |
| M3 working tree, including pre-existing browser changes | Typecheck/build, **52 unit / 50 integration**, Electron DB schema 2 reopen, MV3 lab build, disposable Electron smoke, **10 M2 audit probes**, **13 M2** and **5 M3** actual-app Playwright workflows passed. [Command output](worktree.log), [M3 workflow results](playwright-results.json). |
| Clean detached `d6718f2` on Linux x64 | Offline lockfile install, typecheck/build, **52 unit / 48 integration**, Electron DB, Linux packaging and packaged GUI smoke passed. ASAR inspection verified M3 runtime and both migrations; docs/tests/lab/profiles excluded. [Command output](clean-package.log). |
| Real source and target acceptance | Not run. Playwright used actual isolated Electron windows, preload/IPC and SQLite, with disposable synthetic data and a controlled fixture clock; no provider browser launch or native physical inputs. |

Node 24.24.0 / Electron 43.10.1 / SQLite 3.54.1. Reproduce the application workflows after `npm run build` with `PLAYWRIGHT_MODULE` set to an installed `playwright-core` and run `node docs/verification/m3/playwright-media.cjs`. It prints the scratch path with traces and a screenshot and opens no real browser. M2 reruns used its preserved `docs/verification/m2/audit-probes.cjs` and `playwright-audit.cjs`. Development failures retained below; the final runs were clean.

- Composition was briefly incomplete while history handlers were being integrated (missing `analytics.observed`/`analytics.asserted`); typecheck passed after registering them.
- First catalog integration run passed 20/21; the expectation required an unspecified display order for a pair of valid offers. The revised assertion checks decisions independently of order.
- The first Playwright run found a stale Watch Later display after saving and pressing Escape out of details. Saving now refreshes the local list; both subsequent actual-app runs passed. Failed trace: `/tmp/opencode/hub-m3-q4aV7g/evidence/failed.zip`. The successful run is `/tmp/opencode/hub-m3-7mzN9F/evidence/`.

## Resume

> Resume branch `m3` at the checkpoint, not M4. Preserve the existing uncommitted browser work and the M2 audit files. Read this report, `docs/implementation-status.md`, the current Sol assignment and ES §§6–8. Verify `d6718f2` and rerun the standard checks. First finish M2’s locally implementable pairing/bootstrap/binding/collector/status path against harmless media and test duplicate/late/reordered delivery, policy revision/opt-out, restart, pause/seek/replay and correction/undo. Then, with explicit user participation and an authorized target, prove one commercial path from actual playback through bound collection, durable history/pointers and return/correction. Track Windows/Edge, projector/controller, and Plex separately. In parallel only after a no-overage/free source and lawful retention are approved, close WP20/21’s source probe and wire the approved subset. Finish WP22/23 target, history and analytics gates against those producers before claiming M3 acceptance. Keep unsupported features visibly gated and do not begin M4 without fresh direction.
