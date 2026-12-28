import type {SqliteDatabase} from './driver';
import {z} from 'zod';
import {OfferEvidenceSchema,WorkSummarySchema} from '../../domain/catalog';
import {fail,ok,type Clock,type Result} from '../../domain/contracts';
import type {CatalogPage,CatalogQuery,CatalogSource} from '../../application/ports/catalog-source';

const day=86_400_000, week=7*day;
const pageSchema=z.strictObject({works:z.array(WorkSummarySchema).max(500),offers:z.array(OfferEvidenceSchema).max(2000),nextCursor:z.string().min(1).max(1000).nullable(),complete:z.boolean()}).refine(p=>p.complete ? p.nextCursor===null : p.nextCursor!==null);
const replySchema=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('page'),page:pageSchema}),
 z.strictObject({kind:z.literal('error'),reason:z.enum(['transient','auth','limited']),retryAfterMs:z.number().int().nonnegative().max(30*day).optional()}),
]);
export type CatalogRefreshOptions={creditLimit:number;windowMs:number;ttlMs:number;retentionMs?:number;
 discoverySpacingMs?:number;maxRetries?:number;timeoutMs?:number};
export type CatalogRefreshValue={page:CatalogPage|null;status:'fresh'|'partial'|'stale'|'unavailable';retainedStale?:boolean;reason?:string;nextDueAtMs?:number};
type State={last_success_at_ms:number|null;next_due_at_ms:number;continuation_json:string|null;state:string;diagnostics_json:string};
type Cache={response_json:string;fresh_until_ms:number;retention_until_ms:number|null};
const merge=<T extends {id:string}>(old:T[],next:T[])=>[...new Map([...old,...next].map(item=>[item.id,item])).values()];
const normalize=(query:CatalogQuery):CatalogQuery|null=>{
 if(!query || typeof query.scope!=='string'||typeof query.term!=='string'||!['discover','search','detail'].includes(query.kind)||!(query.cursor===null||typeof query.cursor==='string'))return null;
 const scope=query.scope.trim().replace(/\s+/g,' '),term=query.term.trim().replace(/\s+/g,' ');
 if(!scope||scope.length>160||term.length>500||(query.cursor!==null&&(!query.cursor.length||query.cursor.length>1000)))return null;
 return {scope,kind:query.kind,term,cursor:query.cursor};
};
/** Explicit calls only: constructing this coordinator never contacts a provider. One credit is reserved per page. */
export class CatalogRefreshCoordinator {
 private readonly flights=new Map<string,{cursor:string|null;task:Promise<Result<CatalogRefreshValue>>}>();
 private busy=false;
  constructor(private readonly db:SqliteDatabase,private readonly source:CatalogSource,private readonly clock:Clock,private readonly options:CatalogRefreshOptions){
   if(!source.name||source.name.length>160||!Number.isSafeInteger(options.creditLimit)||options.creditLimit<0||
    ![options.windowMs,options.ttlMs,options.retentionMs??Math.max(week,options.ttlMs),
     options.discoverySpacingMs??day,options.maxRetries??5,options.timeoutMs??15_000].every(x=>Number.isSafeInteger(x)&&x>0)||
    (options.retentionMs??Infinity)<options.ttlMs||(options.timeoutMs??15_000)>60_000)
    throw new Error('Invalid catalog configuration');
  }
 /** A future approved adapter may call this on a slow pulse. Do not backfill missed slots. */
 discoverDue(scopes:readonly string[]):Promise<Result<CatalogRefreshValue>> {
  if(scopes.length>32||scopes.some(s=>typeof s!=='string'||!s.trim()||s.length>160))
   return Promise.resolve(fail('INVALID_INPUT','Invalid discovery scopes'));
  const sorted=[...new Set(scopes.map(s=>s.trim().replace(/\s+/g,' ')))].sort();
  if(!sorted.length)return Promise.resolve(ok({page:null,status:'unavailable',reason:'no_connected_scope'}));
  const now=this.clock.nowMs();
  if(!Number.isSafeInteger(now)||now<0)return Promise.resolve(fail('INVALID_INPUT','Invalid clock'));
  const scope=sorted[Math.floor((now%week)*sorted.length/week)];
  return this.refresh({scope,kind:'discover',term:'',cursor:null});
 }
 refresh(input:CatalogQuery):Promise<Result<CatalogRefreshValue>> {
  const query=normalize(input);
  if(!query)return Promise.resolve(fail('INVALID_INPUT','Invalid catalog query'));
  const key=JSON.stringify([this.source.name,query.scope,query.kind,query.term]);
   const existing=this.flights.get(key); if(existing&&existing.cursor===query.cursor)return existing.task;
  if(this.busy)return Promise.resolve(fail('BUSY','Catalog coordinator is busy',true));
  this.busy=true;
   const task=this.run(key,query).finally(()=>{this.flights.delete(key);this.busy=false;}); this.flights.set(key,{cursor:query.cursor,task}); return task;
 }
 private async run(key:string,query:CatalogQuery):Promise<Result<CatalogRefreshValue>> {
  const now=this.clock.nowMs(); if(!Number.isSafeInteger(now)||now<0)return fail('INVALID_INPUT','Invalid clock');
   this.db.prepare('DELETE FROM catalog_cache WHERE source_name=? AND retention_until_ms<=?').run(this.source.name,now);
   const cache=this.db.prepare('SELECT response_json,fresh_until_ms,retention_until_ms FROM catalog_cache WHERE cache_key=?').get(key) as Cache|undefined;
  let previous:CatalogPage|null=null,retainedStale=false;
  if(cache){try {const stored=JSON.parse(cache.response_json);const parsed=pageSchema.safeParse(stored.page??stored); if(parsed.success){previous=parsed.data;retainedStale=stored.retainedStale===true;}}catch { /* corrupt cache is ignored */ }}
  const fallback=(reason:string,due?:number):Result<CatalogRefreshValue>=>ok({page:previous,status:previous?'stale':'unavailable',reason,nextDueAtMs:due});
  if(previous&&cache!.fresh_until_ms>now&&query.cursor===null&&previous.complete)return ok({page:previous,status:'fresh',retainedStale});
  const stateKey=key;
  const state=this.db.prepare('SELECT * FROM catalog_refresh_state WHERE source_name=? AND scope_key=?').get(this.source.name,stateKey) as State|undefined;
  if(state && state.state==='auth_required')return fallback('auth_required');
  if(state && state.next_due_at_ms>now && (state.state!=='idle'||query.kind==='discover'))return fallback(state.state==='idle'?'scheduled':state.state,state.next_due_at_ms);
   let cursor:string|null=null;
   if(previous&&state?.continuation_json){try {const c=JSON.parse(state.continuation_json); if(typeof c==='string'&&c.length<=1000)cursor=c;}catch { /* corrupt state is ignored */ }}
   if(query.cursor!==null&&query.cursor!==cursor)return fail('INVALID_INPUT','Stale catalog cursor');
   const proposedStart=Math.floor(now/this.options.windowMs)*this.options.windowMs;
   const discoveryKey='__discovery_spacing__', pauseKey='__source_pause__';
  this.db.exec('BEGIN IMMEDIATE');
   try {
    const paused=this.db.prepare('SELECT state,next_due_at_ms FROM catalog_refresh_state WHERE source_name=? AND scope_key=?')
     .get(this.source.name,pauseKey);
    if(paused&&(paused.state==='auth_required'||Number(paused.next_due_at_ms)>now)){
     this.db.exec('COMMIT');return fallback(String(paused.state),Number(paused.next_due_at_ms));
    }
   if(query.kind==='discover'){
    const spacing=this.db.prepare('SELECT next_due_at_ms FROM catalog_refresh_state WHERE source_name=? AND scope_key=?').get(this.source.name,discoveryKey) as {next_due_at_ms:number}|undefined;
    if(spacing&&spacing.next_due_at_ms>now){this.db.exec('COMMIT');return fallback('scheduled',spacing.next_due_at_ms);}
   }
    const active=this.db.prepare(`SELECT window_start_at_ms,window_end_at_ms FROM catalog_quota_window
     WHERE source_name=? AND window_end_at_ms>? ORDER BY window_end_at_ms DESC LIMIT 1`).get(this.source.name,now);
    if(active&&Number(active.window_start_at_ms)>now){
     this.db.exec('COMMIT');return fallback('clock_regressed',Number(active.window_end_at_ms));
    }
    const windowStart=active?Number(active.window_start_at_ms):proposedStart;
    const windowEnd=active?Number(active.window_end_at_ms):proposedStart+this.options.windowMs;
    this.db.prepare(`INSERT INTO catalog_quota_window VALUES (?,?,?,?,?) ON CONFLICT(source_name,window_start_at_ms) DO NOTHING`).run(this.source.name,windowStart,windowEnd,0,this.options.creditLimit);
   // A lowered limit applies immediately; raising a limit never changes an existing window.
   const quota=this.db.prepare('SELECT credits_reserved,configured_credit_limit FROM catalog_quota_window WHERE source_name=? AND window_start_at_ms=?').get(this.source.name,windowStart) as {credits_reserved:number;configured_credit_limit:number};
   if(quota.credits_reserved>=Math.min(quota.configured_credit_limit,this.options.creditLimit)){
    this.saveState(stateKey,state?.last_success_at_ms??null,windowEnd,state?.continuation_json??null,'quota_exhausted',state?.diagnostics_json??'{}');
    this.db.exec('COMMIT');return fallback('quota_exhausted',windowEnd);
   }
   this.db.prepare('UPDATE catalog_quota_window SET credits_reserved=credits_reserved+1 WHERE source_name=? AND window_start_at_ms=?').run(this.source.name,windowStart);
   this.saveState(stateKey,state?.last_success_at_ms??null,now+60_000,state?.continuation_json??null,'running',state?.diagnostics_json??'{}');
   if(query.kind==='discover')this.saveState(discoveryKey,null,now+(this.options.discoverySpacingMs??day),null,'idle','{}');
   this.db.exec('COMMIT');
  } catch(error){this.db.exec('ROLLBACK');throw error;}
   let reply:unknown;
   const controller=new AbortController();
   let timer:ReturnType<typeof setTimeout>|undefined;
   try {
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>{
     controller.abort();resolve({kind:'error',reason:'transient'});
    },this.options.timeoutMs??15_000);});
    reply=await Promise.race([this.source.fetch({...query,cursor},controller.signal),timeout]);
   } catch {reply={kind:'error',reason:'transient'};}
   finally {clearTimeout(timer);}
  const parsed=replySchema.safeParse(reply);
  if(!parsed.success||parsed.data.kind==='error'||(parsed.data.kind==='page'&&parsed.data.page.offers.some(offer=>offer.source!==this.source.name))){
   const error=parsed.success&&parsed.data.kind==='error'?parsed.data:{kind:'error' as const,reason:'transient' as const};
   let attempts=0; try {attempts=JSON.parse(state?.diagnostics_json??'{}').attempts??0;}catch { /* reset */ }
   attempts=Number.isSafeInteger(attempts)&&attempts>=0?Math.min(attempts+1,100):1;
   // Stable jitter spreads different sources and attempts without introducing a random dependency.
   let hash=0; for(const char of `${this.source.name}:${attempts}`)hash=(Math.imul(hash,31)+char.charCodeAt(0))>>>0;
   const delay=Math.max(error.retryAfterMs??0,Math.floor(Math.min(day,60_000*2**Math.min(attempts-1,10))*(0.8+(hash%401)/1000)));
   const status=error.reason==='auth'?'auth_required':attempts>=(this.options.maxRetries??5)?'failed':'backoff';
    const due=status==='failed'?now+week:now+delay;
    this.saveState(stateKey,state?.last_success_at_ms??null,due,state?.continuation_json??null,status,JSON.stringify({attempts,reason:error.reason}));
    if(error.reason==='auth'||error.reason==='limited')this.saveState(pauseKey,null,due,null,status,'{}');
   return fallback(status,due);
  }
  const received=parsed.data.page;
  const page:CatalogPage={works:merge(previous?.works??[],received.works),offers:merge(previous?.offers??[],received.offers),nextCursor:received.nextCursor,complete:received.complete};
  if(page.works.length>500||page.offers.length>2000){
   const due=now+day;
   this.saveState(stateKey,state?.last_success_at_ms??null,due,state?.continuation_json??null,'failed',JSON.stringify({reason:'cache_capacity'}));
   return fallback('cache_capacity',due);
  }
  const workIds=new Set(received.works.map(work=>work.id)),offerIds=new Set(received.offers.map(offer=>offer.id));
  retainedStale=!!previous&&(previous.works.some(work=>!workIds.has(work.id))||previous.offers.some(offer=>!offerIds.has(offer.id)));
  this.db.exec('BEGIN IMMEDIATE');
  try {
    // Do not extend the lifetime of retained older data on a partial refresh.
    const retention=now+(this.options.retentionMs??Math.max(week,this.options.ttlMs));
    const oldExpiry=cache?.retention_until_ms;
    this.db.prepare(`INSERT INTO catalog_cache VALUES (?,?,?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET fetched_at_ms=excluded.fetched_at_ms,fresh_until_ms=excluded.fresh_until_ms,retention_until_ms=excluded.retention_until_ms,response_json=excluded.response_json`)
     .run(key,this.source.name,now,now+this.options.ttlMs,retainedStale&&oldExpiry?Math.min(retention,oldExpiry):retention,JSON.stringify({page,retainedStale}));
   this.saveState(stateKey,now,query.kind==='discover'?now+(received.complete?week:(this.options.discoverySpacingMs??day)):now,received.nextCursor===null?null:JSON.stringify(received.nextCursor),'idle','{}');
   this.db.exec('COMMIT');
  } catch(error){this.db.exec('ROLLBACK');throw error;}
  return ok({page,status:received.complete?'fresh':'partial',retainedStale});
 }
 private saveState(key:string,last:number|null,due:number,cursor:string|null,state:string,diagnostics:string){
  this.db.prepare(`INSERT INTO catalog_refresh_state VALUES (?,?,?,?,?,?,?) ON CONFLICT(source_name,scope_key) DO UPDATE SET last_success_at_ms=excluded.last_success_at_ms,next_due_at_ms=excluded.next_due_at_ms,continuation_json=excluded.continuation_json,state=excluded.state,diagnostics_json=excluded.diagnostics_json`).run(this.source.name,key,last,due,cursor,state,diagnostics);
 }
}
