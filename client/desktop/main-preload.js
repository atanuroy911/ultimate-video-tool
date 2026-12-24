// The Studio window: the one-click assistant connection (desktop/assistants.js), the helper that keeps Claude and Codex ready (desktop/helper.js),
// and choosing another server. Nothing else of the desktop is offered to the page.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("vtDesktop", {
  assistants: {
    status: () => ipcRenderer.invoke("assistants-status"),
    connect: (id, remote) => ipcRenderer.invoke("assistants-connect", id, remote),
  },
  helper: {
    status: () => ipcRenderer.invoke("helper-status"),
    start: () => ipcRenderer.invoke("helper-start"),
    stop: () => ipcRenderer.invoke("helper-stop"),
    refresh: () => ipcRenderer.invoke("helper-refresh"),
    removeServer: (address) => ipcRenderer.invoke("helper-remove-server", address),
    setAutostart: (on) => ipcRenderer.invoke("helper-autostart", !!on),
  },
  // the window itself (window.js): the page draws its bar, the system its buttons
  window: {
    platform: process.platform, material: process.argv.includes("--vt-material"),
    starting: process.argv.includes("--vt-starting"),       // the server on this computer is still starting: the page is there first (transport.js, /__client/ready)
    theme: (choice) => ipcRenderer.send("vt-window:theme", choice),
    menu: (x, y) => ipcRenderer.send("vt-window:menu", x, y),
    progress: (part) => ipcRenderer.send("vt-window:progress", part),
    finished: (o) => ipcRenderer.send("vt-window:finished", o),
    onGo: (cb) => { const on = (_e, to) => cb(to); ipcRenderer.on("vt-window:go", on); return () => ipcRenderer.removeListener("vt-window:go", on); },
  },
  server: { choose: () => ipcRenderer.invoke("choose-processing-server") },
  // a newer version from the releases (updates.js): its state, a check now, and "Restart to update"
  updates: {
    state: () => ipcRenderer.invoke("updates-state"),
    check: () => ipcRenderer.invoke("updates-check"),
    install: () => ipcRenderer.invoke("updates-install"),
    onChange: (cb) => { const on = (_e, s) => cb(s); ipcRenderer.on("vt-updates", on); return () => ipcRenderer.removeListener("vt-updates", on); },
  },
  // Claude Code and Codex in the Assistant pane (acp-agents.js); every value is checked again in the main process
  agents: {
    status: (kind) => ipcRenderer.invoke("vt-agent:status", kind),
    open: (kind, projectId, options) => ipcRenderer.invoke("vt-agent:open", kind, projectId, options),
    send: (id, text, refs, images) => ipcRenderer.invoke("vt-agent:send", id, text, refs, images),
    stop: (id) => ipcRenderer.invoke("vt-agent:stop", id),
    permission: (id, requestId, choice) => ipcRenderer.invoke("vt-agent:permission", id, requestId, choice),
    list: (projectId) => ipcRenderer.invoke("vt-agent:list", projectId),
    openInCode: (projectId) => ipcRenderer.invoke("vt-agent:open-in-code", projectId),
    signIn: (kind) => ipcRenderer.invoke("vt-agent:signin", kind),
    onEvent: (cb) => { const on = (_e, m) => cb(m); ipcRenderer.on("vt-agent:event", on); return () => ipcRenderer.removeListener("vt-agent:event", on); },
  },
});
