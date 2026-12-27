import {randomUUID} from 'node:crypto';
import {copyFileSync,existsSync,fsyncSync,openSync,closeSync,renameSync,rmSync,readdirSync,writeFileSync,linkSync,constants} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {backupBeforeMigration,openDatabase,verifyClosedDatabase,verifySnapshot} from './database';
import type {SqliteDatabase} from './driver';
import {ObservationPolicy} from './observation-policy';
import {manualHistoryRow} from '../../domain/history';

export async function dailyBackup(db:SqliteDatabase,directory:string,now=Date.now(),retain=7) {
  if (!Number.isSafeInteger(retain) || retain<1) throw new Error('Invalid backup retention');
  const day = new Date(now).toISOString().slice(0,10);
  const dest = join(directory,`hub-daily-${day}.sqlite`);
  if (existsSync(dest)) verifySnapshot(dest);
  else {
    const pending=join(directory,`.hub-backup-${randomUUID()}.sqlite`);
    try {
      await backupBeforeMigration(db,pending);
      syncFile(pending);
      // Publish an already verified snapshot without replacing another writer's file.
      try {linkSync(pending,dest);} catch(error) {
        if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
        verifySnapshot(dest);
      }
    } finally {rmSync(pending,{force:true});}
  }
  const saved = readdirSync(directory).filter(name=>/^hub-daily-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name)).sort().reverse();
  // Only prune snapshots from this dedicated directory after a verified snapshot exists.
  for (const name of saved.slice(retain)) verifySnapshot(join(directory,name));
  for (const name of saved.slice(retain)) rmSync(join(directory,name));
  return dest;
}

function syncFile(file:string) {
  const descriptor=openSync(file,'r+');
  try {fsyncSync(descriptor);} finally {closeSync(descriptor);}
}
function hasSidecar(file:string) { return ['-wal','-shm','-journal'].some(name=>existsSync(file+name)); }

/** Offline operator routine. Stop the application and every reader/writer first. */
export function restoreOffline(liveFile:string,snapshot:string): {preRestore:string} {
  const file=resolve(liveFile), source=resolve(snapshot);
  if (file===source || hasSidecar(file) || hasSidecar(source)) throw new Error('Close all database owners before restore');
  verifyClosedDatabase(file);verifySnapshot(source);
  const stem=join(dirname(file),`${basename(file)}.restore-${randomUUID()}`);
  const original=stem+'.original.sqlite',candidate=stem+'.candidate.sqlite';
  copyFileSync(file,original,constants.COPYFILE_EXCL);
  syncFile(original);verifyClosedDatabase(original);
  let swapped=false;
  try {
    copyFileSync(source,candidate,constants.COPYFILE_EXCL);
    const old=openDatabase(original);
    let state;
    try {state=new ObservationPolicy(old).read();} finally {old.close();}
    const staged=openDatabase(candidate);
    try {
      staged.transaction(()=>{
        // Do not revive permissions, sources or queues from an older backup.
        const services=Object.fromEntries(Object.entries(state.services)
          .filter(([id])=>staged.prepare('SELECT 1 FROM service WHERE id=?').get(id))
          .map(([id,status])=>[id,status.enabled]));
        new ObservationPolicy(staged).replace(state.global.enabled,services);
        staged.prepare('UPDATE observation_source SET revoked_at_ms=COALESCE(revoked_at_ms,?),credential_reference=NULL').run(Date.now());
        staged.exec('DELETE FROM observation_binding');
        staged.exec('DELETE FROM catalog_cache');
      }).immediate();
      if(staged.pragma('journal_mode = DELETE',{simple:true})!=='delete')throw new Error('Unable to finalize restored database');
    } finally { staged.close(); }
    syncFile(candidate);verifySnapshot(candidate);
    if (hasSidecar(file) || hasSidecar(candidate)) throw new Error('Database is not quiescent');
    renameSync(candidate,file);swapped=true;
    verifySnapshot(file);
    return {preRestore:original};
  } catch (error) {
    if (swapped) {
      const replacement=stem+'.recovery.sqlite';
      copyFileSync(original,replacement,constants.COPYFILE_EXCL);
      syncFile(replacement);renameSync(replacement,file);
      verifyClosedDatabase(file);
    }
    throw error;
  } finally {rmSync(candidate,{force:true});}
}

// Positive column allowlist. No app_setting, profile directories, raw provider
// profile references, transport bindings, credential references or bearer tokens.
const exportColumns={
  viewer:'id,display_name,created_at_ms,archived_at_ms',
  viewer_set:'id,member_count,created_at_ms',
  viewer_set_member:'viewer_set_id,viewer_id',
  service:'id,display_name,service_type,enabled',
  observation_source:'id,service_id,source_kind,created_at_ms,revoked_at_ms',
  source_stream:'id,source_id,created_at_ms',
  launch_session:'id,service_id,initial_viewer_set_id,state,started_at_ms,ended_at_ms',
  viewing_session:'id,source_stream_id,segment_number,launch_id,source_media_id,default_viewer_set_id,start_sequence,end_sequence_exclusive,started_at_ms,ended_at_ms,lifecycle_status',
  source_media:'id,source_namespace,source_media_key,service_id,media_kind_hint,source_local_timeline_id,created_at_ms',
  media_work:'id,kind,title,series_work_id,canonical_order',
  media_edition:'id,work_id,timeline_id,label',
  playback_timeline:'id,work_id,scope_kind,runtime_ms',
  provider_media_mapping:'id,source_media_id,work_id,edition_id,timeline_id,resolution_status,recorded_at_ms',
  playback_event:'event_id,protocol_version,source_stream_id,source_sequence,viewing_session_id,source_media_id,occurred_at_ms,received_at_ms,clock_epoch,monotonic_ms,event_type,position_ms,runtime_ms,rate,player_state,foreground_state,accepted_payload_digest,provenance_json',
  import_run:'id,service_id,assigned_viewer_set_id,importer_version,started_at_ms,finished_at_ms,status',
  import_record:'id,service_id,first_import_run_id,default_viewer_set_id,created_at_ms',
  import_record_revision:'id,import_record_id,import_run_id,source_media_id,occurred_at_ms,time_precision,reported_status,reported_position_ms,reported_runtime_ms,payload_digest,received_at_ms',
  import_run_record:'import_run_id,source_row_number,import_record_id,revision_id',
  reconciliation_link:'id,import_record_id,matched_viewing_session_id,matched_import_record_id,status,method,confidence,supersedes_id,created_at_ms',
  manual_assertion:'id,viewer_set_id,work_id,edition_id,target_work_id,timeline_id,assertion_kind,position_ms,user_supplied_viewed_at_ms,recorded_at_ms',
  correction:'ledger_seq,id,operation,target_kind,launch_id,viewing_session_id,source_stream_id,event_id,import_run_id,import_record_id,assertion_id,start_sequence,end_sequence_exclusive,assigned_viewer_set_id,revoked_correction_id,reason_code,recorded_at_ms',
  resume_pointer:'*',
  resume_pointer_transition:'seq,id,viewer_set_id,scope_work_id,previous_pointer_json,next_pointer_json,reason_code,event_id,launch_id,correction_id,import_record_id,assertion_id,committed_at_ms',
  rating_event:'ledger_seq,id,review_session_id,viewer_id,work_id,edition_id,category,occurred_at_ms',
  review_session:'id,viewer_id,work_id,edition_id,offer_id,launch_id,viewing_session_id,initiation,started_at_ms,finished_at_ms,status',
  review_offer:'id,launch_id,work_id,offered_at_ms,status,policy_version',
  watchlist_entry:'*',
} as const;

export function exportHistory(db:SqliteDatabase,destination:string,now=Date.now()): void {
  const {data,identities}=db.transaction(()=>{
    const data=Object.fromEntries(Object.entries(exportColumns)
      .map(([table,fields])=>[table,db.prepare(`SELECT ${fields} FROM ${table}`).all()]));
    const identities=new Map<string,unknown>();
    for (const row of db.prepare(`SELECT r.id,r.source_payload_json,run.importer_version
      FROM import_record_revision r JOIN import_run run ON run.id=r.import_run_id`).all()) {
      let identity=null;
      if (row.importer_version==='manual-v1') {
        try {
          const parsed=manualHistoryRow.safeParse(JSON.parse(String(row.source_payload_json)));
          if (parsed.success) {
            const {recordKey,mediaKey,kind}=parsed.data;
            identity={version:1,recordKey,mediaKey,kind};
          }
        } catch { /* Invalid JSON has no recognized identity. */ }
      }
      identities.set(String(row.id),identity);
    }
    return {data,identities};
  })();
  // Provenance is a fixed safe projection, not arbitrary JSON from another adapter.
  const events = data.playback_event.map(({provenance_json,...row})=>{
    let parsed: {kind?:unknown;association?:unknown} | null = null;
    try { parsed=JSON.parse(String(provenance_json)); } catch { /* No known provenance. */ }
    return {...row,provenance:{kind:['extension','local_server','other'].includes(String(parsed?.kind))?parsed?.kind:null,
      association:parsed?.association==='verified_claim'?'verified_claim':'unknown'}};
  });
  // Exclusive create: exporting must never overwrite any existing file.
  writeFileSync(destination,JSON.stringify({format:'streaming-hub-history',version:1,timeUnit:'ms',
    exportedAtMs:now,sensitivity:'Private household viewing data',data:{...data,playback_event:events,
      // Unknown importer versions and invalid payloads retain the revision with a null identity.
      import_record_revision:data.import_record_revision.map(row=>({...row,manual_identity:identities.get(String(row.id))??null}))}},null,2)+'\n',
  {flag:'wx',mode:0o600});
}
