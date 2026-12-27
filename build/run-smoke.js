'use strict';
const {spawn,spawnSync}=require('node:child_process');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {createInterface}=require('node:readline');

const root=join(__dirname,'..');
const success='[smoke] SQLite and validated preload handlers passed';
const timeoutMs=30000;

async function run() {
  const target=process.argv[2];
  const exe=target?resolve(target):require('electron');
  const args=target?['--smoke']:[root,'--smoke'];
  const scratch=await mkdtemp(join(tmpdir(),'hub-smoke-'));
  try {
    const child=spawn(exe,args,{
      cwd:root,env:{...process.env,HTPC_SMOKE_DIR:scratch},stdio:['ignore','pipe','inherit'],
    });
    let passed=false,timedOut=false;
    const stdout=createInterface({input:child.stdout});
    stdout.on('line',line=>{
      console.log(line);
      if(line===success)passed=true;
    });
    const timer=setTimeout(()=>{
      timedOut=true;
      if(child.pid&&child.exitCode===null&&child.signalCode===null&&process.platform==='win32'){
        // A modal dialog can hold Electron open. Stop only this smoke process tree.
        spawnSync('taskkill.exe',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore',timeout:5000,windowsHide:true});
      }
      child.kill('SIGKILL');
      child.stdout.destroy();
    },timeoutMs);
    try {
      const {code,signal}=await new Promise((resolve,reject)=>{
        child.once('error',reject);
        child.once('close',(code,signal)=>resolve({code,signal}));
      });
      if(timedOut)throw new Error(`Electron did not shut down within ${timeoutMs/1000}s (possible hang or error dialog)`);
      if(code!==0)throw new Error(`Electron exited with ${signal||code}`);
      if(!passed)throw new Error('Electron exited without confirming the smoke assertions');
    } finally {
      clearTimeout(timer);
    }
  } finally {
    // Chromium can hold profile files open until exit, especially on Windows.
    await rm(scratch,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  }
  console.log('[smoke] Electron exited and the disposable profile was removed');
}

run().catch(error=>{
  console.error(`[smoke] ${error.message}`);
  process.exitCode=1;
});
