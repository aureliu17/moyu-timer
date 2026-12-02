const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('moyuAPI', {
  isElectron: true,
  getState: () => ipcRenderer.invoke('store:get'),
  saveState: (nextState) => ipcRenderer.invoke('store:save', nextState),
  onStateUpdated: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('store:updated', listener);
    return () => ipcRenderer.removeListener('store:updated', listener);
  },
  onVisibilityChanged: (callback) => {
    const listener = (_event, visible) => callback(Boolean(visible));
    ipcRenderer.on('pet:visibility', listener);
    return () => ipcRenderer.removeListener('pet:visibility', listener);
  },
  toggleCard: () => ipcRenderer.send('pet:toggle-card'),
  closeCard: () => ipcRenderer.send('card:close'),
  movePetBy: (dx, dy) => ipcRenderer.send('pet:move-by', dx, dy),
  endPetDrag: () => ipcRenderer.send('pet:drag-end'),
  setPetScale: (scale, persist = false) => ipcRenderer.send('pet:set-scale', Number(scale), Boolean(persist)),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('pet:set-ignore-mouse', Boolean(ignore)),
  bossHide: () => ipcRenderer.send('app:boss-hide'),
  quitApp: () => ipcRenderer.send('app:quit'),
});
