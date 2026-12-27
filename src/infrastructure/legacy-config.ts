import {z} from 'zod';import {readFileSync} from 'node:fs';import {ServiceIdSchema,fail,ok,type ServiceId} from '../domain/contracts';import {providers} from './sqlite/services';
const legacyService=z.strictObject({id:ServiceIdSchema,label:z.string().max(100),url:z.string().optional(),type:z.enum(['app','web']).optional(),exec:z.string().optional(),args:z.array(z.string()).optional(),watchWindow:z.string().optional(),subtitle:z.string().optional(),accent:z.string().optional(),tile:z.string().optional(),backdrop:z.string().optional()});
const legacy=z.strictObject({escapeCombo:z.string().optional(),returnCombo:z.string().optional(),controllerHelper:z.string().optional(),edgePath:z.string().optional(),profileRoot:z.string().optional(),sounds:z.boolean().optional(),controllerQuit:z.boolean().optional(),services:z.array(legacyService)});
export function readLegacyConfig(file:string){
 try{const raw=legacy.safeParse(JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')));if(!raw.success)return fail('INVALID_INPUT','Legacy configuration needs review');
 if(raw.data.profileRoot||raw.data.controllerHelper)return fail('INVALID_INPUT','Custom profile or helper paths require migration review');
 const services:ServiceId[]=[];
 for(const s of raw.data.services){
  if(s.id==='steam'&&s.type==='app')continue; // no desktop execution path before verification
  if(s.type==='app'||s.exec||s.args?.length||s.tile||s.backdrop||!s.url||!providers[s.id].url||new URL(s.url).href!==providers[s.id].url)return fail('INVALID_INPUT','Legacy service needs review');
  services.push(s.id);
 }
 return ok({services});
 }catch(e){return (e as NodeJS.ErrnoException).code==='ENOENT'?ok(null):fail('INVALID_INPUT','Legacy configuration needs review');}
}
