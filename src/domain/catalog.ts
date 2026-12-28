import {z} from 'zod';
import {ServiceIdSchema,SetIdSchema,ViewerIdSchema} from './contracts';

export const WorkIdSchema=z.string().min(1).max(160);
export const CatalogTime=z.int().nonnegative();
export const WorkSummarySchema=z.strictObject({
 id:WorkIdSchema,title:z.string().min(1).max(500),kind:z.enum(['movie','series','season','episode']),
 year:z.int().min(1).max(9999).nullable(),
});
export const OfferDecisionSchema=z.strictObject({
 offerId:WorkIdSchema,serviceId:ServiceIdSchema,editionId:WorkIdSchema.nullable(),
 access:z.enum(['confirmed','unverified','inaccessible','no_evidence']),
 cost:z.enum(['included','free','additional','unknown']),
 price:z.strictObject({minorUnits:CatalogTime,currency:z.string().regex(/^[A-Z]{3}$/)}).nullable(),
 reason:z.string().max(180),asOfMs:CatalogTime,
});
export const ProgressSnapshotSchema=z.strictObject({
 availability:z.literal('collection_unavailable'),
 started:z.literal('unknown'),completed:z.literal('unknown'),caughtUp:z.literal('unknown'),
 intended:z.strictObject({workId:WorkIdSchema,editionId:WorkIdSchema.nullable(),targetTitle:z.string().min(1).max(500).nullable(),
  positionMs:CatalogTime.nullable(),provenance:z.enum(['manual','imported','observed','unknown'])}).nullable(),
});
export const CatalogCardSchema=z.strictObject({
 work:WorkSummarySchema,offers:z.array(OfferDecisionSchema).max(128),
});
export const CatalogDetailSchema=CatalogCardSchema.extend({
 overview:z.string().max(4_000).nullable(),
 editions:z.array(z.strictObject({id:WorkIdSchema,label:z.string().min(1).max(300)})).max(50),
});
export const WorkPageSchema=z.strictObject({items:z.array(CatalogCardSchema).max(20),next:WorkIdSchema.nullable()});
export const ContinuePageSchema=z.strictObject({
 items:z.array(CatalogCardSchema.extend({progress:ProgressSnapshotSchema,
  nextEpisode:z.strictObject({card:CatalogCardSchema,suggested:z.boolean()}).nullable()})).max(20),next:WorkIdSchema.nullable(),
});
export const HistoryScopeSchema=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('exact'),setId:SetIdSchema}),
 z.strictObject({kind:z.literal('viewer'),setId:SetIdSchema,viewerId:ViewerIdSchema}),
]);
export const ObservedHistoryPageSchema=z.strictObject({
 availability:z.literal('collection_unavailable'),
 items:z.array(z.strictObject({title:z.string().max(500).nullable(),activeMs:z.number().finite().nonnegative(),
  contentMs:CatalogTime,uniqueMs:CatalogTime,measuredCount:CatalogTime.nullable()})).max(120),
 next:WorkIdSchema.nullable(),truncated:z.boolean(),
});
export const AssertedHistoryPageSchema=z.strictObject({
 items:z.array(z.strictObject({
  workId:WorkIdSchema.nullable(),title:z.string().max(500).nullable(),atMs:CatalogTime.nullable(),source:z.enum(['imported','manual']),
  reported:z.enum(['completed','started','last_episode','progress','unknown']),
 })).max(20),next:WorkIdSchema.nullable(),
});
export const TimelineSummarySchema=z.strictObject({limited:z.boolean(),items:z.array(
 ObservedHistoryPageSchema.shape.items.element.extend({started:z.boolean()})
).max(240)});
export type WorkSummary=z.infer<typeof WorkSummarySchema>;
export type OfferDecision=z.infer<typeof OfferDecisionSchema>;
export type ProgressSnapshot=z.infer<typeof ProgressSnapshotSchema>;
export type CatalogCard=z.infer<typeof CatalogCardSchema>;
export type HistoryScope=z.infer<typeof HistoryScopeSchema>;
export type ObservedHistoryPage=z.infer<typeof ObservedHistoryPageSchema>;

export const OfferEvidenceSchema=z.strictObject({
 id:WorkIdSchema,slot:WorkIdSchema,source:WorkIdSchema,serviceId:ServiceIdSchema,
 workId:WorkIdSchema,editionId:WorkIdSchema.nullable(),region:z.string().regex(/^[A-Z]{2}$/),
 contextId:WorkIdSchema.nullable(),tier:z.string().min(1).max(80).nullable(),
 addon:z.string().min(1).max(80).nullable(),
 type:z.enum(['subscription','free','ads','rent','buy','addon','local','unknown']),
 evidence:z.enum(['positive','negative','unknown','expired','removed']),
 authority:z.enum(['listing','provider','verified_local']),
 observedAtMs:CatalogTime,receivedAtMs:CatalogTime,expiresAtMs:CatalogTime.nullable(),
 price:OfferDecisionSchema.shape.price,
});
export type OfferEvidence=z.infer<typeof OfferEvidenceSchema>;
export type OfferContext={
 serviceId:OfferDecision['serviceId']; connected:boolean; region:string; contextId:string|null;
 tier:string|null; addons:readonly string[]; asOfMs:number; staleAfterMs:number;
};
export type OfferTarget={workId:string;editionId:string|null;seriesId:string|null};
export type OfferEvaluator=(target:OfferTarget,context:OfferContext,evidence:readonly OfferEvidence[])=>OfferDecision[];
export const eligible=(offer:OfferDecision)=>offer.access==='confirmed'||offer.access==='unverified';
