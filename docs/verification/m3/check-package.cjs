'use strict';
// Run with Node 24 after npm run pack. Can also inspect an older local archive.
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
(async()=>{
 const {listPackage}=await import('@electron/asar');
 const archive=resolve(process.argv[2]||'dist/htpc-kiosk-launcher-linux-x64/resources/app.asar');
 const entries=listPackage(archive).map(p=>p.replaceAll('\\','/').replace(/^\/+/,''));
 for(const p of ['preload.js','renderer/index.html','compiled/src/main/catalog.js',
  'compiled/src/renderer/hub.js','migrations/001_core_schema.sql','migrations/002_observation_binding.sql']){
  assert.ok(entries.includes(p),`Missing ${p}`);
 }
 assert.deepEqual(entries.filter(p=>/^(docs|tests|profiles|extension-lab|compiled\/(tests|src\/extension))(\/|$)/.test(p)),[]);
 console.log('Verified M3 runtime, both migrations, and exclusion of docs/tests/profiles/extension lab:',archive);
})().catch(e=>{console.error(e);process.exitCode=1;});
