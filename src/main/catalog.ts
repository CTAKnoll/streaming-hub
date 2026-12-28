import {eligible} from '../domain/catalog';
import {fail,ok} from '../domain/contracts';
import {evaluateOffers} from '../domain/offer-evaluation';
import {Catalog} from '../infrastructure/sqlite/catalog';
import {SavedMedia} from '../infrastructure/sqlite/saved-media';
import {assertedHistory} from '../infrastructure/sqlite/asserted-history';
import {observedHistory,timelineSummary} from '../infrastructure/sqlite/observed-history';
import type {HistoryScope} from '../domain/catalog';
import type {SqliteDatabase} from '../infrastructure/sqlite/driver';
import type {Services} from '../infrastructure/sqlite/services';
import type {Viewers} from '../infrastructure/sqlite/viewers';
import type {Handlers} from './ipc';
import type {LaunchIntent} from '../application/ports/playback';
export type StartMedia=(input:Parameters<Handlers['launch.start']>[0],intent?:LaunchIntent)=>ReturnType<Handlers['launch.start']>;

type Channels='catalog.search'|'catalog.detail'|'watchlist.list'|'watchlist.change'|'continue.list'|'catalog.open'|
 'analytics.observed'|'analytics.asserted'|'analytics.summary';
export function catalogHandlers(db:SqliteDatabase,viewers:Viewers,services:Services,
 busy:()=>boolean,launch:StartMedia,now=Date.now):Pick<Handlers,Channels> {
 const catalog=new Catalog(db,()=>services.list(),evaluateOffers,now);
 const saved=new SavedMedia(db,catalog,now);
 const current=(id:string)=>{
  const selection=viewers.current();
  return selection.ok&&selection.value.confirmed&&selection.value.set?.id===id;
 };
 const stale=()=>fail('INVALID_INPUT','Confirm the current viewers before using this list');
 const historyAllowed=(scope:HistoryScope)=>{
  const selection=viewers.current();
  return selection.ok&&selection.value.confirmed&&selection.value.set?.id===scope.setId&&
   (scope.kind==='exact'||selection.value.set.members.includes(scope.viewerId));
 };
 return {
  'catalog.search':({term,after})=>ok(catalog.search(term,after)),
  'catalog.detail':({workId,editionId})=>{
   const detail=catalog.detail(workId,editionId);
   return detail?ok(detail):fail('NOT_FOUND','Title not found');
  },
  'watchlist.list':({setId,after})=>current(setId)?ok(saved.watchlist(setId,after)):stale(),
  'watchlist.change':({setId,workId,saved:keep})=>{
   if(busy())return fail('BUSY','Return before changing Watch Later');
   if(!current(setId))return stale();
   return saved.change(setId,workId,keep)?ok(true):fail('NOT_FOUND','Title not found');
  },
  'continue.list':({setId,after})=>current(setId)?ok(saved.continuing(setId,after)):stale(),
  'analytics.observed':({scope,after})=>historyAllowed(scope)?ok(observedHistory(db,scope,after,now())):stale(),
  'analytics.summary':({scope})=>historyAllowed(scope)?ok(timelineSummary(db,scope,now())):stale(),
  'analytics.asserted':({scope,after})=>historyAllowed(scope)?ok(assertedHistory(db,scope,after)):stale(),
  'catalog.open':({setId,workId,editionId,offerId,acceptAdditionalCost,resume})=>{
   if(busy())return fail('BUSY','A launch is already active');
   if(!current(setId))return stale();
   const offer=catalog.card(workId,editionId)?.offers.find(o=>o.offerId===offerId&&eligible(o));
   if(!offer)return fail('UNAVAILABLE','This offer is no longer available for launch');
   if(offer.cost==='additional'&&!acceptAdditionalCost)
    return fail('INVALID_INPUT','Acknowledge that this offer may cost extra');
   // No provider has verified a direct-link capability. No source URL is read or passed
   // to the launch boundary. Only the existing service homepage/profile is used.
   const intent:LaunchIntent={workId,editionId:editionId??offer.editionId,timelineId:null,positionMs:null};
   if(resume){
    const stored=saved.continuing(setId,null,resume.scopeWorkId).items[0]?.progress.intended;
    if(!stored||stored.workId!==workId||stored.editionId!==editionId||stored.positionMs!==resume.positionMs)
     return fail('UNAVAILABLE','Saved target changed. Reopen Continue Watching.');
    const timeline=db.prepare('SELECT timeline_id FROM resume_pointer WHERE viewer_set_id=? AND scope_work_id=?').get(setId,resume.scopeWorkId)?.timeline_id;
    // A work-level position cannot be transferred to an unaligned provider cut.
    if(intent.editionId!==editionId&&!db.prepare('SELECT 1 FROM media_edition WHERE id=? AND timeline_id=?').get(intent.editionId,timeline??null))
     return fail('UNAVAILABLE','This edition has no confirmed alignment to the saved position.');
    intent.timelineId=typeof timeline==='string'?timeline:null;intent.positionMs=stored.positionMs;
   }
   return launch({serviceId:offer.serviceId},intent);
  },
 };
}
