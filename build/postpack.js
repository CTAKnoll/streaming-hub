'use strict';
// Copy upstream license notice without packaging local machine state.
const fs = require('fs');
const path = require('path');

const pkg = require('../package.json');
const outDir = path.join(__dirname, '..', 'dist', `${pkg.name}-${process.platform}-${process.arch}`);
if (!fs.existsSync(outDir)) {
  console.error('[postpack] output dir missing:', outDir);
  process.exit(1);
}
// Do not copy local configuration, profiles or private generated art to a distribution.
const license = path.join(__dirname, '..', 'LICENSE');
if (fs.existsSync(license)) {
  fs.copyFileSync(license, path.join(outDir, 'LICENSE.txt'));
}
console.log('[postpack] executable:', path.join(outDir, pkg.name + (process.platform==='win32'?'.exe':'')));
