'use strict';

/* ===========================================================================
   Art generator (run via `htpc-kiosk-launcher.exe --fetch-art` or `npm run art`)

   For each configured service with a known recipe below, fetches the official
   wordmark from Wikimedia Commons (their thumbnail API rasterizes the SVGs),
   composites it over a generated brand-gradient background, and saves:
     tiles/<id>.jpg      1280x720  card art (with logo)
     tiles/bg/<id>.jpg   1920x1080 focus backdrop (logo-less)
   Nothing is bundled with the app — art is created on the user's machine at
   the user's request. Add `--force` to regenerate existing files.
   =========================================================================== */

// Recipes: Commons file, logo treatment for dark backgrounds, palette.
// treat: null | 'whitenAll' | 'whitenDark' (whitens only dark low-saturation
// pixels — keeps colored marks like YouTube's red play badge intact).
const ART = {
  netflix: {
    file: 'File:Netflix 2015 logo.svg',
    treat: null,
    base: ['#1c0508', '#070203'], glow: '#e50914', counter: '#5e0308',
    glowA: [0.55, 0.6], counterA: [0.22, 0.25],
  },
  prime: {
    file: 'File:Prime Video logo (2024).svg',
    treat: null,
    base: ['#051323', '#02070c'], glow: '#1399ff', counter: '#0a3b57',
    glowA: [0.42, 0.46], counterA: [0.25, 0.28],
  },
  youtube: {
    file: 'File:YouTube Logo 2017.svg',
    treat: 'whitenDark',
    base: ['#170a0c', '#060304'], glow: '#ff0033', counter: '#551111',
    glowA: [0.38, 0.42], counterA: [0.2, 0.22],
  },
  crunchyroll: {
    file: 'File:Crunchyroll 2024.svg',
    treat: null,
    base: ['#1f0f05', '#080302'], glow: '#f47521', counter: '#7a3a10',
    glowA: [0.5, 0.55], counterA: [0.2, 0.22],
  },
  raiplay: {
    file: 'File:RaiPlay 2023 logo.svg',
    treat: null,
    base: ['#051530', '#02060f'], glow: '#1266e3', counter: '#00c8e0',
    glowA: [0.5, 0.55], counterA: [0.14, 0.16],
  },
  nowtv: {
    file: 'File:Now logo.svg',
    treat: 'whitenAll',
    base: ['#032420', '#010907'], glow: '#00e8c6', counter: '#0a5f52',
    glowA: [0.34, 0.38], counterA: [0.22, 0.25],
  },
  plex: {
    file: 'File:Plex logo 2022 full-color-on-black.svg',
    treat: null,
    base: ['#1c1610', '#080706'], glow: '#e5a00d', counter: '#6b4a06',
    glowA: [0.42, 0.46], counterA: [0.18, 0.2],
  },
  steam: {
    file: 'File:Steam 2016 logo black.svg',
    treat: 'whitenAll',
    base: ['#0e1c2b', '#050a10'], glow: '#66c0f4', counter: '#1b4e6b',
    glowA: [0.42, 0.46], counterA: [0.24, 0.27],
  },
};

const api = window.artgen;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function recipeFor(id) {
  const key = id.toLowerCase().replace(/[^a-z]/g, '');
  for (const [k, v] of Object.entries(ART)) {
    if (key.includes(k)) return v;
  }
  return null;
}

// Wikimedia throttles aggressively — space requests and back off on 429.
async function fetchRetry(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url);
    if (res.status === 429) {
      api.log(`  rate limited, waiting ${8 * (i + 1)}s…`);
      await sleep(8000 * (i + 1));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }
  throw new Error('rate limited after retries');
}

async function loadLogo(fileTitle) {
  const apiUrl =
    'https://commons.wikimedia.org/w/api.php?action=query' +
    `&titles=${encodeURIComponent(fileTitle)}` +
    '&prop=imageinfo&iiprop=url&iiurlwidth=1200&format=json&origin=*';
  const data = await (await fetchRetry(apiUrl)).json();
  const page = Object.values(data.query.pages)[0];
  const info = page.imageinfo && page.imageinfo[0];
  if (!info || !info.thumburl) throw new Error('file not found on Commons');
  const blob = await (await fetchRetry(info.thumburl)).blob();
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((ok, no) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => no(new Error('image decode failed'));
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

function treatLogo(img, mode) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  if (mode === 'whitenAll') {
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
  } else if (mode === 'whitenDark') {
    const d = x.getImageData(0, 0, c.width, c.height);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] === 0) continue;
      const mx = Math.max(p[i], p[i + 1], p[i + 2]);
      const mn = Math.min(p[i], p[i + 1], p[i + 2]);
      if (mx < 130 && mx - mn < 45) {
        p[i] = p[i + 1] = p[i + 2] = 255;
      }
    }
    x.putImageData(d, 0, 0);
  }
  return c;
}

function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function scene(R, W, H, variant, logo) {
  const i = variant === 'tile' ? 0 : 1;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  let g = x.createLinearGradient(0, 0, W * 0.9, H);
  g.addColorStop(0, R.base[0]);
  g.addColorStop(1, R.base[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  g = x.createRadialGradient(W * 0.23, H * 1.08, H * 0.08, W * 0.23, H * 1.08, H * 1.36);
  g.addColorStop(0, alpha(R.glow, R.glowA[i]));
  g.addColorStop(1, alpha(R.glow, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  g = x.createRadialGradient(W * 0.91, -H * 0.13, H * 0.06, W * 0.91, -H * 0.13, H);
  g.addColorStop(0, alpha(R.counter, R.counterA[i]));
  g.addColorStop(1, alpha(R.counter, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,255,255,0.05)');
  g.addColorStop(0.28, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  g = x.createRadialGradient(W / 2, H * 0.46, H * 0.53, W / 2, H / 2, H * 1.36);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.42)');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  if (logo) {
    const scale = Math.min((W * 0.56) / logo.width, (H * 0.3) / logo.height);
    const lw = logo.width * scale;
    const lh = logo.height * scale;
    x.shadowColor = 'rgba(0,0,0,0.5)';
    x.shadowBlur = 34;
    x.shadowOffsetY = 12;
    x.drawImage(logo, (W - lw) / 2, (H - lh) / 2, lw, lh);
  }
  return c.toDataURL('image/jpeg', logo ? 0.92 : 0.9).split(',')[1];
}

(async () => {
  let made = 0;
  let skipped = 0;
  let failed = 0;
  try {
    const cfg = await api.getConfig();
    api.log(`[art] generating art for ${cfg.services.length} configured services...`);
    for (const svc of cfg.services) {
      const recipe = recipeFor(svc.id);
      if (!recipe) {
        api.log(`[art] ${svc.id}: no recipe — keeps its generated vector tile`);
        continue;
      }
      if (!cfg.artgenForce && svc.tileUrl && svc.backdropUrl) {
        api.log(`[art] ${svc.id}: art already present (use --force to regenerate)`);
        skipped++;
        continue;
      }
      try {
        api.log(`[art] ${svc.id}: fetching ${recipe.file}`);
        const raw = await loadLogo(recipe.file);
        const logo = recipe.treat ? treatLogo(raw, recipe.treat) : raw;
        await api.save(`tiles/${svc.id}.jpg`, scene(recipe, 1280, 720, 'tile', logo));
        await api.save(`tiles/bg/${svc.id}.jpg`, scene(recipe, 1920, 1080, 'bg', null));
        api.log(`[art] ${svc.id}: done`);
        made++;
      } catch (err) {
        api.log(`[art] ${svc.id}: FAILED — ${err.message}`);
        failed++;
      }
      await sleep(3000);
    }
    api.log(`[art] finished: ${made} generated, ${skipped} already present, ${failed} failed`);
    api.done(failed === 0);
  } catch (err) {
    api.log(`[art] fatal: ${err.message}`);
    api.done(false);
  }
})();
