'use strict';
// Runs after electron-packager: put config.json next to the packaged exe so the
// runtime (which resolves config relative to process.execPath when packaged)
// finds the same services the dev tree uses.
const fs = require('fs');
const path = require('path');

const pkg = require('../package.json');
const outDir = path.join(__dirname, '..', 'dist', `${pkg.name}-${process.platform}-${process.arch}`);
const src = path.join(__dirname, '..', 'config.json');

if (!fs.existsSync(outDir)) {
  console.error('[postpack] output dir missing:', outDir);
  process.exit(1);
}
if (fs.existsSync(src)) {
  fs.copyFileSync(src, path.join(outDir, 'config.json'));
  console.log('[postpack] config.json copied next to the exe');
}
const license = path.join(__dirname, '..', 'LICENSE');
if (fs.existsSync(license)) {
  fs.copyFileSync(license, path.join(outDir, 'LICENSE.txt'));
}
// Local tiles are copied for personal builds; CI/release builds have none —
// users generate art with --fetch-art.
const tilesDir = path.join(__dirname, '..', 'tiles');
if (fs.existsSync(tilesDir)) {
  fs.cpSync(tilesDir, path.join(outDir, 'tiles'), { recursive: true });
  console.log('[postpack] tiles/ copied next to the exe');
}
console.log('[postpack] executable:', path.join(outDir, `${pkg.name}.exe`));
