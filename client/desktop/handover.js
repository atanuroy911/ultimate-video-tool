/* The server-only app ("Ultimate Video Tool Server") was retired on 2026-12-24: this app does its job (docs/plans/PLAN-SETUP.MD, S6). Where it is
 * installed, this app takes over its folder with the videos, models and settings (place.js), and removes the old program first: two engines on
 * one folder would write over each other. Its silent uninstall keeps the folder. Plain node, so it is tested without Electron. */
const fs = require("fs"), path = require("path");
const { execFileSync, spawn, spawnSync } = require("child_process");
const OLD = "Ultimate Video Tool Server", UNINSTALL = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall", RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

const reg = (...args) => { try { return execFileSync("reg", ["query", ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };

/** {key, exe, args} of the old program's own silent uninstaller, from what `reg query /s` prints; null when it is not there */
function findOld(text) {
  for (const block of String(text).split(/\r?\n(?=HKEY_)/)) {
    const value = (name) => (new RegExp(`^\\s+${name}\\s+REG_SZ\\s+(.*?)\\s*$`, "m").exec(block) || [])[1] || "";
    const name = value("DisplayName"), m = /^"([^"]+)"\s*(.*)$/.exec(value("QuietUninstallString"));
    if ((name === OLD || /^\d/.test(name.replace(OLD + " ", ""))) && name.startsWith(OLD) && m) return { key: block.split(/\r?\n/)[0].trim(), exe: m[1], args: m[2].split(/\s+/).filter(Boolean) };
  }
  return null;
}
const system = {
  platform: process.platform,
  old: () => findOld(reg(`HKCU\\${UNINSTALL}`, "/s") + "\n" + reg(`HKLM\\${UNINSTALL}`, "/s")),
  startsWithWindows: () => !!reg(RUN, "/v", OLD),
  uninstall: (old) => { spawn(old.exe, old.args, { windowsHide: true, detached: true, stdio: "ignore" }).on("error", () => {}).unref(); },
  kill: (pid) => { spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }); },
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** Before the engine starts in engineHome. ask() is the question to the person; running() tells whether an engine answers from that folder.
 *  alone: this app is about to start an engine of its own there, so one that already runs is in the way.
 *  Gives {startsWithWindows} when the old program was removed, null when there was nothing to do. */
async function handOver({ engineHome, ask, running, alone = false, log = () => {}, on = system }) {
  if (path.basename(engineHome) !== OLD) return null;                                  // this app's own folder
  const old = on.platform === "win32" ? on.old() : null;
  if (!old) {
    if (alone && !fs.existsSync(path.join(engineHome, "installed-by-app")) && await running())    // Linux: its package belongs to the system, only the person can remove it
      throw new Error("Ultimate Video Tool Server is still running on this computer. Quit it, then try again: this app does its job now and keeps your videos and models.");
    return null;
  }
  if (!await ask()) throw new Error("Ultimate Video Tool Server still looks after the videos on this computer. Try again when you want to move them to this app.");
  const startsWithWindows = on.startsWithWindows();
  let pid = 0;
  try { const s = JSON.parse(fs.readFileSync(path.join(engineHome, "server-status.json"), "utf8")); if (s.running) pid = Number(s.pid) || 0; } catch { /* never started */ }
  log("Moving over from " + old.exe);
  on.uninstall(old);
  for (let i = 0; i < 120 && on.old(); i++) await on.wait(1000);
  if (on.old()) throw new Error("Ultimate Video Tool Server could not be removed. Uninstall it in Windows Settings and keep your videos, then try again.");
  if (pid && await running()) { on.kill(pid); await on.wait(1000); }                     // its engine can outlive its window
  return { startsWithWindows };
}

module.exports = { handOver, findOld };
