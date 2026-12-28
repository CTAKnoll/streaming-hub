import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OfferEvidenceSchema,ProgressSnapshotSchema,WorkSummarySchema} from '../../src/domain/catalog';
import {catOffer,catWork,ScriptedCatalog} from '../support/catalog';

test('Stage E clocked source example and runtime rejection of invented progress or malformed works',async()=>{
 const source=new ScriptedCatalog('fixture',[{kind:'page',page:{works:[catWork],offers:[catOffer],nextCursor:null,complete:true}}]);
 const result=await source.fetch({scope:'prime:US',kind:'search',term:'matinee',cursor:null});
 assert.equal(result.kind,'page');
 assert.deepEqual(result.page.works.map(w=>WorkSummarySchema.parse(w)),[catWork]);
 assert.deepEqual(result.page.offers.map(o=>OfferEvidenceSchema.parse(o)),[catOffer]);
 assert.equal(WorkSummarySchema.safeParse({...catWork,year:0}).success,false);
 const unknown={availability:'collection_unavailable',started:'unknown',completed:'unknown',caughtUp:'unknown',intended:null};
 assert.equal(ProgressSnapshotSchema.safeParse(unknown).success,true);
 assert.equal(ProgressSnapshotSchema.safeParse({...unknown,completed:false}).success,false);
});
