const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopEnv', {
  isElectron: true,
  platform: process.platform,
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  draftFromSpec: (payload) => ipcRenderer.invoke('spec:draft-from-source', payload),
  onSpecCapture: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, captureUrl) => callback(String(captureUrl || ''));
    ipcRenderer.on('spec:capture-received', listener);
    return () => {
      ipcRenderer.removeListener('spec:capture-received', listener);
    };
  },
  consumePendingSpecCapture: () => ipcRenderer.invoke('spec:consume-pending-capture'),
  getTeamRelayStatus: () => ipcRenderer.invoke('team-relay:status'),
  startTeamRelay: (options) => ipcRenderer.invoke('team-relay:start', options || {}),
  stopTeamRelay: () => ipcRenderer.invoke('team-relay:stop'),
  onMaximizedChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, isMaximized) => callback(Boolean(isMaximized));
    ipcRenderer.on('window:maximized-changed', listener);
    return () => {
      ipcRenderer.removeListener('window:maximized-changed', listener);
    };
  },
});
