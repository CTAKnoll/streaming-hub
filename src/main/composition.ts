import {app,BrowserWindow,globalShortcut,ipcMain,screen} from 'electron';
import {join,dirname,resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {randomUUID} from 'node:crypto';import {mkdirSync,existsSync} from 'node:fs';
import {dispatch,registry,type Handlers} from './ipc';import {applyDisplay,displays} from './display-electron';
import {historyHandlers} from './history';
import {catalogHandlers,type StartMedia} from './catalog';
import {scheduleBackups} from './backup-schedule';
import {openDatabase} from '../infrastructure/sqlite/database';import {Services} from '../infrastructure/sqlite/services';import {Viewers} from '../infrastructure/sqlite/viewers';import {DisplayPreference} from '../infrastructure/sqlite/display';import {SqliteLaunchJournal} from '../infrastructure/sqlite/launch-journal';import {ManualSupervisor} from '../infrastructure/playback/manual-supervisor';import {defaultBrowser} from '../infrastructure/playback/browsers';import {ManagedLaunchCoordinator} from '../application/launch-coordinator';import {loadConfig,writeConfig} from '../infrastructure/config';import {readLegacyConfig} from '../infrastructure/legacy-config';import {fail,ok,LaunchIdSchema,type LaunchStatus} from '../domain/contracts';
export function compose(win:BrowserWindow,root:string,data:string,smoke:boolean){
 mkdirSync(data,{recursive:true});
 const configFile=join(data,'hub-config.json');const conf=loadConfig(configFile);if(!conf.ok)throw new Error(conf.error.message);
 if(!existsSync(configFile)&&!writeConfig(configFile,conf.value).ok)throw new Error('Cannot save hub configuration');
 const cfg=conf.value;const legacyFile=process.env.HTPC_CONFIG??join(app.isPackaged?dirname(process.execPath):root,'config.json');
 const legacy=smoke?ok(null):readLegacyConfig(legacyFile);if(!legacy.ok)throw new Error(legacy.error.message);
 const db=openDatabase(join(data,'hub.sqlite'));let disposed=false;
 try{
 const viewers=new Viewers(db),services=new Services(db),pref=new DisplayPreference(db), journal=new SqliteLaunchJournal(db);
 if(legacy.value&&!db.prepare("SELECT key FROM app_setting WHERE key='legacy.imported'").get()){
  const allowed=new Set(legacy.value.services);
  db.transaction(()=>{for(const service of services.list()){if(service.id!=='steam')services.configure({id:service.id,enabled:allowed.has(service.id),region:service.region,tier:service.tier});}db.prepare("INSERT INTO app_setting(key,value_json,updated_at_ms) VALUES('legacy.imported','true',?)").run(Date.now());})();
 }
 // Preserve default upstream Edge profiles if an approved legacy config exists.
 const browser=defaultBrowser();
 const location=db.prepare("SELECT value_json FROM app_setting WHERE key='profile.root'").get() as {value_json:string}|undefined;
 const legacyRoot=join(dirname(resolve(legacyFile)),'profiles'), managedRoot=join(resolve(data),'profiles');
 const profileRoot:unknown=location?JSON.parse(location.value_json):legacy.value&&browser?.id==='edge'?legacyRoot:managedRoot;
 if(profileRoot!==legacyRoot&&profileRoot!==managedRoot)throw new Error('Profile directory migration requires review');
 if(!location)db.prepare("INSERT INTO app_setting(key,value_json,updated_at_ms) VALUES('profile.root',?,?)").run(JSON.stringify(profileRoot),Date.now());
 const target=()=>pref.get(displays());
 let activeDisplay:string|null=null;let shortcut=false;
 const notify=(notice:{kind:'launch'|'selection'|'settings'|'display',id?:string})=>{if(!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('hub:change',notice);};
 let coordinator:ManagedLaunchCoordinator;
 function updateShortcut(s:LaunchStatus){
  const isLive=s.id!==null&&['preparing','waiting_window','active','return_requested','waiting_close','restoring'].includes(s.state);
  if(isLive&&!shortcut){shortcut=globalShortcut.register(cfg.input.returnShortcut,()=>{const id=coordinator.status().id;if(id)void coordinator.return(id);});}
  if(!isLive&&shortcut){globalShortcut.unregister(cfg.input.returnShortcut);shortcut=false;}
 }
 coordinator=new ManagedLaunchCoordinator(new ManualSupervisor(),journal,{
 hide(){if(!smoke&&!win.isDestroyed())win.hide();},
 restore(){if(!win.isDestroyed()){if(!smoke){if(coordinator.status().manualClose){if(!target().selected)applyDisplay(win,null);if(!win.isVisible())win.showInactive();return;}applyDisplay(win,target().selected);win.show();win.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Shift'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Shift'});}}},
 notify(s){updateShortcut(s);notify({kind:'launch',id:s.id??undefined});}
 },{clock:{nowMs:Date.now},id:()=>LaunchIdSchema.parse(randomUUID()),windowMs:cfg.launch.windowMs,closeMs:cfg.launch.closeMs});
 const busy=()=>['preparing','waiting_window','active','return_requested','waiting_close','restoring'].includes(coordinator.status().state);
 const notifySelection=<T extends {ok:boolean}>(v:T)=>{if(v.ok)notify({kind:'selection'});return v;};
 const start:StartMedia=({serviceId},intent)=>{
  if(busy())return fail('BUSY','A launch is already active');
  if(smoke)return fail('UNSUPPORTED','Launch disabled in smoke mode');
  const s=viewers.current();if(!s.ok||!s.value.confirmed||!s.value.set)return fail('INVALID_INPUT','Confirm viewers before launching');
  const c=services.command(serviceId,browser?.id==='edge'?profileRoot:managedRoot,browser);if(!c.ok)return c;
  const display=target().selected;activeDisplay=display?.id??null;
  return coordinator.start({serviceId,profileId:c.value.profileId,setId:s.value.set.id,command:c.value.command,display,intent});
 };
  const handlers:Handlers={
   ...historyHandlers(db,win,viewers,busy,()=>notify({kind:'selection'}),smoke),
   ...catalogHandlers(db,viewers,services,busy,start),
 'viewer.list':()=>viewers.list(),
 'viewer.create':({name})=>busy()?fail('BUSY','Return before editing viewers'):notifySelection(viewers.create(name)),
 'viewer.rename':({id,name})=>busy()?fail('BUSY','Return before editing viewers'):notifySelection(viewers.rename(id,name)),
 'viewer.archive':({id})=>busy()?fail('BUSY','Return before editing viewers'):notifySelection(viewers.archive(id)),
 'viewerSet.resolve':({members})=>busy()?fail('BUSY','Return before editing viewers'):viewers.resolve(members),
 'viewerSet.confirmCurrent':({id})=>busy()?fail('BUSY','Return before editing viewers'):notifySelection(viewers.confirm(id)),
 'viewerSet.getCurrent':()=>viewers.current(),
 'service.list':()=>ok(services.list()),
 'service.configure':(input)=>{if(busy())return fail('BUSY','Return before changing settings');const r=services.configure(input);if(r.ok)notify({kind:'settings'});return r;},
 'display.list':()=>ok(target()),
 'display.select':({id})=>{if(busy())return fail('BUSY','Return before changing display');const r=pref.select(id,displays());if(r.ok){if(!smoke)applyDisplay(win,r.value.selected);notify({kind:'display'});}return r;},
 'launch.start':start,
 'launch.return':({id})=>coordinator.return(id),'launch.status':()=>ok(coordinator.status())
 };
 const expected=pathToFileURL(join(root,'renderer','index.html')).href;
 for(const key of Object.keys(registry) as (keyof typeof registry)[]){
 ipcMain.handle(key,(event,input:unknown)=>{
  const frame=event.senderFrame,main=win.webContents.mainFrame;
  const trusted=!!frame&&event.sender===win.webContents&&frame.processId===main.processId&&frame.routingId===main.routingId&&frame.url===expected;
  return dispatch(handlers,key,input,trusted);
 });
 }
 const displayChange=()=>{const selection=target();if(busy()){if(activeDisplay&&!selection.displays.some(d=>d.id===activeDisplay))coordinator.displayLost();}else if(!smoke&&!selection.selected)applyDisplay(win,null);notify({kind:'display'});};
 screen.on('display-removed',displayChange);screen.on('display-added',displayChange);screen.on('display-metrics-changed',displayChange);
  const stopBackups=scheduleBackups(data,!smoke);
  return {initialDisplay:target().selected,dispose(){if(disposed)return;disposed=true;stopBackups();globalShortcut.unregisterAll();screen.removeListener('display-removed',displayChange);screen.removeListener('display-added',displayChange);screen.removeListener('display-metrics-changed',displayChange);for(const key of Object.keys(registry))ipcMain.removeHandler(key);db.close();}};
 }catch(error){db.close();throw error;}
}
