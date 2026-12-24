/* The processing engine on this computer: install it once (bootstrap.js), run it, restart it after a crash, stop it. Used by the one app
 * (client/desktop, which carries this folder as engine/) and by the server-only edition (main.js). No windows here. */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn, spawnSync } = require("child_process");
const B = require("./bootstrap");
const { choosePort } = require("./server-port");
const { afterExit } = require("./server-control");

function ready(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/.well-known/video-tool`, { timeout: 1500 }, (res) => {
      let body = ""; res.on("data", (b) => { body += b; });
      res.on("end", () => { try { resolve(JSON.parse(body).app === "video-tool"); } catch { resolve(false); } });
    });
    req.on("error", () => resolve(false)); req.on("timeout", () => { req.destroy(); resolve(false); });
  });
}

/* home: the engine's folder (runtime, tools, data). source: the program it installs from. host: 127.0.0.1 keeps it to this computer.
 * progress() gets what bootstrap says; onReady() each time the server answers (again, after a restart). */
function createEngine({ home, source, version, host = "127.0.0.1", log, progress = () => {}, onReady = () => {} }) {
  fs.mkdirSync(home, { recursive: true });
  const statusFile = path.join(home, "server-status.json");
  let child = null, origin = null, stopping = false, installing = null, starting = null, onAddress = () => {};
  const crashes = [];          // a crashed server is started again, at most 3 times in 10 minutes (server-control.afterExit)
  const kill = () => { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }); else child.kill("SIGTERM"); };

  async function stop() {
    stopping = true; installing?.abort();
    const current = child;
    if (current && current.exitCode === null) {
      kill();
      if (current.exitCode === null) await new Promise((resolve) => { current.once("exit", resolve); setTimeout(resolve, 8000); });
    }
    child = null; origin = null; stopping = false;
    fs.writeFileSync(statusFile, JSON.stringify({ running: false }));
  }
  function stopNow() { stopping = true; installing?.abort(); if (child && child.exitCode === null) kill(); }

  async function run() {
    if (child && child.exitCode === null && origin && await ready(new URL(origin).port)) return origin;
    let python, cwd, env;
    if (process.env.VT_USE_REPO === "1") {
      cwd = source;
      python = process.env.VT_PYTHON || path.join(source, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
      env = { ...process.env, VT_DATA: process.env.VT_DATA || path.join(home, "data"), PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" };
    } else {
      const layout = B.layout(home, source, version);
      if (!B.isReady(layout)) {
        installing = new AbortController();
        try { await B.bootstrap(layout, (value) => { if (value.line) log(value.line); progress(value); }, { signal: installing.signal }); }
        finally { installing = null; }
      }
      python = layout.python; cwd = layout.runtime; B.clearTemp(layout); env = B.serverEnv(layout);
    }
    env = { ...env, VT_SUPERVISOR: "desktop" };          // the server may ask the app to restart it (exit code 75): Restart on the Server page works here too
    let port = await choosePort(Number(process.env.VT_SERVER_PORT || 8790), !!process.env.VT_SERVER_PORT);
    for (let attempt = 0; attempt < 4; attempt++) {
      let output = "", spawnError;
      log(`Starting processing API on ${port}`);
      onAddress(`http://127.0.0.1:${port}`);
      const proc = child = spawn(python, ["-m", "vt.cli", "studio", "--host", host, "--port", String(port), "--no-open"], { cwd, env, windowsHide: true });
      const capture = (value) => { output = (output + value).slice(-12000); log(String(value).trimEnd()); };
      proc.stdout.on("data", capture); proc.stderr.on("data", capture);
      proc.once("error", (e) => { spawnError = e; });
      proc.once("exit", (code) => {
        log(`Processing server exited ${code}`);
        const next = afterExit(code, stopping, crashes);
        if (next === "none" || proc !== child) return;
        if (next === "asked" || next === "crash") {
          child = null; origin = null;
          progress({ step: next === "asked" ? "Restarting…" : "The server stopped unexpectedly. Starting it again…" });
          start().catch((e) => { log(e.stack || e); progress({ error: true, step: e.message }); });
          return;
        }
        progress({ step: next === "failed" ? "The server stopped 3 times in 10 minutes. View its log or start it again." : "Server stopped." });
      });
      const until = Date.now() + 90000;
      while (Date.now() < until && proc.exitCode === null && !spawnError) {
        if (await ready(port)) {
          origin = `http://127.0.0.1:${port}`;
          fs.writeFileSync(statusFile, JSON.stringify({ running: true, url: origin, pid: proc.pid, at: new Date().toISOString() }));
          onReady(origin); return origin;
        }
        await new Promise((r) => setTimeout(r, 40));       // a question to a closed port costs 3 ms here, and the person is waiting
      }
      if (spawnError) throw spawnError;
      if (attempt < 3 && !process.env.VT_SERVER_PORT && /already in use|EADDRINUSE|address.+in use|10048/i.test(output)) {
        await stop(); port = await choosePort(); progress({ step: "Choosing another address automatically…" }); continue;
      }
      throw new Error("The processing server could not start. View the log for details.");
    }
  }
  /** Is everything there to start at once, without installing or updating anything? */
  const installed = () => process.env.VT_USE_REPO === "1" || B.isReady(B.layout(home, source, version));
  /** Where the server will answer, known before it does: the window opens on it meanwhile. {address, ready}: two promises. */
  function open() {
    let settle; const address = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    onAddress = settle.resolve;
    const running = start();
    running.then(settle.resolve, settle.reject);
    return { address, ready: running };
  }
  function start() { if (!starting) starting = run().finally(() => { starting = null; }); return starting; }

  return { start, open, installed, stop, stopNow, cancel: () => installing?.abort(), url: () => origin, home };
}

module.exports = { createEngine, ready };
