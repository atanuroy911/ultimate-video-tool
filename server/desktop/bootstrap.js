/* First-run (and after-update) setup of the engine the app runs on, entirely inside the user's own folder:
 *   - portable `uv` (installs Python 3.11 and the Python packages) and portable Node (installs the video renderer)
 *   - ffmpeg / ffprobe come bundled with the installer (ffmpeg-static / ffprobe-static)
 * Nothing is installed system-wide and no administrator rights are needed. Every step is skipped when already done, so the
 * next start opens in seconds. */
const fs = require("fs");
const path = require("path");
const https = require("https");
const { spawn, spawnSync } = require("child_process");
const S = require("./setup-progress");

const WIN = process.platform === "win32";
const MAC = process.platform === "darwin";
const ARCH = process.arch === "arm64" ? "arm64" : "x64";
const NODE_VERSION = "22.22.1";

const UV_ASSET = WIN ? "uv-x86_64-pc-windows-msvc.zip"
  : MAC ? (ARCH === "arm64" ? "uv-aarch64-apple-darwin.tar.gz" : "uv-x86_64-apple-darwin.tar.gz")
  : (ARCH === "arm64" ? "uv-aarch64-unknown-linux-gnu.tar.gz" : "uv-x86_64-unknown-linux-gnu.tar.gz");
const NODE_ASSET = WIN ? `node-v${NODE_VERSION}-win-x64.zip`
  : MAC ? `node-v${NODE_VERSION}-darwin-${ARCH}.tar.gz` : `node-v${NODE_VERSION}-linux-${ARCH}.tar.xz`;

function download(url, dest, onProgress, redirects = 6, signal) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": "video-tool-desktop" }, signal }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(download(new URL(res.headers.location, url).toString(), dest, onProgress, redirects - 1, signal));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`download failed (${res.statusCode}): ${url}`)); }
      const total = Number(res.headers["content-length"] || 0);
      let got = 0;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const out = fs.createWriteStream(dest);
      res.on("data", (c) => { got += c.length; if (total && onProgress) onProgress(got / total, got, total); });
      res.on("error", reject);
      res.pipe(out);
      out.on("finish", () => out.close(() => resolve(dest)));
      out.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(60000, () => req.destroy(new Error("The download stopped answering (timed out): " + url)));
  });
}

function sh(cmd, args, opts, onLine, signal) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { ...opts, windowsHide: true, shell: false, detached: !WIN });
    const stop = () => { if (WIN) spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }); else { try { process.kill(-p.pid, "SIGTERM"); } catch { p.kill("SIGTERM"); } } };
    if (signal) { if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true }); }
    let tail = "";
    const take = (l) => { if (l.trim()) { tail = (tail + "\n" + l).slice(-1500); onLine && onLine(l); } };
    const lines = () => { let rest = ""; const feed = (b) => { const parts = (rest + b).split(/\r?\n|\r/); rest = parts.pop(); parts.forEach(take); }; feed.flush = () => { take(rest); rest = ""; }; return feed; };
    const out = lines(), err = lines();          // a line can arrive in pieces ("Downloaded" then the name): each stream keeps its own rest
    p.stdout.setEncoding("utf8"); p.stderr.setEncoding("utf8");
    p.stdout.on("data", out);
    p.stderr.on("data", err);
    p.on("close", () => { out.flush(); err.flush(); });
    p.on("error", reject);
    p.on("close", (code) => (signal && signal.removeEventListener("abort", stop), code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} ${args.slice(0, 3).join(" ")} failed (exit ${code})\n${tail}`))));
  });
}

function extract(archive, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  // bsdtar ships with Windows 10+ (System32, used by full path because Git's GNU tar can shadow it), macOS and Linux desktops;
  // it reads zip, tar.gz and tar.xz
  const tar = WIN ? path.join(process.env.SystemRoot || "C:\Windows", "System32", "tar.exe") : "tar";
  let r = spawnSync(tar, ["-xf", archive, "-C", destDir], { windowsHide: true });
  if (r.status !== 0 && WIN && /\.zip$/i.test(archive)) {
    r = spawnSync("powershell.exe", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${destDir}' -Force`], { windowsHide: true });
  }
  if (r.status !== 0) throw new Error("could not unpack " + path.basename(archive) + ": " + String(r.stderr || r.error || ""));
}

function findFirst(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) { const f = findFirst(p, name); if (f) return f; }
  }
  return null;
}

// Use the real interpreter directory, not uv's Windows minor-version junction.
// Interrupted installs can leave that junction dangling even after extraction succeeds.
function installedPython(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a,b)=>b.name.localeCompare(a.name,undefined,{numeric:true}))) {
    if (!e.isDirectory() || e.isSymbolicLink() || !/^cpython-3\.11\.\d+-/.test(e.name)) continue;
    const p = path.join(dir, e.name, WIN ? "python.exe" : "bin/python3.11");
    const r = spawnSync(p, ["-c", "import sys; assert sys.version_info[:2] == (3,11)"], {windowsHide:true,timeout:15000});
    if (r.status === 0) return p;
  }
  return null;
}

/** Resolve every path the app needs. `home` is the user's per-app folder (userData). */
function layout(home, srcDir, version) {
  const runtime = path.join(home, "runtime");
  const tools = path.join(home, "tools");
  const venv = path.join(runtime, ".venv");
  return {
    home, srcDir, version, runtime, tools, venv,
    data: path.join(home, "data"),
    python: WIN ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python"),
    uv: path.join(tools, "uv", WIN ? "uv.exe" : "uv"),
    nodeDir: path.join(tools, "node"),
    binDir: path.join(tools, "bin"),
    cache: path.join(home, "cache"),
    stamp: path.join(runtime, ".installed.json"),
  };
}

function nodeBinDir(L) {
  const exe = WIN ? "node.exe" : "node";
  const dir = path.join(L.nodeDir, `node-v${NODE_VERSION}-${WIN ? "win-x64" : MAC ? "darwin-" + ARCH : "linux-" + ARCH}`);
  const f = fs.existsSync(dir) ? findFirst(dir, exe) : null;
  return f ? path.dirname(f) : null;
}

function readStamp(L) {
  try { return JSON.parse(fs.readFileSync(L.stamp, "utf8")); } catch { return null; }
}

/* Programs the engine uses keep their downloads in the person's home folder unless told otherwise. A new install tells them: everything goes
 * into this folder, so it can be found, moved and removed in one piece. An install from before this (no cache folder) keeps what it downloaded. */
function ownFolders(L) {
  if (!fs.existsSync(L.cache)) return {};
  const at = (...p) => { const d = path.join(L.cache, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  const renderer = at("renderer"), tmp = at("tmp");
  return {
    HYPERFRAMES_CACHE_DIR: renderer, HYPERFRAMES_CONFIG_DIR: at("renderer", "config"),
    HF_HOME: path.join(L.data, "models", "huggingface"), TORCH_HOME: path.join(L.data, "models", "torch"),
    XDG_CACHE_HOME: at("other"), npm_config_cache: at("npm"), PIP_CACHE_DIR: at("pip"), UV_CACHE_DIR: path.join(L.tools, "uv-cache"),
    MPLCONFIGDIR: at("other", "matplotlib"), NUMBA_CACHE_DIR: at("other", "numba"),
    TEMP: tmp, TMP: tmp, TMPDIR: tmp, VT_OWN_FOLDERS: "1",
  };
}

/** What a stopped or crashed engine left in its temporary folder. Called before an engine starts, never while one runs. */
function clearTemp(L) {
  const tmp = path.join(L.cache, "tmp");
  for (const name of fs.existsSync(tmp) ? fs.readdirSync(tmp) : []) { try { fs.rmSync(path.join(tmp, name), { recursive: true, force: true }); } catch { /* still in use: next time */ } }
}

const isStamped = (L) => !!readStamp(L)?.done;

/** Which packed program this is, from one look at one file: an installer always replaces app.asar. "" when run from source. */
function packed(L) {
  try { const s = fs.statSync(path.join(path.dirname(L.srcDir), "app.asar")); return `${s.size}-${Math.round(s.mtimeMs)}`; } catch { return ""; }
}

/** Reading all 3,200 files of the program to compare them took 1.2 s of every start. They are read once for each installed program; after that
 *  the stamp says which one it was. */
function isReady(L) {
  const s = readStamp(L), now = packed(L);
  if (!s || s.version !== L.version || s.done !== true || !fs.existsSync(L.python)) return false;
  if (now && s.packed === now) return true;
  if (s.source_hash !== sourceHash(L)) return false;
  if (now) try { fs.writeFileSync(L.stamp, JSON.stringify({ ...s, packed: now })); } catch { /* it is read again next time */ }
  return true;
}

/** The renderer's packages are the versions this program was made with. An update that brought newer ones used to keep the old. */
function packagesCurrent(rdir) {
  const json = (...p) => JSON.parse(fs.readFileSync(path.join(rdir, ...p), "utf8"));
  try {
    const lock = json("package-lock.json").packages;
    return Object.keys(lock[""].dependencies || {}).every((name) => json("node_modules", name, "package.json").version === lock["node_modules/" + name].version);
  } catch { return false; }
}

function sourceHash(L){
  if(L.sourceHash)return L.sourceHash;
  const hash=require('crypto').createHash('sha256');
  const walk=(dir)=>{
    if(!fs.existsSync(dir))return;
    const stat=fs.statSync(dir);
    if(stat.isFile()){hash.update(path.relative(L.srcDir,dir));hash.update(fs.readFileSync(dir));return;}
    for(const name of fs.readdirSync(dir).sort())if(!['__pycache__','node_modules','.venv','user'].includes(name))walk(path.join(dir,name));
  };
  for(const name of ['vt','design','assets','renderer/runtime','renderer/package-lock.json','pyproject.toml','uv.lock'])walk(path.join(L.srcDir,name));
  L.sourceHash=hash.digest('hex');return L.sourceHash;
}

function copyProgram(L, say) {
  say({ step: "Setting up for the first time. This takes a few minutes.", progress: 0.02 });
  const skip = (src) => {
    const b = path.basename(src);
    return !(b === "__pycache__" || b === "node_modules" || b.endsWith(".pyc") || b === ".venv");
  };
  fs.mkdirSync(L.runtime, { recursive: true });
  fs.cpSync(L.srcDir, L.runtime, { recursive: true, force: true, filter: skip });
}

/** The install, told step by step: say() gets {setup} (what the window draws), {line} (the log) and {step, progress}. */
async function bootstrap(L, say, opts = {}) {
  const tracker = S.createTracker((setup) => say({ setup }));
  const signal = opts.signal;
  try {
    await install(L, say, opts, tracker);
    tracker.phase("start");
  } catch (error) {
    if (signal && signal.aborted) { tracker.cancel(); throw new Error("Setup was stopped."); }
    tracker.fail(error);
    throw error;
  }
}

function detectCard() {
  const r = spawnSync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { encoding: "utf8", windowsHide: true, timeout: 15000 });
  return r.status === 0 ? String(r.stdout).split(/\r?\n/)[0].trim() : "";
}

function reachable(url) {
  return new Promise((resolve) => {
    const req = https.request(url, { method: "HEAD", headers: { "User-Agent": "video-tool-desktop" } }, (res) => { res.resume(); resolve(true); });
    req.on("error", () => resolve(false));
    req.setTimeout(10000, () => { req.destroy(); resolve(false); });
    req.end();
  });
}

async function install(L, say, opts, tracker) {
  const signal = opts.signal;
  const line = (l) => { say({ line: l }); tracker.line(l); };
  if (!isStamped(L)) fs.mkdirSync(L.cache, { recursive: true });        // a new install keeps every download in its own folder (ownFolders)
  const own = ownFolders(L);
  const log = (step, progress) => say({ step, progress });
  const stopped = () => { if (signal && signal.aborted) throw new Error("Setup was stopped."); };
  const fetch = (url, dest, at, span, label) => download(url, dest, (f, got, total) => { say({ progress: at + f * span }); tracker.bytes(got, total, label); }, 6, signal);

  tracker.phase("check");
  await S.preflight(tracker, L.home, { gpu: opts.cpuOnly ? "" : detectCard(), installed: fs.existsSync(L.python),
    reach: async () => (await Promise.all(["https://github.com", "https://pypi.org/simple/", "https://nodejs.org"].map(reachable))).every(Boolean) });
  copyProgram(L, say);
  tracker.phase("tools");

  // ---- ffmpeg / ffprobe (bundled with the installer)
  fs.mkdirSync(L.binDir, { recursive: true });
  for (const [mod, name] of [["ffmpeg-static", "ffmpeg"], ["ffprobe-static", "ffprobe"]]) {
    try {
      let p = require(mod); p = typeof p === "string" ? p : p.path;
      p = p.replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);
      const dst = path.join(L.binDir, name + (WIN ? ".exe" : ""));
      if (p && fs.existsSync(p) && !fs.existsSync(dst)) { fs.copyFileSync(p, dst); if (!WIN) fs.chmodSync(dst, 0o755); }
    } catch (e) { line("note: " + name + " not bundled (" + e.message + "); using the system one if present"); }
  }

  // ---- uv
  if (!fs.existsSync(L.uv)) {
    log("Downloading tools (step 1 of 5)", 0.06);
    const tmp = path.join(L.tools, "dl", UV_ASSET);
    await fetch(`https://github.com/astral-sh/uv/releases/latest/download/${UV_ASSET}`, tmp, 0.06, 0.04, "Downloading the Python installer");
    const x = path.join(L.tools, "uv-x");
    fs.rmSync(x, { recursive: true, force: true });
    extract(tmp, x);
    const found = findFirst(x, WIN ? "uv.exe" : "uv");
    if (!found) throw new Error("uv was not found in the downloaded archive");
    fs.mkdirSync(path.dirname(L.uv), { recursive: true });
    fs.copyFileSync(found, L.uv);
    if (!WIN) fs.chmodSync(L.uv, 0o755);
    fs.rmSync(x, { recursive: true, force: true });
  }

  const env = { ...process.env, ...own, UV_CACHE_DIR: path.join(L.tools, "uv-cache"), UV_PYTHON_INSTALL_DIR: path.join(L.tools, "python"), HF_HUB_DISABLE_XET: "1", PYTHONIOENCODING: "utf-8", UV_HTTP_TIMEOUT: process.env.UV_HTTP_TIMEOUT || "600" };   // a slow line must not end the install (numpy timed out at 40 KB/s)

  // ---- Python 3.11 + packages
  stopped(); tracker.phase("python");
  if (!fs.existsSync(L.python)) {
    log("Installing tools (step 2 of 5)", 0.12);
    let interpreter = installedPython(env.UV_PYTHON_INSTALL_DIR);
    if (!interpreter) {
      try {
        await sh(L.uv, ["python", "install", "3.11", "--no-bin", "--no-registry"], { env, cwd: L.runtime }, line, signal);
      } catch (error) {
        if (!WIN || !String(error).includes("Missing expected target directory for Python minor version link") || !installedPython(env.UV_PYTHON_INSTALL_DIR)) throw error;
        line("Python is ready; using its verified executable directly.");
      }
      interpreter = installedPython(env.UV_PYTHON_INSTALL_DIR);
    }
    if (!interpreter) throw new Error("Python downloaded but could not start. Try setup again.");
    await sh(L.uv, ["venv", "--python", interpreter, "--no-managed-python", L.venv], { env, cwd: L.runtime }, line, signal);
  }
  // One locked environment, including dependency overrides (not an independent pip resolver).
  let flavour = "cpu";
  if (!opts.cpuOnly) {
    const r = spawnSync(L.python, [path.join(L.runtime, "vt", "gpu_detect.py")], {encoding:"utf8",windowsHide:true,timeout:60000});
    if (r.status === 0 && /^(cu128|cu124|cu118|cpu)\s*$/.test(r.stdout)) flavour = r.stdout.trim();
  }
  stopped(); tracker.phase("packages");
  log("Installing video and voice tools (step 3 of 5)", 0.3);
  await sh(L.uv, ["sync", "--frozen", "--no-dev", "--extra", flavour, "--python", L.python],
    {env:{...env,UV_PROJECT_ENVIRONMENT:L.venv},cwd:L.runtime},line,signal);

  // ---- Node + video renderer
  stopped(); tracker.phase("renderer");
  if (!nodeBinDir(L)) {
    log("Downloading the video renderer (step 4 of 5)", 0.62);
    const tmp = path.join(L.tools, "dl", NODE_ASSET);
    await fetch(`https://nodejs.org/dist/v${NODE_VERSION}/${NODE_ASSET}`, tmp, 0.62, 0.06, "Downloading Node.js");
    fs.rmSync(L.nodeDir, { recursive: true, force: true });
    extract(tmp, L.nodeDir);
  }
  const nb = nodeBinDir(L);
  if (!nb) throw new Error("Node.js could not be unpacked");
  const nenv = { ...process.env, ...own, PATH: nb + path.delimiter + process.env.PATH, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" };
  const rdir = path.join(L.runtime, "renderer");
  const node = WIN ? path.join(nb, "node.exe") : path.join(nb, "node");
  const whole = path.join(rdir, "node_modules", ".vt-installed");              // written when npm finished: a stopped install runs again
  const older = isStamped(L) && fs.existsSync(path.join(rdir, "node_modules", "hyperframes"));
  const renewed = !(fs.existsSync(whole) || older) || !packagesCurrent(rdir);
  if (renewed) {
    log("Installing the video renderer (step 5 of 5)", 0.7);
    // run npm through node itself: no .cmd shim, no shell, same on every platform
    const cli = [path.join(nb, "node_modules", "npm", "bin", "npm-cli.js"), path.join(nb, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js")].find((f) => fs.existsSync(f));
    if (!cli) throw new Error("npm was not found in the downloaded Node.js");
    await sh(node, [cli, "ci", "--no-audit", "--no-fund"], { env: nenv, cwd: rdir }, line, signal);
    fs.writeFileSync(whole, "ok");
  }
  if (!fs.existsSync(path.join(L.runtime, "design", "fonts", "fonts.css"))) await sh(node, ["scripts/build-fonts.mjs"], { env: nenv, cwd: rdir }, line, signal);
  if (!fs.existsSync(path.join(L.runtime, "design", "icons", "lucide.json"))) await sh(node, ["scripts/build-icons.mjs"], { env: nenv, cwd: rdir }, line, signal);

  // the browser that draws the frames: a pinned build of its own, not the person's Chrome, which updates itself between two videos
  if (own.HYPERFRAMES_CACHE_DIR && !fs.existsSync(path.join(own.HYPERFRAMES_CACHE_DIR, "chrome")) || own.HYPERFRAMES_CACHE_DIR && renewed) {
    line("Downloading the browser that draws the video");
    try { await sh(node, [path.join(rdir, "node_modules", "hyperframes", "bin", "hyperframes.mjs"), "browser", "ensure", "--force"], { env: { ...nenv, HYPERFRAMES_NO_UPDATE_CHECK: "1" }, cwd: rdir }, line, signal); }
    catch (e) { stopped(); line("note: the browser will be downloaded with the first video (" + String(e.message).slice(0, 200) + ")"); }
  }

  // "from" is the version that was here before: the engine looks once after an update whether everything is in place (vt/update_check.py)
  const last = readStamp(L), from = last ? (last.version !== L.version ? last.version : last.from) : undefined;
  fs.writeFileSync(L.stamp, JSON.stringify({ version: L.version, from, source_hash:sourceHash(L), packed: packed(L) || undefined, done: true, at: new Date().toISOString() }));
  say({ step: "Ready", progress: 1 });
}

/** Environment for the Python server process. */
function serverEnv(L) {
  const nb = nodeBinDir(L);
  const extra = [L.binDir, nb].filter(Boolean).join(path.delimiter);
  return {
    ...process.env,
    ...ownFolders(L),
    PATH: extra + path.delimiter + process.env.PATH,
    VT_DATA: L.data,
    PYTHONIOENCODING: "utf-8",
    HYPERFRAMES_NO_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
    HF_HUB_DISABLE_XET: "1",
    PYTHONUNBUFFERED: "1",
  };
}

module.exports = { layout, bootstrap, isReady, packagesCurrent, serverEnv, clearTemp, nodeBinDir, sh };
