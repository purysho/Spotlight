'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Minimal, fixed-surface bridge. No Node APIs, filesystem or arbitrary IPC are exposed.
contextBridge.exposeInMainWorld('spotlightDesktop', {
  isDesktop: true,
  openProjector: () => ipcRenderer.send('spotlight:open-projector'),
  openExternal: (url) => {
    if (typeof url === 'string') ipcRenderer.send('spotlight:open-external', url);
  },
});
