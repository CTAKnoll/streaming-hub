import test from 'node:test';
import assert from 'node:assert/strict';
import {initialTarget,suggestedTarget,seriesStatus} from '../../src/domain/continuation';

const episode=(n:number,positionMs:number)=>({scopeWorkId:'series',workId:`e${n}`,timelineId:`line${n}`,order:n,positionMs});
test('PTR-02 read-only group target, incompatible cuts, and a known unavailable successor',()=>{
  const e6=episode(6,12_000), e11=episode(11,0);
  assert.equal(initialTarget(null,[e11,e6],episode(1,0)).target,e6);
  assert.equal(initialTarget(e6,[e11,episode(9,0)],episode(1,0)).target,e6);
  assert.equal(initialTarget(null,[e6,{...e6,timelineId:'cut2'}],null).reason,'ambiguous');
  const context={stored:e6,viewerSetId:'pair',intentId:'latest',runtimeMs:20_000,
    next:{target:episode(7,0),available:false},hints:[]};
  assert.equal(suggestedTarget(context).reason,'resume');
  const result=suggestedTarget({...context,hints:[{viewerSetId:'pair',intentId:'latest',workId:'e6',timelineId:'line6',kind:'ended'}]});
  assert.deepEqual(result,{target:episode(7,0),reason:'ended',available:false});
  assert.equal(suggestedTarget({...context,hints:[{viewerSetId:'pair',intentId:'stale',workId:'e6',timelineId:'line6',kind:'ended'}]}).reason,'resume');
  assert.equal(suggestedTarget({...context,stored:episode(6,18000)}).reason,'near_tail');
  assert.equal(e6.positionMs,12000);
});

test('TIME-03 series scope change, bonus, incomplete metadata and declaration',()=>{
  const input={episodes:[
    {releasedAtMs:1,class:'mainline',started:true,completed:true},
    {releasedAtMs:5,class:'unknown',started:false,completed:false},
    {releasedAtMs:1,class:'supplementary',started:false,completed:false},
  ] as const,lifecycle:'ongoing' as const,reliableCatalog:true,asOfMs:4};
  assert.equal(seriesStatus(input).status,'caught_up');
  assert.equal(seriesStatus({...input,asOfMs:5}).status,'in_progress');
  assert.equal(seriesStatus({...input,lifecycle:'finished',reliableCatalog:false}).uncertain,true);
  assert.equal(seriesStatus({...input,asOfMs:8,declaration:{atMs:5,reliableReleaseScope:true}}).status,'caught_up');
});
