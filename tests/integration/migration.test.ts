import { test } from 'node:test';
import assert from 'node:assert/strict';
import {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase, backupBeforeMigration } from '../../src/infrastructure/sqlite/database';
import { temporaryDatabase } from '../support/database';

test('fresh database, reopen, integrity and verified backup preserve data', async () => {
  const t = temporaryDatabase();
  try {
    assert.equal(t.db.pragma('user_version', { simple: true }), 2);
    assert.equal(t.db.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(t.db.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(t.db.pragma('foreign_key_check'), []);
    assert.deepEqual(t.db.prepare('SELECT version,name FROM schema_migration ORDER BY version').all(),
      [{version: 1, name: '001_core_schema'}, {version: 2, name: '002_observation_binding'}]);
    t.db.prepare("INSERT INTO viewer VALUES ('v','Viewer',1,NULL)").run();
    await backupBeforeMigration(t.db, t.file + '.backup');
    t.db.close();
    const reopened = openDatabase(t.file);
    assert.equal((reopened.prepare('SELECT count(*) AS n FROM viewer').get() as {n:number}).n, 1);
    reopened.close();
  } finally { t.cleanup(); }
});

test('upgrade a version 1 file once and preserve a verified pre-upgrade database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-upgrade-'));
  const file = join(dir,'hub.sqlite');
  try {
    const v1 = new SqliteDatabase(file);
    v1.exec(readFileSync(join(__dirname,'../../../migrations/001_core_schema.sql'),'utf8'));
    v1.prepare("INSERT INTO viewer VALUES ('v','Viewer',1,NULL)").run();
    v1.close();
    openDatabase(file).close();
    openDatabase(file).close();
    const backups = readdirSync(dir).filter(name => name.includes('.pre-002-'));
    assert.equal(backups.length,1);
    const backup = new SqliteDatabase(join(dir,backups[0]),{readonly:true});
    try {
      assert.equal(backup.pragma('user_version',{simple:true}),1);
      assert.equal(backup.prepare('SELECT display_name FROM viewer').pluck().get(),'Viewer');
    } finally { backup.close(); }
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('failed migration rolls back and incompatible versions are rejected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-failure-')); const file = join(dir, 'db');
  try {
    assert.throws(() => openDatabase(file, 'BEGIN IMMEDIATE; CREATE TABLE partial (id INTEGER); INVALID SQL;'));
    const raw = new SqliteDatabase(file);
    assert.equal(raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='partial'").pluck().get(), 0);
    raw.pragma('user_version = 99'); raw.close();
    assert.throws(() => openDatabase(file), /Incompatible database schema version/);
    const again = new SqliteDatabase(file); assert.equal(again.pragma('user_version', {simple:true}), 99); again.close();
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('foreign keys and correction target constraints are enforced', () => {
  const t = temporaryDatabase();
  try {
    assert.throws(() => t.db.prepare("INSERT INTO viewer_set_member VALUES ('missing','missing')").run());
    assert.throws(() => t.db.prepare("INSERT INTO correction(id,operation,target_kind,reason_code,recorded_at_ms) VALUES ('c','exclude','event','test',1)").run());
  } finally { t.cleanup(); }
});

test('event identity, sequence and ledger immutability', () => {
  const t = temporaryDatabase();
  try {
    t.db.exec(`INSERT INTO service(id,adapter_key,display_name,service_type,created_at_ms,updated_at_ms) VALUES ('s','a','S','web',1,1);
      INSERT INTO observation_source(id,service_id,source_kind,created_at_ms) VALUES ('o','s','extension',1);
      INSERT INTO source_stream VALUES ('st','o','key',1);
      INSERT INTO viewing_session(id,source_stream_id,segment_number,start_sequence,started_at_ms,lifecycle_status) VALUES ('vs','st',0,0,1,'observing');`);
    const insert = t.db.prepare("INSERT INTO playback_event(event_id,protocol_version,source_stream_id,source_sequence,viewing_session_id,occurred_at_ms,received_at_ms,event_type,payload_json,accepted_payload_digest) VALUES (?,1,'st',?,'vs',1,1,'PLAY','{}','digest')");
    insert.run('e', 1);
    assert.throws(() => insert.run('e', 2));
    assert.throws(() => insert.run('e2', 1));
    assert.throws(() => t.db.prepare("UPDATE playback_event SET accepted_payload_digest='changed' WHERE event_id='e'").run());
    assert.throws(() => t.db.prepare("DELETE FROM playback_event WHERE event_id='e'").run());
    t.db.prepare("INSERT INTO correction(id,operation,target_kind,event_id,reason_code,recorded_at_ms) VALUES ('c','exclude','event','e','test',1)").run();
    assert.throws(() => t.db.prepare("UPDATE correction SET reason_code='changed' WHERE id='c'").run());
    assert.throws(() => t.db.prepare("DELETE FROM correction WHERE id='c'").run());
  } finally { t.cleanup(); }
});
