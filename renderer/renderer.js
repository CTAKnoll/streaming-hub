'use strict';

/* ===========================================================================
   HTPC Kiosk Launcher — renderer
   Runs inside Electron (window.htpc from preload) or in a plain browser,
   where a mock API simulates launches so the UI can be previewed/designed.
   =========================================================================== */

const IN_ELECTRON = !!window.htpc;

// --- Brand accents for known service ids (fallback tiles + focus glow) ------

const ACCENTS = {
  netflix: '#e50914',
  prime: '#00a8e1',
  primevideo: '#00a8e1',
  disney: '#3e5fff',
  disneyplus: '#3e5fff',
  youtube: '#ff0033',
  max: '#8b5cf6',
  hbo: '#8b5cf6',
  appletv: '#a9b0bd',
  spotify: '#1db954',
  twitch: '#9146ff',
  crunchyroll: '#f47521',
  plex: '#e5a00d',
  hulu: '#1ce783',
  paramount: '#0064ff',
  raiplay: '#0b62d6',
  now: '#00e8c6',
  sky: '#0072c9',
  steam: '#66c0f4',
};
const DEFAULT_ACCENT = '#8b93a7';

// Hand-drawn brand glyphs (inline SVG, no assets, offline-safe). Services
// without one get a monogram roundel.
const GLYPHS = {
  netflix: {
    h: '42%',
    svg: '<svg viewBox="0 0 100 100"><path d="M20 4h22v92H20z" fill="#970710"/><path d="M58 4h22v92H58z" fill="#970710"/><path d="M20 4h22l38 92H58z" fill="#e50914"/></svg>',
  },
  youtube: {
    h: '34%',
    svg: '<svg viewBox="0 0 120 84"><rect width="120" height="84" rx="19" fill="#ff0033"/><path d="M48 24l34 18-34 18z" fill="#fff"/></svg>',
  },
  prime: {
    h: '13%',
    labelFirst: true,
    svg: '<svg viewBox="0 0 120 40"><path d="M6 10c30 26 68 26 102 4" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/><path d="M95 6l15 7-10 15" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  },
  crunchyroll: {
    h: '38%',
    svg: '<svg viewBox="0 0 100 100"><path fill="#fff" fill-rule="evenodd" d="M48 14a40 40 0 1 0 .02 0zM58 22a24 24 0 1 0 .02 0z"/><circle cx="82" cy="16" r="8" fill="#fff"/></svg>',
  },
  raiplay: {
    h: '40%',
    svg: '<svg viewBox="0 0 100 100"><defs><linearGradient id="rpg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a8cff"/><stop offset="1" stop-color="#0b47c4"/></linearGradient></defs><rect x="4" y="4" width="92" height="92" rx="26" fill="url(#rpg)"/><path d="M40 32l30 18-30 18z" fill="#fff"/></svg>',
  },
};

function glyphFor(svc) {
  const key = svc.id.toLowerCase().replace(/[^a-z]/g, '');
  for (const [k, v] of Object.entries(GLYPHS)) {
    if (key.includes(k)) return v;
  }
  return null;
}

function accentFor(svc) {
  if (svc.accent) return svc.accent;
  const key = svc.id.toLowerCase().replace(/[^a-z]/g, '');
  for (const [k, v] of Object.entries(ACCENTS)) {
    if (key.includes(k)) return v;
  }
  return DEFAULT_ACCENT;
}

// --- Mock API for browser preview ------------------------------------------

function createMock() {
  const services = [
    { id: 'netflix', label: 'Netflix' },
    { id: 'prime', label: 'Prime Video' },
    { id: 'youtube', label: 'YouTube' },
    { id: 'crunchyroll', label: 'Crunchyroll' },
    { id: 'raiplay', label: 'RaiPlay' },
    { id: 'nowtv', label: 'NOW' },
    { id: 'plex', label: 'Plex' },
    { id: 'steam', label: 'Steam', kind: 'app', subtitle: 'Starting Big Picture' },
  ].map((s) => ({
    ...s,
    accent: null,
    tileUrl: `../tiles/${s.id}.jpg`,
    backdropUrl: `../tiles/bg/${s.id}.jpg`,
  }));

  let handler = () => {};
  return {
    getConfig: async () => ({ services, sounds: true, controllerQuit: true, configError: null }),
    launchService: async () => {
      setTimeout(() => handler({ type: 'returned' }), 3000);
      return { ok: true };
    },
    quitShell: () => showToast('Preview: quitShell() called'),
    closeService: () => setTimeout(() => handler({ type: 'returned' }), 200),
    onShellEvent: (cb) => { handler = cb; },
  };
}

const api = IN_ELECTRON ? window.htpc : createMock();

// --- DOM refs ---------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const grid = $('grid');
const ambient = $('ambient');
const overlay = $('overlay');
const quitRing = $('quitRing');
const toastEl = $('toast');

const RING_CIRC = 326.7;
const QUIT_HOLD_MS = 2000;
const DEADZONE = 0.5;           // spec §6: sticks need a wide deadzone
const REPEAT_FIRST_MS = 340;    // delay before focus starts auto-repeating
const REPEAT_MS = 135;

const state = {
  services: [],
  cols: 1,
  focus: 0,
  overlay: 'idle',      // idle | launching | quitting
  activeKind: null,     // 'web' | 'app' while a service is running
  sounds: true,
  controllerQuit: true,
  padPrev: null,        // { index, buttons[] } from previous poll
  navKey: null,
  navNextAt: 0,
  quitHoldStart: null,
  quitFired: false,
  requireQuitRelease: false,
  idleTimer: null,
  cursorTimer: null,
  toastTimer: null,
};

// --- Sounds (tiny WebAudio synth, no assets) --------------------------------

const audio = {
  ctx: null,
  ensure() {
    if (!state.sounds) return null;
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return null; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  },
  blip(freq, endFreq, dur, gain, type = 'sine', delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },
  move()    { this.blip(1180, 960, 0.045, 0.035); },
  edge()    { this.blip(150, 120, 0.05, 0.028); },
  select()  { this.blip(523, null, 0.09, 0.05); this.blip(784, null, 0.14, 0.05, 'sine', 0.07); },
  back()    { this.blip(392, 300, 0.09, 0.04); },
  connect() { this.blip(523, null, 0.08, 0.035); this.blip(659, null, 0.12, 0.035, 'sine', 0.06); },
};

// --- Toast ------------------------------------------------------------------

function showToast(msg, ms = 4000) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  requestAnimationFrame(() => toastEl.classList.add('show'));
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// --- Clock & greeting -------------------------------------------------------

function updateClock() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  $('date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const h = now.getHours();
  $('greeting').textContent = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// --- Grid -------------------------------------------------------------------

// Prefer column counts that divide evenly so no row is ragged.
function pickCols(n) {
  if (n <= 4) return Math.max(n, 1);
  for (const c of [5, 4, 3]) if (n % c === 0) return c;
  return 4;
}

function computeLayout() {
  const n = state.services.length;
  if (!n) return;
  const cols = state.cols;
  const rows = Math.ceil(n / cols);
  const gap = Math.round(Math.min(Math.max(18, window.innerWidth * 0.02), 38));
  const maxW = (window.innerWidth * 0.88 - gap * (cols - 1)) / cols;
  const maxH = ((window.innerHeight * 0.58 - gap * (rows - 1)) / rows) * (16 / 9);
  const idealW = window.innerWidth * (n <= 2 ? 0.27 : 0.26);
  const w = Math.floor(Math.min(maxW, maxH, idealW));
  grid.style.gap = `${gap}px`;
  // width sized to exactly `cols` tiles so flex wraps deterministically
  grid.style.width = `${cols * w + (cols - 1) * gap + 2}px`;
  for (const el of tiles()) el.style.width = `${w}px`;
}

function buildGrid() {
  grid.innerHTML = '';
  const n = state.services.length;
  if (!n) {
    $('empty').classList.remove('hidden');
    return;
  }
  state.cols = pickCols(n);

  state.services.forEach((svc, i) => {
    const btn = document.createElement('button');
    btn.className = 'tile';
    btn.setAttribute('role', 'listitem');
    btn.setAttribute('aria-label', svc.label);
    btn.style.setProperty('--accent', svc.accent);

    const inner = document.createElement('div');
    inner.className = 'tile-inner';
    inner.style.setProperty('--d', `${0.12 + i * 0.05}s`);

    const fallback = document.createElement('div');
    fallback.className = 'tile-fallback';
    fallback.style.setProperty('--accent', svc.accent);
    const brand = document.createElement('div');
    brand.className = 'tile-brand';
    const label = document.createElement('span');
    label.className = 'brand-label';
    label.textContent = svc.label;
    const g = glyphFor(svc);
    if (g) {
      const glyph = document.createElement('div');
      glyph.className = 'brand-glyph';
      glyph.style.height = g.h;
      glyph.innerHTML = g.svg;
      if (g.labelFirst) {
        label.classList.add('wordmark');
        brand.append(label, glyph);
      } else {
        brand.append(glyph, label);
      }
    } else {
      const mono = document.createElement('div');
      mono.className = 'brand-mono';
      mono.textContent = (svc.label[0] || '?').toUpperCase();
      brand.append(mono, label);
    }
    fallback.appendChild(brand);
    inner.appendChild(fallback);

    if (svc.tileUrl) {
      const img = document.createElement('img');
      img.className = 'tile-art';
      img.alt = '';
      img.src = svc.tileUrl;
      img.addEventListener('error', () => img.remove()); // fallback art shows through
      inner.appendChild(img);
    }

    const sheen = document.createElement('div');
    sheen.className = 'tile-sheen';
    inner.appendChild(sheen);

    btn.appendChild(inner);
    btn.addEventListener('mouseenter', () => focusTile(i, { silent: true }));
    btn.addEventListener('click', () => { focusTile(i, { silent: true }); activate(); });
    grid.appendChild(btn);
  });

  computeLayout();
}

function tiles() {
  return grid.children;
}

function rowLength(row) {
  const n = state.services.length;
  const rows = Math.ceil(n / state.cols);
  return row < rows - 1 ? state.cols : n - state.cols * (rows - 1);
}

// Fullscreen backdrop behind the grid, crossfaded per focused service via two
// stacked layers (double buffer).
let bdFront = null;
let bdUrl = null;

function setBackdrop(url) {
  if (url === bdUrl) return;
  bdUrl = url;
  const a = $('bdA');
  const b = $('bdB');
  const next = bdFront === a ? b : a;
  if (url) {
    next.style.backgroundImage = `url("${url}")`;
    next.classList.add('on');
  } else {
    next.classList.remove('on');
  }
  if (bdFront) bdFront.classList.remove('on');
  bdFront = next;
}

function positionAmbient() {
  const el = tiles()[state.focus];
  if (!el) return;
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2 - ambient.offsetWidth / 2;
  const y = r.top + r.height / 2 - ambient.offsetHeight / 2;
  ambient.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function focusTile(i, { silent = false } = {}) {
  const els = tiles();
  if (!els.length) return;
  i = Math.max(0, Math.min(i, els.length - 1));
  const moved = i !== state.focus;
  els[state.focus]?.classList.remove('focused');
  state.focus = i;
  const el = els[i];
  el.classList.add('focused');
  el.focus({ preventScroll: true });

  const svc = state.services[i];
  document.documentElement.style.setProperty('--accent', svc.accent);
  ambient.style.background = svc.accent;
  setBackdrop(svc.backdropUrl || null);
  $('hintAction').textContent = `Open ${svc.label}`;
  positionAmbient();

  if (moved && !silent) audio.move();
  try { localStorage.setItem('lastFocus', String(i)); } catch {}
}

function moveFocus(dx, dy) {
  const n = state.services.length;
  if (!n || state.overlay !== 'idle') return;
  const cols = state.cols;
  let row = Math.floor(state.focus / cols);
  let col = state.focus % cols;

  if (dx) {
    const nc = col + dx;
    if (nc < 0 || nc >= rowLength(row)) return audio.edge(); // no wrap (spec §6)
    col = nc;
  }
  if (dy) {
    const nr = row + dy;
    if (nr < 0 || nr >= Math.ceil(n / cols)) return audio.edge();
    row = nr;
    col = Math.min(col, rowLength(nr) - 1);
  }
  focusTile(row * cols + col);
}

// --- Launch flow ------------------------------------------------------------

function setOverlay(mode) {
  state.overlay = mode;
  document.body.classList.toggle('launching', mode === 'launching');
  if (mode === 'idle') {
    overlay.classList.remove('show', 'launching', 'quitting');
    setTimeout(() => { if (state.overlay === 'idle') overlay.classList.add('hidden'); }, 320);
  } else {
    overlay.classList.remove('hidden', 'launching', 'quitting');
    requestAnimationFrame(() => overlay.classList.add('show', mode));
  }
}

async function activate() {
  if (state.overlay !== 'idle' || !state.services.length) return;
  const svc = state.services[state.focus];
  audio.select();
  tiles()[state.focus]?.classList.add('launching');
  $('launchLabel').textContent = svc.label;
  $('launchSub').textContent =
    svc.subtitle || (svc.kind === 'app' ? 'Starting…' : 'Opening in Microsoft Edge');
  state.activeKind = svc.kind || 'web';
  setOverlay('launching');

  let res;
  try {
    res = await api.launchService(svc.id);
  } catch (err) {
    res = { ok: false, error: err.message || String(err) };
  }
  if (!res.ok && res.error !== 'busy') {
    setOverlay('idle');
    state.activeKind = null;
    tiles()[state.focus]?.classList.remove('launching');
    showToast(res.error, 6000);
    audio.back();
  }
}

function handleShellEvent(payload) {
  if (payload.type === 'returned') {
    // fade back in from black so the shell's reappearance feels deliberate
    const resume = $('resume');
    resume.classList.remove('fade');
    resume.classList.add('flash');
    void resume.offsetWidth;
    resume.classList.remove('flash');
    resume.classList.add('fade');

    setOverlay('idle');
    state.activeKind = null;
    for (const el of tiles()) el.classList.remove('launching');
    state.padPrev = null; // discard stale button state from before the launch
    state.requireQuitRelease = true; // combo may still be physically held
    updateClock();
    bumpIdle();
  } else if (payload.type === 'launch-error') {
    setOverlay('idle');
    state.activeKind = null;
    for (const el of tiles()) el.classList.remove('launching');
    showToast(`Couldn't start Microsoft Edge — ${payload.error}`, 6000);
    audio.back();
  }
}

// --- Quit hold (Start + Back, spec §6) --------------------------------------

function updateQuitHold(now, held) {
  // after returning from a service via the same combo, require a release
  // before the tile-screen quit-to-desktop hold can re-arm
  if (state.requireQuitRelease) {
    if (held) return;
    state.requireQuitRelease = false;
  }
  if (!held || !state.controllerQuit) {
    if (state.quitHoldStart !== null && state.overlay === 'quitting') setOverlay('idle');
    state.quitHoldStart = null;
    quitRing.style.strokeDashoffset = RING_CIRC;
    return;
  }
  if (state.quitHoldStart === null) {
    state.quitHoldStart = now;
    if (state.overlay === 'idle') setOverlay('quitting');
  }
  const p = Math.min((now - state.quitHoldStart) / QUIT_HOLD_MS, 1);
  quitRing.style.strokeDashoffset = RING_CIRC * (1 - p);
  if (p >= 1 && !state.quitFired) {
    state.quitFired = true;
    audio.back();
    api.quitShell();
  }
}

// --- Gamepad ----------------------------------------------------------------

function pickPad() {
  let pads = [];
  try {
    pads = navigator.getGamepads ? navigator.getGamepads() : [];
  } catch {
    return null; // activation-gated or unavailable — main re-arms via sendInputEvent
  }
  for (const p of pads) {
    if (p && p.connected && p.buttons.length >= 10) return p;
  }
  return null;
}

function padDisplayName(pad) {
  const name = pad.id.split('(')[0].trim();
  return name || 'Controller';
}

function updatePadStatus(pad) {
  const dot = $('padDot');
  const name = $('padName');
  if (pad) {
    if (!dot.classList.contains('on')) {
      dot.classList.add('on');
      name.textContent = padDisplayName(pad);
    }
  } else if (dot.classList.contains('on')) {
    dot.classList.remove('on');
    name.textContent = 'No controller';
  }
}

function pollGamepad(now) {
  const pad = pickPad();
  updatePadStatus(pad);
  if (!pad) {
    state.padPrev = null;
    updateQuitHold(now, false);
    return;
  }

  const btn = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const prev = state.padPrev && state.padPrev.index === pad.index ? state.padPrev.buttons : null;
  const pressed = (i) => btn(i) && prev !== null && !prev[i];

  // Direction from d-pad (12-15) or left stick, dominant axis only
  const ax = pad.axes[0] || 0;
  const ay = pad.axes[1] || 0;
  let dx = 0, dy = 0;
  if (btn(14)) dx = -1; else if (btn(15)) dx = 1;
  if (btn(12)) dy = -1; else if (btn(13)) dy = 1;
  if (!dx && !dy) {
    if (Math.abs(ax) > DEADZONE || Math.abs(ay) > DEADZONE) {
      if (Math.abs(ax) >= Math.abs(ay)) dx = Math.sign(ax);
      else dy = Math.sign(ay);
    }
  } else if (dx && dy) {
    dy = 0;
  }

  const key = dx || dy ? `${dx},${dy}` : null;
  if (key === null) {
    state.navKey = null;
  } else if (key !== state.navKey) {
    state.navKey = key;
    state.navNextAt = now + REPEAT_FIRST_MS;
    moveFocus(dx, dy);
    bumpIdle();
  } else if (now >= state.navNextAt) {
    state.navNextAt = now + REPEAT_MS;
    moveFocus(dx, dy);
    bumpIdle();
  }

  if (pressed(0)) { activate(); bumpIdle(); }   // A
  // B (1) reserved — no-op (spec §6)

  updateQuitHold(now, btn(9) && btn(8));        // Start + Back

  state.padPrev = { index: pad.index, buttons: pad.buttons.map((b) => b.pressed) };
}

function loop(now) {
  pollGamepad(now || performance.now());
  requestAnimationFrame(loop);
}

// --- Idle dim & cursor hiding ----------------------------------------------

function bumpIdle() {
  document.body.classList.remove('idle');
  clearTimeout(state.idleTimer);
  state.idleTimer = setTimeout(() => document.body.classList.add('idle'), 180000);
}

function bumpCursor() {
  document.documentElement.classList.remove('nocursor');
  clearTimeout(state.cursorTimer);
  state.cursorTimer = setTimeout(() => document.documentElement.classList.add('nocursor'), 3000);
}

// --- Keyboard mirror (owner/dev convenience) --------------------------------

function onKey(e) {
  const map = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  if (map[e.key]) {
    e.preventDefault();
    moveFocus(...map[e.key]);
    bumpIdle();
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    activate();
    bumpIdle();
  }
}

// --- Init -------------------------------------------------------------------

async function init() {
  for (const id of ['header', 'main', 'footer', 'ambient', 'backdrops']) {
    $(id).classList.add('dimmable');
  }

  updateClock();
  setInterval(updateClock, 5000);

  const cfg = await api.getConfig();
  state.services = cfg.services.map((s) => ({ ...s, accent: accentFor(s) }));
  state.sounds = cfg.sounds;
  state.controllerQuit = cfg.controllerQuit;
  if (state.controllerQuit) $('quitHint').classList.remove('hidden');
  if (!IN_ELECTRON) $('previewBadge').classList.remove('hidden');
  if (!IN_ELECTRON && location.protocol === 'file:' && navigator.userAgent.includes('Electron')) {
    // running in the real shell (which always loads over file://) but the
    // preload bridge is gone — never mock silently there, say so on screen
    showToast('Preload bridge missing — launches are simulated. Check main.js/preload.js wiring.', 600000);
  }

  buildGrid();

  let last = 0;
  try { last = parseInt(localStorage.getItem('lastFocus') || '0', 10) || 0; } catch {}
  focusTile(Math.min(last, Math.max(state.services.length - 1, 0)), { silent: true });

  api.onShellEvent(handleShellEvent);

  // warm the backdrop cache so the first crossfades don't pop in late
  for (const s of state.services) {
    if (s.backdropUrl) new Image().src = s.backdropUrl;
  }

  document.body.classList.add('loaded');
  // tiles animate in — settle the ambient glow onto the focused tile after
  requestAnimationFrame(() => positionAmbient());

  if (cfg.configError) showToast(cfg.configError, 8000);

  // Spec §6: some Chromium versions need a user gesture before getGamepads()
  // returns anything — a synthetic keydown arms it.
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));

  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { computeLayout(); positionAmbient(); });
  window.addEventListener('mousemove', () => { bumpCursor(); bumpIdle(); });
  window.addEventListener('gamepadconnected', (e) => {
    showToast(`${padDisplayName(e.gamepad)} connected`);
    audio.connect();
  });
  window.addEventListener('gamepaddisconnected', () => showToast('Controller disconnected'));

  bumpIdle();
  bumpCursor();
  requestAnimationFrame(loop);

  // Return-to-launcher watchdog (spec §9 fallback): while Edge runs the shell
  // is hidden — rAF pauses, but with backgroundThrottling off this interval
  // keeps polling the pad. Start+Back held ≈1.5 s kills the service.
  const RETURN_HOLD_MS = 1500;
  let hiddenHold = null;
  let hiddenFired = false;
  setInterval(() => {
    // app services (Steam Big Picture) own the controller — Start+Back is
    // theirs, so the return watchdog only runs for web services
    if (!document.hidden || state.overlay !== 'launching' || state.activeKind !== 'web') {
      hiddenHold = null;
      hiddenFired = false;
      return;
    }
    const pad = pickPad();
    if (!pad) {
      hiddenHold = null;
      return;
    }
    const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
    if (b(9) && b(8)) {
      if (hiddenHold === null) hiddenHold = performance.now();
      if (!hiddenFired && performance.now() - hiddenHold >= RETURN_HOLD_MS) {
        hiddenFired = true;
        api.closeService();
      }
    } else {
      hiddenHold = null;
      hiddenFired = false;
    }
  }, 60);
}

init();
