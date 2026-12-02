'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('slam', {
  ports: {
    scan: () => ipcRenderer.invoke('ports:scan'),
    terminate: (pid, signal = 'SIGTERM') =>
      ipcRenderer.invoke('ports:terminate', { pid, signal }),
    stopContainer: (name) =>
      ipcRenderer.invoke('ports:stop-container', name),
  },
  cache: {
    scan: () => ipcRenderer.invoke('cache:scan'),
    clean: (ids) => ipcRenderer.invoke('cache:clean', ids),
    onProgress: (callback) => subscribe('cache:progress', callback),
  },
  system: {
    stats: () => ipcRenderer.invoke('system:stats'),
  },
  clipboard: {
    write: (text) => ipcRenderer.invoke('clipboard:write', text),
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onStateChange: (callback) => subscribe('window:state', callback),
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
  },
});
