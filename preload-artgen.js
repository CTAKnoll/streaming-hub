'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('artgen', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  save: (relPath, b64) => ipcRenderer.invoke('artgen-save', relPath, b64),
  log: (msg) => ipcRenderer.send('artgen-log', msg),
  done: (ok) => ipcRenderer.send('artgen-done', ok),
});
