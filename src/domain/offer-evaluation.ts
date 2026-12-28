import type {OfferContext,OfferDecision,OfferEvidence,OfferEvaluator,OfferTarget} from './catalog';

const authority={listing:0,provider:1,verified_local:2} as const;
const negative=(e:OfferEvidence,now:number)=>e.evidence==='negative'||e.evidence==='expired'||
 e.evidence==='removed'||(e.expiresAtMs!==null&&e.expiresAtMs<=now);

// A missing optional scope is not a match to a known conflicting scope. It is
// less specific, and cannot establish access to an unknown entitlement.
function relevant(e:OfferEvidence,t:OfferTarget,c:OfferContext):boolean {
 return e.serviceId===c.serviceId&&e.region===c.region&&
  (e.workId===t.workId||e.workId===t.seriesId)&&
  (e.editionId===null||e.editionId===t.editionId)&&
  (e.contextId===null||e.contextId===c.contextId)&&
  (e.tier===null||c.tier===null||e.tier===c.tier)&&
  (e.addon===null||e.type==='addon'||c.addons.includes(e.addon))&&
  e.observedAtMs<=c.asOfMs&&e.receivedAtMs<=c.asOfMs&&e.evidence!=='unknown';
}

function specificity(e:OfferEvidence,t:OfferTarget):number {
 return (e.workId===t.workId?8:0)+(e.editionId!==null?4:0)+
  (e.contextId!==null?2:0)+(e.tier!==null?1:0)+(e.addon!==null?1:0);
}

export const evaluateOffers:OfferEvaluator=(target,context,evidence)=>{
 if(!context.connected)return [];
 const groups=new Map<string,OfferEvidence[]>();
 for(const e of evidence){
  if(!relevant(e,target,context))continue;
  // Public Plex catalog entries are not evidence of a personal library.
  if(e.serviceId==='plex'&&(e.type!=='local'||e.authority!=='verified_local'))continue;
  // A plan-specific denial cannot be applied when the plan is unknown.
  if(negative(e,context.asOfMs)&&((e.tier!==null&&context.tier===null)||
   (e.evidence==='negative'&&e.authority==='listing')))continue;
  const key=JSON.stringify([e.source,e.slot,e.type,e.addon]);
  const group=groups.get(key)??[];
  group.push(e); groups.set(key,group);
 }
 const decisions:OfferDecision[]=[];
 const effective=[...groups.values()].map(group=>{
  // Exact work/edition and entitlement scope precede authority, then recency.
  // Within equal scope and authority a later observation supersedes a denial.
  group.sort((a,b)=>specificity(b,target)-specificity(a,target)||
   authority[b.authority]-authority[a.authority]||b.observedAtMs-a.observedAtMs||
   b.receivedAtMs-a.receivedAtMs||Number(negative(b,context.asOfMs))-Number(negative(a,context.asOfMs))||
   a.id.localeCompare(b.id));
  return group[0];
 });
 for(const e of effective){
  const denied=negative(e,context.asOfMs);
  // A relevant authoritative negative may use a different slot than a broad listing.
  // Do not suppress a different purchase mechanism, add-on, or independently verified local copy.
  const blocked=!denied&&effective.some(n=>n!==e&&n.type===e.type&&n.addon===e.addon&&
   n.workId===target.workId&&n.authority!=='listing'&&negative(n,context.asOfMs)&&
   (n.editionId===null||n.editionId===target.editionId)&&
   (authority[n.authority]>authority[e.authority]||specificity(n,target)>specificity(e,target)||
    (authority[n.authority]===authority[e.authority]&&n.observedAtMs>=e.observedAtMs)));
  const stale=context.asOfMs-e.observedAtMs>context.staleAfterMs;
  const partial=e.workId!==target.workId||(target.editionId!==null&&e.editionId===null);
  const scoped=e.contextId!==null&&e.contextId===context.contextId;
  const tierKnown=e.tier!==null&&context.tier!==null&&e.tier===context.tier;
  const verified=e.authority!=='listing'&&scoped;
  let cost:OfferDecision['cost']=e.type==='rent'||e.type==='buy'||e.type==='addon'?'additional':
   e.type==='free'||e.type==='ads'?'free':e.type==='subscription'||e.type==='local'?'included':'unknown';
  let access:OfferDecision['access'];
  let reason:string;
  if(denied||blocked){access='inaccessible';reason='Scoped denial, removal or expiry';}
  else if(stale||partial||(e.tier!==null&&context.tier===null)||e.type==='unknown'||
   (e.type==='subscription'&&(!verified||!tierKnown))||
   (e.type==='local'&&e.authority!=='verified_local')){
   access='unverified';reason='Availability or applicable access is unverified';
  }else{access='confirmed';reason='Current relevant availability evidence';}
  if(access==='unverified'&&cost==='included')cost='unknown';
  decisions.push({offerId:e.id,serviceId:e.serviceId,editionId:e.editionId,access,cost,
   price:stale||partial||(e.tier!==null&&context.tier===null)||denied||blocked?null:e.price,reason,asOfMs:context.asOfMs});
 }
 return decisions.sort((a,b)=>a.offerId.localeCompare(b.offerId));
};
