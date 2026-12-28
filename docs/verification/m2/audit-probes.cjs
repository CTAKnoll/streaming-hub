'use strict';
// Independent checkpoint audit. Run after npm run build:
// node --test docs/verification/m2/audit-probes.cjs
// Assertions express required behavior; failures are intentionally retained.
const test = require('node:test');
const assert = require('node:assert/strict');
const {join, resolve} = require('node:path');
const {readFileSync, readdirSync, writeFileSync, rmSync} = require('node:fs');
const root = process.env.M2_AUDIT_ROOT || resolve(__dirname, '../../..');
const load = path => require(join(root, 'compiled', path));
const {temporaryDatabase} = load('tests/support/database');
const {seedObservation, seedBinding, fixtureObservationApp, observed, launchId, sourceId} =
  load('tests/support/observation-db');
const {observation, id} = load('tests/support/observation');
const {correct} = load('src/infrastructure/sqlite/corrections');
const {pointer} = load('src/infrastructure/sqlite/pointer-writer');
const {dailyBackup, exportHistory, restoreOffline} = load('src/infrastructure/sqlite/data-operations');
const {Observations} = load('src/infrastructure/sqlite/observations');
const {ObservationPolicy} = load('src/infrastructure/sqlite/observation-policy');
const {verifySnapshot} = load('src/infrastructure/sqlite/database');
const now = observed + 100_000;

async function playback(db) {
  seedObservation(db);
  seedBinding(db);
  const {app, source} = fixtureObservationApp(db);
  assert.ok((await app.accept(source, {
    recordingRevision: app.permission(source).revision,
    events: [1, 2, 3, 4].map(observation),
  })).every(ack => ack.result === 'accepted'));
}

test('AUDIT correction: reassignment, exclusion, undo restores reassigned pointer', async () => {
  const t = temporaryDatabase();
  try {
    await playback(t.db);
    const raw = t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all();
    const target = {kind: 'launch', id: launchId};
    correct(t.db, {operation: 'assign_attribution', target, viewerSetId: 'bob-solo'}, now);
    assert.equal(pointer(t.db, 'bob-solo', 'series').target?.positionMs, 15000);
    const exclusion = correct(t.db, {operation: 'exclude', target}, now + 1);
    assert.equal(pointer(t.db, 'bob-solo', 'series').target, null);
    correct(t.db, {operation: 'revoke', correctionId: exclusion}, now + 2);
    assert.deepEqual(t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all(), raw);
    assert.equal(pointer(t.db, 'bob-solo', 'series').target?.positionMs, 15000);
  } finally { t.cleanup(); }
});

test('AUDIT export: unverified manual-history media identity survives export', () => {
  const t = temporaryDatabase();
  try {
    seedObservation(t.db);
    const {parseHistory} = load('src/domain/history-parser');
    const {commitHistory} = load('src/infrastructure/sqlite/history-import');
    const mediaKey = 'audit-unmapped-manual-movie';
    const preview = parseHistory(JSON.stringify({version: 1, records: [{
      recordKey: 'audit-row', mediaKey, kind: 'movie', viewedAtMs: now,
      completed: true, positionMs: null, runtimeMs: null,
    }]}), 'json');
    assert.equal(preview.ok, true);
    commitHistory(t.db, {serviceId: 'fixture', providerProfileId: null}, preview, now);
    const file = join(t.directory, 'history.json');
    exportHistory(t.db, file, now);
    const raw = readFileSync(file, 'utf8');
    const exported = JSON.parse(raw);
    assert.equal(exported.version, 1);
    assert.equal(exported.timeUnit, 'ms');
    assert.equal(exported.data.import_record_revision.length, 1);
    assert.equal(exported.data.import_record_revision[0].source_media_id, null);
    assert.ok(raw.includes(mediaKey), 'Export must retain the only known media identity of a manual import');
  } finally { t.cleanup(); }
});

test('AUDIT backup: nine days retain seven verified snapshots and preserve unrelated files', async () => {
  const t = temporaryDatabase();
  try {
    seedObservation(t.db);
    writeFileSync(join(t.directory, 'unrelated.txt'), 'keep');
    const files = [];
    for (let day = 0; day < 9; day++) files.push(await dailyBackup(t.db, t.directory, now + day * 86400000));
    const saved = readdirSync(t.directory).filter(name => name.startsWith('hub-daily-')).sort();
    assert.deepEqual(saved, files.slice(2).map(file => require('node:path').basename(file)));
    for (const file of files.slice(2)) verifySnapshot(file);
    assert.equal(readFileSync(join(t.directory, 'unrelated.txt'), 'utf8'), 'keep');
  } finally { t.cleanup(); }
});

test('AUDIT backup failure: invalid destination leaves source facts and pointers intact', async () => {
  const t = temporaryDatabase();
  try {
    await playback(t.db);
    const before = pointer(t.db, 'alice-solo', 'series');
    const file = join(t.directory, 'not-a-directory');
    writeFileSync(file, 'keep');
    await assert.rejects(dailyBackup(t.db, file, now));
    assert.equal(t.db.prepare('SELECT count(*) FROM playback_event').pluck().get(), 4);
    assert.deepEqual(pointer(t.db, 'alice-solo', 'series'), before);
    assert.equal(readFileSync(file, 'utf8'), 'keep');
  } finally { t.cleanup(); }
});

test('AUDIT restore: sidecar blocks replacement without modifying original bytes', async () => {
  const t = temporaryDatabase();
  try {
    await playback(t.db);
    const snapshot = await dailyBackup(t.db, t.directory, now);
    t.db.close();
    const before = readFileSync(t.file);
    writeFileSync(t.file + '-journal', 'synthetic-owner-marker');
    assert.throws(() => restoreOffline(t.file, snapshot), /Close all database owners/);
    assert.deepEqual(readFileSync(t.file), before);
    rmSync(t.file + '-journal');
  } finally { t.cleanup(); }
});

test('AUDIT recording: global and service permissions are both required across repository instances', () => {
  const t = temporaryDatabase();
  try {
    const policy = new ObservationPolicy(t.db);
    assert.equal(policy.forService('fixture').enabled, false);
    seedObservation(t.db);
    for (const [global, services, expected] of [
      [true, {}, false], [true, {fixture: false}, false],
      [false, {fixture: true}, false], [true, {fixture: true}, true],
    ]) {
      policy.replace(global, services);
      assert.equal(new ObservationPolicy(t.db).forService('fixture').enabled, expected);
    }
  } finally { t.cleanup(); }
});

test('AUDIT selection: correction and remembered selection roll back together', async () => {
  const t = temporaryDatabase();
  try {
    await playback(t.db);
    const {Viewers} = load('src/infrastructure/sqlite/viewers');
    const viewers = new Viewers(t.db);
    const alice = viewers.create('Audit Alice'), bob = viewers.create('Audit Bob');
    assert.ok(alice.ok && bob.ok);
    const selected = await viewers.resolve([alice.value.id]);
    assert.ok(selected.ok && viewers.confirm(selected.value.id).ok);
    const before = viewers.current();
    const result = viewers.selectWithCorrection([bob.value.id], set => {
      correct(t.db, {operation: 'assign_attribution', target: {kind: 'launch', id: launchId},
        viewerSetId: set.id}, now);
      throw new Error('audit interruption');
    });
    assert.equal(result.ok, false);
    assert.deepEqual(viewers.current(), before);
    assert.equal(t.db.prepare('SELECT count(*) FROM correction').pluck().get(), 0);
    assert.equal(pointer(t.db, 'alice-solo', 'series').target?.positionMs, 15000);
    assert.equal(new Viewers(t.db).current().value.set.id, selected.value.id);
  } finally { t.cleanup(); }
});

test('AUDIT resolution: local mapping uses as-of cutoff without rewriting raw facts', async () => {
  const t = temporaryDatabase();
  try {
    await playback(t.db);
    const {resolveSource} = load('src/infrastructure/sqlite/media-resolution');
    const raw = t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all();
    t.db.prepare(`INSERT INTO provider_media_mapping(id,source_media_id,work_id,timeline_id,resolution_status,
      provenance_json,recorded_at_ms) VALUES ('audit-mapping','sm-e6','e7','line-e7','resolved','{}',?)`).run(now + 1);
    assert.equal(resolveSource(t.db, 'sm-e6', now).target.workId, 'e6');
    assert.equal(resolveSource(t.db, 'sm-e6', now + 1).target.workId, 'e7');
    assert.deepEqual(t.db.prepare('SELECT * FROM playback_event ORDER BY source_sequence').all(), raw);
  } finally { t.cleanup(); }
});

test('AUDIT socket bounds: over-count rejected; oversized frame disconnected before insertion', {timeout: 10000}, async () => {
  const t = temporaryDatabase();
  const {startBridge} = load('src/infrastructure/observation/bridge');
  const {MAX_BATCH, MAX_FRAME_BYTES} = load('src/domain/observation');
  const {io} = require(join(root, 'node_modules/socket.io-client'));
  const origin = `chrome-extension://${'a'.repeat(32)}`;
  let bridge, client;
  try {
    seedObservation(t.db);
    const {app, credentials, auth, source} = fixtureObservationApp(t.db);
    bridge = await startBridge({port: 0, origin, credentials, app});
    client = io(`http://127.0.0.1:${bridge.port}`, {
      transports: ['websocket'], reconnection: false, extraHeaders: {Origin: origin}, auth,
    });
    const hello = await client.timeout(2000).emitWithAck('bridge:hello', {protocolVersion: 1});
    assert.equal(hello.ok, true);
    assert.deepEqual(await client.timeout(2000).emitWithAck('bridge:events', {
      recordingRevision: app.permission(source).revision,
      events: Array.from({length: MAX_BATCH + 1}, () => observation(1)),
    }), {ok: false, code: 'INVALID_INPUT'});
    const disconnected = new Promise(resolve => client.once('disconnect', resolve));
    client.emit('bridge:events', {padding: 'x'.repeat(MAX_FRAME_BYTES + 1)});
    await disconnected;
    assert.equal(t.db.prepare('SELECT count(*) FROM playback_event').pluck().get(), 0);
  } finally { client?.close(); await bridge?.close(); t.cleanup(); }
});

test('AUDIT claims: wrong source, expiry, reuse, existing stream, terminal launch and offer bound', async () => {
  const t = temporaryDatabase();
  try {
    seedObservation(t.db);
    const {source, credentials} = fixtureObservationApp(t.db);
    let clock = observed - 100;
    const app = new Observations(t.db, () => clock);
    const offer = () => app.bindings.offer(sourceId, launchId, 'https://example.invalid/');
    const claim = nonce => ({nonce, bindingId: id(900), streamKey: 'audit-stream'});
    const nonce = offer();
    const otherId = id(901);
    const other = credentials.authenticate({sourceId: otherId, secret: credentials.provision(otherId)});
    assert.equal(app.claim(other, claim(nonce)), null);
    clock += 30000;
    assert.equal(app.claim(source, claim(nonce)), null);
    const fresh = offer();
    assert.ok(app.claim(source, claim(fresh)));
    assert.equal(app.claim(source, claim(fresh)), null);
    assert.equal(t.db.prepare('SELECT count(*) FROM observation_binding').pluck().get(), 1);
    const event = {...observation(1), streamKey: 'existing', launchBindingId: null};
    assert.equal((await app.accept(source, {recordingRevision: app.permission(source).revision, events: [event]}))[0].result, 'accepted');
    assert.equal(app.claim(source, {...claim(offer()), bindingId: id(902), streamKey: 'existing'}), null);
    t.db.prepare("UPDATE launch_session SET state='completed',ended_at_ms=? WHERE id=?").run(clock, launchId);
    assert.equal(app.claim(source, {...claim(offer()), bindingId: id(903), streamKey: 'terminal'}), null);
    const bounded = new Observations(t.db, () => clock);
    for (let n = 0; n < 16; n++) bounded.bindings.offer(sourceId, launchId, 'https://example.invalid/');
    assert.throws(() => bounded.bindings.offer(sourceId, launchId, 'https://example.invalid/'), /Too many/);
  } finally { t.cleanup(); }
});
