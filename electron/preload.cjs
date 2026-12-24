const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zyvenDesktop', {
  isDesktop: true,
  platform: process.platform,
  openDataFolder: () => ipcRenderer.invoke('zyven:open-data-folder'),
});
