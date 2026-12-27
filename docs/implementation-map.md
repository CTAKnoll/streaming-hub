# WP00 baseline and implementation map

Pinned public MIT upstream: JacopoDeRosa/htpc-kiosk-launcher at 89d138657a8fea2130b29bbb64bba8ee0fc5e3e3. Fresh local branch m1; no previous user checkout. Original license retained. Read upstream README, CI, config, main/preload, renderer and packaging. Node on host v24.24.0, Windows CI upstream Node 22. Electron lock 43.3.0, @electron/packager 20.2.0. Baseline npm ci passed. Upstream has no build or test scripts beyond Electron smoke/pack; npm run build failed with missing script. Electron binary download stalled on Linux; no Windows GUI/projector/Edge. Do not use real credentials before source build and target tests.

| Concern | Upstream | M1 location |
|---|---|---|
| Lifecycle, config | main.js (taskkill /T /F, PID exit, arbitrary extraArgs, unsafe fallback config and focus watchdog) | main.js, src/main/composition.ts, src/infrastructure/config.ts |
| Renderer | renderer/index.html, renderer/renderer.js, styles.css | renderer/ (existing local UI location) |
| Preload | preload.js | named isolated methods, registry src/main/ipc.ts |
| Persistence | none | migrations/001_core_schema.sql, src/infrastructure/sqlite |
| Playback | main.js Edge and desktop app watcher | src/application/launch-coordinator.ts, src/infrastructure/playback |
| Tests | upstream smoke | tests/unit, integration, support; npm run typecheck/test:unit/test:integration/build |
| Packaging | pack, build/postpack.js, .github/workflows/build.yml | preserve MIT notices; native module rebuild required |

Unsafe old paths removed from active main: PID-tree kill, watcher matched by title, extraArgs, arbitrary executable, force-focus watchdog, global B, automatic kiosk seize. Legacy diagnostic/art/screenshot modes temporarily disabled. Default six service IDs, existing optional known web tiles, Steam deferred due to ownership. Controlled profile directory, no browser auth reads. New installations use app.getPath('userData')/profiles; supported default-layout legacy config can retain adjacent profiles. Custom profile/helper paths and custom provider URLs require review. Do not move existing credentials.

## Initial capability matrix

| Service | Launch | Auth persistence | DRM/resolution/HDR/audio | Telemetry | Deep links/seek/credits/import/entitlement |
|---|---|---|---|---|---|
| Prime Video | unverified | unverified | unverified | unverified | unverified |
| Crunchyroll | unverified | unverified | unverified | unverified | unverified |
| Hulu | unverified | unverified | unverified | unverified | unverified |
| Apple TV | unverified | unverified | unverified | unverified | unverified |
| Netflix | unverified | unverified | unverified | unverified | unverified |
| Plex | unverified | unverified | unverified | unverified | unverified |

Windows test: source build & packaged SQLite, disposable profile and harmless HTTPS launch, normal unrelated Edge window, projector and missing monitor, keyboard/controller selection/return, manually close any unverified window. Then manual user sign-in and actual playback, restart/power-cycle persistence and expired session if naturally encountered. No synthetic result is device verification.

Final binding decision: Node/Electron bundled node:sqlite adopted after measured better-sqlite3 rebuild failure. Node 24.x >=24.18.1; no native addon in package. Electron GUI blocked on host socket restrictions. See implementation-status.md for current renderer locations, test outcomes and next actions.
