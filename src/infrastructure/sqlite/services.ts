import type {SqliteDatabase} from './driver';
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {mkdirSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {ServiceSchema,ServiceIdSchema,ProfileIdSchema,ok,fail,type Service,type ServiceId,type Result,type ProfileId} from '../../domain/contracts';
import type {BrowserAdapter} from '../../application/ports/browser';
import type {LaunchCommand} from '../../application/ports/playback';
export const providers:Readonly<Record<ServiceId,{label:string,url:string|null}>>={
 prime:{label:'Prime Video',url:'https://www.primevideo.com/'},crunchyroll:{label:'Crunchyroll',url:'https://www.crunchyroll.com/'},hulu:{label:'Hulu',url:'https://www.hulu.com/'},appletv:{label:'Apple TV',url:'https://tv.apple.com/'},netflix:{label:'Netflix',url:'https://www.netflix.com/'},plex:{label:'Plex',url:'https://app.plex.tv/desktop'},youtube:{label:'YouTube',url:'https://www.youtube.com/'},raiplay:{label:'RaiPlay',url:'https://www.raiplay.it/'},nowtv:{label:'NOW',url:'https://www.nowtv.it/'},steam:{label:'Steam Big Picture',url:null}
};
const defaultEnabled=new Set(['prime','crunchyroll','hulu','appletv','netflix','plex']);
const capabilities=['launch','identifyMedia','observePlayback','seek','observeCredits','importHistory','queryAvailability','resolveDeepLink'];
export class Services {
 constructor(private db:SqliteDatabase,private now:()=>number=Date.now){
  db.transaction(()=>{for(const [id,v] of Object.entries(providers)){
   db.prepare('INSERT OR IGNORE INTO service(id,adapter_key,display_name,service_type,enabled,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,?)').run(id,id,v.label,v.url?'web':'desktop_app',Number(defaultEnabled.has(id)),now(),now());
   for(const c of capabilities)db.prepare("INSERT OR IGNORE INTO service_capability(service_id,capability_key,verification_status) VALUES(?,?,'unverified')").run(id,c);
  }})();
 }
 list():Service[]{return this.db.prepare("SELECT s.id,s.display_name AS label,s.enabled, c.verification_status AS launch, json_extract(s.config_json,'$.region') AS region,json_extract(s.config_json,'$.tier') AS tier FROM service s JOIN service_capability c ON c.service_id=s.id AND c.capability_key='launch' ORDER BY s.display_name").all().map(r=>{const row=r as {enabled:number};return ServiceSchema.parse({...row,enabled:row.enabled===1});});}
 configure(input:{id:ServiceId,enabled:boolean,region:string|null,tier:string|null}):Result<Service>{
  const validated=z.strictObject({id:ServiceIdSchema,enabled:z.boolean(),region:z.string().regex(/^[A-Z]{2}$/).nullable(),tier:z.string().trim().min(1).max(80).nullable()}).safeParse(input);if(!validated.success)return fail('INVALID_INPUT','Invalid service settings');
  input=validated.data;const service=this.list().find(s=>s.id===input.id);if(!service)return fail('NOT_FOUND','Unknown service');
  if(input.id==='steam'&&input.enabled)return fail('UNSUPPORTED','Desktop app ownership has not been verified');
  this.db.transaction(()=>{this.db.prepare('UPDATE service SET enabled=?,config_json=?,updated_at_ms=? WHERE id=?').run(Number(input.enabled),JSON.stringify({region:input.region,tier:input.tier}),this.now(),input.id);
  this.db.prepare('UPDATE entitlement_context SET superseded_at_ms=? WHERE service_id=? AND superseded_at_ms IS NULL').run(this.now(),input.id);
  if(input.region)this.db.prepare('INSERT INTO entitlement_context(id,service_id,region,tier_key,provenance,effective_at_ms) VALUES(?,?,?,?,?,?)').run(randomUUID(),input.id,input.region,input.tier,'manual',this.now());
  })();return ok(this.list().find(s=>s.id===input.id)!);
 }
 command(id:ServiceId,root:string,browser:BrowserAdapter|null):Result<{command:LaunchCommand,profileId:ProfileId}>{
  if(!ServiceIdSchema.safeParse(id).success)return fail('INVALID_INPUT','Unknown service');
  const svc=this.list().find(s=>s.id===id);if(!svc?.enabled)return fail('NOT_FOUND','Service disabled or unknown');
  const url=providers[id].url;if(!url)return fail('UNSUPPORTED','Desktop launch unavailable');
  if(!browser)return fail('UNSUPPORTED','No supported browser for this platform');
  const executable=browser.findExecutable();
  if(!executable)return fail('UNAVAILABLE',`${browser.label} not installed`);
  // Keep existing Edge directory names and UUIDs; new browsers use their own namespace.
  const ref=browser.id==='edge'?id:`${browser.id}-${id}`;
  try{return this.db.transaction(()=>{
   const profiles=this.db.prepare('SELECT id,profile_directory_ref,enabled FROM service_profile_reference WHERE service_id=? AND browser_kind=?').all(id,browser.id) as {id:string,profile_directory_ref:string,enabled:number}[];
   const [profile]=profiles;
   if(profiles.length>1||(profile&&profile.profile_directory_ref!==ref))return fail('INVALID_INPUT','Unsafe profile reference');
   if(profile&&profile.enabled!==1)return fail('UNAVAILABLE','Browser profile is disabled');
   const profileId=ProfileIdSchema.parse(profile?.id??randomUUID());
   const commandRoot=resolve(root);
   mkdirSync(commandRoot,{recursive:true});
   if(!lstatSync(commandRoot).isDirectory())return fail('INVALID_INPUT','Unsafe profile directory');
   const dir=join(commandRoot,ref);
   mkdirSync(dir,{recursive:true});
   if(!lstatSync(dir).isDirectory()||relative(realpathSync(commandRoot),realpathSync(dir))!==ref)return fail('INVALID_INPUT','Unsafe profile directory');
   const command=browser.command(executable,url,dir);
   if(!profile)this.db.prepare('INSERT INTO service_profile_reference(id,service_id,browser_kind,profile_directory_ref,created_at_ms) VALUES(?,?,?,?,?)').run(profileId,id,browser.id,ref,this.now());
   return ok({profileId,command});
  })();}catch{return fail('IO_ERROR','Cannot prepare browser profile');}
 }
}
