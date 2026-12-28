import {z} from 'zod';
import {ViewerIdSchema,SetIdSchema,LaunchIdSchema,SelectionSchema,ViewerSetSchema,ViewerSchema,ServiceIdSchema,ServiceSchema,DisplaySelectionSchema,LaunchStatusSchema,ErrorSchema,fail,ok,type Result} from '../domain/contracts';
import {category} from '../domain/category-review';
import {AssertedHistoryPageSchema,CatalogDetailSchema,ContinuePageSchema,HistoryScopeSchema,ObservedHistoryPageSchema,WorkIdSchema,WorkPageSchema} from '../domain/catalog';
import {TimelineSummarySchema} from '../domain/catalog';
const empty=z.strictObject({});
const name=z.string().trim().min(1).max(100);
const entry=<I extends z.ZodType,O extends z.ZodType>(input:I,output:O)=>({input,output});
const scopedPage=z.strictObject({setId:SetIdSchema,after:WorkIdSchema.nullable()});
export const registry={
 'viewer.list':entry(empty,z.array(ViewerSchema)),
 'viewer.create':entry(z.strictObject({name}),ViewerSchema),
 'viewer.rename':entry(z.strictObject({id:ViewerIdSchema,name}),ViewerSchema),
 'viewer.archive':entry(z.strictObject({id:ViewerIdSchema}),ViewerSchema),
 'viewerSet.resolve':entry(z.strictObject({members:z.array(ViewerIdSchema).min(1).max(100)}),ViewerSetSchema),
 'viewerSet.confirmCurrent':entry(z.strictObject({id:SetIdSchema}),SelectionSchema),
 'viewerSet.getCurrent':entry(empty,SelectionSchema),
 'service.list':entry(empty,z.array(ServiceSchema)),
 'service.configure':entry(z.strictObject({id:ServiceIdSchema,enabled:z.boolean(),region:z.string().regex(/^[A-Z]{2}$/).nullable(),tier:z.string().trim().min(1).max(80).nullable()}),ServiceSchema),
 'display.list':entry(empty,DisplaySelectionSchema),
 'display.select':entry(z.strictObject({id:z.string().max(100)}),DisplaySelectionSchema),
 'launch.start':entry(z.strictObject({serviceId:ServiceIdSchema}),LaunchStatusSchema),
 'launch.return':entry(z.strictObject({id:LaunchIdSchema}),LaunchStatusSchema),
 'launch.status':entry(empty,LaunchStatusSchema),
 'history.recent':entry(empty,z.strictObject({id:LaunchIdSchema,label:z.string(),startedAtMs:z.int().nonnegative()}).nullable()),
 'history.reassign':entry(z.strictObject({id:LaunchIdSchema,members:z.array(ViewerIdSchema).min(1).max(100)}),z.uuid()),
 'history.exclude':entry(z.strictObject({id:LaunchIdSchema}),z.uuid()),
 'history.undo':entry(z.strictObject({id:LaunchIdSchema,correctionId:z.uuid()}),z.boolean()),
 'history.importPreview':entry(z.strictObject({serviceId:ServiceIdSchema}),z.strictObject({id:z.uuid(),rows:z.int().positive()}).nullable()),
 'history.importCommit':entry(z.strictObject({id:z.uuid(),assignCurrent:z.boolean()}),z.strictObject({newRecords:z.int().nonnegative(),unchanged:z.int().nonnegative()})),
 'history.export':entry(empty,z.boolean()),
 'recording.get':entry(empty,z.strictObject({enabled:z.boolean(),services:z.record(z.string(),z.boolean()),bridgeActive:z.boolean()})),
 'recording.set':entry(z.strictObject({enabled:z.boolean(),services:z.record(z.string().max(48),z.boolean())}),z.boolean()),
 'review.targets':entry(empty,z.array(z.strictObject({id:z.string().max(160),title:z.string(),kind:z.enum(['movie','series'])}))),
 'review.rate':entry(z.strictObject({viewerId:ViewerIdSchema,workId:z.string().min(1).max(160),category}),z.uuid()),
 'catalog.search':entry(z.strictObject({term:z.string().trim().min(1).max(120),after:WorkIdSchema.nullable()}),WorkPageSchema),
 'catalog.detail':entry(z.strictObject({workId:WorkIdSchema,editionId:WorkIdSchema.nullable()}),CatalogDetailSchema),
 'watchlist.list':entry(scopedPage,WorkPageSchema),
 'watchlist.change':entry(z.strictObject({setId:SetIdSchema,workId:WorkIdSchema,saved:z.boolean()}),z.boolean()),
 'continue.list':entry(scopedPage,ContinuePageSchema),
 'catalog.open':entry(z.strictObject({setId:SetIdSchema,workId:WorkIdSchema,editionId:WorkIdSchema.nullable(),offerId:WorkIdSchema,
  resume:z.strictObject({scopeWorkId:WorkIdSchema,positionMs:z.int().nonnegative().nullable()}).optional(),
  acceptAdditionalCost:z.boolean()}),LaunchStatusSchema),
 'analytics.observed':entry(z.strictObject({scope:HistoryScopeSchema,after:WorkIdSchema.nullable()}),ObservedHistoryPageSchema),
 'analytics.summary':entry(z.strictObject({scope:HistoryScopeSchema}),TimelineSummarySchema),
 'analytics.asserted':entry(z.strictObject({scope:HistoryScopeSchema,after:WorkIdSchema.nullable()}),AssertedHistoryPageSchema),
};
export type Handlers={[K in keyof typeof registry]:(input:z.infer<(typeof registry)[K]['input']>)=>Result<z.infer<(typeof registry)[K]['output']>>|Promise<Result<z.infer<(typeof registry)[K]['output']>>>};
export async function dispatch<K extends keyof typeof registry>(handlers:Handlers,key:K,input:unknown,trusted:boolean):Promise<Result<unknown>>{
 if(!trusted || !Object.hasOwn(registry,key))return fail('INVALID_INPUT','Request rejected');
 const contract=registry[key];const parsed=contract.input.safeParse(input);
 if(!parsed.success)return fail('INVALID_INPUT','Invalid request');
 try{
  const result=await (handlers[key] as (arg:unknown)=>Result<unknown>|Promise<Result<unknown>>)(parsed.data);
  if(result.ok){const output=contract.output.safeParse(result.value);return output.success?ok(output.data):fail('INTERNAL','Invalid response');}
  const error=ErrorSchema.safeParse(result.error);return error.success?{ok:false,error:error.data}:fail('INTERNAL','Invalid response');
 }catch{return fail('INTERNAL','Operation failed');}
}
