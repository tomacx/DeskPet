const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deskPet', {
  windows: process.platform === 'win32',
  petRegions: rects => ipcRenderer.send('pet-regions', rects),
  petDrag: phase => ipcRenderer.send('pet-drag', phase),
  petHit: interactive => ipcRenderer.send('pet-hit', interactive),
  state: () => ipcRenderer.invoke('state'),
  action: (name, data) => ipcRenderer.invoke('action', name, data),
  subscribe: callback => ipcRenderer.on('state', (_, state) => callback(state))
});
