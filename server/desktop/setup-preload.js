const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("vtSetup", {
  state: () => ipcRenderer.invoke("vt-setup:state"),
  choose: (role) => ipcRenderer.invoke("vt-setup:choose", role),
  act: (action) => ipcRenderer.invoke("vt-setup:act", action),
  onProgress: (callback) => ipcRenderer.on("vt-setup:progress", (_event, value) => callback(value)),
});
