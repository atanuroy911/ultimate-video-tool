/* Updates from the GitHub releases (electron-updater). The app reads latest.yml, the server server.yml, from the newest release: each asks only
   for its own installer. A newer version is downloaded in the background, only the parts that changed when the release carries the previous
   installer's .blockmap (a differential download), and installed when the person says "Restart to update" or the next time the app quits.
   Nothing runs from source (npm start) or with VT_NO_UPDATES=1. The same file is in client/desktop and server/desktop (a test keeps them equal). */
const HOURS = 6;
// Where the releases are. Given here, not read from app-update.yml: the installers are packed from a prepared folder (scripts/build_*_windows.sh,
// --prepackaged), which does not write that file.
const FEED = { provider: "github", owner: "atanuroy911", repo: "ultimate-video-tool", releaseType: "release" };

function createUpdates({ app, log = () => {}, channel = "latest", notify = () => {}, updater = null, prepare = async () => true }) {
  let state = { status: "idle", version: app.getVersion(), next: null, percent: 0, message: "", checkedAt: null };
  const set = (patch) => { state = { ...state, ...patch }; try { notify(state); } catch {} };
  if (!updater && (!app.isPackaged || process.env.VT_NO_UPDATES === "1")) {
    state = { ...state, status: "off", message: app.isPackaged ? "Update checks are off (VT_NO_UPDATES)." : "Run from source: no update checks." };
    return { state: () => state, check: async () => state, install: () => false, start: () => {} };
  }
  let u = null;
  // loaded at the first check, half a minute after the start: it takes 0.17 s, which the window would have waited for
  const load = () => {
    if (u) return u;
    u = updater || require("electron-updater").autoUpdater;
    u.setFeedURL(FEED);
    if (channel !== "latest") u.channel = channel;                  // the server's own file (server.yml); setting a channel also allows going back a version:
    u.allowDowngrade = false;                                       // never offer an older one
    u.allowPrerelease = false;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.logger = { info: (m) => log("update: " + m), warn: (m) => log("update: " + m), error: (m) => log("update error: " + String(m).split("\n")[0].slice(0, 300)), debug: () => {} };   // one line: the stack says nothing to a person
    u.on("checking-for-update", () => set({ status: "checking", message: "" }));
    u.on("update-available", (info) => set({ status: "downloading", next: info.version, percent: 0 }));
    u.on("update-not-available", () => set({ status: "current", next: null, checkedAt: new Date().toISOString() }));
    u.on("download-progress", (p) => set({ status: "downloading", percent: Math.round(p.percent || 0) }));
    u.on("update-downloaded", (info) => set({ status: "ready", next: info.version, percent: 100, checkedAt: new Date().toISOString() }));
    u.on("error", (e) => {
      const m = String((e && e.message) || e);
      // a release made before updates existed has no update file: that is "nothing to update to", not a fault
      if (/\.yml|404|Cannot find|No published versions/i.test(m)) set({ status: "current", next: null, message: "", checkedAt: new Date().toISOString() });
      else set({ status: "error", message: "The update check did not work: " + m.split("\n")[0].slice(0, 200) });
    });
    return u;
  };
  if (updater) load();
  let timer = null, installing = false;
  const check = async () => {
    if (state.status === "downloading" || state.status === "ready") return state;
    try { await load().checkForUpdates(); } catch (e) { u?.emit ? u.emit("error", e) : set({ status: "error", message: String(e.message || e) }); }
    return state;
  };
  return {
    state: () => state,
    check,
    // prepare: the app asks about a video still being made and closes its background parts; false is "not now". The installer shows its progress
    // (a silent one looked like nothing was happening, and a click on the icon meanwhile held the files), then starts the app again.
    install: () => {
      if (state.status !== "ready" || installing) return false;
      installing = true;
      Promise.resolve().then(() => prepare(state.next)).then((ok) => { if (ok === false) { installing = false; return; } u.quitAndInstall(false, true); })
        .catch((e) => { installing = false; set({ status: "error", message: "The update could not start: " + String((e && e.message) || e).slice(0, 200) }); });
      return true;
    },
    start: (firstDelayMs = 30000) => {
      if (timer) return;
      setTimeout(check, firstDelayMs);
      timer = setInterval(check, HOURS * 3600 * 1000);
      if (timer.unref) timer.unref();
    },
  };
}

module.exports = { createUpdates, HOURS, FEED };
