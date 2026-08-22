const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('vib', {
  openSvg: () => ipcRenderer.invoke('file:open-svg'),
  readSvgPath: (filePath) => ipcRenderer.invoke('file:read-svg-path', filePath),
  openJson: (payload) => ipcRenderer.invoke('file:open-json', payload),
  saveSvg: (payload) => ipcRenderer.invoke('file:save-svg', payload),
  saveJson: (payload) => ipcRenderer.invoke('file:save-json', payload),
  replayR: (payload) => ipcRenderer.invoke('intent:replay-r', payload),
  discoverTools: () => ipcRenderer.invoke('tools:discover'),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  chatAI: (payload) => ipcRenderer.invoke('ai:chat', payload),
  testAI: (payload) => ipcRenderer.invoke('ai:test', payload),
  askDeepSeek: (payload) => ipcRenderer.invoke('ai:deepseek', payload),
  runGeneratedFigure: (payload) => ipcRenderer.invoke('figure:run-generated', payload),
  runTool: (payload) => ipcRenderer.invoke('tools:run', payload),
})
