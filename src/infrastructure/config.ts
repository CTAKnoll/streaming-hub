import {z} from 'zod';
import {readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync,openSync,fsyncSync,closeSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {ok,fail,type Result} from '../domain/contracts';
export const ConfigSchema=z.strictObject({version:z.literal(1),input:z.strictObject({returnShortcut:z.string().regex(/^(Control|Ctrl)\+Shift\+F(?:[1-9]|1[0-2])$/)}),launch:z.strictObject({windowMs:z.number().int().min(1000).max(120000),closeMs:z.number().int().min(1000).max(30000)})});
export type Config=z.infer<typeof ConfigSchema>;
export const defaults:Config={version:1,input:{returnShortcut:'Control+Shift+F12'},launch:{windowMs:20000,closeMs:5000}};
export function loadConfig(file:string):Result<Config>{
 try{const parsed=ConfigSchema.safeParse(JSON.parse(readFileSync(file,'utf8')));return parsed.success?ok(parsed.data):fail('INVALID_INPUT','Invalid hub configuration');}catch(e){return (e as NodeJS.ErrnoException).code==='ENOENT'?ok(structuredClone(defaults)):fail('IO_ERROR','Cannot read hub configuration');}
}
export function writeConfig(file:string,value:unknown):Result<Config>{
 const parsed=ConfigSchema.safeParse(value);if(!parsed.success)return fail('INVALID_INPUT','Invalid hub configuration');
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{mkdirSync(dirname(file),{recursive:true});writeFileSync(tmp,JSON.stringify(parsed.data,null,2)+'\n',{flag:'wx',mode:0o600});const fd=openSync(tmp,'r+');try{fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,file);return ok(parsed.data);}catch{try{unlinkSync(tmp);}catch{}return fail('IO_ERROR','Cannot save hub configuration');}
}
