const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jc', {
  api: (url, opts = {}) => ipcRenderer.invoke('api', { url, ...opts }),
  open: (url) => ipcRenderer.invoke('open', url),
  focus: () => ipcRenderer.send('focus'),
  flash: () => ipcRenderer.send('flash'),
  prime: (url, data) => ipcRenderer.invoke('prime', { url, data }),
  discord: (activity) => ipcRenderer.send('discord', activity),
});
