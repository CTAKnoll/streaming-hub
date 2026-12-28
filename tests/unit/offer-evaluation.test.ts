import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {evaluateOffers} from '../../src/domain/offer-evaluation';
import type {OfferEvidence,OfferTarget} from '../../src/domain/catalog';
import {CAT_NOW,catContext,catOffer,catWork} from '../support/catalog';

const target={workId:catWork.id,editionId:null,seriesId:null};
const offer=(changes:Partial<OfferEvidence>={}):OfferEvidence=>({...catOffer,...changes});
const evaluate=(items:OfferEvidence[],context=catContext,t:OfferTarget=target)=>evaluateOffers(t,context,items);

test('OFFER-01 absence, disconnected service, unresolved and future evidence never qualify',()=>{
 assert.deepEqual(evaluate([]),[]);
 assert.deepEqual(evaluate([offer()],{...catContext,connected:false}),[]);
 assert.deepEqual(evaluate([offer({evidence:'unknown'}),offer({id:'future',receivedAtMs:CAT_NOW+1})]),[]);
});

test('OFFER-02 listing is unverified; provider scoped subscription requires known tier',()=>{
 assert.equal(evaluate([offer()])[0].access,'unverified');
 const scoped=offer({authority:'provider',contextId:'account',tier:'standard'});
 assert.equal(evaluate([scoped],{...catContext,contextId:'account',tier:'standard'})[0].access,'confirmed');
 assert.equal(evaluate([offer({authority:'provider',contextId:'account'})],{...catContext,contextId:'account'})[0].access,'unverified');
});

test('OFFER-03 specific denial survives generic positive; rental remains eligible',()=>{
 const ctx={...catContext,contextId:'account',tier:'standard'};
 const denial=offer({id:'deny',authority:'provider',contextId:'account',tier:'standard',evidence:'negative'});
 const rental=offer({id:'rent',slot:'rental',type:'rent',price:{minorUnits:399,currency:'USD'}});
 const result=evaluate([offer(),denial,rental],ctx);
 assert.deepEqual(result.map(x=>[x.offerId,x.access,x.cost]),[['deny','inaccessible','included'],['rent','confirmed','additional']]);
});

test('OFFER-04 refreshed same-scope provider success supersedes denial, not generic listing',()=>{
 const ctx={...catContext,contextId:'account',tier:'standard'};
 const denial=offer({id:'deny',authority:'provider',contextId:'account',tier:'standard',evidence:'negative',observedAtMs:CAT_NOW-200});
 const success=offer({id:'success',authority:'provider',contextId:'account',tier:'standard'});
 assert.equal(evaluate([denial,success],ctx)[0].access,'confirmed');
 assert.equal(evaluate([denial,offer()],ctx)[0].access,'inaccessible');
});

test('OFFER-05 expiry and removal are negative; stale positive remains unverified',()=>{
 assert.equal(evaluate([offer({expiresAtMs:CAT_NOW})])[0].access,'inaccessible');
 assert.equal(evaluate([offer({evidence:'removed',authority:'provider'})])[0].access,'inaccessible');
 assert.equal(evaluate([offer({type:'rent',observedAtMs:CAT_NOW-60_001})])[0].access,'unverified');
});

test('OFFER-06 region, context, tier and edition conflicts are excluded',()=>{
 const ctx={...catContext,contextId:'a',tier:'basic'};
 for(const e of [offer({region:'GB'}),offer({contextId:'b'}),offer({tier:'premium'}),
  offer({editionId:'other'}),offer({serviceId:'hulu'}),offer({workId:'other'})]){
  assert.deepEqual(evaluate([e],ctx),[]);
 }
});

test('OFFER-07 parent series and unspecified edition only imply unverified scope',()=>{
 const episode={workId:'episode',seriesId:'series',editionId:null};
 assert.equal(evaluate([offer({workId:'series',type:'free'})],catContext,episode)[0].access,'unverified');
 assert.equal(evaluate([offer({type:'free'})],catContext,{...target,editionId:'edition'})[0].access,'unverified');
});

test('tier-specific promotion with an unknown household plan does not promise its price or access',()=>{
 const promo=offer({tier:'premium',type:'rent',price:{minorUnits:99,currency:'USD'}});
 const [unknown]=evaluate([promo],{...catContext,tier:null});
 assert.deepEqual([unknown.access,unknown.cost,unknown.price],['unverified','additional',null]);
 const [matched]=evaluate([promo],{...catContext,tier:'premium'});
 assert.deepEqual([matched.access,matched.price],['confirmed',promo.price]);
});

test('OFFER-08 public Plex is not local library access',()=>{
 const ctx={...catContext,serviceId:'plex' as const};
 assert.deepEqual(evaluate([offer({serviceId:'plex',type:'free'})],ctx),[]);
 assert.equal(evaluate([offer({serviceId:'plex',type:'local',authority:'verified_local'})],ctx)[0].access,'confirmed');
});

test('OFFER-09 cross-source episode denial suppresses a show hint but not a rental or alternate service',()=>{
 const episode={workId:'episode',seriesId:'series',editionId:null};
 const rows=[offer({workId:'series'}),offer({id:'deny-episode',source:'first-party',slot:'other-key',
   workId:'episode',evidence:'negative',authority:'provider'}),offer({id:'rent-episode',workId:'episode',type:'rent'})];
 const decisions=evaluate(rows,catContext,episode);
 assert.equal(decisions.find(o=>o.offerId===catOffer.id)?.access,'inaccessible');
 assert.equal(decisions.find(o=>o.offerId==='rent-episode')?.cost,'additional');
 assert.equal(evaluate([offer({workId:'series',serviceId:'hulu'})],{...catContext,serviceId:'hulu'},episode)[0].access,'unverified');
});
