import {id, observation} from './observation';
import {LocalCredentials} from '../../src/infrastructure/observation/bridge';
import {Observations} from '../../src/infrastructure/sqlite/observations';
import type {SqliteDatabase} from '../../src/infrastructure/sqlite/driver';

export const observed = 1_800_000_000_000;
export const sourceId = id(80);
export const launchId = id(81);
export const bindingId = id(99);
export const fixtureTime = observed + 100_000;

export function fixtureObservationApp(db: SqliteDatabase, fault?: ConstructorParameters<typeof Observations>[2]) {
  const credentials = new LocalCredentials();
  const auth = {sourceId,secret:credentials.provision(sourceId)};
  const source = credentials.authenticate(auth)!;
  const app = new Observations(db,()=>fixtureTime,fault);
  return {credentials,auth,source,app};
}

export function seedObservation(db: SqliteDatabase) {
  db.exec(`INSERT INTO viewer VALUES ('alice','Alice',1,NULL);
    INSERT INTO viewer VALUES ('bob','Bob',1,NULL);
    INSERT INTO viewer_set VALUES ('alice-solo','["alice"]',1,1);
    INSERT INTO viewer_set VALUES ('bob-solo','["bob"]',1,1);
    INSERT INTO viewer_set VALUES ('pair','["alice","bob"]',2,1);
    INSERT INTO viewer_set_member VALUES ('alice-solo','alice'),('bob-solo','bob'),('pair','alice'),('pair','bob');
    INSERT INTO service(id,adapter_key,display_name,service_type,created_at_ms,updated_at_ms)
      VALUES ('fixture','fixture','Synthetic','web',1,1);
    INSERT INTO service_profile_reference VALUES ('profile','fixture','edge','fixture-only',1,1);
    INSERT INTO media_work(id,kind,title,created_at_ms,updated_at_ms) VALUES
      ('series','series','Synthetic series',1,1),('movie','movie','Synthetic movie',1,1);
    INSERT INTO media_work(id,kind,title,series_work_id,canonical_order,created_at_ms,updated_at_ms)
      VALUES ('e6','episode','Episode 6','series',6,1,1),('e7','episode','Episode 7','series',7,1,1);
    INSERT INTO playback_timeline(id,work_id,scope_kind,runtime_ms,created_at_ms,updated_at_ms)
      VALUES ('line-e6','e6','compatible',1200000,1,1),('line-e7','e7','compatible',1200000,1,1),
             ('line-movie','movie','compatible',1200000,1,1);
    INSERT INTO source_media(id,source_namespace,source_scope_key,source_media_key,service_id,media_kind_hint,created_at_ms)
      VALUES ('sm-e6','fixture','profile','synthetic-episode-6','fixture','episode',1),
        ('sm-e7','fixture','profile','synthetic-episode-7','fixture','episode',1),
        ('sm-movie','fixture','profile','synthetic-movie','fixture','movie',1);
    INSERT INTO provider_media_mapping(id,source_media_id,work_id,timeline_id,resolution_status,provenance_json,recorded_at_ms)
      VALUES ('map6','sm-e6','e6','line-e6','resolved','{"fixture":true}',1),
        ('map7','sm-e7','e7','line-e7','resolved','{"fixture":true}',1),
        ('mapm','sm-movie','movie','line-movie','resolved','{"fixture":true}',1);`);
  db.prepare(`INSERT INTO launch_session(id,service_id,service_profile_id,initial_viewer_set_id,state,started_at_ms)
    VALUES (?,'fixture','profile','alice-solo','active',?)`).run(launchId,observed-1000);
  db.prepare(`INSERT INTO observation_source(id,service_id,service_profile_id,source_kind,created_at_ms)
    VALUES (?,'fixture','profile','extension',1)`).run(sourceId);
  const {app} = fixtureObservationApp(db);
  app.policy.replace(true,{fixture:true});
}

export function seedBinding(db: SqliteDatabase) {
  const {source} = fixtureObservationApp(db);
  const app = new Observations(db,()=>observed-100);
  const nonce = app.bindings.offer(sourceId,launchId,'https://example.invalid/');
  const claim = {nonce,bindingId,streamKey:observation(1).streamKey};
  if (!app.claim(source,claim) || app.claim(source,claim)) throw new Error('Unexpected binding fixture');
}
