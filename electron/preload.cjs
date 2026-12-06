const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('git', {
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    setKey: key => ipcRenderer.invoke('config:set-key', key),
    getKey: () => ipcRenderer.invoke('config:get-key'),
    setLanguage: language => ipcRenderer.invoke('config:set-language', language),
    finishOnboarding: () => ipcRenderer.invoke('config:finish-onboarding'),
    setStartup: enabled => ipcRenderer.invoke('config:set-startup', enabled)
  },
  system: {
    listRecent: () => ipcRenderer.invoke('system:list-recent'),
    open: target => ipcRenderer.invoke('system:open', target),
    launchApp: name => ipcRenderer.invoke('system:launch-app', name),
    clipboard: text => ipcRenderer.invoke('system:clipboard', text),
    setVolume: value => ipcRenderer.invoke('system:set-volume', value),
    getVolume: () => ipcRenderer.invoke('system:get-volume'),
    runApproved: command => ipcRenderer.invoke('system:run-approved', command)
    ,
    info: () => ipcRenderer.invoke('system:info')
  }
  ,
  memory: {
    list: () => ipcRenderer.invoke('memory:list'),
    save: memory => ipcRenderer.invoke('memory:save', memory),
    clear: () => ipcRenderer.invoke('memory:clear')
  },
  audit: {
    list: () => ipcRenderer.invoke('audit:list')
  },
  screen: {
    sources: () => ipcRenderer.invoke('screen:list-sources'),
    capture: id => ipcRenderer.invoke('screen:capture-source', id)
  },
  computer: {
    mouse: action => ipcRenderer.invoke('computer:mouse', action),
    keyboard: text => ipcRenderer.invoke('computer:keyboard', { text })
  }
});
