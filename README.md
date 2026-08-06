# HTPC Kiosk Launcher

A streaming-first kiosk launcher for a living-room Windows PC. Boot to a fullscreen tile
grid, browse with a controller, and watch **Netflix, Prime Video, YouTube, Crunchyroll,
RaiPlay, NOW, Plex — at full resolution** — or drop into **Steam Big Picture**. When you
leave a service, you land back on the tiles. No desktop, no URL bar, no keyboard needed.

![Tile screen](docs/screenshot.png)

## Why another launcher

Streaming on a PC usually means either a browser with a mouse, or a media-center app whose
unofficial plugins are limited to 720p by software DRM. This launcher takes a third path:

| Approach | DRM tier | Netflix max |
|---|---|---|
| Electron / CEF apps rendering the site themselves | none / Widevine L3 | 540–720p |
| Kodi-style addons | Widevine L3 | 720p |
| **Microsoft Edge (this project)** | **PlayReady SL3000 (hardware)** | **1080p / 4K** |

The shell never renders remote content. Each service opens in **Edge `--app` mode** (no
address bar, no tabs) with its **own persistent profile** — logins survive, services stay
isolated, and wiping one never touches the others. The shell tracks the Edge process and
returns to the tiles when it exits. Steam gets the same treatment via a window watcher, so
exiting Big Picture brings the launcher back too.

## Features

- 10-foot UI: brand tiles, per-service fullscreen backdrops that crossfade as focus moves,
  entrance animations, synthesized UI sounds, idle dimming for OLEDs
- Full controller support in the shell (Gamepad API): d-pad/stick browse, A to launch,
  Start+Back held to exit — including a **return-to-launcher combo that works while a
  service is running**, no keyboard required
- Steam Big Picture as a first-class tile (`type: "app"` services)
- Kiosk hardening: swallows Alt+F4 at the tile screen, reclaims stolen focus, global
  escape (`F11`) and return (`F10`) hotkeys for the owner
- Single `config.json` — adding a service is one line
- Brand artwork generated on your machine with `--fetch-art` (official wordmarks from
  Wikimedia Commons over generated gradients); services without art get clean vector tiles

## Install

**Release zip:** download, extract anywhere (e.g. `C:\htpc\launcher`), run
`htpc-kiosk-launcher.exe`. First run creates `config.json` next to the exe with a starter
service list — edit it, then generate brand art:

```bash
htpc-kiosk-launcher.exe --fetch-art
```

> The exe is currently unsigned: the first launch shows a SmartScreen prompt — "More info →
> Run anyway". Once per machine.

**From source:** Node 20+, then:

```bash
npm ci
npm start
```

`npm run dev` gives a windowed instance with DevTools; `npm run art` = `--fetch-art`.
Package your own exe with `npm run pack` (output in `dist/`).

## config.json

Lives next to the exe (or the project root in dev). See
[config.example.json](config.example.json) for a full example.

| Key | Meaning |
|---|---|
| `escapeCombo` | Global shortcut that quits everything to the desktop (default `F11`). Must not be reachable from the controller. |
| `returnCombo` | Global shortcut that closes the running service and returns to the tiles (default `F10`). Empty disables. |
| `controllerHelper` | Path to a controller-to-mouse exe (e.g. Gopher360). Empty = skip. Spawned on startup, killed on quit. |
| `edgePath` | Path to `msedge.exe`. Common install locations are tried automatically if unset/wrong. |
| `profileRoot` | Where per-service Edge profiles live. Empty = `profiles\` next to the config. Delete `profiles\<id>` to log a service out. |
| `sounds` | UI move/select sounds (synthesized, no assets). |
| `controllerQuit` | Allow Start+Back (held 2 s) at the tile screen to quit to the desktop. `false` = keyboard-only exit. |
| `services[]` | See below. |

Each web service: `id` (folder-safe; also selects the built-in brand color and art recipe),
`label`, `url`, optional `tile`/`backdrop` (image paths relative to the config; art in
`tiles/<id>.jpg` and `tiles/bg/<id>.jpg` is picked up automatically without these),
optional `accent` (`#hex`), optional `extraArgs` (extra Edge CLI switches).

App services (local programs) instead use `"type": "app"` with `exec`, `args`,
`watchWindow` (window-title pattern that marks the app as open), optional `subtitle` and
`appearTimeoutMs`:

```json
{ "id": "steam", "label": "Steam", "type": "app",
  "exec": "C:\\Program Files (x86)\\Steam\\steam.exe", "args": ["-bigpicture"],
  "watchWindow": "Big Picture", "subtitle": "Starting Big Picture" }
```

The shell can't track the process here (Steam hands off to its running instance), so it
watches for the **window**: the "Starting…" overlay holds until the window appears (no
desktop flash during cold starts), the shell hides while it exists, and returns when it's
gone — exiting Big Picture from its own menu brings the tiles back. Steam keeps running in
the background. While an app tile is active the controller return-combo is disabled (the
app owns the pad); `F10` still force-returns without killing it.

## Controller

**In the shell:** d-pad / left stick browses (0.5 deadzone, repeat-limited, no wrap),
**A** launches, **Start + Back held 2 s** exits to the desktop (progress ring shown).

**While a web service runs**, the hidden shell keeps watching the pad:
**Start + Back held ≈1.5 s closes the service and returns to the tiles.** One gesture,
one meaning: leave here. The combo must be released before it re-arms, so a long hold
never chains service-exit into kiosk-exit.

**Inside a service**, pointer control is the job of a controller-to-mouse layer such as
[Gopher360](https://github.com/Tylemagne/Gopher360): stick = cursor, A = click,
triggers = scroll, Back = Escape (exits video fullscreen). Point `controllerHelper` at it
and the shell manages its lifecycle. Disable its emulation (its own toggle combo) before
gaming — it fights Big Picture.

## Kiosk hardening (optional, manual)

1. `--app` mode (no URL bar) is already the default containment.
2. **Edge URL allowlist** for deliberate wandering — registry under
   `HKLM\SOFTWARE\Policies\Microsoft\Edge`:

   ```reg
   Windows Registry Editor Version 5.00

   [HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge]
   "URLBlocklist"="[\"*\"]"
   "URLAllowlist"="[\"netflix.com\",\"nflxvideo.net\",\"nflximg.net\",\"nflxext.com\",\"primevideo.com\",\"amazon.com\",\"media-amazon.com\",\"amazonvideo.com\",\"aiv-cdn.net\",\"aiv-delivery.net\"]"
   ```

   Expect to iterate — every service adds auth/CDN hosts. Build the list empirically with
   DevTools before locking it in.
3. **Kiosk account** — dedicated non-admin Windows user, auto-login (`netplwiz`), shortcut
   to the exe in `shell:startup`, taskbar auto-hide, notifications off.

The shell ignores Alt+F4 at the tile screen and reclaims focus stolen by notifications, so
the kiosk user can't strand it accidentally.

## Troubleshooting

- **Controller dead in the shell:** Chromium gates the Gamepad API behind trusted input;
  the shell injects it automatically on every show. Press any button to wake the pad — the
  status dot (bottom right) goes green when it's live. Still grey? Check `joy.cpl`.
- **Netflix resolution check:** Ctrl+Alt+Shift+D during playback shows the stream info.
  Expect 1080p+ (PlayReady). Less usually means VPN, GPU drivers, or HDCP.
- **Service login expired / broken:** delete `profiles\<id>` and sign in again.
- **Art missing for a service:** only ids with recipes get fetched art; everything else
  uses the generated vector tile, or drop your own 16:9 image at `tiles/<id>.jpg`.
- **`--fetch-art` rate-limited:** Wikimedia throttles bursts; the fetcher waits and
  retries automatically — just let it finish.
- **Config edits ignored:** invalid JSON falls back to defaults with an on-screen notice.
  A UTF-8 BOM (some editors) is tolerated.

Dev/diagnostic flags: `--dev` (windowed + DevTools), `--smoke` (headless self-check),
`--diag-launch` (end-to-end launch test), `--fetch-art [--force]`, `--shot [path]`
(headless screenshot). `HTPC_CONFIG=<path>` overrides the config location.

## Building & releasing

See [docs/RELEASING.md](docs/RELEASING.md) — including free/cheap code-signing options
(SignPath Foundation, Certum OSS).

## Trademarks

Service names and logos are trademarks of their respective owners. This project is not
affiliated with or endorsed by any of them. No brand artwork is distributed with the
software; `--fetch-art` composes tile art on the user's machine, at the user's request,
from wordmarks publicly hosted on Wikimedia Commons.

## License

[MIT](LICENSE)
