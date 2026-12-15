const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jc', {
  api: (url, opts = {}) => ipcRenderer.invoke('api', { url, ...opts }),
  open: (url) => ipcRenderer.invoke('open', url),
});
