import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Viewers } from '../../src/infrastructure/sqlite/viewers';
import { openDatabase } from '../../src/infrastructure/sqlite/database';
import { temporaryDatabase } from '../support/database';
import { checkViewerSet, alice, bob } from '../support/viewer-contract';

test('CORE-01 shared viewer-set contract on SQLite', async () => {
  const t = temporaryDatabase();
  try {
    t.db.prepare('INSERT INTO viewer(id,display_name,created_at_ms) VALUES (?,?,1)').run(alice,'Alice');
    t.db.prepare('INSERT INTO viewer(id,display_name,created_at_ms) VALUES (?,?,1)').run(bob,'Bob');
    await checkViewerSet(async () => { const viewers = new Viewers(t.db); return {resolve: ids => viewers.resolve(ids), close: async () => {}}; });
    assert.equal(t.db.prepare('SELECT count(*) FROM viewer_set').pluck().get(),2);
    assert.throws(() => t.db.prepare("INSERT INTO viewer_set VALUES ('empty','[]',0,1)").run());
    assert.throws(() => t.db.prepare("INSERT INTO viewer_set_member VALUES ('missing','missing')").run());
  } finally { t.cleanup(); }
});

test('identity, explicit selection, reopen and archival preserve history', async () => {
  const t = temporaryDatabase();
  try {
    const v = new Viewers(t.db, () => 123);
    assert.equal(v.create('  ').ok,false);
    const a = v.create(' Alice '); const b = v.create('Bob'); assert(a.ok && b.ok);
    assert.equal(a.value.name,'Alice');
    const renamed = v.rename(a.value.id,' Alicia '); assert(renamed.ok); assert.equal(renamed.value.name,'Alicia');
    const set = await v.resolve([b.value.id,a.value.id]); assert(set.ok);
    const confirmed = v.confirm(set.value.id); assert(confirmed.ok); assert.equal(confirmed.value.confirmed,true);
    const fresh = new Viewers(t.db); const current = fresh.current(); assert(current.ok); assert.equal(current.value.set?.id,set.value.id); assert.equal(current.value.confirmed,false);
    t.db.close();
    const reopened = openDatabase(t.file); const again = new Viewers(reopened);
    const preselected = again.current(); assert(preselected.ok); assert.equal(preselected.value.set?.id,set.value.id); assert.equal(preselected.value.confirmed,false);
    assert(again.archive(a.value.id).ok);
    const after = again.current(); assert(after.ok); assert.deepEqual(after.value,{set:null,confirmed:false});
    assert.equal((await again.resolve([a.value.id])).ok,false);
    assert.equal(again.confirm(set.value.id).ok,false);
    assert.equal(reopened.prepare('SELECT count(*) FROM viewer_set_member WHERE viewer_set_id=?').pluck().get(set.value.id),2);
    reopened.close();
    const last = openDatabase(t.file); assert.deepEqual(new Viewers(last).current(),{ok:true,value:{set:null,confirmed:false}}); last.close();
  } finally { t.cleanup(); }
});
