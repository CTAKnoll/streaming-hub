'use strict';
// Run with Electron's embedded Node, disposable database only.
const { mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');
const { openDatabase } = require('../compiled/src/infrastructure/sqlite/database');
const dir = mkdtempSync(join(tmpdir(), 'hub-electron-db-'));
try {
 const file = join(dir, 'check.sqlite');
 let db = openDatabase(file);
  assert.equal(db.pragma('user_version', { simple: true }), 2);
 db.prepare('INSERT INTO viewer(id,display_name,created_at_ms) VALUES(?,?,?)').run('fixture','Fixture',1);
 db.close();db=openDatabase(file);
 assert.equal(db.prepare('SELECT display_name FROM viewer').get().display_name,'Fixture');
  console.log(JSON.stringify({electron:process.versions.electron,node:process.versions.node,sqlite:db.prepare('SELECT sqlite_version() AS version').get().version,schema:2,reopen:'pass'}));
 db.close();
} finally {rmSync(dir,{recursive:true,force:true});}
