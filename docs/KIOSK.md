# Full kiosk setup

The launcher runs fine as a normal app, but on a dedicated living-room PC you probably
want the full appliance experience: the machine boots straight into the tile screen, and
the person on the couch can never reach the desktop, the file system, or an address bar.
Containment is layered, weakest to strongest:

## 1. `--app` mode (already on)

Every web service opens in Edge's `--app` window — no URL bar, no tabs, no navigation
chrome. This is the default containment and catches all *accidental* escapes.

## 2. Edge URL allowlist

Catches deliberate wandering via in-page links (account pages, help centers, social
buttons). Registry policy under `HKLM\SOFTWARE\Policies\Microsoft\Edge`:

```reg
Windows Registry Editor Version 5.00

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge]
"URLBlocklist"="[\"*\"]"
"URLAllowlist"="[\"netflix.com\",\"nflxvideo.net\",\"nflximg.net\",\"nflxext.com\",\"primevideo.com\",\"amazon.com\",\"media-amazon.com\",\"amazonvideo.com\",\"aiv-cdn.net\",\"aiv-delivery.net\"]"
```

Expect to iterate: every service needs its auth, CDN, and telemetry hosts allowed or
login/playback breaks. Build the list empirically — open each service in a normal Edge
window with DevTools' network tab, note the domains, then lock it in. The example above
covers Netflix and Prime Video only.

## 3. Dedicated kiosk account

- Create a **non-admin** Windows user for the TV.
- Auto-login: `netplwiz` (or the `DevicePasswordLessBuildVersion` registry tweak on
  Windows 11), so a power cut never strands the TV at a login screen.
- Autostart: shortcut to `htpc-kiosk-launcher.exe` in that account's `shell:startup`
  folder.
- Taskbar auto-hide, notifications off / Focus Assist on — Windows toasts are the main
  focus thieves.

Deliberately **not** used: replacing the Windows shell (`Winlogon\Shell`). Too easy to
lock the machine into an unbootable state, and the owner account still needs a normal
desktop.

## What the shell already handles

- Ignores Alt+F4 at the tile screen (a stray controller combo can't kill the kiosk).
- Reclaims focus if a notification or stray window steals it.
- The escape combo (`escapeCombo`, default F11 — global, keyboard-only) quits everything
  to the desktop for the owner. Keep a wireless keyboard in a drawer: service logins
  expire every few months and re-authenticating needs one.
