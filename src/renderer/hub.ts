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
 function edit<T>(title:string,build:()=>T,save:(fields:T)=>()=>Promise<boolean>){invoker=document.activeElement as HTMLElement; $('editor-title').textContent=title;$('editor-error').textContent='';clear('editor-fields');saveEditor=save(build());editor.showModal();editor.querySelector<HTMLElement>('input,button')?.focus();}
 function focusable(root:ParentNode=editor.open?editor:document){return [...root.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled])')].filter(e=>e.getClientRects().length>0);}
 const keyOf=(e:HTMLElement|null)=>e?.dataset.focus||e?.id||null;
 function restoreFocus(key:string|null){const all=focusable();(all.find(e=>keyOf(e)===key)??all[0])?.focus();}
 function closeEditor(){const key=keyOf(invoker);editor.close();saveEditor=null;restoreFocus(key);}
 $('editor-cancel').onclick=closeEditor;editor.addEventListener('cancel',e=>{e.preventDefault();closeEditor();});$<HTMLFormElement>('editor-form').onsubmit=async e=>{e.preventDefault();if(saveEditor&&await saveEditor())closeEditor();};
 if(!api){say('Application connection unavailable.');return;}
 const connected=api;
 const active=()=>!!launch?.id&&!['idle','completed','failed','interrupted'].includes(launch.state);
 const confirmed=()=>!dirty&&selection?.confirmed===true&&selection.set?.members.length===chosen.size&&selection.set.members.every(id=>chosen.has(id));
 function updateSelection(){ $('selection-status').textContent=confirmed()?'Viewers confirmed':chosen.size?'Confirm these viewers before launching.':'Select at least one viewer. Add viewers in Settings or below.';confirm.disabled=!chosen.size||active(); }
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
 confirm.onclick=async()=>{const set=await call(connected.viewerSet.resolve({members:[...chosen]}));if(!set)return;const value=await call(connected.viewerSet.confirmCurrent({id:set.id}));if(value){selection=value;dirty=false;const key=keyOf(document.activeElement as HTMLElement);renderViewers();restoreFocus(key);say('Viewers confirmed.');}};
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
 $('return').onclick=async()=>{if(launch?.id){const r=await call(connected.launch.return({id:launch.id}));if(r){launch=r;renderLaunch();}await refresh();}};
 function setRoute(next:string){route=next;for(const id of ['home','services','settings'])$(id).hidden=id!==route;document.querySelectorAll<HTMLButtonElement>('[data-route]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.route===route)));}
 document.querySelectorAll<HTMLButtonElement>('[data-route]').forEach(b=>b.onclick=()=>setRoute(b.dataset.route??'home'));
 let refreshEpoch=0;
 async function refresh(reset=false){const epoch=++refreshEpoch;const [v,s,c,d,l]=await Promise.all([call(connected.viewer.list({})),call(connected.service.list({})),call(connected.viewerSet.getCurrent({})),call(connected.display.list({})),call(connected.launch.status({}))]);if(epoch!==refreshEpoch)return;
  const key=keyOf(document.activeElement as HTMLElement);if(v)viewers=v;if(s)services=s;if(c){selection=c;if(reset||!dirty)chosen=new Set(c.set?.members??[]);}chosen=new Set([...chosen].filter(id=>viewers.some(v=>v.id===id&&!v.archived)));if(l){launch=l;renderLaunch();}if(d)renderDisplays(d);renderViewers();renderServices();if(!editor.open)restoreFocus(key);
 }
 function move(dx:number,dy:number){const all=focusable();if(!all.length)return;const current=document.activeElement as HTMLElement;if(!all.includes(current)){all[0].focus();return;}const a=current.getBoundingClientRect();const ax=a.x+a.width/2,ay=a.y+a.height/2;
  let best:HTMLElement|undefined,score=Infinity;for(const b of all){if(b===current)continue;const r=b.getBoundingClientRect(),x=r.x+r.width/2-ax,y=r.y+r.height/2-ay,along=x*dx+y*dy,cross=Math.abs(x*dy-y*dx);if(along<=2)continue;const cost=along+cross*3;if(cost<score){score=cost;best=b;}}
  if(!best){const idx=all.indexOf(current);best=all[(idx+(dx+dy>0?1:-1)+all.length)%all.length];}best.focus();best.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 function back(){if(editor.open)closeEditor();else if(route!=='home'){setRoute('home');restoreFocus('nav-home');}}
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();back();return;}if((e.target as HTMLElement).tagName==='INPUT')return;const dir:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};if(dir[e.key]){e.preventDefault();move(...dir[e.key]);}});
 let prior:boolean[]=[],lastDir='',repeatAt=0;
 function poll(now:number){let pad:Gamepad|null|undefined;try{pad=Array.from(navigator.getGamepads?.()??[]).find(p=>p?.connected);}catch{}if(pad){const pressed=(i:number)=>!!pad?.buttons[i]?.pressed;const x=pressed(14)?-1:pressed(15)?1:Math.abs(pad.axes[0]??0)>.55?Math.sign(pad.axes[0]):0;const y=pressed(12)?-1:pressed(13)?1:Math.abs(pad.axes[1]??0)>.55?Math.sign(pad.axes[1]):0;const dx=x&&Math.abs(pad.axes[0]??0)>=Math.abs(pad.axes[1]??0)?x:y?0:x,dy=dx?0:y;const key=dx||dy?dx+','+dy:'';
 if(key&&(key!==lastDir||now>=repeatAt)){move(dx,dy);repeatAt=now+(key===lastDir?150:350);}lastDir=key;
 if(prior.length&&pressed(0)&&!prior[0]){const el=document.activeElement as HTMLElement;if(el.tagName==='BUTTON'||(el as HTMLInputElement).type==='checkbox')el.click();}
 if(prior.length&&pressed(1)&&!prior[1])back();prior=pad.buttons.map(x=>x.pressed);}else{prior=[];lastDir='';}requestAnimationFrame(poll);}
 connected.onChange(()=>{void refresh();});void refresh(true);requestAnimationFrame(poll);
})();
