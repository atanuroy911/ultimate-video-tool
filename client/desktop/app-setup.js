/* One app, three jobs (docs/plans/PLAN-SETUP.MD): everything on this computer, the editor for another computer, or the computer that makes
 * videos for others. This file asks which (server/desktop/setup.html), installs and runs the engine here, and shows the server window.
 * The engine's code is server/desktop, carried in the installed app as engine/. */
const { app, BrowserWindow, ipcMain, dialog, clipboard } = require("electron");
const fs = require("fs"), os = require("os"), path = require("path");
const { pathToFileURL } = require("url");
const { spawnSync } = require("child_process");

const ENGINE = app.isPackaged ? path.join(__dirname, "engine") : path.resolve(__dirname, "../../server/desktop");
const part = (name) => require(path.join(ENGINE, name));
const ROLES = ["all", "editor", "server"];

function createAppSetup({ home, log, connect, chooseServer, updates, hasEditor }) {
  const roleFile = path.join(home, "role.json"), connectionFile = path.join(home, "connection.json");
  const engineHome = (!app.isPackaged && process.env.UVT_DEV_HOME) ? path.join(process.env.UVT_DEV_HOME, "server") : path.join(app.getPath("appData"), "Ultimate Video Tool Server");
  const source = app.isPackaged ? path.join(process.resourcesPath, "app-src") : path.resolve(__dirname, "../../server");
  const engineLog = path.join(engineHome, "desktop.log");
  const page = pathToFileURL(path.join(ENGINE, "setup.html")).href;
  let win = null, engine = null, manager = null, progress = null, working = false, engineUrl = "", askAi = false;

  const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
  function role() {
    const saved = read(roleFile)?.role;
    if (ROLES.includes(saved)) return saved;
    return read(connectionFile)?.server ? "editor" : "";          // an app already in use stays what it was: it connects
  }
  const save = (value) => fs.writeFileSync(roleFile, JSON.stringify({ role: value }));

  function makeEngine(host) {
    if (engine) return engine;
    fs.mkdirSync(engineHome, { recursive: true });
    if (app.isPackaged) fs.writeFileSync(path.join(engineHome, "installed-by-app"), "This folder belongs to Ultimate Video Tool: its uninstaller cleans it.");
    engine = part("engine").createEngine({
      home: engineHome, source, version: app.getVersion(), host,
      log: (line) => fs.appendFileSync(engineLog, `[${new Date().toISOString()}] ${line}\n`),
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
    try { const s = fs.statfsSync(app.getPath("appData")); free = Math.floor((s.bavail * s.bsize) / 1024 ** 3); } catch { /* not known */ }
    let installed = process.env.VT_USE_REPO === "1";
    try { if (!installed) { const B = part("bootstrap"); installed = B.isReady(B.layout(engineHome, source, app.getVersion())); } } catch (e) { log("Could not check the install: " + e.message); }
    return { card, free, installed, need: card ? 12 : 5, download: card ? 4 : 1.5 };
  }

  function show() {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
    win = new BrowserWindow({ width: 880, height: 640, minWidth: 560, minHeight: 560, title: "Ultimate Video Tool", icon: path.join(ENGINE, "server-icon.png"),
      backgroundColor: "#161618", webPreferences: { preload: path.join(ENGINE, "setup-preload.js"), contextIsolation: true, sandbox: true } });
    win.setMenu(null);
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
      if ((await api("/api/setup", "GET", undefined, 60000)).done) return false;
      return !(await api("/api/system/gpus", "GET", undefined, 30000)).needs_choice;
    } catch (e) { log("Could not read the AI setup: " + e.message); return false; }
  }
  async function openEditor() { await connect(engineAt()); close(); }
  /* everything here: start the engine (installing it the first time, with the window showing how far it is), then the AI step or the editor */
  async function local() {
    working = true;
    try {
      show();
      engineUrl = await running() || await makeEngine("127.0.0.1").start();
      askAi = await wantsAi();
      if (askAi) tell({ ai: true }); else await openEditor();
    } catch (e) { tell({ problem: e.message }); throw e; }
    finally { working = false; }
  }
  async function serve() {
    const e = makeEngine("0.0.0.0");
    const { createServerManager } = part("server-manager");
    manager = createServerManager({
      updates, url: e.url, start: e.start, stop: e.stop, cancelSetup: e.cancel,
      readLog: async () => (await fs.promises.readFile(engineLog, "utf8").catch(() => "")).slice(-2000000),
    });
    close();
    const marker = path.join(engineHome, "server-manager-initialized.json");
    if (app.isPackaged && !fs.existsSync(marker)) { manager.enableAutoStart(); fs.writeFileSync(marker, "{}"); }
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
  ipcMain.handle("vt-setup:state", (event) => { trusted(event); return { facts: facts(), setup: progress, starting: working, ai: askAi }; });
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

  /* closing the editor stops the engine: ask first while a video is still being made */
  async function busy() {
    if (!engine?.url()) return false;
    try { const jobs = await part("server-control").request(engine.url(), "/api/jobs"); return jobs.some((j) => ["queued", "running"].includes(j.status)); }
    catch { return false; }
  }
  function guard(window) {
    let sure = false;
    window.on("close", (event) => {
      if (sure || !engine?.url()) return;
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
    stop: () => engine?.stopNow(),
  };
}

module.exports = { createAppSetup };
