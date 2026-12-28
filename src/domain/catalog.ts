import {z} from 'zod';
import {ServiceIdSchema} from './contracts';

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
 intended:z.strictObject({workId:WorkIdSchema,targetTitle:z.string().min(1).max(500).nullable(),
  positionMs:CatalogTime.nullable(),provenance:z.enum(['manual','imported','observed','unknown'])}).nullable(),
});
export type WorkSummary=z.infer<typeof WorkSummarySchema>;
export type OfferDecision=z.infer<typeof OfferDecisionSchema>;
export type ProgressSnapshot=z.infer<typeof ProgressSnapshotSchema>;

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
