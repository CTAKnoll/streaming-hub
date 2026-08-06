'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('htpc', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  launchService: (id) => ipcRenderer.invoke('launch-service', id),
  quitShell: () => ipcRenderer.send('quit-shell'),
  closeService: () => ipcRenderer.send('close-service'),
  onShellEvent: (cb) => ipcRenderer.on('shell-event', (_e, payload) => cb(payload)),
});
