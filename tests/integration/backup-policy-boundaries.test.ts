import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
import {dailyBackup,restoreOffline} from '../../src/infrastructure/sqlite/data-operations';
import {openDatabase,verifySnapshot} from '../../src/infrastructure/sqlite/database';
import {ObservationPolicy} from '../../src/infrastructure/sqlite/observation-policy';
import {pointer} from '../../src/infrastructure/sqlite/pointer-writer';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp,observed,seedBinding,seedObservation,sourceId} from '../support/observation-db';
import {observation} from '../support/observation';

const day=86_400_000;
const now=observed+100_000;
const snapshots=(path:string)=>readdirSync(path).filter(name=>name.startsWith('hub-daily-')).sort();

test('WP17 OPS-01 retains seven verified daily backups and refuses to silently drop a corrupt candidate',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);
    const unrelated=join(t.directory,'other.txt');
    writeFileSync(unrelated,'leave alone');
    const files:string[]=[];
    for(let offset=0;offset<9;offset++)files.push(await dailyBackup(t.db,t.directory,now+offset*day));
    assert.deepEqual(snapshots(t.directory),files.slice(2).map(path=>basename(path)));
    for(const path of files.slice(2))verifySnapshot(path);
    const suspect=join(t.directory,'hub-daily-2000-01-01.sqlite');
    writeFileSync(suspect,'corrupt fixture');
    await assert.rejects(dailyBackup(t.db,t.directory,now+9*day));
    for(const path of files.slice(2))verifySnapshot(path);
    assert.equal(readFileSync(suspect,'utf8'),'corrupt fixture');
    assert.equal(readFileSync(unrelated,'utf8'),'leave alone');
  } finally {t.cleanup();}
});

test('WP17 OPS-01 failure and sidecars preserve live DB; restore clears cache and keeps distinct service policy',async()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);seedBinding(t.db);
    const {app,source}=fixtureObservationApp(t.db);
    const results=await app.accept(source,{recordingRevision:app.permission(source).revision,events:[1,2,3,4].map(observation)});
    assert.ok(results.every(result=>result.result==='accepted'));
    const expected=pointer(t.db,'alice-solo','series').target;
    assert.equal(expected?.positionMs,15000);
    t.db.exec(`INSERT INTO service(id,adapter_key,display_name,service_type,created_at_ms,updated_at_ms)
        VALUES ('second','fixture','Second fixture','web',1,1);
      INSERT INTO catalog_cache VALUES ('synthetic','fixture',1,2,3,'{}');`);
    const oldRevision=app.permission(source).revision;
    const snapshot=await dailyBackup(t.db,t.directory,now);
    app.policy.replace(true,{fixture:false,second:true});
    const invalid=join(t.directory,'regular-file');
    writeFileSync(invalid,'unchanged');
    await assert.rejects(dailyBackup(t.db,invalid,now));
    assert.equal(readFileSync(invalid,'utf8'),'unchanged');
    assert.deepEqual(pointer(t.db,'alice-solo','series').target,expected);
    t.db.close();
    const original=readFileSync(t.file);
    for(const suffix of ['-shm','-wal','-journal']){
      const marker=t.file+suffix;
      writeFileSync(marker,'disposable marker');
      assert.throws(()=>restoreOffline(t.file,snapshot),/Close all database owners/);
      assert.deepEqual(readFileSync(t.file),original);
      assert.equal(readFileSync(marker,'utf8'),'disposable marker');
      // This is our synthetic marker in a disposable dir, not a real sidecar.
      unlinkSync(marker);
    }
    const result=restoreOffline(t.file,snapshot);
    const restored=openDatabase(t.file),preRestore=openDatabase(result.preRestore);
    try {
      const policy=new ObservationPolicy(restored);
      assert.equal(policy.forService('fixture').enabled,false);
      assert.equal(policy.forService('second').enabled,true);
      assert.notEqual(policy.forService('fixture').revision,oldRevision);
      assert.equal(restored.prepare('SELECT count(*) FROM catalog_cache').pluck().get(),0);
      assert.equal(preRestore.prepare('SELECT count(*) FROM catalog_cache').pluck().get(),1);
      assert.equal(typeof restored.prepare('SELECT revoked_at_ms FROM observation_source WHERE id=?').pluck().get(sourceId),'number');
      assert.deepEqual(pointer(restored,'alice-solo','series').target,expected);
    } finally {restored.close();preRestore.close();}
  } finally {t.cleanup();}
});
