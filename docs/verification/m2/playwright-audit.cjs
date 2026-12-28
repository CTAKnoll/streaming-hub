'use strict';
// Run after build. PLAYWRIGHT_MODULE must resolve playwright-core; no app dependencies added.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {_electron}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=resolve(__dirname,'../../..');
const load=p=>require(join(root,'compiled',p));
const scratch=fs.mkdtempSync('/tmp/opencode/m2-playwright-');
const evidence=join(scratch,'evidence');fs.mkdirSync(evidence);
const data=join(scratch,'profile');fs.mkdirSync(data);
const dbFile=join(data,'hub.sqlite');
const {openDatabase}=load('src/infrastructure/sqlite/database');
const {seedObservation,seedBinding,fixtureObservationApp,launchId}=load('tests/support/observation-db');
const {observation}=load('tests/support/observation');
const {pointer}=load('src/infrastructure/sqlite/pointer-writer');
const ids={'alice':'00000000-0000-4000-8000-000000000301','bob':'00000000-0000-4000-8000-000000000302',
 'alice-solo':'00000000-0000-4000-8000-000000000303','bob-solo':'00000000-0000-4000-8000-000000000304',
 'pair':'00000000-0000-4000-8000-000000000305'};
const bobPointer=()=>pointer(db,ids['bob-solo'],'series');
let app,page,db;
const results=[];
const pass=name=>{results.push(name);console.log('PASS',name);};
const count=table=>Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n);
async function start(){
 app=await _electron.launch({executablePath:join(root,'node_modules/electron/dist/electron'),
  args:[join(scratch,'entry.cjs'),'--dev','--no-sandbox'],env:{...process.env,HTPC_CONFIG:join(scratch,'absent-config.json')}});
 page=await app.firstWindow();page.setDefaultTimeout(10000);
 page.on('pageerror',error=>results.push('PAGE ERROR: '+error.message));
 await page.locator('#viewers button').first().waitFor();
 await app.context().tracing.start({screenshots:true,snapshots:true});
 db=openDatabase(dbFile);
}
async function stop(name){
 await app.context().tracing.stop({path:join(evidence,name+'.zip')}).catch(()=>{});
 db?.close();db=null;await app.close();app=null;
}
const click=name=>page.getByRole('button',{name,exact:true}).click();
async function save(){await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#editor').waitFor({state:'hidden'});}
async function message(text){await page.waitForFunction(t=>document.querySelector('#message').textContent.includes(t),text);}
async function dialog(openPath,savePath,canceled=false){
 await app.evaluate(({dialog},{openPath,savePath,canceled})=>{
  dialog.showOpenDialog=async()=>({canceled,filePaths:openPath?[openPath]:[]});
  dialog.showSaveDialog=async()=>({canceled,filePath:savePath});
 },{openPath,savePath,canceled});
}
(async()=>{
 db=openDatabase(dbFile);
 // Repository fixtures use non-UUID shorthand IDs; adapt them before any inserts
 // so the actual renderer's validated viewer API receives production-valid IDs.
 const adapt=sql=>sql.replace(/alice-solo|bob-solo|alice|bob|pair/g,key=>ids[key]);
 seedObservation(new Proxy(db,{get(target,key){
  if(key==='exec')return sql=>target.exec(adapt(sql));
  if(key==='prepare')return sql=>target.prepare(adapt(sql));
  const value=target[key];return typeof value==='function'?value.bind(target):value;
 }}));seedBinding(db);
 const f=fixtureObservationApp(db);
 assert.ok((await f.app.accept(f.source,{recordingRevision:f.app.permission(f.source).revision,events:[1,2,3,4].map(observation)})).every(a=>a.result==='accepted'));
 db.prepare("UPDATE launch_session SET state='completed',ended_at_ms=? WHERE id=?").run(1800000100000,launchId);
 f.app.policy.replace(false,{});db.close();
 fs.writeFileSync(join(scratch,'entry.cjs'),`require('electron').app.setPath('userData',${JSON.stringify(data)});require(${JSON.stringify(join(root,'main.js'))});`);
 await start();
 assert.equal(await app.evaluate(({app})=>app.getPath('userData')),data);
 const raw=JSON.stringify(db.prepare('SELECT * FROM playback_event').all());
 await click('Alice');await click('Confirm viewers');await message('Viewers confirmed.');
 await click('Change attribution');await page.getByLabel('Alice',{exact:true}).uncheck();await page.getByLabel('Bob',{exact:true}).check();
 await page.locator('#editor-cancel').click();assert.equal(count('correction'),0);pass('Attribution cancel writes nothing');
 await click('Change attribution');await page.getByLabel('Alice',{exact:true}).uncheck();await page.getByLabel('Bob',{exact:true}).check();await save();
 assert.equal(bobPointer().target.positionMs,15000);
 assert.equal(await page.getByRole('button',{name:'Bob',exact:true}).getAttribute('aria-pressed'),'true');
 pass('UI reassignment updates pointer and current viewers');
 await click('Do not include in history');await save();
 assert.equal(bobPointer().target,null);
 await click('Undo last history change');await message('History change undone.');
 assert.equal(bobPointer().target.positionMs,15000);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM playback_event').all()),raw);
 pass('UI exclude then undo restores Bob pointer and preserves raw observations');
 await page.screenshot({path:join(evidence,'home.png')});
 await click('Settings');
 await click('Recording preferences');
 assert.equal(await page.getByLabel('Enable recording globally').isChecked(),false);
 await page.getByLabel('Enable recording globally').check();await page.getByLabel('Netflix',{exact:true}).check();await save();
 await click('Recording preferences');assert.equal(await page.getByLabel('Netflix',{exact:true}).isChecked(),true);
 assert.equal(await page.getByLabel('Hulu',{exact:true}).isChecked(),false);await page.keyboard.press('Escape');
 pass('Recording preferences default off; global/per-service changes saved');
 const input=join(scratch,'manual.json');
 const record={recordKey:'ui-row',mediaKey:'ui-unmapped-movie',kind:'movie',viewedAtMs:1800000000000,completed:true,positionMs:null,runtimeMs:null};
 fs.writeFileSync(input,JSON.stringify({version:1,records:[record]}));
 await dialog(input);
 await click('Import history for Netflix');await page.getByText('Import 1 history records?',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('Assign to the confirmed viewers instead of unknown').isChecked(),false);
 await page.locator('#editor-cancel').click();assert.equal(count('import_record'),0);pass('Import preview/cancel writes nothing and defaults to unknown');
 await click('Import history for Netflix');await save();await message('1 new records');
 assert.equal(db.prepare('SELECT default_viewer_set_id FROM import_record').get().default_viewer_set_id,null);
 await click('Import history for Netflix');await save();await message('0 new records; 1 unchanged.');
 pass('Manual import commits as unknown and repeated import is idempotent');
 fs.writeFileSync(input,JSON.stringify({version:1,records:[{...record,recordKey:'assigned-row',mediaKey:'assigned-movie'}]}));
 await click('Import history for Netflix');await page.getByLabel('Assign to the confirmed viewers instead of unknown').check();await save();
 assert.equal(db.prepare("SELECT count(*) AS n FROM import_record WHERE default_viewer_set_id=?").get(ids['bob-solo']).n,1);
 pass('Explicit import assignment uses confirmed Bob selection');
 const output=join(scratch,'export.json');await dialog(input,output);
 await click('Export private history');await message('Private history exported.');
 assert.ok(fs.readFileSync(output,'utf8').includes('ui-unmapped-movie'));pass('UI export retains unmapped manual title identity');
 const exported=fs.readFileSync(output,'utf8');await click('Export private history');await message('Export failed.');
 assert.equal(fs.readFileSync(output,'utf8'),exported);pass('Export refuses to overwrite existing files');
 await dialog(input,output,true);await click('Import history for Netflix');await click('Export private history');
 assert.equal(count('import_record'),2);pass('Native-dialog cancellation leaves import data unchanged');
 await dialog(input,output);
 fs.writeFileSync(input,'{"bad":"format"}');await click('Import history for Netflix');await message('History file does not match');
 assert.equal(count('import_record'),2);pass('Malformed manual import rejected without writes');
 await click('Review a known title');await click('Save');await message('Choose a viewer, title and category.');
 await page.getByRole('combobox',{name:/^Viewer/}).selectOption(ids.bob);await page.getByRole('combobox',{name:/^Title/}).selectOption('movie');
 await page.getByRole('combobox',{name:/^Category/}).selectOption('liked');await save();await message('Category saved.');
 assert.equal(db.prepare('SELECT category FROM rating_event WHERE viewer_id=?').get(ids.bob).category,'liked');
 pass('Category review validates required fields and persists individual rating');
 await page.screenshot({path:join(evidence,'settings.png')});
 await stop('first-run');await start();
 assert.equal(await page.getByRole('button',{name:'Bob',exact:true}).getAttribute('aria-pressed'),'true');
 assert.ok((await page.locator('#selection-status').innerText()).includes('Confirm'));
 assert.equal(bobPointer().target.positionMs,15000);
 assert.equal(count('import_record'),2);assert.equal(count('rating_event'),1);
 await click('Settings');await click('Recording preferences');
 assert.equal(await page.getByLabel('Enable recording globally').isChecked(),true);
 assert.equal(await page.getByLabel('Netflix',{exact:true}).isChecked(),true);
 assert.equal(await page.getByLabel('Hulu',{exact:true}).isChecked(),false);
 pass('Restart preserves selection (requires reconfirmation), pointers, imports, reviews and recording choices');
 await stop('restart');
 fs.writeFileSync(join(evidence,'results.json'),JSON.stringify({root,scratch,results},null,2));
 console.log('Evidence:',evidence);
})().catch(async error=>{
 console.error(error);if(page)await page.screenshot({path:join(evidence,'failure.png')}).catch(()=>{});
 if(app)await stop('failure').catch(()=>{});
 fs.writeFileSync(join(evidence,'results.json'),JSON.stringify({scratch,results,error:String(error)},null,2));
 console.error('Evidence:',evidence);process.exitCode=1;
});
