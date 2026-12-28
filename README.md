# Personal Streaming Hub — M1 development checkpoint

Local Electron application based on Jacopo De Rosa's MIT-licensed HTPC Kiosk Launcher. See [upstream README](docs/UPSTREAM_README.md) for historical details and [implementation status](docs/implementation-status.md) for current coverage. The M1 Windows hardware gate is open. Do not use production browser profiles or credentials until controlled Windows verification succeeds.

## Development

Use Node 24.18.1 or newer in the 24.x series. The project pins Electron to 43.10.1. Provider launches use Microsoft Edge on Windows and official Google Chrome on Linux (including WSL with WSLg). Install the browser separately. From the repository root:

```sh
npm ci
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:electron-db
npm run smoke
npm run pack
npm start
```

The smoke runner uses disposable storage and does not launch providers. To check the packaged Windows build after `npm run pack`, run `node build/run-smoke.js dist/htpc-kiosk-launcher-win32-x64/htpc-kiosk-launcher.exe`. The Windows workflow runs on pushes to `m1` or on manual dispatch and uploads a ZIP artifact without publishing a release. On Linux GUI smoke may require a permitted graphical/session environment. Do not run with weakened Electron sandbox settings. `test:electron-db` validates the actual Electron runtime independently of GUI startup.

## M1 behavior and limits

Create local viewers, select the exact group and confirm before using an enabled service. The group is remembered but requires confirmation after restart. Home, Services and Settings are available. Display preference is remembered; unavailable or ambiguous display falls back to an ordinary primary-display window. Arrow keys and D-pad navigate, Enter/A activate, Escape/B back out within the dashboard. Typing names or tier information needs keyboard/OS text entry. Direct launch uses controlled per-service browser profiles. The hub requests app-mode launch, leaves the dashboard available and instructs manual close; it cannot prove window ownership, place or close browser windows. There is no automatic browser fallback or browser picker. Launch support does not imply DRM playback support under WSL. No process-tree kill, lookup by name, global B, or guessed close. The dedicated shortcut defaults to Control+Shift+F12 and is registered only while a managed launch is in progress. The manual fallback does not maintain a verified active window, so ordinary close and OS task switching remain necessary. Controller-to-mouse helper, Steam and legacy art/diagnostic modes are deferred pending deliberate safe integration. No telemetry, history or recommendations in M1.

## Storage

App data holds `hub.sqlite`, `hub-config.json` (version 1 engineering-only settings) and new-install `profiles/`. SQLite is bundled with Node/Electron; the migration is immutable. See [example configuration](hub-config.example.json). Edge retains existing profile directory names and can still use approved adjacent legacy profiles. Chrome uses separate directories under app data, such as `profiles/chrome-netflix`. Custom paths, executable arguments or URLs require review. The original configuration example in docs is historical. Never copy profile credentials or state into the package, Git or backups. No data reset is attempted on an invalid or newer DB.

The seven input specifications are under `docs/inputs/`. M1 continuation instructions and PC validation steps are in the status document.
