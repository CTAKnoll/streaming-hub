import {fail,ok,type Clock,type LaunchId,type LaunchStatus,type Result,type State} from '../domain/contracts';
import type {Dashboard,LaunchCoordinator,LaunchInput,LaunchJournal,OwnedWindow,WindowSupervisor} from './ports/playback';

type Active = {id:LaunchId; abort:AbortController; window?:OwnedWindow; closeRequested:boolean; finished:boolean};
export class ManagedLaunchCoordinator implements LaunchCoordinator {
 private active:Active|null=null;
 private storageFault=false;
 private current:LaunchStatus={id:null,state:'idle',message:'Ready',manualClose:false};
 constructor(private supervisor:WindowSupervisor,private journal:LaunchJournal,private dashboard:Dashboard,private options:{clock:Clock;id:()=>LaunchId;windowMs:number;closeMs:number}) { this.journal.recover(this.options.clock.nowMs()); }
 status():LaunchStatus {return {...this.current};}
 private set(a:Active,state:Exclude<State,'idle'|'preparing'>,message:string,manualClose=false):void {this.journal.transition(a.id,state,this.options.clock.nowMs(),message.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/_$/,''));this.current={id:a.id,state,message,manualClose};try{this.dashboard.notify(this.status());}catch{}}
 private live(a:Active):boolean{return this.active===a&&!a.finished;}
 private finish(a:Active,state:'completed'|'failed'|'interrupted',message:string,manualClose:boolean):boolean {
  if(!this.live(a))return false; a.finished=true;a.abort.abort();
  let restored=true;
  try {this.set(a,'restoring','Restoring dashboard',manualClose);} catch {this.storageFault=true;this.current={id:a.id,state:'restoring',message:'Lifecycle logging failed',manualClose};}
  try {this.dashboard.restore();} catch {restored=false;}
  try {
   if(this.storageFault)throw new Error('Lifecycle logging failed');
   this.set(a,restored?state:'interrupted',restored?message:'Dashboard restoration failed; reopen the hub',manualClose);
  } catch {this.storageFault=true;this.current={id:a.id,state:'interrupted',message:'Lifecycle logging failed; restart the hub before launching again',manualClose:true};try{this.dashboard.notify(this.status());}catch{}}
  finally {if(this.active===a)this.active=null;}
  return !this.storageFault&&restored;
 }
 private bounded<T>(promise:Promise<Result<T>>,ms:number,signal:AbortSignal):Promise<Result<T>> {
  return new Promise(resolve=>{let done=false;const finish=(v:Result<T>)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);resolve(v);};const cancel=()=>finish(fail('CANCELLED','Launch cancelled'));const timer=setTimeout(()=>finish(fail('UNAVAILABLE','Operation timed out',true)),Math.max(0,ms));signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();promise.then(finish,()=>finish(fail('INTERNAL','Supervisor operation failed')));});
 }
 async start(input:LaunchInput):Promise<Result<LaunchStatus>> {
  if(this.active)return fail('BUSY','A launch is already active');
  if(this.storageFault)return fail('IO_ERROR','Restart required after lifecycle logging failure');
  const a:Active={id:this.options.id(),abort:new AbortController(),closeRequested:false,finished:false};this.active=a;
  this.current={id:a.id,state:'preparing',message:'Preparing launch',manualClose:false};
  try {
   this.journal.begin(a.id,input,this.options.clock.nowMs());this.dashboard.notify(this.status());
   const snapshot=await this.bounded(this.supervisor.listCandidateWindows().then(ok),this.options.windowMs,a.abort.signal);if(!this.live(a))return fail('CANCELLED','Launch cancelled');if(!snapshot.ok){this.finish(a,'failed','Unable to inspect windows',false);return snapshot;}
   const before=snapshot.value;
   const spawned=await this.bounded(this.supervisor.spawnProvider(input.command,a.id),this.options.windowMs,a.abort.signal);if(!this.live(a))return fail('CANCELLED','Launch cancelled');
   if(!spawned.ok){this.finish(a,'failed','Could not confirm provider start; close browser manually if needed',true);return spawned;}
   this.set(a,'waiting_window','Waiting for provider window');
   const found=await this.bounded(this.supervisor.awaitOwnedWindow(spawned.value,before,this.options.windowMs,a.abort.signal),this.options.windowMs,a.abort.signal);
   if(!this.live(a))return fail('CANCELLED','Launch cancelled');
   if(!found.ok){this.finish(a,'failed','Unable to verify window; close browser manually if needed',true);return found;}
   a.window=found.value;
   if(input.display){const placed=await this.bounded(this.supervisor.placeOwnedWindow(a.window,input.display),this.options.windowMs,a.abort.signal);if(!this.live(a))return fail('CANCELLED','Launch cancelled');if(!placed.ok){this.finish(a,'failed','Window placement failed; close browser manually if needed',true);return placed;}}
   this.set(a,'active','Provider window active');this.dashboard.hide();
   void this.monitor(a);
   return ok(this.status());
  } catch {this.finish(a,'failed','Launch failed; close browser manually if needed',true);return fail('INTERNAL','Launch failed');}
 }
 private async monitor(a:Active):Promise<void> {
  try {const observed=await this.supervisor.observeOwnedWindowClosed(a.window!,2147483647,a.abort.signal);if(!this.live(a)||a.closeRequested)return;if(observed.ok)this.finish(a,'completed','Provider window closed',false);else if(observed.error.code!=='CANCELLED')this.finish(a,'interrupted','Window status unavailable; close browser manually if needed',true);}catch{if(!a.closeRequested)this.finish(a,'interrupted','Window status unavailable; close browser manually if needed',true);}
 }
 async return(id:LaunchId):Promise<Result<LaunchStatus>> {
  const a=this.active;if(!a||a.id!==id)return fail('NOT_FOUND','Launch is not active');
  if(a.closeRequested)return ok(this.status());a.closeRequested=true;
  if(!a.window || this.current.state !== 'active'){return this.finish(a,'interrupted','Launch cancelled; close browser manually if needed',true)?ok(this.status()):fail('IO_ERROR','Return could not be recorded');}
  try {this.set(a,'return_requested','Returning to dashboard');const requested=await this.bounded(this.supervisor.requestCloseOwnedWindow(a.window),this.options.closeMs,a.abort.signal);if(!this.live(a))return fail('CANCELLED','Launch cancelled');if(!requested.ok){this.finish(a,'interrupted','Unable to close window; close browser manually',true);return requested;}
   this.set(a,'waiting_close','Waiting for window to close');const closed=await this.bounded(this.supervisor.observeOwnedWindowClosed(a.window,this.options.closeMs,a.abort.signal),this.options.closeMs,a.abort.signal);if(!this.live(a))return fail('CANCELLED','Launch cancelled');if(!closed.ok){this.finish(a,'interrupted','Window remains open; close browser manually',true);return closed;}return this.finish(a,'completed','Provider window closed',false)?ok(this.status()):fail('IO_ERROR','Return could not be recorded');
  }catch{this.finish(a,'interrupted','Unable to close window; close browser manually',true);return fail('INTERNAL','Return failed');}
 }
 displayLost():void {const a=this.active;if(a)this.finish(a,'interrupted','Display lost; close browser manually if needed',true);}
}
