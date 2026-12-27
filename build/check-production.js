'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'migrations/001_core_schema.sql'))).digest('hex'),'d0e09ddb84c100c00508034745f24e4ab7eff4cc195a78e476db2404473b3e7c');
function inspect(folder){for(const item of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,item.name);if(item.isDirectory())inspect(file);else if(item.name.endsWith('.js')){const code=fs.readFileSync(file,'utf8');assert(!/require\([^)]*\btests\//.test(code),'Production imports test-only adapter');if(file.endsWith('/renderer/hub.js')||file.endsWith('\\renderer\\hub.js'))assert(!/\brequire\(|Object\.defineProperty\(exports/.test(code),'Browser renderer imports Node');}}}
inspect(path.join(root,'compiled/src'));console.log('Production import and immutable migration checks passed');
