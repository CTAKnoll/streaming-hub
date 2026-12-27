import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp,seedObservation,seedBinding,observed,launchId} from '../support/observation-db';
import {observation} from '../support/observation';
import {assignment,correct,eventContext} from '../../src/infrastructure/sqlite/corrections';
import {pointer,writePointer} from '../../src/infrastructure/sqlite/pointer-writer';
import {immediateTransaction} from '../../src/infrastructure/sqlite/database';
import {assertProgress} from '../../src/infrastructure/sqlite/manual-assertions';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';

const now = observed + 100_000;
const target = {kind:'launch',id:launchId} as const;
async function seed(db:SqliteDatabase) {
  seedObservation(db); seedBinding(db);
  const {app,source} = fixtureObservationApp(db);
  const result = await app.accept(source,{recordingRevision:app.permission(source).revision,events:[1,2,3,4].map(observation)});
  assert.ok(result.every(r => r.result === 'accepted'));
}

for (const order of ['assign-first','exclude-first'] as const) {
  test(`FIX-01 ${order}: repeated assignment and inclusion reversal restores causal pointers`,async()=>{
    const t=temporaryDatabase();
    try {
      await seed(t.db);
      const raw=t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all();
      for (let i=0;i<3;i++) {
        let a:string, x:string;
        if (order === 'assign-first') {
          a=correct(t.db,{operation:'assign_attribution',target,viewerSetId:'bob-solo'},now+i*10);
          x=correct(t.db,{operation:'exclude',target},now+i*10+1);
        } else {
          x=correct(t.db,{operation:'exclude',target},now+i*10);
          a=correct(t.db,{operation:'assign_attribution',target,viewerSetId:'bob-solo'},now+i*10+1);
        }
        assert.equal(pointer(t.db,'bob-solo','series').target,null);
        correct(t.db,{operation:'revoke',correctionId:x},now+i*10+2);
        assert.equal(pointer(t.db,'bob-solo','series').target?.positionMs,15000);
        correct(t.db,{operation:'revoke',correctionId:a},now+i*10+3);
        assert.equal(pointer(t.db,'bob-solo','series').target,null);
        assert.equal(pointer(t.db,'alice-solo','series').target?.positionMs,15000);
      }
      assert.deepEqual(t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all(),raw);
    } finally {t.cleanup();}
  });
}

test('FIX-01 later manual progress and independent reset survive correction reversals',async()=>{
  const t=temporaryDatabase();
  try {
    await seed(t.db);
    const a=correct(t.db,{operation:'assign_attribution',target,viewerSetId:'bob-solo'},now);
    const x=correct(t.db,{operation:'exclude',target},now+1);
    const prior=pointer(t.db,'bob-solo','series');
    immediateTransaction(t.db,()=>writePointer(t.db,'bob-solo','series',prior.id,null,{reason:'manual',atMs:now+2}));
    correct(t.db,{operation:'revoke',correctionId:x},now+3);
    assert.equal(pointer(t.db,'bob-solo','series').target,null);
    assert.equal(pointer(t.db,'bob-solo','series').reason,'manual');
    assertProgress(t.db,{setId:'bob-solo',scopeWorkId:'series',kind:'progress',workId:'e7',timelineId:'line-e7',positionMs:46000},now+4);
    correct(t.db,{operation:'revoke',correctionId:a},now+5);
    assert.equal(pointer(t.db,'bob-solo','series').target?.workId,'e7');
  } finally {t.cleanup();}
});

test('FIX-01 repeated explicit inclusion and undo; failed apply and revoke roll back pointers',async()=>{
  const t=temporaryDatabase();
  try {
    await seed(t.db);
    correct(t.db,{operation:'assign_attribution',target,viewerSetId:'bob-solo'},now);
    correct(t.db,{operation:'exclude',target},now+1);
    const count=()=>Number(t.db.prepare('SELECT count(*) FROM resume_pointer_transition').pluck().get());
    const before=count();
    assert.throws(()=>correct(t.db,{operation:'include',target},now+2,()=>{throw Error('apply fault');}));
    assert.equal(count(),before);
    assert.equal(pointer(t.db,'bob-solo','series').target,null);
    for (let i=0;i<3;i++) {
      const include=correct(t.db,{operation:'include',target},now+3+i*3);
      assert.equal(pointer(t.db,'bob-solo','series').target?.positionMs,15000);
      const n=count();
      assert.throws(()=>correct(t.db,{operation:'revoke',correctionId:include},now+4+i*3,()=>{throw Error('undo fault');}));
      assert.equal(count(),n);
      assert.equal(pointer(t.db,'bob-solo','series').target?.positionMs,15000);
      correct(t.db,{operation:'revoke',correctionId:include},now+5+i*3);
      assert.equal(pointer(t.db,'bob-solo','series').target,null);
    }
  } finally {t.cleanup();}
});

test('FIX-01 precedence, half-open ranges, unknown and atomic undo',async()=>{
  const t=temporaryDatabase();
  try {
    await seed(t.db);
    const events=t.db.prepare('SELECT event_id FROM playback_event ORDER BY source_sequence').all();
    const contexts=events.map(e=>eventContext(t.db,String(e.event_id))!);
    const broad=correct(t.db,{operation:'assign_attribution',target,viewerSetId:'bob-solo'},now);
    const range=correct(t.db,{operation:'assign_attribution',target:{kind:'stream',id:contexts[0].streamId,start:contexts[1].sequence,end:contexts[3].sequence},viewerSetId:null},now+1);
    assert.deepEqual(contexts.map(c=>assignment(t.db,c).viewerSetId),['bob-solo',null,null,'bob-solo']);
    const exclude=correct(t.db,{operation:'exclude',target},now+2);
    const include=correct(t.db,{operation:'include',target:{kind:'event',id:contexts[1].eventId}},now+3);
    assert.deepEqual(contexts.map(c=>assignment(t.db,c).included),[false,true,false,false]);
    assert.throws(()=>correct(t.db,{operation:'revoke',correctionId:include},now+4,()=>{throw Error('fault');}));
    assert.equal(assignment(t.db,contexts[1]).included,true);
    correct(t.db,{operation:'revoke',correctionId:include},now+5);
    assert.equal(assignment(t.db,contexts[1]).included,false);
    correct(t.db,{operation:'revoke',correctionId:exclude},now+6);
    correct(t.db,{operation:'revoke',correctionId:range},now+7);
    assert.ok(contexts.every(c=>assignment(t.db,c).viewerSetId==='bob-solo'));
    correct(t.db,{operation:'revoke',correctionId:broad},now+8);
    assert.ok(contexts.every(c=>assignment(t.db,c).viewerSetId==='alice-solo'));
    assert.throws(()=>correct(t.db,{operation:'include',target:{kind:'stream',id:contexts[0].streamId,start:3,end:3}},now+9));
  } finally {t.cleanup();}
});
