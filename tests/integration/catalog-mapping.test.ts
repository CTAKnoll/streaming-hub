import test from 'node:test';
import assert from 'node:assert/strict';
import {appendMappingCorrection,exactMappingCandidates,type MappingProof} from '../../src/infrastructure/sqlite/catalog-mapping';
import {resolveSource} from '../../src/infrastructure/sqlite/media-resolution';
import {temporaryDatabase} from '../support/database';
import {seedObservation,fixtureTime} from '../support/observation-db';

test('exact candidates remain bounded and ambiguous, and corrections preserve as-of facts',()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);
    t.db.exec(`INSERT INTO media_work(id,kind,title,created_at_ms,updated_at_ms) VALUES ('other','movie','Synthetic movie',1,1);
      INSERT INTO playback_timeline(id,work_id,scope_kind,runtime_ms,created_at_ms,updated_at_ms) VALUES
        ('other-line','other','compatible',1200000,1,1),('local','movie','source_local',1200000,1,1);
      INSERT INTO media_edition(id,work_id,timeline_id,label,created_at_ms) VALUES
        ('other-cut','other','other-line','cut',1);
      INSERT INTO source_media(id,source_namespace,source_scope_key,source_media_key,media_kind_hint,source_local_timeline_id,created_at_ms)
        VALUES ('unresolved','fixture','profile','unresolved-key','movie','local',1);`);
    const candidates=exactMappingCandidates(t.db,['movie','other','missing','movie']);
    assert.equal(candidates.ambiguous,true);
    assert.deepEqual(candidates.candidates.map(c=>c.id),['movie','other']);
    assert.deepEqual(candidates.unresolved,['missing']);
    assert.throws(()=>exactMappingCandidates(t.db,Array(51).fill('movie')));
    const proof:MappingProof={source:{namespace:'fixture',scope:'profile',key:'unresolved-key'},workId:'movie',
      editionId:null,timelineId:'line-movie',evidence:'verified canonical ID',alignmentEvidence:'verified identical cut and positions'};
    const clock={nowMs:()=>fixtureTime};
    const before=t.db.prepare('SELECT * FROM source_media WHERE id=?').get('unresolved');
    assert.equal(resolveSource(t.db,'unresolved',fixtureTime-1).status,'unresolved');
    appendMappingCorrection(t.db,clock,proof);
    assert.equal(resolveSource(t.db,'unresolved',fixtureTime-1).status,'unresolved');
    assert.equal(resolveSource(t.db,'unresolved',fixtureTime).target?.workId,'movie');
    appendMappingCorrection(t.db,{nowMs:()=>fixtureTime+1},{...proof,workId:'other',editionId:'other-cut',timelineId:'other-line'});
    assert.equal(resolveSource(t.db,'unresolved',fixtureTime).target?.workId,'movie');
    assert.equal(resolveSource(t.db,'unresolved',fixtureTime+1).target?.workId,'other');
    assert.deepEqual(t.db.prepare('SELECT * FROM source_media WHERE id=?').get('unresolved'),before);
    assert.equal(t.db.prepare('SELECT count(*) AS n FROM provider_media_mapping WHERE source_media_id=?').get('unresolved')?.n,2);
  } finally {t.cleanup();}
});

test('invalid IDs, hierarchy, cut, alignment and runtime never append or change facts',()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);
    t.db.exec(`INSERT INTO playback_timeline(id,work_id,scope_kind,runtime_ms,created_at_ms,updated_at_ms) VALUES
      ('different','movie','compatible',1300000,1,1),('local','movie','source_local',1200000,1,1);
      INSERT INTO media_edition(id,work_id,timeline_id,label,created_at_ms) VALUES ('cut','movie','different','extended',1);
      INSERT INTO source_media(id,source_namespace,source_scope_key,source_media_key,media_kind_hint,source_local_timeline_id,created_at_ms)
      VALUES ('new','fixture','profile','key','movie','local',1);
      INSERT INTO media_work(id,kind,title,series_work_id,created_at_ms,updated_at_ms) VALUES ('bad-episode','episode','bad','movie',1,1);`);
    const proof:MappingProof={source:{namespace:'fixture',scope:'profile',key:'key'},workId:'movie',editionId:null,
      timelineId:'line-movie',evidence:'verified ID',alignmentEvidence:'verified alignment'};
    const clock={nowMs:()=>fixtureTime};
    const facts=t.db.prepare('SELECT * FROM source_media WHERE id=?').get('new');
    const count=t.db.prepare('SELECT count(*) AS n FROM provider_media_mapping').get()?.n;
    const invalid:MappingProof[]=[
      {...proof,source:{...proof.source,scope:'wrong'}},
      {...proof,workId:'missing'}, {...proof,editionId:'missing'}, {...proof,timelineId:'missing'},
      {...proof,editionId:'cut'}, {...proof,timelineId:'different'},
      {...proof,alignmentEvidence:null},
      {...proof,workId:'e6',timelineId:'line-e6'},
    ];
    for(const p of invalid)assert.throws(()=>appendMappingCorrection(t.db,clock,p));
    assert.throws(()=>appendMappingCorrection(t.db,clock,{...proof,source:{namespace:'fixture',scope:'profile',key:'synthetic-episode-6'},workId:'bad-episode',timelineId:null,alignmentEvidence:null}));
    assert.equal(t.db.prepare('SELECT count(*) AS n FROM provider_media_mapping').get()?.n,count);
    assert.deepEqual(t.db.prepare('SELECT * FROM source_media WHERE id=?').get('new'),facts);
    assert.equal(resolveSource(t.db,'new',fixtureTime).status,'unresolved');
  } finally {t.cleanup();}
});
