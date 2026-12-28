export type ResumeTarget = {
  scopeWorkId: string; workId: string; timelineId: string; order: number | null; positionMs: number;
};
export function compareTargets(left:ResumeTarget,right:ResumeTarget):number|null {
  if(left.scopeWorkId!==right.scopeWorkId)return null;
  if(left.workId===right.workId)return left.timelineId===right.timelineId ? Math.sign(left.positionMs-right.positionMs) : null;
  if(left.order===null || right.order===null || left.order===right.order)return null;
  return Math.sign(left.order-right.order);
}
export function initialTarget(group:ResumeTarget|null, solo:readonly (ResumeTarget|null)[], beginning:ResumeTarget|null) {
  if(group)return {target:group,reason:'stored'} as const;
  let target:ResumeTarget|null=null;
  for(const member of solo){
    const candidate=member??beginning;
    if(!candidate)return {target:null,reason:'ambiguous'} as const;
    if(!target){target=candidate;continue;}
    const relation=compareTargets(candidate,target);
    if(relation===null)return {target:null,reason:'ambiguous'} as const;
    if(relation<0)target=candidate;
  }
  return {target:target??beginning,reason:target?'earliest_member':'beginning'} as const;
}
export type TerminalHint = {
  viewerSetId:string; workId:string; timelineId:string;
  /** Current intent token, e.g. last independent pointer transition. */
  intentId:string; kind:'ended'|'credits_reached'|'skip_credits'|'next_episode';
  nextWorkId?:string;
};
export function nearTail(positionMs:number|null,runtimeMs:number|null){
  return positionMs!==null&&runtimeMs!==null&&runtimeMs>0&&positionMs>0&&runtimeMs>=positionMs&&
    runtimeMs-positionMs<=Math.min(15000,Math.floor(runtimeMs/10));
}
export function suggestedTarget(input:{
  stored:ResumeTarget; viewerSetId:string; intentId:string; runtimeMs:number|null;
  next:{target:ResumeTarget;available:boolean|null}|null; hints:readonly TerminalHint[];
}) {
  const {stored,next,runtimeMs}=input;
  const stay={target:stored,reason:'resume',available:null} as const;
  // The caller must supply the known immediate chronological successor, even if unavailable.
  if(!next || stored.order===null || next.target.order===null || next.target.order<=stored.order ||
    next.target.scopeWorkId!==stored.scopeWorkId)return stay;
  const hint=input.hints.find(h=>h.viewerSetId===input.viewerSetId && h.intentId===input.intentId &&
    h.workId===stored.workId && h.timelineId===stored.timelineId && (h.kind!=='next_episode'||h.nextWorkId===next.target.workId));
  const near=nearTail(stored.positionMs,runtimeMs);
  return hint||near ? {target:{...next.target,positionMs:0},reason:hint?.kind??'near_tail',available:next.available} as const : stay;
}

export function seriesStatus(input:{
  episodes:readonly {releasedAtMs:number|null;class:'mainline'|'supplementary'|'unknown';started:boolean;completed:boolean}[];
  lifecycle:'ongoing'|'finished'|'unknown'; reliableCatalog:boolean; asOfMs:number;
  declaration?:{atMs:number;reliableReleaseScope:boolean};
}) {
  const required=input.episodes.filter(e=>e.class!=='supplementary');
  const released=required.filter(e=>e.releasedAtMs!==null&&e.releasedAtMs<=input.asOfMs);
  const declaration=input.declaration && input.declaration.atMs<=input.asOfMs ? input.declaration : undefined;
  const started=!!declaration||released.some(e=>e.started||e.completed);
  const uncertain=!input.reliableCatalog||input.lifecycle==='unknown'||required.some(e=>e.releasedAtMs===null)||
    (!!declaration&&!declaration.reliableReleaseScope);
  const accounted=(released.length>0||!!declaration) && released.every(e=>e.completed||
    (!!declaration?.reliableReleaseScope&&e.releasedAtMs!<=declaration.atMs));
  return {status:!started?'unseen':!accounted||uncertain?'in_progress':input.lifecycle==='finished'?'completed':'caught_up',
    uncertain,declared:!!declaration} as const;
}
