const { contextBridge, ipcRenderer, shell } = require('electron');

contextBridge.exposeInMainWorld('suyoka', {
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    minimize: () => ipcRenderer.invoke('app:minimize'),
    maximize: () => ipcRenderer.invoke('app:maximize'),
    close: () => ipcRenderer.invoke('app:close')
  },
  dialog: {
    openFile: (filters) => ipcRenderer.invoke('dialog:open-file', filters),
    openFolder: () => ipcRenderer.invoke('dialog:open-folder')
  },
  shell: {
    openExternal: (url) => shell.openExternal(url),
    showItemInFolder: (path) => ipcRenderer.invoke('shell:show-item-in-folder', path)
  },
  ffmpeg: {
    check: () => ipcRenderer.invoke('ffmpeg:check'),
    detectHWAccel: () => ipcRenderer.invoke('ffmpeg:detect-hwaccel'),
    run: (args, inputPath, outputPath) => ipcRenderer.invoke('ffmpeg:run', args, inputPath, outputPath),
    runWithProgress: (taskId, args, inputPath, outputPath) => ipcRenderer.invoke('ffmpeg:run-with-progress', taskId, args, inputPath, outputPath),
    cancel: (taskId) => ipcRenderer.send('ffmpeg:cancel', taskId),
    onProgress: (taskId, callback) => {
      const channel = `ffmpeg:progress:${taskId}`;
      const handler = (_, data) => callback(data);
      ipcRenderer.on(channel, handler);
      return () => ipcRenderer.removeListener(channel, handler);
    },
    onDone: (taskId, callback) => {
      const channel = `ffmpeg:progress:${taskId}:done`;
      const handler = (_, data) => callback(data);
      ipcRenderer.on(channel, handler);
      return () => ipcRenderer.removeListener(channel, handler);
    }
  },
  media: {
    getInfo: (filePath) => ipcRenderer.invoke('media:get-info', filePath)
  },
  license: {
    activate: (appId, appName, type, key, email) => ipcRenderer.invoke('license:activate', appId, appName, type, key, email),
    validate: (key) => ipcRenderer.invoke('license:validate', key),
    getAll: () => ipcRenderer.invoke('license:get-all')
  }
});