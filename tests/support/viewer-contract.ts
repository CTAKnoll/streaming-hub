import assert from 'node:assert/strict';
import {ViewerIdSchema,SetIdSchema,ok,fail,type ViewerSetDriver,type ViewerSet} from '../../src/domain/contracts';
export const alice=ViewerIdSchema.parse('00000000-0000-4000-8000-000000000001');
export const bob=ViewerIdSchema.parse('00000000-0000-4000-8000-000000000002');
const pair=SetIdSchema.parse('00000000-0000-4000-8000-000000000003');
const solo=SetIdSchema.parse('00000000-0000-4000-8000-000000000004');
export const fakeViewer=():ViewerSetDriver=>({async resolve(ids){if(ids.length===0)return fail('INVALID_INPUT','Empty');return ok(ids.includes(bob)?{id:pair,members:[alice,bob]}:{id:solo,members:[alice]});},async close(){}});
export async function checkViewerSet(make:()=>Promise<ViewerSetDriver>,a=alice,b=bob){
 const driver=await make();
 try{const [ab,ba,single,empty]=await Promise.all([driver.resolve([a,b]),driver.resolve([b,a,b]),driver.resolve([a]),driver.resolve([])]);
 assert(ab.ok && ba.ok && single.ok);
 assert.equal(ab.value.id,ba.value.id);assert.notEqual(ab.value.id,single.value.id);
 for(const set of [ab.value,ba.value])assert.deepEqual(set.members,[a,b].sort());
 assert(!empty.ok);assert.equal(empty.error.code,'INVALID_INPUT');}finally{await driver.close();}
}
