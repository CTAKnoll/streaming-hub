import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp,seedObservation,seedBinding,observed,launchId,sourceId} from '../support/observation-db';
import {observation} from '../support/observation';
import {correct} from '../../src/infrastructure/sqlite/corrections';
import {parseHistory} from '../../src/domain/history-parser';
import {commitHistory,effectiveImport} from '../../src/infrastructure/sqlite/history-import';
import {backupBeforeMigration,openDatabase} from '../../src/infrastructure/sqlite/database';
import {dailyBackup,exportHistory,restoreOffline} from '../../src/infrastructure/sqlite/data-operations';
import {ObservationPolicy} from '../../src/infrastructure/sqlite/observation-policy';
import {assertProgress} from '../../src/infrastructure/sqlite/manual-assertions';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';
import type {WireEvent} from '../../src/domain/observation';
import {pointer} from '../../src/infrastructure/sqlite/pointer-writer';

const tally=(db:SqliteDatabase, table:string)=>db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
const now=observed+100_000;
async function seedPlayback(db:SqliteDatabase){
  seedObservation(db);seedBinding(db);
  const {app,source}=fixtureObservationApp(db);
  const results=await app.accept(source,{recordingRevision:app.permission(source).revision,events:[1,2,3,4].map(observation)});
  assert.ok(results.every(a=>a.result==='accepted'));
  return {app,source};
}

test('FIX-01 correction rolls back, exclusion is independent of attribution, undo preserves raw and manual intent',async()=>{
  const t=temporaryDatabase();
  try {
    await seedPlayback(t.db);
    const target={kind:'launch',id:launchId} as const;
    const events=t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all();
    assert.throws(()=>correct(t.db,{operation:'exclude',target},now,()=>{throw Error('fixture fault');}));
    assert.equal(tally(t.db,'correction'),0);
    assert.equal(pointer(t.db,'alice-solo','series').target?.positionMs,15000);
    const exclude=correct(t.db,{operation:'exclude',target},now);
    assert.equal(pointer(t.db,'alice-solo','series').target,null);
    const reassign=correct(t.db,{operation:'assign_attribution',target,viewerSetId:'bob-solo'},now+1);
    assert.equal(pointer(t.db,'bob-solo','series').target,null);
    correct(t.db,{operation:'revoke',correctionId:exclude},now+2);
    assert.equal(pointer(t.db,'bob-solo','series').target?.positionMs,15000);
    assertProgress(t.db,{setId:'bob-solo',scopeWorkId:'series',kind:'progress',workId:'e7',timelineId:'line-e7',positionMs:46000},now+3);
    correct(t.db,{operation:'revoke',correctionId:reassign},now+4);
    assert.equal(pointer(t.db,'alice-solo','series').target?.positionMs,15000);
    assert.equal(pointer(t.db,'bob-solo','series').target?.workId,'e7');
    assert.deepEqual(t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all(),events);
  } finally {t.cleanup();}
});

test('IMP-01 import identities, revisions, ambiguity and excluded exact match; explicit assertions do not create playback',async()=>{
  const t=temporaryDatabase();
  try {
    const {app,source}=await seedPlayback(t.db);
    const end={...observation(5),type:'ENDED',payload:{...observation(5).payload,state:'ended'}} as WireEvent;
    assert.equal((await app.accept(source,{recordingRevision:app.permission(source).revision,events:[end]}))[0].result,'accepted');
    correct(t.db,{operation:'exclude',target:{kind:'launch',id:launchId}},now);
    const submit=(records:unknown[],explicit=false,boom=false)=>{
      const preview=parseHistory(JSON.stringify({version:1,records}),'json');assert.ok(preview.ok);
      return commitHistory(t.db,{serviceId:'fixture',providerProfileId:null,verifiedMediaScope:'profile',
        viewerSetId:explicit?'bob-solo':undefined},preview,now+10,boom?()=>{throw Error('test');}:undefined);
    };
    const row={recordKey:'matched',mediaKey:'synthetic-episode-6',kind:'episode',
      viewedAtMs:end.occurredAtMs,completed:true,positionMs:null,runtimeMs:1200000};
    const distinct={...row,recordKey:'distinct',mediaKey:'synthetic-movie',kind:'movie',completed:null,positionMs:37000};
    assert.throws(()=>submit([distinct],true,true));
    assert.equal(tally(t.db,'import_run'),0);
    assert.equal(submit([row,{...row,recordKey:'ambiguous',viewedAtMs:row.viewedAtMs+1}],false).matched,1);
    assert.deepEqual(effectiveImport(t.db,String(t.db.prepare("SELECT id FROM import_record WHERE identity_key='matched'").pluck().get())),
      {status:'matched',included:false,viewerSetId:'alice-solo',completionAssertion:false});
    assert.equal(submit([row]).unchanged,1);
    assert.equal(submit([distinct],true).seeded,1);
    assert.equal(submit([{...distinct,positionMs:61000}],true).seeded,0);
    assert.equal(pointer(t.db,'bob-solo','movie').target?.positionMs,37000);
    assert.equal(tally(t.db,'import_record'),3);
    assert.equal(tally(t.db,'import_record_revision'),4);
    assert.equal(effectiveImport(t.db,String(t.db.prepare("SELECT id FROM import_record WHERE identity_key='ambiguous'").pluck().get()))?.included,false);
    assertProgress(t.db,{setId:'bob-solo',scopeWorkId:'series',kind:'completed',knownReleasedWorkIds:['e6','e7']},now+100);
    assertProgress(t.db,{setId:'bob-solo',scopeWorkId:'series',kind:'last_episode',workId:'e6'},now+100);
    assert.equal(tally(t.db,'manual_assertion'),2);
    assert.equal(tally(t.db,'playback_event'),5);
  } finally {t.cleanup();}
});

test('OPS-01 disk backup and corrupt restore safety; restore policy and source revoked; export excludes secrets',async()=>{
  const t=temporaryDatabase();
  try{
    const {app,source}=await seedPlayback(t.db);
    t.db.prepare('UPDATE observation_source SET credential_reference=? WHERE id=?').run('credential-secret-sentinel',sourceId);
    t.db.prepare('UPDATE service_profile_reference SET profile_directory_ref=?').run('private-profile-location-sentinel');
    const file=join(t.directory,'export.json');
    exportHistory(t.db,file,now);
    const raw=readFileSync(file,'utf8');
    assert.doesNotMatch(raw,/credential-secret-sentinel|private-profile-location-sentinel|launchBindingId/);
    const decoded=JSON.parse(raw);
    assert.equal(decoded.data.playback_event.length,4);
    assert.equal(decoded.data.resume_pointer[0].position_ms,15000);
    assert.throws(()=>exportHistory(t.db,file,now));
    assert.equal(await dailyBackup(t.db,t.directory,now),await dailyBackup(t.db,t.directory,now));
    const backup=join(t.directory,'older.sqlite');
    await backupBeforeMigration(t.db,backup);
    const priorRevision=app.permission(source).revision;
    app.policy.replace(false,{fixture:true});
    t.db.close();
    const corrupt=join(t.directory,'corrupt.sqlite');writeFileSync(corrupt,'not SQLite');
    assert.throws(()=>restoreOffline(t.file,corrupt));
    const original=openDatabase(t.file);
    try{assert.equal(tally(original,'playback_event'),4);assert.equal(new ObservationPolicy(original).forService('fixture').enabled,false);}
    finally{original.close();}
    const {preRestore}=restoreOffline(t.file,backup);
    const db=openDatabase(t.file), before=openDatabase(preRestore);
    try{
      assert.equal(tally(db,'playback_event'),4);
      assert.equal(tally(db,'resume_pointer_transition'),1);
      assert.equal(tally(db,'observation_binding'),0);
      assert.equal(db.prepare('SELECT credential_reference FROM observation_source').pluck().get(),null);
      assert.equal(new ObservationPolicy(db).forService('fixture').enabled,false);
      assert.notEqual(new ObservationPolicy(db).forService('fixture').revision,priorRevision);
      assert.equal(tally(before,'observation_binding'),1);
      assert.deepEqual(db.pragma('foreign_key_check'),[]);
    }finally{db.close();before.close();}
  }finally{t.cleanup();}
});
