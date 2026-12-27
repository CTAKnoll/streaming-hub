# Streaming Hub — Sol M1 checkpoint

**27 December 2026 · M1 WP00–06 · engineering checkpoint, hardware gate OPEN**

This is the result of executing the initial Sol assignment. Stop here. No WP07+ implementation or real account access occurred. This is a new local branch based on the specified upstream public MIT repository. No external push or release was made.

## 1. State and resumption

- Upstream: JacopoDeRosa/htpc-kiosk-launcher @ `89d138657a8fea2130b29bbb64bba8ee0fc5e3e3`.
- Implementation revision: `6f47126a5976301cb0f68994b8b676c23bc4d4cf`. The checkpoint documentation commit follows it on branch `m1`.
- All seven input sources are available in `docs/inputs/`. `migrations/001_core_schema.sql` is byte-identical to the supplied DDL (SHA256 `d0e09ddb84c100c00508034745f24e4ab7eff4cc195a78e476db2404473b3e7c`). Build verifies the digest.
- See `docs/implementation-map.md` for upstream path map and capability matrix. Read README first. No saved personal or browser data is included.

To restore in a fresh environment, unzip the handoff, then:

```sh
git clone -b m1 streaming_hub_m1.bundle streaming-hub
cd streaming-hub
git status --short
git log -1 --oneline
git bundle verify ../streaming_hub_m1.bundle
npm ci
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:electron-db
```

The bundle includes upstream history and all M1 commits. Node 24.18.1+ in Node 24.x is required; the pinned Electron includes Node 24.18.1. Do not attempt to run with real profiles merely because the automated tests pass.

## 2. Work-package status

| WP | Delivered and verified | Remaining |
|---|---|---|
| 00 | Exact upstream checkout, MIT license, module map, baseline dependency install. Baseline smoke attempted. | Upstream and fork Electron GUI startup on Windows; physical baseline. |
| 01 | Stages A/B scoped contracts, strict TS, pinned Zod and tooling, config read/write, result/IPC request and response validation, local isolated preload, allowlisted sender/frame and commands, generic error redaction, reusable viewer/ownership fixtures, production check. Fake positive and deliberately faulty viewer result both checked. | Target sender/preload GUI smoke; target keyboard/gamepad activation and permission behavior. Broader upstream service compatibility deferred. |
| 02 | Real on-disk SQLite migration, transactional repos/backup hook, integrity/version and FK checks, raw event/correction immutability and duplicate identity/sequence checks, rollback/reopen. Bundled Node SQLite verified in Electron and packaged Linux binary. | Packaged SQLite on Windows GUI/startup. Later schema invariants involving features not implemented yet belong to later WPs. |
| 03 | Viewer CRUD/archive, canonical unordered exact sets through real SQLite, explicit confirmation and remembered selection, independent service profiles/capabilities, enable/tier/region settings, safe known homepages, display preferences. | Test independent/concurrent separate process DB ownership on Windows; custom legacy config/profile migration, local server custom targets and desktop app remain unsupported in M1 build. |
| 04 | Ownership interface, independent evidence helper, deterministic scripted supervisor, PID reuse/ambiguity/late/cancel/manual close/display loss fixture cases. Production manual-only supervisor spawns normal Edge with controlled args, never closes/places unverified candidate. | **Blocked real ownership probe.** Production supervisor cannot enumerate/prove ownership, place or observe/close real windows. Need actual target and independent per-launch proof with revalidation at operation time. |
| 05 | Coordinator guard, bounded prepare/window/return, stale/duplicate return rejection, late callbacks suppressed, dashboard restore, real transactional journal/recovery and no fabricated viewing events. Journal failure prevents further starts until restart. | Real supervisor integration and actual close/placement. Manual fallback launches browser without claiming usable window, terminal failed lifecycle with manualClose flag. Dedicated return during managed phase, no verified active window in live path. |
| 06 | Home/Services/Settings, viewer picker/add/rename/archive, service settings, display select/fallback, local typed renderer, spatial focus, D-pad polling with repeat, keyboard cancel and focus restoration. jsdom fixtures check startup selection, dirty selection blocking, refresh, modal cancel and back. | Target controller, projector, profile persistence and sign-in/playback. No controller-only text entry or return chord in live fallback, no physical UI evidence. Earlier tile artwork and optional Steam/helper not carried over. |

**Status vocabulary:** stages A/B are locally integrated by test, including real SQLite. WIN-01 is fixture passed; no actual Windows supervisor is verified. All six service capability rows remain **unverified**. Unsupported in this build: safe automated close, placement/actual closure detection, desktop apps, custom service targets and arbitrary configuration. No telemetry or data beyond M1 launch/session settings was introduced. No M2 work began.

## 3. Waves, contracts and review

| Wave / base | Assignment and revision |
|---|---|
| Shared A/B after upstream | Sol contracts, config, IPC and test harness, `9f4aa2a`. |
| First Terra pair at `9f4aa2a` | WP02a migration runner and tests, `9c24e2c`; WP04a supervisor fake and proof helper, `b88de88`. Sol reran the combined suites. |
| Second pair at `b88de88` | WP03a Viewer repository, `3a1e8c9`; WP05a isolated coordinator against fake, `2f982f7`. Integrated only after WP03. Sol reviewed and reran targeted integration. |
| WP06a after WP03 integrated | Terra implemented dashboard in existing renderer layout. Sol reviewed, migrated JS to strict TS, corrected dirty selection refresh and focus, added simulated DOM tests. Sol wired the registry and actual SQLite, fixed manual path focus behavior, sanitized lifecycle and packaging, changed binding after failed ABI/rebuild, switched supervisor fake timing to deterministic logical advancement. Combined revision `6f47126`. |

Two direct Terra workers max at once, nonoverlapping file ownership in one workspace, no recursive delegation. Sol owned shared contracts and integration and committed changes. Per-package notes under `docs/verification/` are worker-time observations; final binding and implementation details in this status supersede those notes.

Public imports: `src/domain/contracts.ts` (Zod values/Result, branded IDs, descriptors), `src/main/ipc.ts` (registry/Handlers/dispatch), `src/application/ports/playback.ts` (WindowSupervisor, LaunchJournal, LaunchCoordinator, Dashboard), `src/infrastructure/sqlite/database.ts` (openDatabase, backupBeforeMigration), `src/infrastructure/sqlite/viewers.ts` (Viewers), `src/application/launch-coordinator.ts` (ManagedLaunchCoordinator). `tests/support/viewer-contract.ts` contains the shared CORE-01 driver/assertions, `tests/support/supervisor.ts` the scripted fake, `tests/support/database.ts` a private on-disk DB fixture. Production never imports these test modules. JS preload remains a narrow isolated bridge while renderer types are derived from registry schemas.

## 4. Verification performed by Sol

| Check | Actual outcome |
|---|---|
| Upstream `npm ci` | Pass, 51 packages. Upstream had no npm build script. |
| Upstream GUI smoke | Failed at Electron singleton UNIX socket with operation not permitted (Linux managed environment). No Windows available. |
| `npm run typecheck` | Pass strict TypeScript. |
| `npm run test:unit` | Pass 18 tests (CORE-01/02, WIN-01, DOM simulation and lifecycle failure). |
| `npm run test:integration` | Pass 8 tests with real disk SQLite, including real journal, service/profile settings, exact set archive/reopen, display fallback and schema constraints. |
| `npm run build` | Pass; syntax, production import and reference migration hash checked. |
| `npm run test:electron-db` | Pass Electron 43.3.0, Node 24.18.1, SQLite 3.53.1, migrate/reopen/row read. Host Node 24.24.0 / SQLite 3.54.1 also tested. |
| Linux packaging | Pass with verified upstream Electron zip, asar inspected, no compiled tests, private config or repository sources. Packaged executable in run-as-Node mode opened migrated DB and reopened the inserted fixture. |
| Windows x64 cross-package | Pass creation from checksum-verified Electron zip and app.asar inspection on Linux. Omitted resource metadata/icon in cross-package. Windows executable NOT run. |
| Clean independent checkout | Pass npm ci --ignore-scripts (Electron downloaded separately), typecheck, 18 unit and 8 integration, build. |
| M1 GUI smoke | Failed with same platform UNIX socket restriction before BrowserWindow created; no claim of actual sender/preload or display integration on real GUI. |
| Real Windows, browser and service checks | Blocked by environment. Never replaced by a fixture. |

Evidence under `docs/verification/sol/`. The GUI smoke check uses a disposable user-data path and explicitly disables launch. The test DOM is a simulated layout, not a real browser or controller test; target input/device checks outstanding. Coordinator timing tests use short wall-time timers for deadline behavior, scripted supervisor timing is logical. No external accounts, provider requests, sign-in, telemetry or payments were used.

## 5. Engineering decisions and deviations

1. **SQLite binding.** Initially pinned better-sqlite3 12.6.2. Node ABI 137 worked, Electron 43 requires ABI 148. A rebuild with @electron/rebuild 4.0.3 and actual headers failed at V8 External::New (signature changed). Adopted ES §12.1 alternative `node:sqlite`, included in Node/Electron, eliminating native addon/rebuild mismatch. Thin main-only driver preserves sync transaction API, nested savepoints, SQLite online backup, foreign keys/WAL/FULL, busy timeout, immutability. Measured test evidence above. Keep this binding unless a real target failure warrants review. Node 24 build requirement documented.
2. **Safety over uncertain window ownership.** Production `ManualSupervisor` deliberately has no ownership assertion or OS close. It does not claim the spawn PID establishes a window, never uses title/process-name/kill, and leaves the dashboard visible until a verified usable window could exist. For manual launches, a terminal failed managed state and manual-close instruction mean invocation may have passed to Edge but window ownership is unavailable. Do not infer media playback. This is a significant M1 limitation.
3. **Compatibility.** Reused repository, MIT license, Electron local dashboard location, controlled Edge app mode and per-service profile concept, input/visual direction. The old unsafe main launcher and renderer's tightly coupled kiosk overlay/focus logic were replaced; old tile art generation, diagnostic/screenshot scripts, global focus watchdog, auto kiosk seize, Steam launch and arbitrary helper paths are deferred. Supported legacy known homepage/default profile layout can be imported once; custom profile root/helper/service URLs require deliberate migration review. New app-data profile root is stored once. Existing production profile data was never read or moved. Service capabilities remain unverified. Local Plex web homepage is enabled; custom local-server endpoints are not implemented.
4. **Config.** Version 1 engineering config has only active M1 input shortcut and launch deadlines. Authoritative DB-referenced display, selection and service settings are in SQLite. No later namespaces until their work packages. Keyboard return default Control+Shift+F12, no active-only controller chord until hardware test. Manual browser close and OS switch available, never intercept B in provider.
5. **Distribution.** Manual Windows build workflow only, no release or push. Do not include local config/profile/art in package. Portable source handoff includes Git history, input specs and evidence, no dependencies or device state.

## 6. Required M1 closure on actual Windows

Use a new disposable OS/test profile and a new test app-data store first. Do not use real account data until verified source build and harmless smoke passes. Do not copy cookies or profile directories to the development host.

1. From clean checkout install Node 24.x satisfying README, npm ci, four standard commands, npm run test:electron-db, npm run smoke, npm run pack. Run `node build/run-smoke.js dist/htpc-kiosk-launcher-win32-x64/htpc-kiosk-launcher.exe`; verify isolated preload and SQLite migrate/reopen. Preserve sanitized output.
2. WP04 real Windows ownership research: inspect Edge app-mode window creation/redirection when PID exits or is reused, compare pre/post top-level windows, process-start identity, handle reuse, and independent per-launch ownership evidence. Probe read-only on an ordinary unrelated Edge window and controlled profile. If independent proof cannot be established, record unsupported and retain manual direct launch. Do not close by PID alone, title, or browser profile. If proof can be established, implement narrow Windows supervisor operations with recheck immediately at placement and graceful close. Repeat WIN-01 with actual monitor/projector and unrelated window. No global kill or forced termination.
3. Test dashboard fullscreen explicit projector selection, power-cycle/unplug missing display primary ordinary window fallback, DPI/multi-monitor and reselect. Test D-pad/keyboard/mouse, startup confirm, multi-select, Add/Rename/Archive, settings toggles, visible focus, modal back, cancel, ordinary browser close/manual return. If managed ownership proven, test dedicated keyboard shortcut during launch and verify unrelated Edge unaffected; decide controller return chord and text-entry helper based on device.
4. With user present and after harmless validation, manually sign in to one commercial service and play actual media; test close/return and restart/power-cycle per-service profile persistence. Record capability and actual observed output separately for launch/auth/playback/DRM/resolution/HDR/audio; leave telemetry, seek, deep links etc unverified. Expired-session manual reauth when naturally reproducible, no automation. Review unsupported service/profile choices with user.
5. Close WP00–06 only with actual results and explicit engineering decision if ownership cannot be made safe. No M2 until user authorizes continuation at new milestone checkpoint. Do not silently change launch ownership/security policy to satisfy acceptance.

**Exact instruction for fresh Sol session**

> Restore the repository from streaming_hub_m1_checkpoint.zip (clone the contained streaming_hub_m1.bundle branch m1). Read docs/implementation-status.md, the original M1 assignment and relevant ES/WP clauses. Verify the last integrated implementation revision and rerun its tests. Resume M1 only: execute the Windows source/packaged smoke and WP04/WP05 independent window-ownership proof, then close the WP06 projector/controller/profile/manual sign-in acceptance gate if possible. Retain the manual-close safe fallback when proof is unavailable. Keep no more than two direct Terra workers for bounded separable tasks, never delegate real credentials. Record actual target evidence, any unresolved decisions and the updated checkpoint. Do not begin M2 unless expressly instructed.
