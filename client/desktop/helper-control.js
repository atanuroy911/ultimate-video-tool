/* How the app starts and talks to the helper (helper.js). The app never runs Claude or Codex itself: the helper does, and it stays when the app closes. */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { call, readJson } = require("./helper");

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const runFile = (home) => path.join(home, "helper-run.json");

/** {run, info} of the helper that answers, or null. */
async function status(home) {
  const run = readJson(runFile(home), null);
  const r = await call(run, "GET", "/status");
  return r && r.status === 200 && r.body.role === "helper" ? { run, info: r.body } : null;
}

/** A running helper of this version: started if there is none, and replaced if an older one runs (it keeps running across an update of the app until this stops it).
 *  It is run by the app's own program in Node mode, the way mcp-bridge.js is, detached so it outlives the app. */
async function ensure({ home, helperPath, version, execPath = process.execPath, env = process.env, wait = 12000 }) {
  let have = await status(home);
  if (have && (!version || have.info.version === version)) return have;
  if (have) {
    await call(have.run, "POST", "/stop", {});
    for (let i = 0; i < 25 && (await status(home)); i++) await pause(200);
  }
  const child = spawn(execPath, [helperPath], { detached: true, stdio: "ignore", windowsHide: true, env: { ...env, ELECTRON_RUN_AS_NODE: "1", VT_HELPER_HOME: home } });
  child.on("error", () => {});
  child.unref();
  const began = Date.now();
  while (Date.now() - began < wait) {
    await pause(200);
    have = await status(home);
    if (have) return have;
  }
  throw new Error("The helper did not start.");
}

/** Bring a helper back that died. One that was told to stop takes its run file away; one that crashed or was ended from outside leaves it, and until now
 *  nobody started it again before the app was: the server waits 90 seconds for it and then gives the video to another AI. True when it was brought back. */
async function revive(options, again = 1500) {
  for (let i = 0; i < 2; i++) {                                   // asked twice: a helper on a busy computer may miss one question
    if (!fs.existsSync(runFile(options.home)) || (await status(options.home))) return false;
    if (!i) await pause(again);
  }
  await ensure(options);
  return true;
}

/** Look after the helper while the app is open. Returns a function that ends it. */
function watch(options, told = () => {}, every = 15000) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { if (await revive(options)) told("The helper had stopped by itself and was started again."); }
    catch (e) { told("The helper could not be started again: " + e.message); }
    busy = false;
  }, every);
  return () => clearInterval(timer);
}

/** One call to the running helper; throws with its own words when it refuses. */
async function request(home, method, route, body) {
  const have = await status(home);
  if (!have) throw new Error("The helper is not running.");
  const r = await call(have.run, method, route, body, 8000);
  if (!r) throw new Error("The helper did not answer.");
  if (r.status >= 400) throw new Error((r.body && r.body.error) || `The helper said ${r.status}.`);
  return r.body;
}

/** Stop the running helper (the uninstall does this before it removes the helper's folder). */
async function stop(home, wait = 5000) {
  const have = await status(home);
  if (!have) return false;
  await call(have.run, "POST", "/stop", {});
  for (const began = Date.now(); Date.now() - began < wait && (await status(home)); ) await pause(200);
  return true;
}

module.exports = { status, ensure, revive, watch, request, stop };
