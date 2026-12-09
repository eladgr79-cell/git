const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("gitHost", {
  setInteractive(on) {
    ipcRenderer.send("git-interactive", Boolean(on));
  },
});
