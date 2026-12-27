'use strict';
const {spawnSync}=require('node:child_process');
const {join}=require('node:path');
// require('electron') resolves the installed binary; ELECTRON_RUN_AS_NODE avoids GUI.
const result=spawnSync(require('electron'),[join(__dirname,'electron-db-check.js')],{stdio:'inherit',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
process.exitCode=result.status??1;
