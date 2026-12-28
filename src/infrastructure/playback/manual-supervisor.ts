import {spawn} from 'node:child_process';
import {fail,ok,type LaunchId,type Display} from '../../domain/contracts';
import type {WindowSupervisor,LaunchCommand,SpawnContext,OwnedWindow,WindowCandidate} from '../../application/ports/playback';
// Until window ownership can be proved, admit normal browser launch only.
// Never derive ownership from spawn PID, titles or elapsed time.
export class ManualSupervisor implements WindowSupervisor{
 async listCandidateWindows():Promise<readonly WindowCandidate[]>{return [];}
 async spawnProvider(command:LaunchCommand,launchId:LaunchId){
   if(process.platform!=='win32'&&process.platform!=='linux')return fail('UNSUPPORTED','Browser launch requires Windows or Linux');
  return new Promise<import('../../domain/contracts').Result<SpawnContext>>(resolve=>{
   try{const child=spawn(command.executable,[...command.args],{shell:false,detached:true,stdio:'ignore',windowsHide:false});child.once('error',()=>resolve(fail('IO_ERROR','Browser invocation failed')));child.once('spawn',()=>{child.unref();resolve(ok({launchId,pid:child.pid??null}));});}catch{resolve(fail('IO_ERROR','Browser invocation failed'));}
  });
 }
 async awaitOwnedWindow(_ctx:SpawnContext,_before:readonly WindowCandidate[],_deadline:number,_signal:AbortSignal){return fail('UNSUPPORTED','Window ownership unverified. Close the browser manually.');}
 async placeOwnedWindow(_w:OwnedWindow,_d:Display){return fail('UNSUPPORTED','Placement unverified');}
 async requestCloseOwnedWindow(_w:OwnedWindow){return fail('UNSUPPORTED','Close manually');}
 async observeOwnedWindowClosed(_w:OwnedWindow,_deadline:number,_signal:AbortSignal){return fail('UNSUPPORTED','Window closure unverified');}
}
