// The page's `serverManager` API (the Electron preload gives the same one: server/desktop/server-manager-preload.js).
(function () {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  window.serverManager = {
    state: () => invoke("state"),
    act: (action) => invoke("act", { action }).catch((e) => { throw new Error(String(e)); }),
    onProgress: (callback) => { listen("progress", (event) => callback(event.payload)); },
  };
})();
