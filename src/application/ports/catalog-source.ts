import type {WorkSummary,OfferEvidence} from '../../domain/catalog';

export type CatalogQuery={scope:string;kind:'discover'|'search'|'detail';term:string;cursor:string|null};
export type CatalogPage={works:WorkSummary[];offers:OfferEvidence[];nextCursor:string|null;complete:boolean};
export type CatalogReply={kind:'page';page:CatalogPage}|{kind:'error';reason:'transient'|'auth'|'limited';retryAfterMs?:number};
export interface CatalogSource {
 readonly name:string;
 fetch(query:CatalogQuery,signal?:AbortSignal):Promise<CatalogReply>;
}
