/* The app's window as a native one: no title row and no menu row of its own above the page (the page draws one bar, the system draws its real
 * minimise, maximise and close buttons into it), it opens where it was left, follows the light or dark choice, shows progress on the taskbar and
 * says when a video is finished. The page's half is client/studio/src/native.ts. Everything here is told by the page and checked again. */
const fs = require("fs"), os = require("os"), path = require("path");

const BAR = 40;                                                     // the page's bar (--h-title in tokens.css) and the system buttons in it
const FIRST = { width: 1360, height: 880 }, LEAST = { width: 640, height: 540 };
const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

/** Where to open: as it was left, if enough of it is still on a screen (a monitor may be gone); else the usual size, centred by the system. */
function placeFor(saved, areas) {
  const n = (v) => Number.isFinite(v);
  if (!saved || !n(saved.width) || !n(saved.height)) return { ...FIRST };
  const size = { width: Math.max(LEAST.width, Math.round(saved.width)), height: Math.max(LEAST.height, Math.round(saved.height)) };
  if (!n(saved.x) || !n(saved.y)) return size;
  const seen = areas.some((a) => {
    const w = Math.min(saved.x + size.width, a.x + a.width) - Math.max(saved.x, a.x);
    return w >= 160 && saved.y >= a.y - 8 && saved.y <= a.y + a.height - BAR;     // the bar must be in reach, or the window could not be moved back
  });
  return seen ? { ...size, x: Math.round(saved.x), y: Math.round(saved.y) } : size;
}

/** Windows 11's own window material (Mica) behind the bar and the sidebar. Older systems and Linux draw plain colours. */
function hasMaterial(platform = process.platform, release = os.release()) {
  return platform === "win32" && Number(release.split(".")[2] || 0) >= 22621;
}

const ink = (dark) => (dark ? "#d8d8de" : "#3a3a40");
const ground = (dark) => (dark ? "#141414" : "#e6e6ea");             // --bg-app
/** The options every window of the app shares. `dark` colours the system's buttons and what shows before the page has drawn. */
function frame(dark, { platform = process.platform, material = false, height = BAR } = {}) {
  const o = { show: false, titleBarStyle: "hidden", backgroundColor: material ? "#00000000" : ground(dark) };
  if (platform !== "darwin") o.titleBarOverlay = { color: "#00000000", symbolColor: ink(dark), height };
  if (platform === "darwin") o.trafficLightPosition = { x: 14, y: 13 };
  if (platform === "linux") o.titleBarOverlay.color = ground(dark);
  if (material) o.backgroundMaterial = "mica";
  return o;
}

/** Shown when there is something to see, never as an empty rectangle; after 4 s in any case. */
function showWhenReady(window, before = () => {}) {
  let done = false;
  const show = () => { if (done || window.isDestroyed()) return; done = true; before(); window.show(); };
  window.once("ready-to-show", show);
  const late = setTimeout(show, 4000);
  window.once("closed", () => clearTimeout(late));
}

function createWindowCare({ home, log }) {
  const { app, ipcMain, Menu, nativeTheme, Notification, screen, shell } = require("electron");
  const file = path.join(home, "window.json");
  const saved = read(file) || {};
  if (["light", "dark"].includes(saved.theme)) nativeTheme.themeSource = saved.theme;
  const keep = (part) => { Object.assign(saved, part); try { fs.writeFileSync(file, JSON.stringify(saved)); } catch (e) { log("Could not keep the window's place: " + e.message); } };
  const material = () => hasMaterial() && !nativeTheme.prefersReducedTransparency;
  const dark = () => nativeTheme.shouldUseDarkColors;

  /** The main window's options: {width, height, x, y, ...frame}. */
  const options = () => ({ ...placeFor(saved.bounds, screen.getAllDisplays().map((d) => d.workArea)), minWidth: LEAST.width, minHeight: LEAST.height, ...frame(dark(), { material: material() }) });

  function care(window, { origin, appMenu }) {
    showWhenReady(window, () => { if (saved.maximized) window.maximize(); });
    let timer = null;
    const note = () => { clearTimeout(timer); timer = setTimeout(() => { if (!window.isDestroyed() && !window.isMinimized()) keep({ bounds: window.getNormalBounds(), maximized: window.isMaximized() }); }, 400); };
    for (const e of ["resize", "move", "maximize", "unmaximize"]) window.on(e, note);
    window.on("close", () => { clearTimeout(timer); if (!window.isMinimized()) keep({ bounds: window.getNormalBounds(), maximized: window.isMaximized() }); });
    window.on("focus", () => window.flashFrame(false));
    window.on("app-command", (_e, command) => {                       // the side buttons of a mouse, and the keys for back and forward
      const h = window.webContents.navigationHistory;
      if (command === "browser-backward" && h.canGoBack()) h.goBack();
      if (command === "browser-forward" && h.canGoForward()) h.goForward();
    });
    // right-click on text: the system's own menu. Anything with a menu of its own (a video, a clip) has already handled the click.
    window.webContents.on("context-menu", (_e, p) => {
      const items = [];
      if (p.isEditable) {
        for (const word of (p.dictionarySuggestions || []).slice(0, 4)) items.push({ label: word, click: () => window.webContents.replaceMisspelling(word) });
        if (items.length) items.push({ type: "separator" });
        items.push({ role: "undo", enabled: p.editFlags.canUndo }, { role: "redo", enabled: p.editFlags.canRedo }, { type: "separator" },
          { role: "cut", enabled: p.editFlags.canCut }, { role: "copy", enabled: p.editFlags.canCopy }, { role: "paste", enabled: p.editFlags.canPaste }, { type: "separator" }, { role: "selectAll" });
      } else if (p.selectionText.trim()) items.push({ role: "copy" });
      if (items.length) Menu.buildFromTemplate(items).popup({ window });
    });

    const mine = (event) => !window.isDestroyed() && event.sender === window.webContents;
    const on = {
      "vt-window:theme": (choice) => {
        if (!["light", "dark"].includes(choice)) return;
        nativeTheme.themeSource = choice; keep({ theme: choice });
        if (process.platform !== "darwin") window.setTitleBarOverlay({ color: process.platform === "linux" ? ground(choice === "dark") : "#00000000", symbolColor: ink(choice === "dark"), height: BAR });
        if (!material()) window.setBackgroundColor(ground(choice === "dark"));
      },
      "vt-window:menu": (x, y) => Menu.buildFromTemplate(appMenu()).popup({ window, x: Math.round(Number(x) || 0), y: Math.round(Number(y) || BAR) }),
      "vt-window:progress": (part) => { const v = Number(part); window.setProgressBar(v >= 0 && v <= 1 ? v : -1); },
      // a finished video, said by the system when the person is doing something else; a click opens it
      "vt-window:finished": (o) => {
        if (window.isFocused() || !o || !Notification.isSupported()) return;
        const note = new Notification({ title: String(o.title || "").slice(0, 80), body: String(o.body || "").slice(0, 160), silent: false });
        const where = /^\/p\/[\w-]+(\/(progress|export|result))?$/.test(String(o.path || "")) ? o.path : "/";
        note.on("click", () => { if (window.isDestroyed()) return; if (window.isMinimized()) window.restore(); window.show(); window.focus(); window.webContents.send("vt-window:go", where); });
        note.show(); window.flashFrame(true);
      },
    };
    for (const [name, fn] of Object.entries(on)) ipcMain.on(name, (event, ...args) => { if (mine(event)) try { fn(...args); } catch (e) { log(`${name}: ${e.message}`); } });
    window.on("closed", () => { for (const name of Object.keys(on)) ipcMain.removeAllListeners(name); });
  }
  return { options, care, dark, material };
}

module.exports = { BAR, placeFor, hasMaterial, frame, showWhenReady, createWindowCare };
