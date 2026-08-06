'use strict';

const { app, BrowserWindow, ipcMain, globalShortcut, Menu } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const SMOKE = process.argv.includes('--smoke'); // boot headless, verify renderer loads, exit
const DEV = process.argv.includes('--dev');     // windowed + devtools instead of kiosk
const DIAG = process.argv.includes('--diag-launch'); // headless end-to-end launch test
const ARTGEN = process.argv.includes('--fetch-art'); // generate tile/backdrop art, then exit
const ARTGEN_FORCE = process.argv.includes('--force');
const SHOT = process.argv.includes('--shot');   // headless screenshot for docs, then exit

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Microsoft\\Edge\\Application\\msedge.exe')
    : null,
].filter(Boolean);

function findEdge(configured) {
  for (const p of [configured, ...EDGE_CANDIDATES]) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

// Config lives next to the executable (packaged) or the project root (dev),
// overridable with HTPC_CONFIG for testing.
const configPath =
  process.env.HTPC_CONFIG ||
  path.join(app.isPackaged ? path.dirname(process.execPath) : __dirname, 'config.json');
const configDir = path.dirname(configPath);

function defaultConfig() {
  return {
    escapeCombo: 'F11',
    returnCombo: 'F10',
    controllerHelper: '',
    edgePath: findEdge(null) || '',
    profileRoot: '',
    sounds: true,
    controllerQuit: true,
    services: [
      { id: 'netflix', label: 'Netflix', url: 'https://www.netflix.com' },
      { id: 'prime', label: 'Prime Video', url: 'https://www.primevideo.com' },
      { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com' },
    ],
  };
}

let config = defaultConfig();
let configError = null;

function loadConfig() {
  try {
    if (!fs.existsSync(configPath)) {
      fs.writeFileSync(configPath, JSON.stringify(defaultConfig(), null, 2) + '\n');
    }
    // tolerate a UTF-8 BOM — hand-edited configs come from arbitrary editors
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^﻿/, ''));
    const base = defaultConfig();
    config = { ...base, ...raw };
    if (!Array.isArray(config.services)) config.services = [];
    config.services = config.services.filter(
      (s) =>
        s && typeof s.id === 'string' && typeof s.label === 'string' &&
        (typeof s.url === 'string' || (s.type === 'app' && typeof s.exec === 'string'))
    );
    if (config.services.length === 0) {
      configError = 'config.json has no valid services';
    }
  } catch (err) {
    config = defaultConfig();
    configError = `config.json could not be read (${err.message}) — using defaults`;
    console.error('[config]', err);
  }
}

function profileRoot() {
  return config.profileRoot || path.join(configDir, 'profiles');
}

// Explicit config path wins; otherwise art dropped in tiles/<id>.jpg and
// tiles/bg/<id>.jpg (e.g. by --fetch-art) is picked up automatically.
function artUrl(explicit, autoRel) {
  if (typeof explicit === 'string' && explicit) {
    return pathToFileURL(path.resolve(configDir, explicit)).href;
  }
  const auto = path.join(configDir, autoRel);
  return fs.existsSync(auto) ? pathToFileURL(auto).href : null;
}

// Payload for the renderer: display data only, no urls or paths needed there.
function rendererConfig() {
  return {
    services: config.services.map((s) => ({
      id: s.id,
      label: s.label,
      kind: s.type === 'app' ? 'app' : 'web',
      subtitle: typeof s.subtitle === 'string' ? s.subtitle : null,
      accent: typeof s.accent === 'string' ? s.accent : null,
      tileUrl: artUrl(s.tile, `tiles/${s.id}.jpg`),
      backdropUrl: artUrl(s.backdrop, `tiles/bg/${s.id}.jpg`),
    })),
    artgenForce: ARTGEN_FORCE,
    sounds: config.sounds !== false,
    controllerQuit: config.controllerQuit !== false,
    configError,
  };
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

let win = null;
let quitting = false;

// Chromium refuses Gamepad API access until the page has seen *trusted* user
// input — a synthetic DOM event from the renderer does not count. On a
// controller-only HTPC no keyboard/mouse ever arrives, so without this the
// d-pad and A button are dead forever. sendInputEvent injects at the browser
// input pipeline, which does establish user activation.
function armGamepadActivation() {
  if (!win || win.isDestroyed()) return;
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
}

// Reshow after a service ends. A plain focus() can be refused by Windows when
// the closing app's own window (e.g. Steam's desktop client reappearing as Big
// Picture exits) just took the foreground, leaving the shell buried — so force
// it: steal foreground, re-assert kiosk (hide can drop fullscreen state), and
// pulse always-on-top to get above whatever came forward.
function reshowShell() {
  if (quitting || DIAG || !win || win.isDestroyed()) return;
  win.show();
  if (!DEV && !win.isKiosk()) win.setKiosk(true);
  win.moveTop();
  win.setAlwaysOnTop(true);
  app.focus({ steal: true });
  win.focus();
  setTimeout(() => {
    if (win && !win.isDestroyed() && !quitting) win.setAlwaysOnTop(false);
  }, 900);
  setTimeout(armGamepadActivation, 150);
}

function createWindow() {
  const kiosk = !DEV && !SMOKE && !DIAG;
  win = new BrowserWindow({
    icon: path.join(__dirname, 'build', 'icon.ico'),
    width: 1600,
    height: 900,
    fullscreen: kiosk,
    kiosk,
    frame: !kiosk,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#04050a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // the hidden shell keeps polling the gamepad (return-to-launcher combo);
      // default throttling would slow its timers to 1 Hz
      backgroundThrottling: false,
    },
  });

  win.webContents.on('preload-error', (_e, preloadPath, err) => {
    console.error('[preload-error]', preloadPath, err.message);
  });
  // signature differs across Electron versions: (e, level, message) vs (e, params)
  win.webContents.on('console-message', (_e, a, b) => {
    const msg = a && typeof a === 'object' ? `${a.level}: ${a.message}` : `${a}: ${b}`;
    console.log('[renderer]', msg);
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.once('ready-to-show', () => {
    if (SMOKE || DIAG) return;
    win.show();
    setTimeout(armGamepadActivation, 150);
    if (DEV) win.webContents.openDevTools({ mode: 'detach' });
  });

  // Kiosk: the shell must not close from Alt+F4 (Gopher360's guide combo sends it
  // to whatever is focused; at the tile screen that would be us).
  win.on('close', (e) => {
    if (!quitting && !DEV) e.preventDefault();
  });

  // Focus watchdog: reclaim focus if a notification or stray window steals it
  // while we're at the tile screen. Never fights Edge (window is hidden then).
  win.on('blur', () => {
    if (quitting || DEV || SMOKE || activeChild || activeApp || !win.isVisible()) return;
    setTimeout(() => {
      if (!quitting && !activeChild && !activeApp && win && win.isVisible()) win.focus();
    }, 250);
  });

  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[renderer gone]', details.reason);
    if (SMOKE) app.exit(1);
    else if (!quitting) win.webContents.reload();
  });
}

// The shell renders local files only; refuse any navigation or popups.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
});

// ---------------------------------------------------------------------------
// Service launcher (spec §4.2)
// ---------------------------------------------------------------------------

let activeChild = null;
let hideTimer = null;

function sendShellEvent(payload) {
  if (win && !win.isDestroyed()) win.webContents.send('shell-event', payload);
}

// ---------------------------------------------------------------------------
// App services (e.g. Steam Big Picture): spawn detached and watch for the app's
// WINDOW instead of tracking the process — Steam hands the request to its
// already-running instance, so the spawned pid is meaningless. The shell hides
// when the window appears and returns when the window is gone.
// ---------------------------------------------------------------------------

let activeApp = null; // { svc, watcher, pid, appeared }

// The watcher must enumerate ALL visible top-level windows: Get-Process only
// exposes each process's MAIN window title, and when Steam is already running
// its helper's main window is the desktop client — the Big Picture window is a
// secondary window that never shows up there (verified empirically).
const WATCHER_PS1 = `param([string]$Pattern, [int]$TimeoutMs = 90000)
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class WinEnum {
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  public static string[] Titles() {
    var list = new System.Collections.Generic.List<string>();
    EnumWindows((h, l) => { if (IsWindowVisible(h)) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); if (sb.Length > 0) list.Add(sb.ToString()); } return true; }, IntPtr.Zero);
    return list.ToArray();
  }
}
"@
$deadline = (Get-Date).AddMilliseconds($TimeoutMs); $seen = $false; $miss = 0
while ($true) {
  $hit = [WinEnum]::Titles() | Where-Object { $_ -match $Pattern } | Select-Object -First 1
  if ($hit) { if (-not $seen) { $seen = $true; Write-Output 'APPEARED' }; $miss = 0 }
  elseif ($seen) { $miss++; if ($miss -ge 2) { Write-Output 'GONE'; break } }
  elseif ((Get-Date) -gt $deadline) { Write-Output 'TIMEOUT'; break }
  Start-Sleep -Milliseconds 1500
}
`;

function watcherScriptPath() {
  const p = path.join(app.getPath('userData'), 'window-watcher.ps1');
  fs.writeFileSync(p, WATCHER_PS1);
  return p;
}

function startAppWatcher(svc) {
  const pattern = String(svc.watchWindow || svc.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const timeout = Number(svc.appearTimeoutMs) || 90000;
  const watcher = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
     '-File', watcherScriptPath(), '-Pattern', pattern, '-TimeoutMs', String(timeout)],
    { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
  );
  let buf = '';
  watcher.stdout.on('data', (d) => {
    buf += d.toString();
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!activeApp || activeApp.watcher !== watcher) return;
      if (line === 'APPEARED') {
        activeApp.appeared = true;
        if (win && !win.isDestroyed() && !DIAG) win.hide();
      } else if (line === 'TIMEOUT') {
        endApp(watcher, `${svc.label} window never appeared`);
      } else if (line === 'GONE') {
        endApp(watcher, null);
      }
    }
  });
  watcher.on('exit', () => {
    if (activeApp && activeApp.watcher === watcher) endApp(watcher, null);
  });
  return watcher;
}

function endApp(watcher, error) {
  if (!activeApp || activeApp.watcher !== watcher) return;
  activeApp = null;
  try {
    watcher.kill();
  } catch {}
  if (quitting || !win || win.isDestroyed()) return;
  reshowShell();
  sendShellEvent(error ? { type: 'launch-error', error } : { type: 'returned' });
}

function launchApp(svc) {
  if (!svc.exec || !fs.existsSync(svc.exec)) {
    return { ok: false, error: `${svc.label} executable not found — set "exec" in config.json` };
  }
  let child;
  try {
    child = spawn(svc.exec, Array.isArray(svc.args) ? svc.args : [], { detached: true, stdio: 'ignore' });
    child.unref();
  } catch (err) {
    return { ok: false, error: err.message };
  }
  activeApp = { svc, watcher: null, pid: child.pid, appeared: false };
  activeApp.watcher = startAppWatcher(svc);
  return { ok: true };
}

function launchService(id) {
  if (activeChild || activeApp) return { ok: false, error: 'busy' };

  const svc = config.services.find((s) => s.id === id);
  if (!svc) return { ok: false, error: `unknown service "${id}"` };

  if (svc.type === 'app') return launchApp(svc);

  const edge = findEdge(config.edgePath);
  if (!edge) {
    return { ok: false, error: 'Microsoft Edge not found — set edgePath in config.json' };
  }

  const profileDir = path.join(profileRoot(), svc.id);
  try {
    fs.mkdirSync(profileDir, { recursive: true });
  } catch (err) {
    return { ok: false, error: `cannot create profile dir: ${err.message}` };
  }

  const args = [
    `--app=${svc.url}`,
    `--user-data-dir=${profileDir}`,
    '--start-fullscreen',
    '--no-first-run',
    '--no-default-browser-check',
    // both flag spellings: the name changed across Chromium versions, unknown ones are ignored
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    ...(Array.isArray(svc.extraArgs) ? svc.extraArgs : []),
  ];

  let child;
  try {
    child = spawn(edge, args, { stdio: 'ignore' });
  } catch (err) {
    return { ok: false, error: err.message };
  }
  activeChild = child;

  child.once('error', (err) => {
    activeChild = null;
    clearTimeout(hideTimer);
    sendShellEvent({ type: 'launch-error', error: err.message });
  });

  // Hide slightly after spawn so Edge's window is already covering us —
  // hiding immediately flashes the desktop for a moment.
  child.once('spawn', () => {
    hideTimer = setTimeout(() => {
      if (activeChild === child && win && !win.isDestroyed()) win.hide();
    }, 1200);
  });

  child.once('exit', () => {
    if (activeChild !== child) return;
    activeChild = null;
    clearTimeout(hideTimer);
    if (quitting || !win || win.isDestroyed()) return;
    reshowShell();
    sendShellEvent({ type: 'returned' });
  });

  return { ok: true };
}

// Return-to-launcher: kill the active Edge child; its exit handler reshows the
// shell. taskkill /T because Edge is a process tree — the root alone can leave
// renderer processes holding the window open.
function closeActiveService() {
  if (activeApp) {
    // return to the launcher without killing the app — Steam stays running
    endApp(activeApp.watcher, null);
    return;
  }
  if (!activeChild) return;
  const pid = activeChild.pid;
  require('child_process').execFile('taskkill', ['/PID', String(pid), '/T', '/F'], (err) => {
    if (err && activeChild && activeChild.pid === pid) {
      try {
        activeChild.kill();
      } catch {}
    }
  });
}

// ---------------------------------------------------------------------------
// Controller helper (spec §4.3)
// ---------------------------------------------------------------------------

let helperChild = null;

function startHelper() {
  const p = config.controllerHelper;
  if (!p) return;
  if (!fs.existsSync(p)) {
    console.warn('[helper] not found:', p);
    return;
  }
  try {
    helperChild = spawn(p, [], { detached: true, stdio: 'ignore', windowsHide: true });
    helperChild.on('error', (err) => console.error('[helper]', err.message));
    helperChild.unref();
  } catch (err) {
    console.error('[helper]', err.message);
  }
}

// ---------------------------------------------------------------------------
// Quit
// ---------------------------------------------------------------------------

function quitAll() {
  if (quitting) return;
  quitting = true;
  clearTimeout(hideTimer);
  if (activeApp) {
    try {
      activeApp.watcher.kill();
    } catch {}
    activeApp = null;
  }
  for (const child of [activeChild, helperChild]) {
    if (child) {
      try {
        child.kill();
      } catch {}
    }
  }
  globalShortcut.unregisterAll();
  app.quit();
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

// Allow the renderer's UI sounds to play without a user gesture.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !activeChild) {
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    loadConfig();
    Menu.setApplicationMenu(null); // also drops default accelerators (Ctrl+W, Ctrl+R, …)

    if (ARTGEN) {
      // Generate tile + backdrop art into <config dir>/tiles by fetching brand
      // wordmarks from Wikimedia Commons and compositing them over generated
      // gradients. Deliberately user-initiated — the release ships no brand art.
      ipcMain.handle('get-config', () => rendererConfig());
      ipcMain.handle('artgen-save', (_e, relPath, b64) => {
        if (!/^tiles\/(bg\/)?[a-z0-9]+\.jpg$/.test(relPath)) throw new Error(`bad art path: ${relPath}`);
        const abs = path.join(configDir, relPath);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, Buffer.from(b64, 'base64'));
        return true;
      });
      ipcMain.on('artgen-log', (_e, msg) => console.log(msg));
      ipcMain.on('artgen-done', (_e, ok) => app.exit(ok ? 0 : 1));
      win = new BrowserWindow({
        show: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload-artgen.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          backgroundThrottling: false,
        },
      });
      win.loadFile(path.join(__dirname, 'renderer', 'artgen.html'));
      setTimeout(() => {
        console.error('[art] timed out after 10 minutes');
        app.exit(1);
      }, 600000);
      return;
    }

    if (SHOT) {
      // Headless screenshot of the tile screen (for docs): render at 1080p,
      // freeze animations at their final state, capture, exit.
      ipcMain.handle('get-config', () => rendererConfig());
      const argv = process.argv;
      const i = argv.indexOf('--shot');
      const shotPath = argv[i + 1] && !argv[i + 1].startsWith('--')
        ? path.resolve(argv[i + 1])
        : path.join(__dirname, 'docs', 'screenshot.png');
      win = new BrowserWindow({
        show: false,
        width: 1920,
        height: 1080,
        useContentSize: true,
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          backgroundThrottling: false,
        },
      });
      win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
      win.webContents.once('did-finish-load', async () => {
        await win.webContents.insertCSS(
          '* { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; }'
        );
        setTimeout(async () => {
          try {
            const img = await win.webContents.capturePage();
            fs.mkdirSync(path.dirname(shotPath), { recursive: true });
            fs.writeFileSync(shotPath, img.toPNG());
            const size = img.getSize();
            console.log(`[shot] wrote ${shotPath} (${size.width}x${size.height})`);
            app.exit(0);
          } catch (err) {
            console.error('[shot]', err.message);
            app.exit(1);
          }
        }, 1500);
      });
      setTimeout(() => {
        console.error('[shot] timed out');
        app.exit(1);
      }, 30000);
      return;
    }

    ipcMain.handle('get-config', () => rendererConfig());
    ipcMain.handle('launch-service', (_e, id) => launchService(String(id)));
    ipcMain.on('quit-shell', () => quitAll());
    ipcMain.on('close-service', () => closeActiveService());

    createWindow();

    if (SMOKE) {
      win.webContents.once('did-finish-load', () => {
        // give the renderer a beat to run its init (get-config round trip)
        setTimeout(async () => {
          try {
            const diag = await win.webContents.executeJavaScript(`({
              bridge: !!window.htpc,
              tiles: document.querySelectorAll('.tile').length,
              loaded: document.body.classList.contains('loaded'),
              artTotal: document.querySelectorAll('.tile-art').length,
              artLoaded: [...document.querySelectorAll('.tile-art')].filter((i) => i.complete && i.naturalWidth > 0).length,
            })`);
            console.log('[smoke]', JSON.stringify(diag));
            const ok = diag.bridge && diag.tiles > 0 && diag.loaded && diag.artLoaded === diag.artTotal;
            console.log(ok ? '[smoke] OK' : '[smoke] FAILED');
            app.exit(ok ? 0 : 1);
          } catch (err) {
            console.error('[smoke] diag failed:', err.message);
            app.exit(1);
          }
        }, 1200);
      });
      setTimeout(() => {
        console.error('[smoke] timed out');
        app.exit(1);
      }, 20000);
      return;
    }

    if (DIAG) {
      // End-to-end launch test: real renderer activate() → IPC → Edge spawn →
      // kill Edge → verify exit tracking. Shell window stays hidden; an Edge
      // window appears for a few seconds.
      win.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          console.log('[diag] calling activate() in renderer…');
          try {
            await win.webContents.executeJavaScript('activate()');
          } catch (err) {
            console.error('[diag] activate() threw:', err.message);
            app.exit(1);
          }
          if (config.services[0] && config.services[0].type === 'app') {
            // app-service flow: window appears → kill the app → watcher reports GONE
            const waitFor = (cond, ms) =>
              new Promise((res) => {
                const t0 = Date.now();
                const iv = setInterval(() => {
                  if (cond()) { clearInterval(iv); res(true); }
                  else if (Date.now() - t0 > ms) { clearInterval(iv); res(false); }
                }, 300);
              });
            if (!(await waitFor(() => activeApp && activeApp.appeared, 25000))) {
              console.error('[diag] FAIL: app window never detected');
              app.exit(1);
              return;
            }
            const pid = activeApp.pid;
            console.log(`[diag] app window detected (pid ${pid}) — killing it`);
            require('child_process').execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {});
            if (await waitFor(() => activeApp === null, 15000)) {
              console.log('[diag] PASS: app watcher tracked window close end to end');
              app.exit(0);
            } else {
              console.error('[diag] FAIL: watcher never reported the window gone');
              app.exit(1);
            }
            return;
          }
          setTimeout(() => {
            if (!activeChild) {
              console.error('[diag] FAIL: no Edge child 3s after activate()');
              app.exit(1);
              return;
            }
            const pid = activeChild.pid;
            console.log(`[diag] Edge child alive (pid ${pid}) — killing in 4s`);
            setTimeout(() => {
              require('child_process').execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {});
              const started = Date.now();
              const poll = setInterval(() => {
                if (!activeChild) {
                  clearInterval(poll);
                  console.log('[diag] PASS: spawn + exit tracking work end to end');
                  app.exit(0);
                } else if (Date.now() - started > 15000) {
                  clearInterval(poll);
                  console.error('[diag] FAIL: child exit never tracked');
                  app.exit(1);
                }
              }, 250);
            }, 4000);
          }, 3000);
        }, 1200);
      });
      setTimeout(() => {
        console.error('[diag] timed out');
        app.exit(1);
      }, 45000);
      return;
    }

    startHelper();

    const shortcuts = [
      [config.escapeCombo || 'F11', quitAll, 'escape'],
      [config.returnCombo, closeActiveService, 'return'],
    ];
    for (const [combo, fn, name] of shortcuts) {
      if (!combo) continue;
      try {
        const ok = globalShortcut.register(combo, fn);
        if (!ok) console.warn(`[${name}] could not register`, combo);
      } catch (err) {
        console.warn(`[${name}] invalid combo`, combo, err.message);
      }
    }
  });

  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
