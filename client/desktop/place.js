/* Where everything of this app lives (docs/plans/PLAN-SETUP.MD, "One folder"). Installed on Windows: one folder, the one chosen in the installer.
 *   <folder>\            the program, replaced by every update
 *   <folder>\Library\    everything else: app (settings, keys, the helper), runtime and tools (the engine), data (videos, models, AI programs), cache
 * Updates never touch Library (build/installer.nsh). From source: UVT_DEV_HOME. Linux and macOS keep their usual places, because a program
 * there is one file or belongs to the system. No Electron here, so it is tested with plain node. */
const fs = require("fs"), os = require("os"), path = require("path");

const APP = "Video Tool", ENGINE = "Ultimate Video Tool Server", LIBRARY = "Library";

function roaming(env = process.env, platform = process.platform) {
  if (platform === "win32") return env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  if (platform === "darwin") return path.join(os.homedir(), "Library", "Application Support");
  return env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
}

function writable(dir) {
  const probe = path.join(dir, `.write-check-${process.pid}`);
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(probe, "ok"); fs.rmSync(probe); return true; } catch { return false; }
}

/** {home, engineHome, library}: the app's own folder, the engine's, and the one folder that holds both ("" where there is none). */
function places({ packaged, exe = process.execPath, env = process.env, platform = process.platform } = {}) {
  if (!packaged && env.UVT_DEV_HOME) return { home: path.join(env.UVT_DEV_HOME, "client"), engineHome: path.join(env.UVT_DEV_HOME, "server"), library: "" };
  const base = roaming(env, platform), old = { home: path.join(base, APP), engineHome: path.join(base, ENGINE), library: "" };
  if (!packaged || platform !== "win32") return old;
  let library = path.join(path.dirname(exe), LIBRARY);
  // a program folder this person may not write to (installed for all users by an older installer): beside their other programs' data instead
  if (!writable(library)) library = path.join(env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Ultimate Video Tool", LIBRARY);
  return { home: path.join(library, "app"), engineHome: library, library };
}

const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

/** The first start in the one folder brings along what an older version knew: the keys of other servers, this computer's name there, and
 *  the server on another computer. An engine in the older folder, installed by an older version or by the
 *  retired server-only app (handover.js), stays in use there: it holds the person's videos. */
function adopt(at, env = process.env, platform = process.platform) {
  if (!at.library) return at;
  const base = roaming(env, platform), oldHome = path.join(base, APP), oldEngine = path.join(base, ENGINE);
  if (!fs.existsSync(at.home)) {
    fs.mkdirSync(at.home, { recursive: true });
    for (const name of ["keys.json", "device.json", "login-item-off"]) {
      try { fs.copyFileSync(path.join(oldHome, name), path.join(at.home, name)); } catch { /* it had none */ }
    }
    const server = String(read(path.join(oldHome, "connection.json"))?.server || "");
    if (server && !/^https?:\/\/(127\.|localhost|\[::1\])/i.test(server)) fs.writeFileSync(path.join(at.home, "connection.json"), JSON.stringify({ server }));
  }
  const here = fs.existsSync(path.join(at.library, "runtime")) || fs.existsSync(path.join(at.library, "data"));
  const inUse = fs.existsSync(path.join(oldEngine, "runtime", ".installed.json"));
  return !here && inUse ? { ...at, engineHome: oldEngine } : at;
}

/** The installer is changing the program right now (build/installer.nsh writes Library\updating). Starting would hold the files it moves. A file older
 *  than five minutes is from an installer that was stopped. */
function updating(exe = process.execPath, platform = process.platform) {
  if (platform !== "win32") return false;
  try { return Date.now() - fs.statSync(path.join(path.dirname(exe), LIBRARY, "updating")).mtimeMs < 5 * 60 * 1000; } catch { return false; }
}

/** One line in a log that never grows past `limit`: the full one becomes ".1" (the one before it goes), as the helper does with its own. */
function addLine(file, line, limit = 2_000_000) {
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > limit) fs.renameSync(file, file + ".1");
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* a log must never stop the app */ }
}

module.exports = { places, adopt, roaming, updating, addLine, LIBRARY };
