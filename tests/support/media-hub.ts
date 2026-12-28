import assert from 'node:assert/strict';
import {Services} from '../../src/infrastructure/sqlite/services';
import {Viewers} from '../../src/infrastructure/sqlite/viewers';
import {assertProgress} from '../../src/infrastructure/sqlite/manual-assertions';
import {fixtureObservationApp,launchId,seedBinding,seedObservation,fixtureTime,observed} from './observation-db';
import {observation} from './observation';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';

export async function seedMediaHub(db:SqliteDatabase, now=fixtureTime+1000) {
 seedObservation(db);
 // M2's shorthand viewers are not valid at the desktop boundary. Replace only
 // the fixture's unused sets after reassigning the not-yet-bound launch.
 const viewers=new Viewers(db,()=>now), services=new Services(db,()=>now);
 const a=viewers.create('Alex'),b=viewers.create('Blair');assert.ok(a.ok&&b.ok);
 const [solo,other,pair]=await Promise.all([viewers.resolve([a.value.id]),viewers.resolve([b.value.id]),viewers.resolve([b.value.id,a.value.id])]);
 assert.ok(solo.ok&&other.ok&&pair.ok);
 db.prepare('UPDATE launch_session SET initial_viewer_set_id=? WHERE id=?').run(pair.value.id,launchId);
 db.exec("DELETE FROM viewer_set_member WHERE viewer_id IN ('alice','bob'); DELETE FROM viewer_set WHERE id IN ('alice-solo','bob-solo','pair'); DELETE FROM viewer WHERE id IN ('alice','bob');");
 seedBinding(db);
 const {source,app}=fixtureObservationApp(db);
 assert.ok((await app.accept(source,{recordingRevision:app.permission(source).revision,events:[1,2,3,4].map(observation)})).every(a=>a.result==='accepted'));
 db.prepare("UPDATE launch_session SET state='completed',ended_at_ms=? WHERE id=?").run(observed+16_000,launchId);
 app.policy.replace(false,{});
 db.exec(`INSERT INTO media_work(id,kind,title,first_release_date,created_at_ms,updated_at_ms) VALUES
  ('cat','movie','Matinee Rentals','2025-01-01',1,1),
  ('metadata-only','movie','Matinee Metadata Only',NULL,1,1),
  ('%literal','movie','A % sign',NULL,1,1);
  INSERT INTO media_edition(id,work_id,label,created_at_ms) VALUES ('cut-cat','cat','Theatrical',1);`);
 const offer=db.prepare(`INSERT INTO offer_observation(id,source_name,source_offer_key,service_id,work_id,edition_id,
  region,offer_type,availability_evidence,tier_requirement,price_minor_units,currency,direct_url,
  observed_at_ms,received_at_ms,provenance_json) VALUES (?,'test-only',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
 offer.run('rent','rental','prime','cat','cut-cat','US','rent','positive',null,399,'USD','file:///not-allowed',now-100,now-90,'{}');
 offer.run('subscription','sub','prime','cat',null,'US','subscription','positive',null,null,null,null,now-100,now-90,'{}');
 offer.run('show','show','netflix','series',null,'US','subscription','positive',null,null,null,null,now-100,now-90,'{}');
 offer.run('literal','literal','hulu','%literal',null,'US','free','positive',null,null,null,null,now-100,now-90,'{}');
 assertProgress(db,{setId:solo.value.id,scopeWorkId:'movie',workId:'movie',
  timelineId:'line-movie',kind:'progress',positionMs:25000},now);
 return {viewers,services,solo:solo.value,other:other.value,pair:pair.value,alex:a.value.id,blair:b.value.id};
}
