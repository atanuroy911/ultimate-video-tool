/* What the first-run install is doing, in a form a window can draw (docs/plans/PLAN-SETUP.MD): named steps, the download with its speed,
 * the checks made before anything downloads, and a failure that says what it is and what to do. Ported in idea from VoiceStudio's
 * first-run setup (github.com/debpalash/VoiceStudio, AGPL-3.0). No Electron here, so it is tested with plain node. */
const fs = require("fs");
const os = require("os");
const path = require("path");

const PHASES = [
  ["check", "Check this computer"],
  ["tools", "Get the setup tools"],
  ["python", "Set up Python"],
  ["packages", "Install the video and voice tools"],
  ["renderer", "Get the video renderer"],
  ["start", "Start"],
];
// installed size with room to unpack; measured on a CUDA install: 5.6 GB of packages, 0.4 GB renderer
const NEED_GB = { gpu: 12, cpu: 5 };
const DOWNLOAD_GB = { gpu: 4, cpu: 1.5 };
const UNITS = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 };

function createTracker(publish, now = () => Date.now()) {
  const state = {
    active: true, started: now(), phase: "check", download: null, activity: "", checks: [], failed: null, cancelled: false,
    phases: PHASES.map(([id, label]) => ({ id, label, state: "todo" })), log: [],
  };
  let samples = [], packages = new Map(), last = 0, timer = null;
  const snapshot = () => ({ ...state, phases: state.phases.map((p) => ({ ...p })), log: state.log.slice(-200), checks: state.checks.slice() });
  function emit(force) {
    const wait = 250 - (now() - last);
    if (force || wait <= 0) { if (timer) { clearTimeout(timer); timer = null; } last = now(); publish(snapshot()); }
    else if (!timer) { timer = setTimeout(() => { timer = null; emit(true); }, wait); if (timer.unref) timer.unref(); }
  }
  function phase(id) {
    const at = PHASES.findIndex((p) => p[0] === id);
    state.phase = id; state.download = null; state.activity = ""; samples = []; packages = new Map();
    state.phases.forEach((p, i) => { p.state = i < at ? "done" : i === at ? "doing" : "todo"; });
    emit(true);
  }
  // done and total are bytes; the speed is taken over the last few seconds, and hidden until there is enough to tell
  function bytes(done, total, label) {
    const t = now();
    samples.push([t, done]); while (samples.length > 2 && t - samples[0][0] > 8000) samples.shift();
    const [t0, d0] = samples[0], rate = t - t0 >= 1000 ? (done - d0) / ((t - t0) / 1000) : 0;
    state.download = { done, total, rate: rate > 0 ? rate : 0, eta: rate > 0 && total > done ? Math.round((total - done) / rate) : null };
    if (label) state.activity = label;
    emit(done >= total);
  }
  // uv says what it fetches ("Downloading torch (2.4GiB)") and when each one is in (" Downloaded torch"): that is the bar, honest but in steps
  function line(text) {
    const clean = String(text).replace(/\x1b\[[0-9;]*m/g, "").trim();
    if (!clean) return;
    state.log.push(clean); if (state.log.length > 400) state.log.splice(0, state.log.length - 400);
    let m = clean.match(/^Downloading (\S+) \(([\d.]+)\s*(B|KiB|MiB|GiB)\)/);
    if (m) packages.set(m[1], { size: Number(m[2]) * UNITS[m[3]], done: false });
    else if ((m = clean.match(/^Downloaded (\S+)/)) && packages.has(m[1])) packages.get(m[1]).done = true;
    if (packages.size) {
      const all = [...packages.values()], waiting = [...packages].filter(([, p]) => !p.done);
      state.download = { done: all.filter((p) => p.done).reduce((a, p) => a + p.size, 0), total: all.reduce((a, p) => a + p.size, 0), rate: 0, eta: null,
        left: waiting.length };
      state.activity = waiting.length ? "Downloading " + waiting.slice(0, 3).map(([n]) => n).join(", ") : "Downloads finished. Putting the files in place…";
    } else state.activity = clean.slice(0, 160);
    emit();
  }
  return {
    phase, bytes, line, snapshot,
    check(id, ok, text) { state.checks = state.checks.filter((c) => c.id !== id).concat({ id, ok, text }); emit(true); },
    done() { state.active = false; state.phases.forEach((p) => { p.state = "done"; }); state.download = null; emit(true); },
    cancel() { state.active = false; state.cancelled = true; state.download = null; emit(true); },
    fail(error) { state.active = false; state.failed = classify(error); state.download = null; state.log.push(String((error && error.message) || error)); emit(true); return state.failed; },
  };
}

const FAILURES = [
  ["NO_SPACE", /ENOSPC|no space left|not enough (disk )?space|os error 112/i, "There is not enough free space", "Free some space on this drive, then press Try again. Finished parts are kept."],
  ["BLOCKED", /spawn UNKNOWN|os error (4551|225)|application control|contains a virus|EPERM.*spawn|spawn.*EPERM/i, "Windows or an antivirus blocked a program", "Allow Ultimate Video Tool Server in your antivirus or Windows Security (Smart App Control), then press Try again."],
  ["IN_USE", /EBUSY|os error 32|being used by another process/i, "A file is in use", "Close other Video Tool windows or restart this computer, then press Try again."],
  ["NO_NETWORK", /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|dns error|failed to lookup|certificate/i, "The download sites could not be reached", "Check the internet connection, VPN or proxy, then press Try again."],
  ["SLOW_NETWORK", /ETIMEDOUT|ECONNRESET|timed out|stopped answering|error sending request|download failed/i, "A download stopped part way", "The connection is slow or dropped. Press Try again: finished downloads are kept."],
];

function classify(error) {
  const text = String((error && error.message) || error || "");
  const hit = FAILURES.find(([, re]) => re.test(text));
  return hit ? { code: hit[0], title: hit[2], fix: hit[3] }
    : { code: "UNKNOWN", title: "Setup stopped", fix: "Press Try again. If it stops again, copy the report and send it with your question." };
}

/** What a person can paste into a bug report: no home folder, no user name. */
function report(snapshot, info) {
  const home = os.homedir(), user = path.basename(home);
  const scrub = (s) => {
    let out = String(s).split(home).join("~").split(home.replace(/\\/g, "/")).join("~");
    if (user.length > 2) out = out.split(user).join("<user>");
    return out;
  };
  const f = snapshot.failed || {};
  return scrub([`Ultimate Video Tool Server ${info.version} on ${info.os}`, `Failure: ${f.code || "none"} at step "${snapshot.phase}"`,
    ...snapshot.checks.map((c) => `Check ${c.id}: ${c.ok ? "ok" : "problem"} (${c.text})`), "", ...snapshot.log.slice(-40)].join("\n"));
}

/** Checks made before anything downloads. Only a full disk or a folder that cannot be written stops the install: the rest are warnings. */
async function preflight(tracker, home, { gpu, reach, statfs = fs.statfsSync, installed = false }) {
  const kind = gpu ? "gpu" : "cpu";
  tracker.check("card", true, gpu ? `Graphics card: ${gpu}` : "No NVIDIA graphics card: videos are made with the processor");
  const probe = path.join(home, ".write-check");
  try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(probe, "ok"); fs.rmSync(probe); }
  catch (e) { tracker.check("folder", false, "The app's folder cannot be written"); throw new Error("The app's folder cannot be written: " + e.message); }
  let free = null;
  try { const s = statfs(home); free = (s.bavail * s.bsize) / 1024 ** 3; } catch { /* unknown is not zero */ }
  const need = installed ? 1 : NEED_GB[kind];
  if (free !== null && free < need) {
    tracker.check("space", false, `${free.toFixed(1)} GB free, about ${need} GB needed`);
    throw new Error(`Not enough disk space: ${free.toFixed(1)} GB free, about ${need} GB needed`);
  }
  tracker.check("space", true, free === null ? "Free space could not be read" : `${Math.floor(free)} GB free${installed ? "" : `, about ${need} GB needed`}`);
  if (!installed) {
    const online = await reach();
    tracker.check("network", online, online ? `Internet reachable. About ${DOWNLOAD_GB[kind]} GB downloads` : "The download sites did not answer; trying anyway");
  }
}

module.exports = { PHASES, createTracker, classify, report, preflight };
