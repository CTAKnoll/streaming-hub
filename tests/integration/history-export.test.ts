import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {temporaryDatabase} from '../support/database';
import {seedObservation} from '../support/observation-db';
import {parseHistory} from '../../src/domain/history-parser';
import {commitHistory} from '../../src/infrastructure/sqlite/history-import';
import {exportHistory} from '../../src/infrastructure/sqlite/data-operations';

test('portable export preserves validated manual identities per revision without exposing payloads',()=>{
  const t=temporaryDatabase();
  try {
    seedObservation(t.db);
    const base={recordKey:'record-one',mediaKey:'synthetic-episode-6',kind:'episode',
      viewedAtMs:123456,completed:false,positionMs:100,runtimeMs:1200000};
    const submit=(row:unknown,scope?:string)=>{
      const preview=parseHistory(JSON.stringify({version:1,records:[row]}),'json');
      assert.ok(preview.ok);
      return commitHistory(t.db,{serviceId:'fixture',providerProfileId:null,verifiedMediaScope:scope},preview,200000);
    };
    const first=submit(base);
    assert.equal(submit(base).unchanged,1);
    submit({...base,mediaKey:'unmapped-title',positionMs:200});
    submit({...base,recordKey:'mapped-record'},'profile');
    const record=String(t.db.prepare("SELECT id FROM import_record WHERE identity_key='record-one'").pluck().get());
    t.db.prepare(`INSERT INTO import_run(id,service_id,importer_version,started_at_ms,status)
      VALUES ('unknown-run','fixture','future-v99',1,'completed')`).run();
    const insert=t.db.prepare(`INSERT INTO import_record_revision
      (id,import_record_id,import_run_id,reported_status,source_payload_json,payload_digest,received_at_ms)
      VALUES (?,?,?,'unknown',?,?,1)`);
    insert.run('invalid',record,first.runId,JSON.stringify({...base,credential:'secret-sentinel'}),'invalid-digest');
    insert.run('wrong-shape',record,first.runId,JSON.stringify({recordKey:'path-sentinel',mediaKey:'x',kind:'movie'}),'shape-digest');
    insert.run('unknown',record,'unknown-run',JSON.stringify({...base,mediaKey:'unknown-sentinel'}),'unknown-digest');
    const file=join(t.directory,'history.json');
    exportHistory(t.db,file,999);
    const raw=readFileSync(file,'utf8');
    assert.doesNotMatch(raw,/secret-sentinel|path-sentinel|unknown-sentinel|source_payload_json|fixture-only/);
    const out=JSON.parse(raw);
    assert.equal(out.version,1);
    assert.equal(out.timeUnit,'ms');
    assert.equal(out.exportedAtMs,999);
    const revisions=out.data.import_record_revision;
    assert.equal(revisions.length,6);
    const imported=revisions.filter((r:{import_record_id:string})=>r.import_record_id===record);
    const valid=imported.filter((r:{manual_identity:unknown})=>r.manual_identity!==null);
    assert.equal(valid.length,2);
    assert.deepEqual(valid.map((r:{manual_identity:unknown})=>r.manual_identity).sort((a:{mediaKey:string},b:{mediaKey:string})=>a.mediaKey.localeCompare(b.mediaKey)),[
      {version:1,recordKey:'record-one',mediaKey:'synthetic-episode-6',kind:'episode'},
      {version:1,recordKey:'record-one',mediaKey:'unmapped-title',kind:'episode'},
    ]);
    assert.ok(valid.every((r:{source_media_id:unknown;time_precision:string})=>r.source_media_id===null && r.time_precision==='millisecond'));
    const mapped=revisions.find((r:{manual_identity:{recordKey:string}|null})=>r.manual_identity?.recordKey==='mapped-record');
    assert.equal(mapped.source_media_id,'sm-e6');
    for (const id of ['invalid','wrong-shape','unknown']) assert.equal(revisions.find((r:{id:string})=>r.id===id).manual_identity,null);
    assert.equal(out.data.import_run_record.length,4);
    assert.equal(out.data.import_run_record.find((r:{import_run_id:string})=>r.import_run_id===first.runId).revision_id,
      valid.find((r:{manual_identity:{mediaKey:string}})=>r.manual_identity.mediaKey==='synthetic-episode-6').id);
    assert.ok(out.data.import_run.some((r:{id:string;importer_version:string})=>r.id===first.runId && r.importer_version==='manual-v1'));
    assert.throws(()=>exportHistory(t.db,file,1000));
    assert.equal(readFileSync(file,'utf8'),raw);
  } finally {t.cleanup();}
});
