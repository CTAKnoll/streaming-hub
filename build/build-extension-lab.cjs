'use strict';
const {buildSync}=require('esbuild');
const {cpSync}=require('node:fs');
const {join,resolve}=require('node:path');
const root=resolve(__dirname,'..');
const out=join(root,'dist','extension-lab');
cpSync(join(root,'extension-lab'),out,{recursive:true});
buildSync({entryPoints:[join(root,'src','extension','lab-worker.ts')],outfile:join(out,'lab-worker.js'),
  platform:'browser',format:'iife',bundle:true,target:'chrome120',legalComments:'eof'});
console.log('Built disposable MV3 extension lab in dist/extension-lab');
