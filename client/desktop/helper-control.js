/* How the app starts and talks to the helper: the small Rust program an installed app carries (client/helper-rs), or helper.js where that is missing. The app never runs Claude or Codex itself: the helper does, and it stays when the app closes. */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { call, readJson } = require("./helper");

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const runFile = (home) => path.join(home, "helper-run.json");

/** The helper as its own small program: in the installed app's resources. None when run from source, on macOS, and in an AppImage (its files are only there while the
 *  app is open, and the program needs them for every task). VT_HELPER_BIN names another one: the tests and a developer use it. */
function program(env = process.env, resources = process.resourcesPath) {
  const file = env.VT_HELPER_BIN || (resources && !env.APPIMAGE ? path.join(resources, "helper", process.platform === "win32" ? "video-tool-helper.exe" : "video-tool-helper") : "");
  return file && fs.existsSync(file) ? file : null;
}

/** {run, info} of the helper that answers, or null. */
async function status(home) {
  const run = readJson(runFile(home), null);
  const r = await call(run, "GET", "/status");
  return r && r.status === 200 && r.body.role === "helper" ? { run, info: r.body } : null;
}

/** A running helper of this version: started if there is none, and replaced if an older one runs (it keeps running across an update of the app until this stops it).
 *  Detached, so it outlives the app. The small program first; when it does not start (a virus scanner took it, say), helper.js by the app's own program in Node mode. */
async function ensure({ home, helperPath, version, execPath = process.execPath, env = process.env, wait = 12000, bin = program(env), told = () => {} }) {
  let have = await status(home);
  if (have && (!version || have.info.version === version)) return have;
  if (have) {
    await call(have.run, "POST", "/stop", {});
    for (let i = 0; i < 25 && (await status(home)); i++) await pause(200);
  }
  if (bin) {
    const small = { ...env, VT_HELPER_HOME: home, VT_HELPER_VERSION: version || "", VT_HELPER_RUNNER: execPath, VT_HELPER_TASK: path.join(path.dirname(helperPath), "helper-task.js") };
    delete small.ELECTRON_RUN_AS_NODE;
    have = await launch(home, bin, [], small, wait);
    if (have) return have;
    told("The small helper program did not start; the one inside the app is used.");
  }
  have = await launch(home, execPath, [helperPath], { ...env, ELECTRON_RUN_AS_NODE: "1", VT_HELPER_HOME: home }, wait);
  if (have) return have;
  throw new Error("The helper did not start.");
}

/** Start it and wait until a helper answers; null when it failed or nothing answered in time (then it is ended). */
async function launch(home, file, args, env, wait) {
  let failed = false, child;
  try { child = spawn(file, args, { detached: true, stdio: "ignore", windowsHide: true, env }); } catch { return null; }
  child.on("error", () => { failed = true; });
  child.on("exit", (code) => { failed = failed || code !== 0; });          // 0: another helper was there first, and that one answers
  child.unref();
  for (const began = Date.now(); Date.now() - began < wait && !failed; ) {
    await pause(60);
    const have = await status(home);
    if (have) return have;
  }
  if (!failed) child.kill();
  return null;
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

module.exports = { program, status, ensure, revive, watch, request, stop };
