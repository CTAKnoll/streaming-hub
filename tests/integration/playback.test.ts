import {test} from 'node:test';import assert from 'node:assert/strict';import {join} from 'node:path';import {randomUUID} from 'node:crypto';import {existsSync,mkdirSync,symlinkSync} from 'node:fs';
import {temporaryDatabase} from '../support/database';import {Viewers} from '../../src/infrastructure/sqlite/viewers';import {Services} from '../../src/infrastructure/sqlite/services';import {DisplayPreference} from '../../src/infrastructure/sqlite/display';import {SqliteLaunchJournal} from '../../src/infrastructure/sqlite/launch-journal';import {ManagedLaunchCoordinator} from '../../src/application/launch-coordinator';import {LaunchIdSchema,ok,fail,type Display} from '../../src/domain/contracts';import type {WindowSupervisor,LaunchInput} from '../../src/application/ports/playback';import {dispatch,type Handlers} from '../../src/main/ipc';
import {browserAdapters,defaultBrowser} from '../../src/infrastructure/playback/browsers';
const edge={...browserAdapters.edge,findExecutable:()=>'fixture-edge'};
const chrome={...browserAdapters.chrome,findExecutable:()=>'fixture-chrome'};
test('WIN-01 actual journal recovers interrupted launch and commits terminal state without evidence',async()=>{
 const t=temporaryDatabase();
 try{const now=()=>1800000000000;const v=new Viewers(t.db,now),s=new Services(t.db,now),j=new SqliteLaunchJournal(t.db);const alice=v.create('Alice');assert(alice.ok);const set=await v.resolve([alice.value.id]);assert(set.ok);assert(v.confirm(set.value.id).ok);
  const c=s.command('netflix',join(t.file,'..','profiles'),edge);assert(c.ok);
 const input:LaunchInput={serviceId:'netflix',setId:set.value.id,profileId:c.value.profileId,command:c.value.command,display:null};const stale=LaunchIdSchema.parse(randomUUID());j.begin(stale,input,now());
 const effects:string[]=[];const sup:WindowSupervisor={listCandidateWindows:async()=>[],spawnProvider:async(_cmd,launchId)=>{effects.push('spawn');return ok({launchId,pid:12});},awaitOwnedWindow:async()=>fail('UNSUPPORTED','No ownership proof'),placeOwnedWindow:async()=>{effects.push('place');return ok(null);},requestCloseOwnedWindow:async()=>{effects.push('close');return ok(null);},observeOwnedWindowClosed:async()=>{effects.push('observe');return ok(null);}};
 const launch=LaunchIdSchema.parse(randomUUID());const coord=new ManagedLaunchCoordinator(sup,j,{hide:()=>effects.push('hide'),restore:()=>effects.push('restore'),notify:()=>{}},{clock:{nowMs:now},id:()=>launch,windowMs:100,closeMs:100});
 const result=await coord.start(input);assert(!result.ok);assert.equal(coord.status().manualClose,true);assert.deepEqual(effects,['spawn','restore']);
 assert.deepEqual(t.db.prepare('SELECT state FROM launch_session WHERE id=?').get(stale),{state:'interrupted'});assert.deepEqual(t.db.prepare('SELECT state FROM launch_session WHERE id=?').get(launch),{state:'failed'});
 assert.deepEqual(t.db.prepare('SELECT state FROM launch_transition WHERE launch_id=? ORDER BY seq').all(launch),[{state:'preparing'},{state:'waiting_window'},{state:'restoring'},{state:'failed'}]);
 assert.deepEqual(t.db.prepare('SELECT count(*) AS n FROM playback_event').get(),{n:0});
 }finally{t.cleanup();}
});
test('CORE-02 service settings and display fallback remain safe and persist',async()=>{
 const t=temporaryDatabase();try{const s=new Services(t.db);assert.equal(s.list().filter(x=>x.enabled).length,6);assert(s.list().every(x=>x.launch==='unverified'));
  const c=s.command('netflix',join(t.file,'..','profiles'),edge);assert(c.ok);const d=s.command('netflix',join(t.file,'..','profiles'),edge);assert(d.ok);assert.equal(c.value.profileId,d.value.profileId);assert.deepEqual(c.value.command.args,d.value.command.args);
  assert(!s.configure({id:'steam',enabled:true,region:null,tier:null}).ok);assert(s.configure({id:'netflix',enabled:false,region:'US',tier:'standard'}).ok);assert(!s.command('netflix',join(t.file,'..','profiles'),edge).ok);assert.equal(new Services(t.db).list().find(x=>x.id==='netflix')?.tier,'standard');
 const handlers={'service.configure':(input:Parameters<Services['configure']>[0])=>s.configure(input)} as unknown as Handlers;assert(!(await dispatch(handlers,'service.configure',{id:'netflix',enabled:true,region:null,tier:null,url:'file:///bad'},true)).ok);
 const primary:Display={id:'1',label:'Monitor',x:0,y:0,width:1920,height:1080,primary:true};const projector:Display={...primary,id:'2',label:'Projector',primary:false,x:1920};
 const p=new DisplayPreference(t.db);assert(p.get([primary]).fallback);assert(p.select('2',[primary,projector]).ok);assert.equal(p.get([primary]).selected,null);assert.equal(p.get([primary,{...projector,id:'3'}]).selected?.id,'3');assert.equal(p.get([primary,{...projector,id:'3'},{...projector,id:'4'}]).selected,null);
 }finally{t.cleanup();}
});
test('platform browser defaults keep Windows Edge and Linux Chrome separate',()=>{
 assert.equal(defaultBrowser('win32'),browserAdapters.edge);
 assert.equal(defaultBrowser('linux'),browserAdapters.chrome);
 assert.equal(defaultBrowser('darwin'),null);
 const t=temporaryDatabase();
 try{
  const s=new Services(t.db),root=join(t.file,'..','profiles'),existingEdge=randomUUID();
  t.db.prepare('INSERT INTO service_profile_reference(id,service_id,browser_kind,profile_directory_ref,created_at_ms) VALUES(?,?,?,?,?)').run(existingEdge,'netflix','edge','netflix',1);
  const missing=s.command('netflix',root,{...chrome,findExecutable:()=>null});
  assert(!missing.ok);assert.equal(missing.error.message,'Google Chrome not installed');assert(!existsSync(root));
  const e=s.command('netflix',root,edge),c=s.command('netflix',root,chrome);
  assert(e.ok&&c.ok);
  const args=(dir:string)=>['--app=https://www.netflix.com/','--user-data-dir='+dir,'--no-first-run','--no-default-browser-check'];
  assert.deepEqual(e.value.command,{executable:'fixture-edge',args:args(join(root,'netflix'))});
  assert.deepEqual(c.value.command,{executable:'fixture-chrome',args:args(join(root,'chrome-netflix'))});
  assert.equal(e.value.profileId,existingEdge);
  assert.notEqual(c.value.profileId,existingEdge);
  assert.deepEqual(new Services(t.db).command('netflix',root,chrome),c);
  assert.deepEqual(t.db.prepare('SELECT browser_kind,profile_directory_ref FROM service_profile_reference WHERE service_id=? ORDER BY browser_kind').all('netflix'),[
   {browser_kind:'chrome',profile_directory_ref:'chrome-netflix'},{browser_kind:'edge',profile_directory_ref:'netflix'},
  ]);
  t.db.prepare('UPDATE service_profile_reference SET enabled=0 WHERE id=?').run(c.value.profileId);
  const disabled=s.command('netflix',root,chrome);assert(!disabled.ok);assert.equal(disabled.error.code,'UNAVAILABLE');
  assert.deepEqual(s.command('netflix',root,edge),e);
 }finally{t.cleanup();}
});
test('browser profiles refuse linked directories and unexpected stored references',()=>{
 const t=temporaryDatabase();
 try{
  const s=new Services(t.db),root=join(t.file,'..','profiles'),other=join(t.file,'..','outside-profile');
  mkdirSync(root);mkdirSync(other);
  symlinkSync(other,join(root,'chrome-netflix'),process.platform==='win32'?'junction':'dir');
  const linked=s.command('netflix',root,chrome);assert(!linked.ok);assert.equal(linked.error.code,'INVALID_INPUT');
  assert.equal(t.db.prepare('SELECT id FROM service_profile_reference WHERE browser_kind=?').get('chrome'),undefined);
  t.db.prepare('INSERT INTO service_profile_reference(id,service_id,browser_kind,profile_directory_ref,created_at_ms) VALUES(?,?,?,?,?)').run(randomUUID(),'netflix','chrome','netflix',1);
  const invalid=s.command('netflix',root,chrome);assert(!invalid.ok);assert.equal(invalid.error.message,'Unsafe profile reference');
  assert(!existsSync(join(root,'netflix')));
 }finally{t.cleanup();}
});
