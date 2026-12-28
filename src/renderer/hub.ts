/* Local renderer script. Imports below are type-only and compile away. */
type Registry = typeof import('../main/ipc').registry;
type HubResult<T> = import('../domain/contracts').Result<T>;
type Infer<S extends import('zod').ZodType> = import('zod').infer<S>;
type HubRequest<K extends keyof Registry> = (input:Infer<Registry[K]['input']>)=>Promise<HubResult<Infer<Registry[K]['output']>>>;
type HubAPI = {
 viewer:{list:HubRequest<'viewer.list'>;create:HubRequest<'viewer.create'>;rename:HubRequest<'viewer.rename'>;archive:HubRequest<'viewer.archive'>};
 viewerSet:{resolve:HubRequest<'viewerSet.resolve'>;confirmCurrent:HubRequest<'viewerSet.confirmCurrent'>;getCurrent:HubRequest<'viewerSet.getCurrent'>};
 service:{list:HubRequest<'service.list'>;configure:HubRequest<'service.configure'>};
 display:{list:HubRequest<'display.list'>;select:HubRequest<'display.select'>};
  launch:{start:HubRequest<'launch.start'>;return:HubRequest<'launch.return'>;status:HubRequest<'launch.status'>};
  history?:{recent:HubRequest<'history.recent'>;reassign:HubRequest<'history.reassign'>;exclude:HubRequest<'history.exclude'>;
   undo:HubRequest<'history.undo'>;importPreview:HubRequest<'history.importPreview'>;importCommit:HubRequest<'history.importCommit'>;
   export:HubRequest<'history.export'>};
  recording?:{get:HubRequest<'recording.get'>;set:HubRequest<'recording.set'>};
   review?:{targets:HubRequest<'review.targets'>;rate:HubRequest<'review.rate'>};
   catalog?:{search:HubRequest<'catalog.search'>;detail:HubRequest<'catalog.detail'>;open:HubRequest<'catalog.open'>};
   watchlist?:{list:HubRequest<'watchlist.list'>;change:HubRequest<'watchlist.change'>};
   continuing?:{list:HubRequest<'continue.list'>};
   analytics?:{observed:HubRequest<'analytics.observed'>;asserted:HubRequest<'analytics.asserted'>;summary:HubRequest<'analytics.summary'>};
 onChange(callback:(notice:{kind:'launch'|'selection'|'settings'|'display',id?:string})=>void):()=>void;
};
interface Window {hub?:HubAPI}
(() => {
 const api=window.hub;
 const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 type Viewer=import('../domain/contracts').Viewer;
 type ViewerId=import('../domain/contracts').ViewerId;
 type Selection=import('../domain/contracts').Selection;
 type Service=import('../domain/contracts').Service;
 type LaunchStatus=import('../domain/contracts').LaunchStatus;
 type DisplaySelection=Infer<Registry['display.list']['output']>;
 let viewers:Viewer[]=[],services:Service[]=[],selection:Selection|null=null,chosen=new Set<ViewerId>(),dirty=false,launch:LaunchStatus|null=null,route='home',invoker:HTMLElement|null=null,saveEditor:(()=>Promise<boolean>)|null=null;
 const editor=$<HTMLDialogElement>('editor');
 const confirm=$<HTMLButtonElement>('confirm-viewers');
 const say=(text:string)=>{$('message').textContent=text;if(editor.open)$('editor-error').textContent=text;};
 async function call<T>(p:Promise<HubResult<T>>):Promise<T|null>{try{const r=await p;if(!r.ok){say(r.error.message);return null;}return r.value;}catch{say('The dashboard could not contact the application.');return null;}}
 function button(label:string,key:string,fn:()=>unknown,cls?:string){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.focus=key;if(cls)b.className=cls;b.addEventListener('click',()=>{void fn();});return b;}
 function clear(id:string){const e=$(id);e.replaceChildren();return e;}
 function field(label:string,value:string|null,opts:{max?:number}={}){const l=document.createElement('label');l.textContent=label;const i=document.createElement('input');i.value=value??'';if(opts.max)i.maxLength=opts.max;l.append(i);$('editor-fields').append(l);return i;}
  function toggle(label:string,value:boolean){const l=document.createElement('label');const i=document.createElement('input');i.type='checkbox';i.checked=value;l.append(i,document.createTextNode(' '+label));$('editor-fields').append(l);return i;}
  function options(label:string,items:readonly {id:string;label:string}[]){const wrap=document.createElement('label');
   const select=document.createElement('select');const blank=document.createElement('option');blank.value='';blank.textContent='Choose…';select.append(blank);
   for(const item of items){const option=document.createElement('option');option.value=item.id;option.textContent=item.label;select.append(option);}
   wrap.append(document.createTextNode(label+' '),select);$('editor-fields').append(wrap);return select;}
  function edit<T>(title:string,build:()=>T,save:(fields:T)=>()=>Promise<boolean>){invoker=document.activeElement as HTMLElement; $('editor-title').textContent=title;$('editor-error').textContent='';clear('editor-fields');saveEditor=save(build());editor.showModal();editor.querySelector<HTMLElement>('input,select,button')?.focus();}
  function focusable(root:ParentNode=editor.open?editor:document){return [...root.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled])')].filter(e=>!e.closest('[hidden]')&&e.getClientRects().length>0);}
 const keyOf=(e:HTMLElement|null)=>e?.dataset.focus||e?.id||null;
 function restoreFocus(key:string|null){const all=focusable();(all.find(e=>keyOf(e)===key)??all[0])?.focus();}
  function closeEditor(){const key=keyOf(invoker);editor.close();saveEditor=null;
   const submit=$('editor-form').querySelector<HTMLButtonElement>('button[type=submit]');if(submit)submit.textContent='Save';
   restoreFocus(key);}
 $('editor-cancel').onclick=closeEditor;editor.addEventListener('cancel',e=>{e.preventDefault();closeEditor();});$<HTMLFormElement>('editor-form').onsubmit=async e=>{e.preventDefault();if(saveEditor&&await saveEditor())closeEditor();};
 if(!api){say('Application connection unavailable.');return;}
  const connected=api;
  const history=connected.history,recording=connected.recording;
  type Recent=NonNullable<Infer<Registry['history.recent']['output']>>;
  type Recording=Infer<Registry['recording.get']['output']>;
  let lastCorrection:{launch:Recent['id'];id:string}|null=null;
 const active=()=>!!launch?.id&&!['idle','completed','failed','interrupted'].includes(launch.state);
 const confirmed=()=>!dirty&&selection?.confirmed===true&&selection.set?.members.length===chosen.size&&selection.set.members.every(id=>chosen.has(id));
  function updateSelection(){ $('selection-status').textContent=confirmed()?'Viewers confirmed':chosen.size?'Confirm these viewers before launching.':'Select at least one viewer. Add viewers in Settings or below.';confirm.disabled=!chosen.size||active();if(route==='media')void refreshSavedMedia(); }
 function renderViewers(){
  const box=clear('viewers'),manage=clear('manage-viewers');
  for(const v of viewers.filter(v=>!v.archived)){
   const b=button(v.name,'pick-'+v.id,()=>{if(active())return;chosen.has(v.id)?chosen.delete(v.id):chosen.add(v.id);dirty=true;b.setAttribute('aria-pressed',String(chosen.has(v.id)));updateSelection();});b.disabled=active();b.setAttribute('aria-pressed',String(chosen.has(v.id)));box.append(b);
   const row=document.createElement('div');row.className='setting-row';const name=document.createElement('span');name.textContent=v.name;
   const rename=button('Rename','rename-'+v.id,()=>edit('Rename viewer',()=>field('Name',v.name,{max:100}),input=>async()=>{const r=await call(connected.viewer.rename({id:v.id,name:input.value}));if(r)await refresh();return !!r;}));
   const archive=button('Archive','archive-'+v.id,()=>edit('Archive viewer',()=>{const p=document.createElement('p');p.textContent='Archive '+v.name+'? Their history will be kept.';$('editor-fields').append(p);return null;},()=>async()=>{const r=await call(connected.viewer.archive({id:v.id}));if(r){chosen.delete(v.id);dirty=true;await refresh();}return !!r;}));
   rename.disabled=archive.disabled=active();row.append(name,rename,archive);manage.append(row);
  }
  $<HTMLButtonElement>('add-viewer').disabled=$<HTMLButtonElement>('add-viewer-home').disabled=active();updateSelection();
 }
  confirm.onclick=async()=>{const set=await call(connected.viewerSet.resolve({members:[...chosen]}));if(!set)return;const value=await call(connected.viewerSet.confirmCurrent({id:set.id}));if(value){selection=value;dirty=false;const key=keyOf(document.activeElement as HTMLElement);renderViewers();if(route==='media')void renderAnalytics();restoreFocus(key);say('Viewers confirmed.');}};
 function addViewer(){edit('Add viewer',()=>field('Name','',{max:100}),input=>async()=>{const r=await call(connected.viewer.create({name:input.value}));if(r){chosen.add(r.id);dirty=true;await refresh();}return !!r;});}
 $('add-viewer').onclick=$('add-viewer-home').onclick=addViewer;
 function renderServices(){
  for(const id of ['home-services','service-tiles']){const box=clear(id);for(const s of services.filter(s=>s.enabled)){
   const b=button(s.label,id+'-'+s.id,async()=>{if(!confirmed()){say('Confirm viewers before launching.');confirm.focus();return;}if(active())return;const r=await call(connected.launch.start({serviceId:s.id}));if(r){launch=r;renderLaunch();}await refresh();},'tile');b.disabled=active();box.append(b);
  }if(!box.children.length)box.textContent='No enabled services. Configure services in Settings.';}
  const box=clear('service-settings');for(const s of services){const row=document.createElement('div');row.className='setting-row';const name=document.createElement('span');name.textContent=s.label+' · '+(s.enabled?'enabled':'disabled')+' · launch '+s.launch;
   const cfg=button('Configure','configure-'+s.id,()=>edit('Configure '+s.label,()=>({enabled:toggle('Enabled',s.enabled),region:field('Region (two-letter code, optional)',s.region,{max:2}),tier:field('Tier (optional)',s.tier,{max:80})}),x=>async()=>{const r=await call(connected.service.configure({id:s.id,enabled:x.enabled.checked,region:x.region.value.trim().toUpperCase()||null,tier:x.tier.value.trim()||null}));if(r)await refresh();return !!r;}));cfg.disabled=active();row.append(name,cfg);box.append(row);}
 }
 function renderDisplays(d:DisplaySelection){const box=clear('displays');$('display-status').textContent=d.fallback?'No matching selected display. Dashboard uses a normal primary-display window.':d.selected?.label?'Selected: '+d.selected.label:'No display selected.';for(const display of d.displays){const b=button(display.label+(display.primary?' · Primary':''),'display-'+display.id,async()=>{const r=await call(connected.display.select({id:display.id}));if(r){renderDisplays(r);restoreFocus('display-'+display.id);}});b.disabled=active();b.setAttribute('aria-pressed',String(d.selected?.id===display.id));box.append(b);}}
  function renderLaunch(){if(!launch)return;$('launch-status').textContent=launch.state.replaceAll('_',' ')+' · '+launch.message+(launch.manualClose?' Use the browser’s ordinary close control, then return to the dashboard.':'');$('return').hidden=!active();}
  function renderRecent(recent:Recent|null){
   const box=clear('recent-history');box.hidden=!recent||!history||active();
   if(!recent||!history||active())return;
   const p=document.createElement('p');p.textContent=`Preceding launch: ${recent.label} · ${new Date(recent.startedAtMs).toLocaleString()}`;
   const change=()=>edit('Change attribution for the entire preceding launch',()=>
    viewers.filter(v=>!v.archived).map(v=>({v,control:toggle(v.name,chosen.has(v.id))})),
    inputs=>async()=>{const members=inputs.filter(x=>x.control.checked).map(x=>x.v.id);
     if(!members.length){say('Select at least one viewer.');return false;}
     const id=await call(history.reassign({id:recent.id,members}));
     if(!id)return false;lastCorrection={launch:recent.id,id};await refresh(true);say('Preceding launch reattributed.');return true;});
   const exclude=()=>edit('Exclude the entire preceding launch?',()=>{
    const text=document.createElement('p');text.textContent='This leaves the current viewers unchanged and preserves original observations.';$('editor-fields').append(text);
   },()=>async()=>{const id=await call(history.exclude({id:recent.id}));if(!id)return false;
    lastCorrection={launch:recent.id,id};await refresh();say('Preceding launch excluded from history.');return true;});
   box.append(p,button('Change attribution','correct-last',change),button('Do not include in history','exclude-last',exclude));
   if(lastCorrection?.launch===recent.id)box.append(button('Undo last history change','undo-last',async()=>{
    if(!lastCorrection)return;
    if(await call(history.undo({id:recent.id,correctionId:lastCorrection.id}))){
     lastCorrection=null;await refresh();say('History change undone. Current viewers have not changed.');
    }
   }));
  }
  function renderHistorySettings(state:Recording|null){
   const box=clear('history-settings');
   if(active())return;
   if(history){
    box.append(button('Export private history','history-export',async()=>{
     if(await call(history.export({})))say('Private history exported.');
    }));
    for(const service of services.filter(s=>s.id!=='steam')){
     box.append(button(`Import history for ${service.label}`,'history-import-'+service.id,async()=>{
      const preview=await call(history.importPreview({serviceId:service.id}));if(!preview)return;
      edit(`Import ${preview.rows} history records?`,()=>{const t=toggle('Assign to the confirmed viewers instead of unknown',false);
       t.disabled=!confirmed();return t;},input=>async()=>{
       const result=await call(history.importCommit({id:preview.id,assignCurrent:input.checked}));
       if(result)say(`${result.newRecords} new records; ${result.unchanged} unchanged.`);return !!result;
      });
     }));
    }
   }
   if(recording&&state){
    const p=document.createElement('p');p.textContent=state.bridgeActive?'Recording bridge connected.':'Live collection unavailable in this build. Preferences are stored locally.';
    box.append(p,button('Recording preferences','history-recording',()=>edit('Recording preferences',()=>({
     global:toggle('Enable recording globally',state.enabled),
     services:services.filter(s=>s.id!=='steam').map(s=>({id:s.id,control:toggle(s.label,state.services[s.id]===true)})),
    }),x=>async()=>{
     const result=await call(recording.set({enabled:x.global.checked,services:Object.fromEntries(x.services.map(s=>[s.id,s.control.checked]))}));
     if(result)await refresh();return !!result;
    })));
   }
   const review=connected.review;
   if(review) box.append(button('Review a known title','category-review',async()=>{
    const titles=await call(review.targets({}));if(!titles?.length){say('No known titles available to review.');return;}
    edit('Optional category review',()=>({
     viewer:options('Viewer',viewers.filter(v=>!v.archived).map(v=>({id:v.id,label:v.name}))),
     work:options('Title',titles.map(t=>({id:t.id,label:`${t.title} · ${t.kind}`}))),
     category:options('Category',[{id:'liked',label:'Liked'},{id:'neutral',label:'Neutral'},{id:'disliked',label:'Disliked'}]),
    }),x=>async()=>{
     const viewerId=viewers.find(v=>!v.archived&&v.id===x.viewer.value)?.id;
     const category=x.category.value,workId=x.work.value;
     if(!viewerId||!workId||(category!=='liked'&&category!=='neutral'&&category!=='disliked')){say('Choose a viewer, title and category.');return false;}
     const id=await call(review.rate({viewerId,workId,category}));if(id)say('Category saved.');return !!id;
    });
   }));
  }
 $('return').onclick=async()=>{if(launch?.id){const r=await call(connected.launch.return({id:launch.id}));if(r){launch=r;renderLaunch();}await refresh();}};
  const catalog=connected.catalog,watchlist=connected.watchlist,continuing=connected.continuing;
  const mediaLayout=document.getElementById('media-layout') as HTMLTemplateElement|null;
  if(mediaLayout&&catalog&&watchlist&&continuing)$('settings').before(mediaLayout.content.cloneNode(true));
  else document.getElementById('media-nav')?.setAttribute('hidden','');
  type Card=import('../domain/catalog').CatalogCard;
  type Offer=import('../domain/catalog').OfferDecision;
  let savedEpoch=0,searchEpoch=0,detailEpoch=0,detailFocus:string|null=null,searchTerm='',shownSet:string|null=null;
  const currentSet=()=>confirmed()?selection?.set?.id??null:null;
  const canWatch=(o:Offer)=>o.access==='confirmed'||o.access==='unverified';
  function mediaText(parent:HTMLElement,text:string,tag='p') {const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;}
  function offerLabel(o:Offer) {
   const label=services.find(s=>s.id===o.serviceId)?.label??o.serviceId;
   let price='';
   if(o.price)try{
    const fmt=new Intl.NumberFormat(undefined,{style:'currency',currency:o.price.currency});
    price=' · '+fmt.format(o.price.minorUnits/10**(fmt.resolvedOptions().maximumFractionDigits??2));
   }catch{/* No displayable currency format. */}
   const cost=o.cost==='additional'?' · Additional cost'+price:o.cost==='included'?' · Included':o.cost==='free'?' · Free':'';
   return label+cost+(o.access==='unverified'?' · Availability unverified':'');
  }
  function closeMediaDetail(focus=true) {
   detailEpoch++;$('media-detail').hidden=true;clear('media-detail');$('media-overview').hidden=false;
   if(focus)restoreFocus(detailFocus);
   detailFocus=null;
  }
  async function detailMedia(id:string,key:string,position?:number|null,editionId:string|null=null,resumeScope?:string) {
   if(!catalog||!watchlist)return;
   const epoch=++detailEpoch,setId=currentSet();
   const detail=await call(catalog.detail({workId:id,editionId}));
   if(!detail||route!=='media'||epoch!==detailEpoch||setId!==currentSet())return;
   detailFocus=key;$('media-overview').hidden=true;
   const box=clear('media-detail');box.hidden=false;
   mediaText(box,detail.work.title,'h3');
   const intendedEdition=detail.editions.find(e=>e.id===editionId);
   if(intendedEdition)mediaText(box,'Intended edition: '+intendedEdition.label);
   if(detail.overview)mediaText(box,detail.overview);
   if(position!=null)mediaText(box,`Saved position: ${formatPosition(position)}. Seek manually if the provider offers it.`);
   const available=detail.offers.filter(canWatch);
   if(!available.length)mediaText(box,detail.offers.some(o=>o.access==='inaccessible')
    ?'Known inaccessible offers; no eligible service for this title.':'No eligible availability evidence for this title.');
   for(const offer of available) {
    const edition=detail.editions.find(e=>e.id===offer.editionId);
    const b=button('Open '+offerLabel(offer)+(edition?' · '+edition.label:''),'media-offer-'+offer.offerId,()=>{
     if(!setId||setId!==currentSet()||active()){say('Confirm viewers before launching.');return;}
     edit('Open service homepage?',()=>{
      mediaText($('editor-fields'),`Find “${detail.work.title}”${edition||intendedEdition?' · '+(edition??intendedEdition)?.label:''} manually on the service homepage. This does not start the title or seek.`);
      if(position!=null)mediaText($('editor-fields'),`Intended position: ${formatPosition(position)}. Seek manually.`);
      if(offer.cost==='additional')mediaText($('editor-fields'),'Additional cost may apply. The hub will not buy, rent, or subscribe.');
      return null;
     },()=>async()=>{
      if(setId!==currentSet()||active())return false;
      const started=await call(catalog.open({setId,workId:detail.work.id,editionId,offerId:offer.offerId,acceptAdditionalCost:offer.cost==='additional',
       ...(resumeScope?{resume:{scopeWorkId:resumeScope,positionMs:position??null}}:{})}));
      if(!started)return false;launch=started;renderLaunch();return true;
     });
     $('editor-form').querySelector<HTMLButtonElement>('button[type=submit]')!.textContent='Open homepage';
    });
    b.disabled=!setId||active();box.append(b);
   }
   const save=button('Save to Watch Later','media-save',async()=>{
    if(!setId||currentSet()!==setId||active())return;
    if(await call(watchlist.change({setId,workId:id,saved:true}))){
     say('Saved to Watch Later for the current viewers.');void refreshSavedMedia();
    }
   });
   save.disabled=!setId||active();
   const back=button('Back to media','media-back',()=>{closeMediaDetail();void refreshSavedMedia();});
   box.append(save,back);back.focus();
  }
  const formatPosition=(ms:number)=>{
   const seconds=Math.floor(ms/1000);
   return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  };
  function mediaCard(parent:HTMLElement,card:Card,prefix:string,id:string|null=card.work.id,position?:number|null,editionId:string|null=null) {
   const key=prefix+card.work.id;
   const row=document.createElement('div');row.className='setting-row';
   const offers=card.offers.filter(canWatch);
   mediaText(row,card.work.title+(card.work.year?` (${card.work.year})`:'')+
    (offers.length?' · '+offers.map(offerLabel).join(' / '):
     card.offers.some(o=>o.access==='inaccessible')?' · Inaccessible':' · No eligible availability evidence'),'span');
   if(id)row.append(button('Details: '+card.work.title,key,()=>detailMedia(id,key,position,editionId,prefix==='continue-'?card.work.id:undefined)));
   parent.append(row);return row;
  }
  function more(parent:HTMLElement,next:string|null,after:string|null,key:string,fetch:(after:string|null)=>unknown) {
   if(after)parent.append(button('First page',key+'-first',()=>fetch(null)));
   if(next)parent.append(button('Next page',key+'-next',()=>fetch(next)));
  }
  async function runSearch(after:string|null=null) {
   const epoch=++searchEpoch,term=searchTerm;
   if(!catalog||!term){clear('catalog-results');return;}
   const result=await call(catalog.search({term,after}));
   if(epoch!==searchEpoch||route!=='media')return;
   const key=keyOf(document.activeElement as HTMLElement);
   const box=clear('catalog-results');
   if(!result){mediaText(box,'Search unavailable. Try again.');return;}
   if(!result.items.length)mediaText(box,result.next?'No eligible results on this page.':'No eligible results.');
   for(const card of result.items)mediaCard(box,card,'search-');
   more(box,result.next,after,'search',runSearch);
   if(key&&document.activeElement===document.body)restoreFocus(key);
  }
  async function refreshSavedMedia(watchAfter:string|null=null,continueAfter:string|null=null) {
   if(!watchlist||!continuing||!mediaLayout)return;
   const setId=currentSet(),epoch=++savedEpoch;
   if(shownSet!==setId){
    closeMediaDetail(false);clear('watchlist-results');clear('continue-results');
    clear('analytics-observed');clear('analytics-asserted');shownSet=setId;
    $<HTMLSelectElement>('analytics-viewer').value='';
   }
   if(!setId) {
    clear('watchlist-results').textContent='Confirm viewers to see their Watch Later list.';
    clear('continue-results').textContent='Confirm viewers to see their saved targets.';
    $('analytics-status').textContent='Confirm viewers to see their local history.';
    $<HTMLSelectElement>('analytics-viewer').disabled=true;
    return;
   }
   const [list,cont]=await Promise.all([call(watchlist.list({setId,after:watchAfter})),call(continuing.list({setId,after:continueAfter}))]);
   if(route!=='media'||epoch!==savedEpoch||setId!==currentSet())return;
   const key=keyOf(document.activeElement as HTMLElement);
   const savedBox=clear('watchlist-results'),continueBox=clear('continue-results');
   if(list){
    if(!list.items.length)mediaText(savedBox,'No saved titles on this page.');
    for(const card of list.items){
     const row=mediaCard(savedBox,card,'saved-');
     const remove=button('Remove '+card.work.title,'remove-'+card.work.id,async()=>{
      if(currentSet()===setId&&!active()&&await call(watchlist.change({setId,workId:card.work.id,saved:false})))void refreshSavedMedia(watchAfter,continueAfter);
     });remove.disabled=active();row.append(remove);
    }
    more(savedBox,list.next,watchAfter,'watchlist',after=>refreshSavedMedia(after,continueAfter));
   }else mediaText(savedBox,'Watch Later unavailable.');
   if(cont){
    if(!cont.items.length)mediaText(continueBox,'No stored targets on this page. Viewing progress is unknown.');
    for(const card of cont.items){
     const intent=card.progress.intended;
     const row=mediaCard(continueBox,card,'continue-',intent?.workId??null,intent?.positionMs,intent?.editionId);
     mediaText(row,intent?`${intent.targetTitle??'Unknown title'}${intent.positionMs===null?'':' · '+formatPosition(intent.positionMs)} · ${intent.provenance} source`:
      'Stored target could not be resolved. No next episode inferred.');
     if(card.nextEpisode){
      mediaText(row,card.nextEpisode.suggested?'Suggested next episode · start at 0:00 (saved position unchanged)':'Next episode · optional manual navigation');
      mediaCard(row,card.nextEpisode.card,'next-');
     }
    }
    more(continueBox,cont.next,continueAfter,'continue',after=>refreshSavedMedia(watchAfter,after));
   }else mediaText(continueBox,'Saved targets unavailable.');
   if(key&&document.activeElement===document.body)restoreFocus(key);
  }
  const searchForm=document.getElementById('catalog-search') as HTMLFormElement|null;
  if(searchForm)$('catalog-term').oninput=()=>{
   if(!$<HTMLInputElement>('catalog-term').value.trim()){searchTerm='';void runSearch();}
  };
  if(searchForm)searchForm.onsubmit=e=>{
   e.preventDefault();searchTerm=$<HTMLInputElement>('catalog-term').value.trim();void runSearch();
  };
  let analyticsEpoch=0;
  async function renderAnalytics(observedAfter:string|null=null,assertedAfter:string|null=null) {
   if(!connected.analytics||!mediaLayout)return;
   const setId=currentSet(),epoch=++analyticsEpoch;
   const observedBox=clear('analytics-observed'),assertedBox=clear('analytics-asserted');
   const picker=$<HTMLSelectElement>('analytics-viewer');
   const previous=picker.value;
   picker.replaceChildren();
   const exact=document.createElement('option');exact.value='';exact.textContent='Exact current group';picker.append(exact);
   const members=viewers.filter(v=>selection?.set?.members.includes(v.id)&&!v.archived);
   for(const viewer of members){
    const option=document.createElement('option');option.value=viewer.id;option.textContent=viewer.name+' · individual history';picker.append(option);
   }
   const chosenViewer=members.find(v=>v.id===previous);
   picker.value=chosenViewer?.id??'';picker.disabled=!setId;
   $('analytics-status').textContent=setId?'Live collection unavailable. These are local evidence pages, not complete viewing totals.':
    'Confirm viewers to see their local history.';
   if(!setId)return;
   const scope:import('../domain/catalog').HistoryScope=chosenViewer?{kind:'viewer',setId,viewerId:chosenViewer.id}:{kind:'exact',setId};
   const [observed,asserted]=await Promise.all([
    call(connected.analytics.observed({scope,after:observedAfter})),call(connected.analytics.asserted({scope,after:assertedAfter})),
   ]);
   if(route!=='media'||epoch!==analyticsEpoch||setId!==currentSet())return;
   if(!observed)mediaText(observedBox,'Measured history unavailable.');
   else if(!observed.items.length)mediaText(observedBox,'No attributable measured intervals on this page. Viewing remains unknown.');
   if(!asserted)mediaText(assertedBox,'Reported history unavailable.');
   else if(!asserted.items.length)mediaText(assertedBox,'No included imported or manual assertions on this page.');
   if(observed?.truncated)mediaText(observedBox,'Some streams exceeded the analysis limit. Results are incomplete.');
   for(const row of observed?.items??[])mediaText(observedBox,`${row.title??'Unknown title'} · ${formatPosition(row.activeMs)} active · ${formatPosition(row.contentMs)} played content · ${formatPosition(row.uniqueMs)} unique content (per stream/timeline)${row.measuredCount!==null?' · '+row.measuredCount+' measured viewing(s) in this evidence':' · completion unknown'}`);
   const summary=document.createElement('div');
   observedBox.append(button('Combine observed sessions','analytics-summary',async()=>{
    const result=await call(connected.analytics!.summary({scope}));
    if(route!=='media'||epoch!==analyticsEpoch||setId!==currentSet())return;
    summary.replaceChildren();
    if(!result||result.limited){mediaText(summary,result?'Ledger exceeds the combined analysis limit. Use the interval pages.':'Combined history unavailable.');return;}
    if(!result.items.length)mediaText(summary,'No attributable measured coverage.');
    for(const r of result.items)mediaText(summary,`${r.title??'Unknown title'} · same timeline across sessions: ${formatPosition(r.uniqueMs)} unique, ${formatPosition(r.contentMs-r.uniqueMs)} replayed content · ${r.started?'started threshold met':'started threshold not established'} · ${r.measuredCount===null?'completion unknown':r.measuredCount+' measured viewing(s)'}`);
   }),summary);
   for(const [i,row] of (asserted?.items??[]).entries()){
    const line=mediaText(assertedBox,`${row.title??'Unknown title'} · ${row.source} · reported ${row.reported.replaceAll('_',' ')}${row.atMs===null?' · viewing time unknown':' · '+new Date(row.atMs).toLocaleDateString()}`);
    const id=row.workId,key='asserted-detail-'+i;
    if(id)line.append(' ',button('Details: '+(row.title??'Unknown title'),key,()=>detailMedia(id,key)));
   }
   more(observedBox,observed?.next??null,observedAfter,'observed',after=>renderAnalytics(after,assertedAfter));
   more(assertedBox,asserted?.next??null,assertedAfter,'asserted',after=>renderAnalytics(observedAfter,after));
  }
  if(searchForm)$('analytics-viewer').onchange=()=>{void renderAnalytics();};
  function setRoute(next:string){
   if(route==='media'&&next!=='media'){closeMediaDetail(false);searchEpoch++;}
   route=next;for(const id of ['home','services','settings','media']){const section=document.getElementById(id);if(section)section.hidden=id!==route;}
   document.querySelectorAll<HTMLButtonElement>('[data-route]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.route===route)));
   if(route==='media'){void refreshSavedMedia();void renderAnalytics();void runSearch();}
  }
 document.querySelectorAll<HTMLButtonElement>('[data-route]').forEach(b=>b.onclick=()=>setRoute(b.dataset.route??'home'));
 let refreshEpoch=0;
  async function refresh(reset=false){const epoch=++refreshEpoch;const [v,s,c,d,l,r,rec]=await Promise.all([call(connected.viewer.list({})),call(connected.service.list({})),call(connected.viewerSet.getCurrent({})),call(connected.display.list({})),call(connected.launch.status({})),history?call(history.recent({})):null,recording?call(recording.get({})):null]);if(epoch!==refreshEpoch)return;
    const key=keyOf(document.activeElement as HTMLElement);if(v)viewers=v;if(s)services=s;if(c){selection=c;if(reset)dirty=false;if(reset||!dirty)chosen=new Set(c.set?.members??[]);}chosen=new Set([...chosen].filter(id=>viewers.some(v=>v.id===id&&!v.archived)));if(l){launch=l;renderLaunch();}if(d)renderDisplays(d);renderViewers();renderServices();renderRecent(r);renderHistorySettings(rec);if(route==='media')void renderAnalytics();if(!editor.open)restoreFocus(key);
 }
 function move(dx:number,dy:number){const all=focusable();if(!all.length)return;const current=document.activeElement as HTMLElement;if(!all.includes(current)){all[0].focus();return;}const a=current.getBoundingClientRect();const ax=a.x+a.width/2,ay=a.y+a.height/2;
  let best:HTMLElement|undefined,score=Infinity;for(const b of all){if(b===current)continue;const r=b.getBoundingClientRect(),x=r.x+r.width/2-ax,y=r.y+r.height/2-ay,along=x*dx+y*dy,cross=Math.abs(x*dy-y*dx);if(along<=2)continue;const cost=along+cross*3;if(cost<score){score=cost;best=b;}}
  if(!best){const idx=all.indexOf(current);best=all[(idx+(dx+dy>0?1:-1)+all.length)%all.length];}best.focus();best.scrollIntoView({block:'nearest',inline:'nearest'});
 }
  function back(){if(editor.open)closeEditor();else if(route==='media'&&!$('media-detail').hidden)closeMediaDetail();else if(route!=='home'){setRoute('home');restoreFocus('nav-home');}}
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();back();return;}if((e.target as HTMLElement).tagName==='SELECT'||((e.target as HTMLElement).tagName==='INPUT'&&(e.target as HTMLInputElement).type!=='checkbox'))return;const dir:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};if(dir[e.key]){e.preventDefault();move(...dir[e.key]);}});
 let prior:boolean[]=[],lastDir='',repeatAt=0;
 function poll(now:number){let pad:Gamepad|null|undefined;try{pad=Array.from(navigator.getGamepads?.()??[]).find(p=>p?.connected);}catch{}if(pad){const pressed=(i:number)=>!!pad?.buttons[i]?.pressed;const x=pressed(14)?-1:pressed(15)?1:Math.abs(pad.axes[0]??0)>.55?Math.sign(pad.axes[0]):0;const y=pressed(12)?-1:pressed(13)?1:Math.abs(pad.axes[1]??0)>.55?Math.sign(pad.axes[1]):0;const dx=x&&Math.abs(pad.axes[0]??0)>=Math.abs(pad.axes[1]??0)?x:y?0:x,dy=dx?0:y;const key=dx||dy?dx+','+dy:'';
  if(key&&(key!==lastDir||now>=repeatAt)){const focused=document.activeElement as HTMLElement;
   if(focused.tagName==='SELECT'&&dy){const sel=focused as HTMLSelectElement,previous=sel.selectedIndex;sel.selectedIndex=Math.max(0,Math.min(sel.options.length-1,previous+dy));if(sel.selectedIndex!==previous)sel.dispatchEvent(new Event('change',{bubbles:true}));}
   else move(dx,dy);repeatAt=now+(key===lastDir?150:350);}lastDir=key;
  if(prior.length&&pressed(0)&&!prior[0]){const el=document.activeElement as HTMLElement;if(el.tagName==='BUTTON'||(el as HTMLInputElement).type==='checkbox')el.click();}
 if(prior.length&&pressed(1)&&!prior[1])back();prior=pad.buttons.map(x=>x.pressed);}else{prior=[];lastDir='';}requestAnimationFrame(poll);}
 connected.onChange(()=>{void refresh();});void refresh(true);requestAnimationFrame(poll);
})();
