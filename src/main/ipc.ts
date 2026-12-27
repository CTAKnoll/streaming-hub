import {z} from 'zod';
import {ViewerIdSchema,SetIdSchema,LaunchIdSchema,SelectionSchema,ViewerSetSchema,ViewerSchema,ServiceIdSchema,ServiceSchema,DisplaySelectionSchema,LaunchStatusSchema,ErrorSchema,fail,ok,type Result} from '../domain/contracts';
const empty=z.strictObject({});
const name=z.string().trim().min(1).max(100);
const entry=<I extends z.ZodType,O extends z.ZodType>(input:I,output:O)=>({input,output});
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
 'launch.status':entry(empty,LaunchStatusSchema)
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
