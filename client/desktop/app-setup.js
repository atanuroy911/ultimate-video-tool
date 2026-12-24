/* One app, three jobs (docs/plans/PLAN-SETUP.MD): everything on this computer, the editor for another computer, or the computer that makes
 * videos for others. This file asks which (server/desktop/setup.html), installs and runs the engine here, and shows the server window.
 * The engine's code is server/desktop, carried in the installed app as engine/. */
const { app, BrowserWindow, ipcMain, dialog, clipboard, nativeTheme } = require("electron");
const fs = require("fs"), os = require("os"), path = require("path");
const { pathToFileURL } = require("url");
const { spawnSync } = require("child_process");
const { frame, showWhenReady } = require("./window");

const ENGINE = app.isPackaged ? path.join(__dirname, "engine") : path.resolve(__dirname, "../../server/desktop");
const part = (name) => require(path.join(ENGINE, name));
const ROLES = ["all", "editor", "server"];

function createAppSetup({ home, engineHome, folder, log, connect, chooseServer, closeEditor = () => {}, updates, hasEditor }) {
  const roleFile = path.join(home, "role.json"), connectionFile = path.join(home, "connection.json");
  const source = app.isPackaged ? path.join(process.resourcesPath, "app-src") : path.resolve(__dirname, "../../server");
  const engineLog = path.join(engineHome, "desktop.log");
  const page = pathToFileURL(path.join(ENGINE, "setup.html")).href;
  let win = null, engine = null, manager = null, progress = null, working = false, engineUrl = "", askAi = false, problem = "";

  const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
  function role() {
    const saved = read(roleFile)?.role;
    if (ROLES.includes(saved)) return saved;
    return read(connectionFile)?.server ? "editor" : "";          // an app already in use stays what it was: it connects
  }
  const save = (value) => fs.writeFileSync(roleFile, JSON.stringify({ role: value }));

  const claim = () => { if (app.isPackaged) fs.writeFileSync(path.join(engineHome, "installed-by-app"), "This folder belongs to Ultimate Video Tool: its uninstaller cleans it."); };
  function makeEngine(host, own = true) {
    if (engine) return engine;
    fs.mkdirSync(engineHome, { recursive: true });
    if (own) claim();
    engine = part("engine").createEngine({
      home: engineHome, source, version: app.getVersion(), host,
      log: (line) => require("./place").addLine(engineLog, line),
      progress: (value) => {
        if (value.setup) progress = value.setup;
        manager?.progress(value);
        tell(value);
      },
      onReady: () => manager?.ready(),
    });
    return engine;
  }

  /* what the chooser says about this computer */
  function facts() {
    const smi = spawnSync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { encoding: "utf8", windowsHide: true, timeout: 10000 });
    const card = smi.status === 0 ? String(smi.stdout).split(/\r?\n/)[0].trim() : "";
    let free = null;
    try { const s = fs.statfsSync(home); free = Math.floor((s.bavail * s.bsize) / 1024 ** 3); } catch { /* not known */ }
    let installed = process.env.VT_USE_REPO === "1";
    try { if (!installed) { const B = part("bootstrap"); installed = B.isReady(B.layout(engineHome, source, app.getVersion())); } } catch (e) { log("Could not check the install: " + e.message); }
    return { card, free, installed, folder: folder || engineHome, need: card ? 12 : 5, download: card ? 4 : 1.5, films: part("setup-films").films(source) };
  }

  function show() {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
    win = new BrowserWindow({ width: 980, height: 690, minWidth: 560, minHeight: 560, title: "Ultimate Video Tool", icon: path.join(ENGINE, "server-icon.png"),
      ...frame(nativeTheme.shouldUseDarkColors), webPreferences: { preload: path.join(ENGINE, "setup-preload.js"), contextIsolation: true, sandbox: true } });
    win.setMenu(null); showWhenReady(win);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    win.loadFile(path.join(ENGINE, "setup.html"));
    const current = win;
    current.on("closed", () => { if (win === current) win = null; if (!hasEditor() && !manager && !BrowserWindow.getAllWindows().length) app.quit(); });
  }
  const close = () => { if (win && !win.isDestroyed()) win.destroy(); win = null; };

  async function running() {
    const url = read(path.join(engineHome, "server-status.json"))?.url;
    return url && await part("engine").ready(new URL(url).port) ? url : "";   // the server-only edition may already run it
  }
  const tell = (value) => { if (win && !win.isDestroyed()) win.webContents.send("vt-setup:progress", value); };
  const engineAt = () => engine?.url() || engineUrl;               // a restarted engine may answer on another port
  const api = (route, method, body, timeout) => part("server-control").request(engineAt(), route, method, body, timeout);
  /* The AI step is shown once, and only when nothing is chosen yet. With two or more graphics cards the editor's wizard asks first which ones
     may be used, so it keeps the whole step there. An engine that cannot say opens the editor. */
  async function wantsAi() {
    if (read(roleFile)?.ai) return false;
    try {
      if ((await api("/api/setup", "GET", undefined, 60000)).done) { fs.writeFileSync(roleFile, JSON.stringify({ role: "all", ai: true })); return false; }     // from now on the editor opens at once
      return !(await api("/api/system/gpus", "GET", undefined, 30000)).needs_choice;
    } catch (e) { log("Could not read the AI setup: " + e.message); return false; }
  }
  async function openEditor() { await connect(engineAt()); close(); }
  /* everything here: start the engine (installing it the first time, with the window showing how far it is), then the AI step or the editor */
  async function local() {
    working = true; problem = "";
    try {
      if (await atOnce()) return;
      show();
      await handOver();
      engineUrl = await running() || await makeEngine("127.0.0.1").start();
      askAi = await wantsAi();
      if (askAi) tell({ ai: true }); else await openEditor();
    } catch (e) { problem = e.message; tell({ problem }); throw e; }
    finally { working = false; }
  }
  /* Every start after the first: nothing to install and nothing to ask, so the editor's window opens now and its server starts behind it. */
  async function atOnce() {
    if (!read(roleFile)?.ai || path.basename(engineHome) === "Ultimate Video Tool Server" || !makeEngine("127.0.0.1").installed() || await running()) return false;
    const { address, ready } = engine.open();
    const opened = address.then((at) => connect(at, "", { ready }));
    try {
      await Promise.all([opened, ready]);
      engineUrl = engine.url(); close();
      return true;
    } catch (e) {
      await opened.catch(() => {});                                // a server that fails at once is quicker than the window: let it open, then take it away
      show(); closeEditor(); throw e;                              // the setup window first: with no window left the app would end
    }
  }
  /* where the retired server-only app looked after this folder: ask, remove it, go on with its videos and models */
  const handOver = (alone) => require("./handover").handOver({ engineHome, running, alone, log, ask: async () => {
    const r = await dialog.showMessageBox({ type: "question", title: "Ultimate Video Tool", message: "Move over from Ultimate Video Tool Server?",
      detail: "This app does its job now. Your videos, models and settings stay where they are. The old program is closed and removed, which stops a video it is still making.",
      buttons: ["Move over", "Not now"], defaultId: 0, cancelId: 1 });
    return r.response === 0;
  } });
  async function serve() {
    let moved = null, problem = "";
    try { moved = await handOver(true); } catch (err) { problem = err.message; }
    const e = makeEngine("0.0.0.0", !problem);
    const { createServerManager } = part("server-manager");
    manager = createServerManager({
      updates, url: e.url, start: async () => { if (problem) { if ((await handOver(true))?.startsWithWindows) manager.enableAutoStart(); claim(); problem = ""; } return e.start(); }, stop: e.stop, cancelSetup: e.cancel,
      readLog: async () => (await fs.promises.readFile(engineLog, "utf8").catch(() => "")).slice(-2000000),
    });
    close();
    const marker = path.join(engineHome, "server-manager-initialized.json");
    if (app.isPackaged && (moved?.startsWithWindows || !fs.existsSync(marker))) { manager.enableAutoStart(); fs.writeFileSync(marker, "{}"); }
    if (problem) { manager.progress({ error: true, step: problem }); return; }
    try { await manager.start(); }
    catch (err) { log(err.stack || err.message); manager.progress({ error: true, step: err.message }); }
  }

  async function choose(value) {
    if (!ROLES.includes(value)) throw new Error("Unknown choice.");
    if (working) throw new Error("Setup is already running.");
    save(value);
    if (value === "all") return local();
    if (value === "server") { serve().catch((e) => log(e.stack || e.message)); return; }
    fs.rmSync(connectionFile, { force: true });
    chooseServer(); close();
  }

  const trusted = (event) => { if (!win || event.sender !== win.webContents || event.senderFrame?.url !== page) throw new Error("Only the setup window can set up."); };
  ipcMain.handle("vt-setup:state", (event) => { trusted(event); return { facts: facts(), setup: progress, starting: working, ai: askAi, problem }; });
  ipcMain.handle("vt-setup:choose", async (event, value) => { trusted(event); await choose(String(value)); });
  ipcMain.handle("vt-setup:act", (event, action) => {
    trusted(event);
    if (action === "cancel") engine?.cancel();
    if (action === "report" && progress) clipboard.writeText(part("setup-progress").report(progress, { version: app.getVersion(), os: `${os.type()} ${os.release()} ${os.arch()}` }));
  });
  ipcMain.handle("vt-setup:fetch", async (event, method, urlPath, body) => {
    trusted(event);
    if (!askAi || !["GET", "POST", "PUT"].includes(method) || !/^\/api\/(setup|jobs|engines)(?=[/?]|$)/.test(String(urlPath))) throw new Error("The setup window cannot ask for that.");
    return api(urlPath, method, body, 300000);              // the first test picture loads a model
  });
  ipcMain.handle("vt-setup:continue", async (event) => {
    trusted(event);
    if (!askAi) throw new Error("The engine is not ready yet.");
    fs.writeFileSync(roleFile, JSON.stringify({ role: "all", ai: true }));
    await openEditor();
    askAi = false;
  });

  /* before an update: a video that is still being made is asked about, then everything this app runs here is stopped, so the installer finds the files free */
  let leaving = false;
  async function readyToUpdate(next) {
    if (await busy()) {
      const r = await dialog.showMessageBox({ type: "question", title: "A video is still being made", message: "A video is still being made.",
        detail: `Version ${next} can wait until it is finished. Updating now stops the video.`, buttons: ["Update when it is finished", "Update now", "Cancel"], defaultId: 0, cancelId: 2 });
      if (r.response === 2) return false;
      if (r.response === 0) while (await busy()) await new Promise((done) => setTimeout(done, 5000));
    }
    leaving = true;
    engine?.stopNow();
    return true;
  }

  /* closing the editor stops the engine: ask first while a video is still being made */
  async function busy() {
    if (!engine?.url()) return false;
    try { const jobs = await part("server-control").request(engine.url(), "/api/jobs"); return jobs.some((j) => ["queued", "running"].includes(j.status)); }
    catch { return false; }
  }
  function guard(window) {
    let sure = false;
    window.on("close", (event) => {
      if (sure || leaving || !engine?.url()) return;
      event.preventDefault();
      busy().then(async (yes) => {
        if (yes) {
          const r = await dialog.showMessageBox(window, { type: "question", title: "A video is still being made", message: "A video is still being made.",
            detail: "Closing stops it. Keep the window open until it finishes.", buttons: ["Keep open", "Close anyway"], defaultId: 0, cancelId: 0 });
          if (r.response === 0) return;
        }
        sure = true; window.close();
      });
    });
  }
  async function change() {
    if (await busy()) { await dialog.showMessageBox({ type: "info", title: "A video is still being made", message: "Change this after the video finishes.", buttons: ["OK"] }); return; }
    fs.rmSync(roleFile, { force: true }); fs.rmSync(connectionFile, { force: true });
    app.relaunch(); app.quit();
  }

  return {
    role, ask: show, local, serve, guard, change,
    serving: () => !!manager,
    showManager: () => manager?.show(),
    notify: (update) => manager?.progress({ update }),
    readyToUpdate,
    stop: () => engine?.stopNow(),
  };
}

module.exports = { createAppSetup };
