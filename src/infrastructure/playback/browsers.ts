import {accessSync,constants,statSync} from 'node:fs';
import {win32} from 'node:path';
import type {BrowserAdapter,BrowserId} from '../../application/ports/browser';
import type {LaunchCommand} from '../../application/ports/playback';

function installed(path:string):boolean{
  try{accessSync(path,constants.X_OK);return statSync(path).isFile();}catch{return false;}
}

function chromiumCommand(executable:string,url:string,profileDir:string):LaunchCommand{
  return {executable,args:['--app='+url,'--user-data-dir='+profileDir,'--no-first-run','--no-default-browser-check']};
}

export const browserAdapters:Readonly<Record<BrowserId,BrowserAdapter>>={
  edge:{
    id:'edge',
    label:'Microsoft Edge',
    findExecutable(){
      const local=process.env.LOCALAPPDATA;
      const paths=['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
      if(local&&win32.isAbsolute(local))paths.push(win32.join(local,'Microsoft','Edge','Application','msedge.exe'));
      return paths.find(installed)??null;
    },
    command:chromiumCommand,
  },
  chrome:{
    id:'chrome',
    label:'Google Chrome',
    findExecutable(){
      const paths=['/usr/bin/google-chrome-stable','/usr/bin/google-chrome','/opt/google/chrome/google-chrome'];
      return paths.find(installed)??null;
    },
    command:chromiumCommand,
  },
};

export function defaultBrowser(platform:NodeJS.Platform=process.platform):BrowserAdapter|null{
  if(platform==='win32')return browserAdapters.edge;
  if(platform==='linux')return browserAdapters.chrome;
  return null;
}
