import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {resolve} from 'node:path';import {JSDOM} from 'jsdom';
const script=resolve(__dirname,'../../src/renderer/hub.js'),html=resolve(__dirname,'../../../renderer/index.html');
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',set='00000000-0000-4000-8000-000000000003',launchId='00000000-0000-4000-8000-000000000004';
const flush=()=>new Promise<void>(r=>setImmediate(r));
function setup(withHistory=false){
 const dom=new JSDOM(readFileSync(html,'utf8'),{runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window,d=w.document;
 // jsdom has no layout engine: explicitly model visible controls and no animation/real gamepad.
 Object.defineProperty(w.HTMLElement.prototype,'getClientRects',{value:function(this:HTMLElement){return this.closest('[hidden]')||this.closest('dialog:not([open])')?[]:[{}];}});
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.requestAnimationFrame=()=>0;
 if(!w.HTMLDialogElement.prototype.showModal)Object.defineProperty(w.HTMLDialogElement.prototype,'showModal',{value:function(this:HTMLDialogElement){this.open=true;}});
 if(!w.HTMLDialogElement.prototype.close)Object.defineProperty(w.HTMLDialogElement.prototype,'close',{value:function(this:HTMLDialogElement){this.open=false;}});
 const result=<T>(value:T)=>({ok:true,value});let current={set:{id:set,members:[a]},confirmed:false},calls=0,notice:()=>void=()=>{};
  const bridge={viewer:{list:async()=>result([{id:a,name:'Alice',archived:false},{id:b,name:'Bob',archived:false}])},viewerSet:{getCurrent:async()=>result(current),resolve:async({members}:{members:string[]})=>result({id:set,members}),confirmCurrent:async()=>{current={...current,confirmed:true};notice();return result(current);}},service:{list:async()=>result([{id:'netflix',label:'Netflix',launch:'unverified',enabled:true,region:null,tier:null}])},display:{list:async()=>result({displays:[],selected:null,fallback:true})},launch:{status:async()=>result({id:null,state:'idle',message:'Ready',manualClose:false}),start:async()=>{calls++;return result({id:launchId,state:'failed',message:'Manual close',manualClose:true});}},onChange:(cb:()=>void)=>{notice=cb;return ()=>{};}};
  const edits:unknown[]=[];
  if(withHistory)Object.assign(bridge,{history:{
    recent:async()=>result({id:launchId,label:'Synthetic service',startedAtMs:1_800_000_000_000}),
    exclude:async(args:unknown)=>{edits.push(['exclude',args]);return result('exclude-1');},
    reassign:async(args:{members:string[]})=>{edits.push(['reassign',args]);current={set:{id:set,members:args.members},confirmed:true};return result('assign-1');},
    undo:async(args:unknown)=>{edits.push(['undo',args]);return result(true);},
  }});
 Object.defineProperty(w,'hub',{value:bridge});w.eval(readFileSync(script,'utf8'));
 const get=(key:string)=>d.querySelector<HTMLButtonElement>('[data-focus="'+key+'"]')!,id=(key:string)=>d.getElementById(key) as HTMLButtonElement;
  return {dom,w,d,get,id,notice:()=>notice(),calls:()=>calls,edits};
}
test('WIN-01 dashboard startup preselection, explicit confirm, dirty selection and no stale launch',async()=>{const f=setup();try{await flush();assert.equal(f.get('pick-'+a).getAttribute('aria-pressed'),'true');f.get('home-services-netflix').click();await flush();assert.equal(f.calls(),0);f.id('confirm-viewers').click();await flush();assert.match(f.id('selection-status').textContent??'',/confirmed/);f.get('pick-'+b).click();f.notice();await flush();assert.match(f.id('selection-status').textContent??'',/Confirm these/);f.get('home-services-netflix').click();await flush();assert.equal(f.calls(),0);}finally{f.dom.window.close();}});
 test('WIN-01 dashboard keyboard back, modal cancel and focus after refresh',async()=>{const f=setup();try{await flush();const nav=f.get('nav-settings');nav.focus();nav.click();assert(!f.id('settings').hidden);f.id('add-viewer').focus();f.id('add-viewer').click();assert((f.id('editor') as unknown as HTMLDialogElement).open);f.id('editor-cancel').click();assert.equal(f.d.activeElement?.id,'add-viewer');f.get('configure-netflix').focus();f.notice();await flush();assert.equal((f.d.activeElement as HTMLElement)?.dataset.focus,'configure-netflix');f.d.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert(!f.id('home').hidden);assert.equal((f.d.activeElement as HTMLElement)?.dataset.focus,'nav-home');}finally{f.dom.window.close();}});

test('FIX-01 dashboard confirmation, cancel/no write, whole-launch actions and remembered choice',async()=>{
 const f=setup(true);
 const submit=()=>f.id('editor-form').dispatchEvent(new f.w.Event('submit',{cancelable:true,bubbles:true}));
 try {
  await flush();
  f.get('exclude-last').focus();f.get('exclude-last').click();
  assert.match(f.id('editor-title').textContent??'',/entire preceding launch/);
  f.d.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.deepEqual(f.edits,[]);assert.equal((f.d.activeElement as HTMLElement)?.dataset.focus,'exclude-last');
  f.get('exclude-last').click();submit();await flush();
  assert.equal(JSON.stringify(f.edits),JSON.stringify([['exclude',{id:launchId}]]));
  assert.equal(f.get('pick-'+a).getAttribute('aria-pressed'),'true');
  f.get('correct-last').click();
  const controls=f.d.querySelectorAll<HTMLInputElement>('#editor-fields input');controls[0].checked=false;controls[1].checked=true;
  submit();await flush();
  assert.equal(JSON.stringify(f.edits[1]),JSON.stringify(['reassign',{id:launchId,members:[b]}]));
  assert.equal(f.get('pick-'+b).getAttribute('aria-pressed'),'true');
  f.get('undo-last').click();await flush();
  assert.equal(JSON.stringify(f.edits[2]),JSON.stringify(['undo',{id:launchId,correctionId:'assign-1'}]));
  assert.equal(f.get('pick-'+b).getAttribute('aria-pressed'),'true');
 } finally {f.dom.window.close();}
});
