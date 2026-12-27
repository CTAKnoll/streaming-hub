import {dialog,type BrowserWindow} from 'electron';
import {closeSync,openSync,readSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {extname} from 'node:path';
import {fail,ok,LaunchIdSchema} from '../domain/contracts';
import {historyMaxBytes,type HistoryPreview} from '../domain/history';
import {parseHistory} from '../domain/history-parser';
import type {SqliteDatabase} from '../infrastructure/sqlite/driver';
import type {Viewers} from '../infrastructure/sqlite/viewers';
import {correct} from '../infrastructure/sqlite/corrections';
import {commitHistory} from '../infrastructure/sqlite/history-import';
import {ObservationPolicy} from '../infrastructure/sqlite/observation-policy';
import {exportHistory} from '../infrastructure/sqlite/data-operations';
import {CategoryReviews} from '../infrastructure/sqlite/category-reviews';
import type {Handlers} from './ipc';

function recent(db:SqliteDatabase) {
  const row=db.prepare(`SELECT l.id,l.started_at_ms,service.display_name,l.state,
    EXISTS(SELECT 1 FROM viewing_session v JOIN playback_event e ON e.viewing_session_id=v.id WHERE v.launch_id=l.id) AS observed
    FROM launch_session l JOIN service ON service.id=l.service_id ORDER BY l.started_at_ms DESC,l.id DESC LIMIT 1`).get();
  return row?.observed && ['completed','failed','interrupted'].includes(String(row.state)) ?
    {id:LaunchIdSchema.parse(row.id),label:String(row.display_name),startedAtMs:Number(row.started_at_ms)} : null;
}
function readImport(path:string):string {
  const fd=openSync(path,'r');
  try {
    const max=Buffer.allocUnsafe(historyMaxBytes+1);
    let count=0;
    while(count<max.length){
      const n=readSync(fd,max,count,max.length-count,null);
      if(!n)break;
      count+=n;
    }
    if(count>historyMaxBytes)throw new Error('History file too large');
    return new TextDecoder('utf-8',{fatal:true}).decode(max.subarray(0,count));
  } finally {closeSync(fd);}
}
export function historyHandlers(db:SqliteDatabase,win:BrowserWindow,viewers:Viewers,busy:()=>boolean,
  changed:()=>void,smoke:boolean): Pick<Handlers,Extract<keyof Handlers,`history.${string}`|`recording.${string}`|`review.${string}`>> {
  const policy=new ObservationPolicy(db);
  let preview:{id:string;serviceId:string;data:Extract<HistoryPreview,{ok:true}>}|null=null;
  let choosing=false;
  const denied=()=>fail('BUSY','Return before editing viewing history.');
  const stale=()=>fail('NOT_FOUND','No matching preceding launch.');
  return {
    'history.recent':()=>ok(busy()?null:recent(db)),
    'history.reassign':({id,members})=>{
      if(busy())return denied();
      if(recent(db)?.id!==id)return stale();
      let correctionId='';
      const result=viewers.selectWithCorrection(members,set=>{
        correctionId=correct(db,{operation:'assign_attribution',target:{kind:'launch',id},viewerSetId:set.id},Date.now());
      });
      if(!result.ok)return result;
      changed();return ok(correctionId);
    },
    'history.exclude':({id})=>{
      if(busy())return denied();
      if(recent(db)?.id!==id)return stale();
      const correctionId=correct(db,{operation:'exclude',target:{kind:'launch',id}},Date.now());
      changed();return ok(correctionId);
    },
    'history.undo':({id,correctionId})=>{
      if(busy())return denied();
      if(recent(db)?.id!==id || !db.prepare(`SELECT 1 FROM correction c WHERE c.id=? AND c.launch_id=?
        AND NOT EXISTS(SELECT 1 FROM correction r WHERE r.revoked_correction_id=c.id)`).get(correctionId,id))return stale();
      correct(db,{operation:'revoke',correctionId},Date.now());changed();return ok(true);
    },
    'history.importPreview':async({serviceId})=>{
      if(busy()||choosing||smoke)return denied();
      if(!db.prepare('SELECT 1 FROM service WHERE id=?').get(serviceId))return fail('NOT_FOUND','Service not found.');
      choosing=true;preview=null;
      try {
        const result=await dialog.showOpenDialog(win,{title:'Choose an authorized history export or manual history file',
          properties:['openFile'],filters:[{name:'Streaming Hub manual history',extensions:['json','csv']}]});
        if(result.canceled)return ok(null);
        if(busy())return denied();
        const path=result.filePaths[0], extension=extname(path).toLowerCase();
        if(extension!=='.csv'&&extension!=='.json')return fail('INVALID_INPUT','Choose a JSON or CSV history file.');
        const data=parseHistory(readImport(path),extension==='.csv'?'csv':'json');
        if(!data.ok)return fail('INVALID_INPUT','History file does not match the manual format.');
        const id=randomUUID();preview={id,serviceId,data};return ok({id,rows:data.rows.length});
      } catch {return fail('IO_ERROR','Cannot read the history file.');}
      finally {choosing=false;}
    },
    'history.importCommit':({id,assignCurrent})=>{
      if(busy()||smoke)return denied();
      if(!preview || preview.id!==id)return fail('NOT_FOUND','Preview expired. Choose the file again.');
      const current=viewers.current();
      const viewerSetId=current.ok&&current.value.confirmed ? current.value.set?.id : undefined;
      if(assignCurrent&&!viewerSetId)return fail('INVALID_INPUT','Confirm viewers before assigning import history.');
      const result=commitHistory(db,{serviceId:preview.serviceId,providerProfileId:null,
        viewerSetId:assignCurrent?viewerSetId:undefined},preview.data);
      preview=null;changed();return ok({newRecords:result.newRecords,unchanged:result.unchanged});
    },
    'history.export':async()=>{
      if(busy()||choosing||smoke)return denied();
      choosing=true;
      try {
        const result=await dialog.showSaveDialog(win,{title:'Export private viewing data',defaultPath:'streaming-hub-history.json',
          filters:[{name:'JSON history',extensions:['json']}]});
        if(result.canceled || !result.filePath)return ok(false);
        if(busy())return denied();
        exportHistory(db,result.filePath);return ok(true);
      } catch {return fail('IO_ERROR','Export failed. Choose a new filename; existing files are not overwritten.');}
      finally {choosing=false;}
    },
    'recording.get':()=>{
      const state=policy.read();
      return ok({enabled:state.global.enabled,services:Object.fromEntries(Object.entries(state.services).map(([key,value])=>[key,value.enabled])),
        bridgeActive:false});
    },
    'recording.set':({enabled,services})=>{
      if(busy()||smoke)return denied();
      policy.replace(enabled,services);changed();return ok(true);
    },
    'review.targets':()=>ok(busy()?[]:db.prepare(`SELECT id,title,kind FROM media_work WHERE kind IN ('movie','series')
      ORDER BY title COLLATE NOCASE,id LIMIT 100`).all().map(row=>({id:String(row.id),title:String(row.title),
        kind:row.kind==='series'?'series':'movie'}))),
    'review.rate':({viewerId,workId,category})=>{
      if(busy()||smoke)return denied();
      if(!db.prepare('SELECT 1 FROM viewer WHERE id=? AND archived_at_ms IS NULL').get(viewerId))
        return fail('NOT_FOUND','Viewer unavailable.');
      if(!db.prepare("SELECT 1 FROM media_work WHERE id=? AND kind IN ('movie','series')").get(workId))
        return fail('NOT_FOUND','Title unavailable.');
      return ok(new CategoryReviews(db).rate({viewerId,workId,editionId:null,launchId:null},category));
    },
  };
}
