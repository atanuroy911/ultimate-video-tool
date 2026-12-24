/* The app's uninstall: everything the editor put on the computer goes (docs/plans/PLAN-UNINSTALL.MD). Videos are the engine's: the uninstaller
 * asks about them and removes the rest of the engine itself (build/installer.nsh). The uninstaller runs the app with --vt-uninstall before it removes the program.
 * plan() lists, run() removes; nothing outside the listed places is touched.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const assistants = require("./assistants");

const WIN = process.platform === "win32";
const RUN_NAMES = ["Ultimate Video Tool Helper"];
const TEMP = ["vt-codex-", "vt-director-", "vt-ask-", "vt-selftest-"];

function dataDir(env = process.env) {
  if (WIN) return path.join(env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Video Tool");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "Video Tool");
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "Video Tool");
}

/* extra: the app's folder when it is inside the one install folder (place.js); the older place is cleaned too. */
function plan(env = process.env, extra = []) {
  const items = [];
  for (const id of Object.keys(assistants.LABELS)) {
    if (assistants.connectedTo(id)) items.push({ kind: "mcp", where: id, what: `the Video Tool tools in ${assistants.LABELS[id]}` });
  }
  if (WIN) for (const name of RUN_NAMES) items.push({ kind: "run", where: name, what: "starts the helper at login" });
  const auto = path.join(os.homedir(), ".config", "autostart", "video-tool-helper.desktop");
  if (fs.existsSync(auto)) items.push({ kind: "file", where: auto, what: "starts the helper at login" });
  const local = env.LOCALAPPDATA;
  if (local) for (const d of ["video-tool-updater", "video-tool-desktop-updater"])       // the second is the real one: electron-updater names it after package.json
    if (fs.existsSync(path.join(local, d))) items.push({ kind: "dir", where: path.join(local, d), what: "update downloads" });
  // working folders of a session with an assistant that was cut off
  try {
    for (const name of fs.readdirSync(os.tmpdir())) if (TEMP.some((p) => name.startsWith(p))) items.push({ kind: "dir", where: path.join(os.tmpdir(), name), what: "a temporary folder" });
  } catch { /* no temporary folder to read */ }
  for (const data of [...new Set([dataDir(env), ...extra])]) if (fs.existsSync(data)) items.push({ kind: "dir", where: data, what: "settings, keys and logs" });
  return items;
}

function safe(p) {
  const full = path.resolve(p), home = path.resolve(os.homedir());
  return full.split(path.sep).filter(Boolean).length >= 3 && full !== home && !home.startsWith(full + path.sep);
}

function run(items) {
  for (const it of items) {
    try {
      if (it.kind === "mcp") assistants.disconnect(it.where);
      else if (it.kind === "run") spawnSync("reg", ["delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", it.where, "/f"], { windowsHide: true });
      else if (it.kind === "file") fs.rmSync(it.where, { force: true });
      else if (safe(it.where)) fs.rmSync(it.where, { recursive: true, force: true });
      else throw new Error("not a folder Video Tool may remove");
      it.done = true;
    } catch (e) { it.done = String(e && e.message || e).slice(0, 160); }
  }
  return items;
}

module.exports = { plan, run, dataDir, safe };
