import {fail, ok, type Display, type LaunchId, type Result} from '../../src/domain/contracts';
import type {LaunchCommand, OwnedWindow, SpawnContext, WindowCandidate, WindowSupervisor} from '../../src/application/ports/playback';
import {provesNewWindow, stillOwned, type WindowIdentityEvidence} from '../../src/infrastructure/playback/ownership';

export type ScriptEvent = {afterMs:number; type:'appear'; evidence:WindowIdentityEvidence} | {afterMs:number; type:'close'; handle:string} | {afterMs:number; type:'displayLost'; displayId:string};
/** Deterministic fixture: elapsed times are relative to construction, not an OS implementation. */
export class ScriptedWindowSupervisor implements WindowSupervisor {
  readonly effects: string[] = [];
  private windows = new Map<string, WindowIdentityEvidence>();
  private lostDisplays = new Set<string>();
  private issued = new WeakMap<OwnedWindow, WindowIdentityEvidence>();
  private time=0;
  private events:ScriptEvent[];
  constructor(before: readonly WindowIdentityEvidence[] = [], events: readonly ScriptEvent[] = [], private readonly spawnPid: number | null = 1) {
    for (const e of before) this.windows.set(e.candidate.handle, e);
    this.events=events.map(e=>structuredClone(e)).sort((a,b)=>a.afterMs-b.afterMs);
  }
  advance(ms:number):void {this.advanceTo(this.time+ms);}
  private advanceTo(end:number):void {
    while(this.events.length && this.events[0].afterMs<=end){
      const e=this.events.shift()!;
      if(e.type==='appear')this.windows.set(e.evidence.candidate.handle,e.evidence);
      else if(e.type==='close')this.windows.delete(e.handle);
      else this.lostDisplays.add(e.displayId);
    }
    this.time=end;
  }
  dispose():void {this.events=[];}
  async listCandidateWindows(): Promise<readonly WindowCandidate[]> { return [...this.windows.values()].map(e => ({...e.candidate})); }
  async spawnProvider(_command: LaunchCommand, launchId: LaunchId): Promise<Result<SpawnContext>> { this.effects.push('spawn'); return ok({launchId,pid:this.spawnPid}); }
  private async wait(deadlineMs:number, signal:AbortSignal, check:()=>Result<OwnedWindow | null>):Promise<Result<OwnedWindow>> {
    const end=this.time+Math.max(0,deadlineMs);
    while(true){
      if(signal.aborted)return fail('CANCELLED','Window wait cancelled');
      this.advance(0);const result=check();
      if(!result.ok)return result;
      if(result.value)return ok(result.value);
      if(this.time>=end)return fail('UNAVAILABLE','Window wait timed out',true);
      this.advanceTo(Math.min(end,this.events[0]?.afterMs??end));
    }
  }
  async awaitOwnedWindow(context: SpawnContext, before: readonly WindowCandidate[], deadlineMs:number, signal:AbortSignal):Promise<Result<OwnedWindow>> {
    return this.wait(deadlineMs, signal, () => {
      const newWindows = [...this.windows.values()].filter(e => !before.some(w => w.handle === e.candidate.handle && w.pid === e.candidate.pid && w.processStart === e.candidate.processStart));
      const proven = newWindows.filter(e => provesNewWindow(e, context.launchId, before));
      if (proven.length > 1 || (newWindows.length > 0 && proven.length === 0)) return fail('AMBIGUOUS','Window ownership is ambiguous');
      if (!proven.length) return ok(null);
      const evidence = proven[0]; const window:OwnedWindow = {candidate:{...evidence.candidate},proof:evidence.independentLaunchProof!};
      this.issued.set(window, evidence); return ok(window);
    });
  }
  private verified(window:OwnedWindow):boolean { const e = this.issued.get(window); return !!e && stillOwned(e,this.windows.get(e.candidate.handle)) && window.proof === e.independentLaunchProof && window.candidate.handle === e.candidate.handle && window.candidate.pid === e.candidate.pid && window.candidate.processStart === e.candidate.processStart; }
  async placeOwnedWindow(window:OwnedWindow, display:Display):Promise<Result<null>> { if (!this.verified(window)) return fail('AMBIGUOUS','Window identity changed'); if (this.lostDisplays.has(display.id)) return fail('UNAVAILABLE','Display unavailable'); this.effects.push(`place:${window.candidate.handle}:${display.id}`); return ok(null); }
  async requestCloseOwnedWindow(window:OwnedWindow):Promise<Result<null>> { if (!this.verified(window)) return fail('AMBIGUOUS','Window identity changed'); this.effects.push(`close:${window.candidate.handle}`); return ok(null); }
  async observeOwnedWindowClosed(window:OwnedWindow, deadlineMs:number, signal:AbortSignal):Promise<Result<null>> {
    const original = this.issued.get(window); if (!original) return fail('AMBIGUOUS','Unknown window');
    const end=this.time+Math.max(0,deadlineMs);
    while(true){
      if(signal.aborted)return fail('CANCELLED','Close wait cancelled');
      this.advance(0);
      const current=this.windows.get(original.candidate.handle);
      if(!current)return ok(null);
      if(!this.verified(window))return fail('AMBIGUOUS','Window identity changed');
      if(this.time>=end)return fail('UNAVAILABLE','Close wait timed out',true);
      this.advanceTo(Math.min(end,this.events[0]?.afterMs??end));
    }
  }
}
