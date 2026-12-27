'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const request = (channel) => (input = {}) => ipcRenderer.invoke(channel,input);
contextBridge.exposeInMainWorld('hub', Object.freeze({
  viewer: Object.freeze({list:request('viewer.list'),create:request('viewer.create'),rename:request('viewer.rename'),archive:request('viewer.archive')}),
  viewerSet: Object.freeze({resolve:request('viewerSet.resolve'),confirmCurrent:request('viewerSet.confirmCurrent'),getCurrent:request('viewerSet.getCurrent')}),
  service: Object.freeze({list:request('service.list'),configure:request('service.configure')}),
  display: Object.freeze({list:request('display.list'),select:request('display.select')}),
  launch: Object.freeze({start:request('launch.start'),return:request('launch.return'),status:request('launch.status')}),
  onChange: (callback) => {
    const listener = (_event, notice) => callback(notice);
    ipcRenderer.on('hub:change',listener);
    return () => ipcRenderer.removeListener('hub:change',listener);
  }
}));
