import {io} from 'socket.io-client';
import {z} from 'zod';
import {MAX_BATCH, MAX_FRAME_BYTES, PROTOCOL_VERSION, recordingPermission} from '../domain/observation';
import {openOutbox} from '../infrastructure/observation/outbox';

// Lab only. No content scripts, host capture or access to provider pages.
type Sender = {url?: string};
declare const chrome: {
  runtime: {getURL(path:string):string; onMessage:{addListener(fn:(input:unknown,sender:Sender,reply:(out:unknown)=>void)=>boolean|void):void}};
  alarms:{create(name:string,options:{periodInMinutes:number}):void;onAlarm:{addListener(fn:(alarm:{name:string})=>void):void}};
  storage:{local:{get(key:string):Promise<Record<string,unknown>>;set(value:Record<string,unknown>):Promise<void>}};
};
const credential = z.strictObject({sourceId:z.uuid(),secret:z.string().regex(/^[A-Za-z0-9_-]{43}$/)});
const request = z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('connect'),auth:credential}),
  z.strictObject({kind:z.literal('sample')}),
  z.strictObject({kind:z.literal('status')}),
]);
const hello = z.strictObject({ok:z.literal(true),protocolVersion:z.literal(PROTOCOL_VERSION),recording:recordingPermission});
const box = openOutbox('streaming-hub-m2-lab');
let job = Promise.resolve();
const schedule = (task:()=>Promise<void>) => { job=job.then(task,task).catch(()=>{}); };
const alarmName='bridge-retry';

async function drain() {
  const local=await chrome.storage.local.get('auth');
  const auth=credential.safeParse(local.auth);
  if (!auth.success) return false;
  const queue=await box;
  const socket=io('http://127.0.0.1:45435',{transports:['websocket'],auth:auth.data,
    reconnection:false,timeout:3000,autoConnect:false});
  let recordingUpdate: Promise<void> = Promise.resolve();
  socket.on('bridge:recording',(value:unknown)=>{
    const status=recordingPermission.safeParse(value);
    if (status.success) recordingUpdate=recordingUpdate.then(()=>queue.setPermission(status.data));
  });
  try {
    await new Promise<void>((resolve,reject)=>{
      socket.once('connect',resolve);
      socket.once('connect_error',reject);
      socket.connect();
    });
    const result=hello.safeParse(await socket.timeout(3000).emitWithAck('bridge:hello',{protocolVersion:PROTOCOL_VERSION}));
    if (!result.success) return false;
    await queue.setPermission(result.data.recording);
    for(let i=0;i<6;i++){
      await recordingUpdate;
      const pending=await queue.pending(MAX_BATCH);
      if (!pending.length) break;
      const first=pending[0].revision;
      const sent=[];
      for(const item of pending) {
        if(item.revision!==first) break;
        const proposed=[...sent,item];
        if(new TextEncoder().encode(JSON.stringify({recordingRevision:first,events:proposed.map(p=>p.event)}))
          .byteLength>MAX_FRAME_BYTES-1024) break;
        sent.push(item);
      }
      if (!sent.length) break;
      const response:unknown=await socket.timeout(3000).emitWithAck('bridge:events',
        {recordingRevision:first,events:sent.map(p=>p.event)});
      await queue.settle(sent,response);
      if ((await queue.pending(1))[0]?.event.eventId===sent[0].event.eventId) break;
    }
    return true;
  } catch {return false;} finally {socket.close();}
}

chrome.runtime.onMessage.addListener((input,sender,reply)=>{
  if(sender.url!==chrome.runtime.getURL('lab.html')) return;
  const cmd=request.safeParse(input);
  if(!cmd.success) return;
  schedule(async()=>{
    try {
      const queue=await box;
      const data=cmd.data;
      if(data.kind==='connect'){
        const previous=credential.safeParse((await chrome.storage.local.get('auth')).auth);
        if(!previous.success || previous.data.sourceId!==data.auth.sourceId)
          await queue.setPermission({enabled:false,revision:'unconfigured'});
        await chrome.storage.local.set({auth:data.auth});
      }
      if(data.kind==='sample'){
        const base=Date.now()-15_000, key=crypto.randomUUID();
        for(let n=0;n<4;n++) await queue.capture({streamKey:key,clockEpoch:key,segmentKey:key,
          occurredAtMs:base+n*5000,monotonicMs:n*5000,launchBindingId:null,sourceMedia:{key:'synthetic-lab-video',kind:'movie'},
          type:n===0?'PLAY':'PROGRESS',payload:{positionMs:n*5000,runtimeMs:1200000,rate:1,state:'playing',foreground:'unknown'}});
      }
      reply({connected:await drain(),...await queue.status()});
    } catch {reply({error:'Lab operation unavailable'});}
  });
  return true;
});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===alarmName)schedule(async()=>{await drain();});});
chrome.alarms.create(alarmName,{periodInMinutes:0.5});
