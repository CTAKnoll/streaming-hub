import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDatabase} from '../support/database';
import {fixtureObservationApp, seedObservation, seedBinding, fixtureTime, launchId} from '../support/observation-db';
import {observation} from '../support/observation';
import {observedHistory,timelineSummary} from '../../src/infrastructure/sqlite/observed-history';
import {correct} from '../../src/infrastructure/sqlite/corrections';
import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {ObservedHistoryPageSchema} from '../../src/domain/catalog';
import type {HistoryScope} from '../../src/domain/catalog';

test('disk history uses ordered evidence, corrections and membership without duplicate credit', async () => {
  const t = temporaryDatabase();
  try {
    seedObservation(t.db); seedBinding(t.db);
    const {app,source} = fixtureObservationApp(t.db);
    const revision = app.permission(source).revision;
    const send = async (n:number) => (await app.accept(source,{recordingRevision:revision,events:[observation(n)]}))[0].result;
    const alice = {kind:'exact',setId:'alice-solo'} as HistoryScope;
    const bob = {kind:'viewer',setId:'bob-solo',viewerId:'bob'} as HistoryScope;
    assert.equal(await send(1),'accepted');
    assert.equal(await send(3),'accepted');
    assert.deepEqual(observedHistory(t.db,alice,null,fixtureTime).items,[]);
    assert.equal(await send(2),'accepted');
    assert.equal(await send(2),'duplicate-identical');
    const page = observedHistory(t.db,alice,null,fixtureTime);
    ObservedHistoryPageSchema.parse(page);
    assert.deepEqual(page.items,[{title:'Episode 6',activeMs:10000,contentMs:10000,uniqueMs:10000,measuredCount:0}]);
    assert.deepEqual(observedHistory(t.db,bob,null,fixtureTime).items,[]);
    const correction = correct(t.db,{operation:'assign_attribution',target:{kind:'launch',id:launchId},viewerSetId:'pair'},fixtureTime);
    assert.deepEqual(observedHistory(t.db,alice,null,fixtureTime).items,[]);
    assert.equal(observedHistory(t.db,bob,null,fixtureTime).items[0].uniqueMs,10000);
    const exclusion = correct(t.db,{operation:'exclude',target:{kind:'launch',id:launchId}},fixtureTime);
    assert.deepEqual(observedHistory(t.db,bob,null,fixtureTime).items,[]);
    correct(t.db,{operation:'revoke',correctionId:exclusion},fixtureTime);
    correct(t.db,{operation:'revoke',correctionId:correction},fixtureTime);
    app.policy.replace(false,{fixture:true});
    assert.equal(await send(2),'duplicate-identical');
    t.db.close();
    const reopened = openDatabase(t.file);
    try { assert.deepEqual(observedHistory(reopened,alice,null,fixtureTime),page); }
    finally { reopened.close(); }
  } finally {t.cleanup();}
});

test('a bounded suffix never reports a guessed completion', async () => {
  const t = temporaryDatabase();
  try {
    seedObservation(t.db); seedBinding(t.db);
    const {app,source} = fixtureObservationApp(t.db);
    const revision = app.permission(source).revision;
    for (let n=1;n<=121;n++) {
      assert.equal((await app.accept(source,{recordingRevision:revision,events:[observation(n)]}))[0].result,'accepted');
    }
    const page = observedHistory(t.db,{kind:'exact',setId:'alice-solo'} as HistoryScope,null,fixtureTime);
    assert.equal(page.truncated,true);
    assert.equal(page.items[0].uniqueMs,595000);
    assert.equal(page.items[0].measuredCount,null);
    // Preserve page access but decline a whole-ledger rollup once its scan bound is exceeded.
    t.db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<24)
      INSERT INTO source_stream SELECT 'extra-'||i,(SELECT source_id FROM source_stream LIMIT 1),'empty-'||i,1 FROM n`);
    assert.deepEqual(timelineSummary(t.db,{kind:'exact',setId:'alice-solo'} as HistoryScope,fixtureTime),
      {limited:true,items:[]});
  } finally {t.cleanup();}
});

test('stream pagination does not attribute an unrelated player or bridge a media change', async () => {
  const t = temporaryDatabase();
  try {
    seedObservation(t.db); seedBinding(t.db);
    const {app,source} = fixtureObservationApp(t.db);
    const revision = app.permission(source).revision;
    const first = observation(1), second = observation(2);
    const other = [first,second].map((event,n) => ({...event,
      eventId:`00000000-0000-4000-8000-0000000002${n}0`,streamKey:'unrelated'}));
    const change = {...observation(3),type:'MEDIA_CHANGED' as const,
      sourceMedia:{key:'synthetic-episode-7',kind:'episode' as const},
      segmentKey:'fixture-e7',payload:{...observation(3).payload,positionMs:0,previousMedia:first.sourceMedia}};
    const ack = await app.accept(source,{recordingRevision:revision,events:[first,second,change,...other]});
    assert.ok(ack.every(x => x.result === 'accepted'));
    const scope = {kind:'exact',setId:'alice-solo'} as HistoryScope;
    let next:string|null = null;
    const items = [];
    let pages = 0;
    do {
      const page = observedHistory(t.db,scope,next,fixtureTime);
      items.push(...page.items);
      next = page.next;
      pages++;
      assert.ok(pages <= 2);
    } while (next);
    assert.equal(pages,2);
    assert.deepEqual(items,[{title:'Episode 6',activeMs:5000,contentMs:5000,uniqueMs:5000,measuredCount:0}]);
    // A second player's matching title alone did not earn credit. Explicitly assigning
    // its intervals now counts a replay without doubling unique content.
    const adjustment=correct(t.db,{operation:'assign_attribution',target:{kind:'event',id:other[0].eventId},viewerSetId:'alice-solo'},fixtureTime);
    correct(t.db,{operation:'assign_attribution',target:{kind:'event',id:other[1].eventId},viewerSetId:'alice-solo'},fixtureTime);
    assert.deepEqual(timelineSummary(t.db,scope,fixtureTime),{limited:false,items:[
     {title:'Episode 6',activeMs:10000,contentMs:10000,uniqueMs:5000,measuredCount:0,started:false}
    ]});
    correct(t.db,{operation:'revoke',correctionId:adjustment},fixtureTime);
    assert.equal(timelineSummary(t.db,scope,fixtureTime).items[0].contentMs,5000);
  } finally {t.cleanup();}
});
