'use strict';
const { app, BrowserWindow, Menu, dialog } = require('electron');
const { join } = require('node:path');
const SMOKE=process.argv.includes('--smoke');
const DEV=process.argv.includes('--dev');
const scratch=SMOKE?process.env.HTPC_SMOKE_DIR:undefined;
let win,composition;
if(scratch)app.setPath('userData',scratch);
if(SMOKE)process.on('uncaughtException',error=>{console.error(error);app.exit(1);});
if(process.argv.some(a=>['--diag-launch','--fetch-art','--shot'].includes(a))){
 console.error('Legacy diagnostic/art/screenshot modes are disabled pending safe migration.');app.exit(1);
}else if(SMOKE&&!scratch){
 console.error('Run smoke checks through build/run-smoke.js so the profile is cleaned up after exit.');app.exit(1);
}else if(!app.requestSingleInstanceLock()){app.quit();}
else{
 app.on('second-instance',()=>{if(win&&!win.isDestroyed()){win.show();win.focus();}});
 app.on('web-contents-created',(_e,contents)=>{
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  contents.on('will-navigate',e=>e.preventDefault());
  contents.on('will-attach-webview',e=>e.preventDefault());
  contents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  contents.session.setPermissionCheckHandler(()=>false);
 });
 app.whenReady().then(async()=>{
  Menu.setApplicationMenu(null);
  const data=app.getPath('userData');
  const {compose}=require('./compiled/src/main/composition');
  const {applyDisplay}=require('./compiled/src/main/display-electron');
  win=new BrowserWindow({width:1280,height:800,show:false,autoHideMenuBar:true,backgroundColor:'#04050a',icon:join(__dirname,'build','icon.ico'),webPreferences:{preload:join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,spellcheck:false,backgroundThrottling:false}});
  composition=compose(win,__dirname,data,SMOKE);
  await win.loadFile(join(__dirname,'renderer','index.html'));
  if(SMOKE){
    const result=await win.webContents.executeJavaScript(`(async()=>({
      bridge:!!window.hub,viewers:await window.hub.viewer.list(),services:await window.hub.service.list(),
      invalid:await window.hub.launch.start({serviceId:"netflix",url:"file:///test"}),
      recent:await window.hub.history.recent(),recording:await window.hub.recording.get(),
      invalidExport:await window.hub.history.export({path:"file:///test"}),
       review:await window.hub.review.targets(),
       search:await window.hub.catalog.search({term:"smoke",after:null}),
       unsafeOffer:await window.hub.catalog.open({url:"https://example.invalid/"}),
       watchlist:await window.hub.watchlist.list({setId:"00000000-0000-4000-8000-000000000001",after:null}),
       mediaRoute:!!document.getElementById("media")
    }))()`);
    if(!result.bridge||!result.viewers.ok||!result.services.ok||result.invalid.ok||!result.recent.ok||
      result.recent.value!==null||!result.recording.ok||result.recording.value.enabled||
       result.recording.value.bridgeActive||result.invalidExport.ok||!result.review.ok||result.review.value.length||
       !result.search.ok||result.search.value.items.length||result.unsafeOffer.ok||result.watchlist.ok||!result.mediaRoute)
      throw new Error('Smoke assertions failed');
   app.once('will-quit',()=>console.log('[smoke] SQLite and validated preload handlers passed'));
   app.quit();return;
  }
  applyDisplay(win,DEV?null:composition.initialDisplay);win.show();win.focus();
  // Chromium Gamepad input requires a trusted browser activation.
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Shift'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Shift'});
 }).catch(e=>{console.error('[hub] Startup failed');if(SMOKE){console.error(e);composition?.dispose();}else dialog.showErrorBox('Streaming Hub','Startup failed. Check the local configuration and database. No reset was attempted.');app.exit(1);});
 app.on('before-quit',()=>composition?.dispose());
 app.on('window-all-closed',()=>app.quit());
}
