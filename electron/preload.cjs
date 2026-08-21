const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('vib', {
  openSvg: () => ipcRenderer.invoke('file:open-svg'),
  openJson: () => ipcRenderer.invoke('file:open-json'),
  saveSvg: (payload) => ipcRenderer.invoke('file:save-svg', payload),
  saveJson: (payload) => ipcRenderer.invoke('file:save-json', payload),
  replayR: (payload) => ipcRenderer.invoke('intent:replay-r', payload),
  discoverTools: () => ipcRenderer.invoke('tools:discover'),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  chatAI: (payload) => ipcRenderer.invoke('ai:chat', payload),
  testAI: (payload) => ipcRenderer.invoke('ai:test', payload),
  askDeepSeek: (payload) => ipcRenderer.invoke('ai:deepseek', payload),
  runTool: (payload) => ipcRenderer.invoke('tools:run', payload),
})
