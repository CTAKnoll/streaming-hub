import {OfferEvidenceSchema,WorkSummarySchema,type OfferContext} from '../../src/domain/catalog';
import type {CatalogQuery,CatalogReply,CatalogSource} from '../../src/application/ports/catalog-source';

export const CAT_NOW=1_800_000_000_000;
export const catWork=WorkSummarySchema.parse({id:'cat-movie',title:'Synthetic Matinee',kind:'movie',year:2025});
export const catOffer=OfferEvidenceSchema.parse({
 id:'cat-offer',slot:'matinee-sub',source:'synthetic',serviceId:'prime',workId:catWork.id,editionId:null,
 region:'US',contextId:null,tier:null,addon:null,type:'subscription',evidence:'positive',authority:'listing',
 observedAtMs:CAT_NOW-100,receivedAtMs:CAT_NOW-99,expiresAtMs:null,price:null,
});
export const catContext:OfferContext={serviceId:'prime',connected:true,region:'US',contextId:null,tier:null,addons:[],
 asOfMs:CAT_NOW,staleAfterMs:60_000};
export class ScriptedCatalog implements CatalogSource {
 readonly calls:CatalogQuery[]=[];
 constructor(readonly name:string,private replies:CatalogReply[]){}
 async fetch(query:CatalogQuery):Promise<CatalogReply>{
  this.calls.push({...query});
  const reply=this.replies.shift();
  if(!reply)throw new Error('Unexpected catalog request');
  return structuredClone(reply);
 }
}
