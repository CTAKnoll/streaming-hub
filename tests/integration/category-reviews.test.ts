import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {CategoryReviews} from '../../src/infrastructure/sqlite/category-reviews';
import {temporaryDatabase} from '../support/database';
import {seedObservation, launchId, observed} from '../support/observation-db';

test('REV-01: optional offers and independent explicit category evidence', () => {
  const {db, cleanup} = temporaryDatabase();
  try {
    seedObservation(db);
    const reviews = new CategoryReviews(db, () => observed + 5000);
    const offer = {launchId, workId:'movie', viewerIds:['alice','bob'], eligible:true};
    const target = {viewerId:'alice',workId:'movie',editionId:null,launchId};
    assert.equal(reviews.offer(offer), null); // not returned
    db.prepare("UPDATE launch_session SET state='completed',ended_at_ms=? WHERE id=?").run(observed,launchId);
    assert.equal(reviews.offer({...offer,eligible:false}), null);
    assert.equal(reviews.offer({...offer,viewerIds:['unknown']}), null);
    const id = reviews.offer(offer)!;
    assert.ok(id);
    assert.equal(reviews.offer(offer), null);
    assert.throws(() => reviews.rate({...target,viewerId:'unknown'},'liked',id));
    assert.throws(() => reviews.rate({...target,workId:'series'},'liked',id));
    const first = reviews.rate(target,'liked',id);
    assert.throws(() => reviews.rate(target,'neutral',id));
    const second = reviews.rate({...target,viewerId:'bob'},'disliked',id);
    assert.notEqual(first,second);
    assert.equal(reviews.dismiss(id),true);
    assert.equal(reviews.dismiss(id),false);
    assert.equal(db.prepare('SELECT count(*) AS n FROM rating_event').get()?.n,2);
    reviews.rate(target,'neutral');
    assert.deepEqual(db.prepare('SELECT viewer_id,category FROM rating_event ORDER BY ledger_seq').all().map(r => [r.viewer_id,r.category]), [['alice','liked'],['bob','disliked'],['alice','neutral']]);
    assert.throws(() => reviews.rate(target,'invalid' as never));
    assert.throws(() => reviews.rate({...target,editionId:'missing'},'liked'));
    assert.equal(db.prepare('SELECT count(*) AS n FROM review_session').get()?.n,3);
    db.exec("CREATE TRIGGER fail_rating BEFORE INSERT ON rating_event BEGIN SELECT RAISE(ABORT,'injected failure'); END");
    assert.throws(() => reviews.rate(target,'liked'), /injected failure/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM review_session').get()?.n,3);
  } finally { cleanup(); }
});

test('REV-01: dismissal creates no rating and rejects subsequent automatic review', () => {
  const {db,cleanup} = temporaryDatabase();
  try {
    seedObservation(db);
    db.prepare("UPDATE launch_session SET state='completed',ended_at_ms=? WHERE id=?").run(observed,launchId);
    const reviews = new CategoryReviews(db);
    const id = reviews.offer({launchId,workId:'movie',viewerIds:['alice'],eligible:true})!;
    assert.throws(() => reviews.rate({viewerId:'bob',workId:'movie',editionId:null,launchId},'liked',id));
    db.exec("CREATE TRIGGER fail_rating BEFORE INSERT ON rating_event BEGIN SELECT RAISE(ABORT,'injected failure'); END");
    assert.throws(() => reviews.rate({viewerId:'alice',workId:'movie',editionId:null,launchId},'liked',id), /injected failure/);
    assert.equal(db.prepare('SELECT status FROM review_milestone WHERE offer_id=?').get(id)?.status,'offered');
    assert.equal(db.prepare('SELECT count(*) AS n FROM review_session').get()?.n,0);
    assert.equal(reviews.dismiss(id),true);
    assert.throws(() => reviews.rate({viewerId:'alice',workId:'movie',editionId:null,launchId},'liked',id));
    assert.equal(db.prepare('SELECT count(*) AS n FROM rating_event').get()?.n,0);
  } finally {cleanup();}
});
