'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const request = (channel) => (input = {}) => ipcRenderer.invoke(channel,input);
contextBridge.exposeInMainWorld('hub', Object.freeze({
  viewer: Object.freeze({list:request('viewer.list'),create:request('viewer.create'),rename:request('viewer.rename'),archive:request('viewer.archive')}),
  viewerSet: Object.freeze({resolve:request('viewerSet.resolve'),confirmCurrent:request('viewerSet.confirmCurrent'),getCurrent:request('viewerSet.getCurrent')}),
  service: Object.freeze({list:request('service.list'),configure:request('service.configure')}),
  display: Object.freeze({list:request('display.list'),select:request('display.select')}),
  launch: Object.freeze({start:request('launch.start'),return:request('launch.return'),status:request('launch.status')}),
  history: Object.freeze({recent:request('history.recent'),reassign:request('history.reassign'),
    exclude:request('history.exclude'),undo:request('history.undo'),importPreview:request('history.importPreview'),
    importCommit:request('history.importCommit'),export:request('history.export')}),
  recording: Object.freeze({get:request('recording.get'),set:request('recording.set')}),
  review: Object.freeze({targets:request('review.targets'),rate:request('review.rate')}),
  catalog: Object.freeze({search:request('catalog.search'),detail:request('catalog.detail'),open:request('catalog.open')}),
  watchlist: Object.freeze({list:request('watchlist.list'),change:request('watchlist.change')}),
  continuing: Object.freeze({list:request('continue.list')}),
  analytics: Object.freeze({observed:request('analytics.observed'),asserted:request('analytics.asserted'),summary:request('analytics.summary')}),
  onChange: (callback) => {
    const listener = (_event, notice) => callback(notice);
    ipcRenderer.on('hub:change',listener);
    return () => ipcRenderer.removeListener('hub:change',listener);
  }
}));
