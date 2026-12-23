/* Taking over from the retired server-only app (handover.js), with a pretend registry: nothing on this computer is touched. */
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { handOver, findOld } = require("./handover");

const reg = (name, exe) => `\r\nHKEY_CURRENT_USER\\Software\\X\\${name}\r\n    DisplayName    REG_SZ    ${name}\r\n    QuietUninstallString    REG_SZ    "${exe}" /currentuser /S\r\n`;
const both = reg("Ultimate Video Tool 0.6.23", "C:\\a\\Uninstall.exe") + reg("Ultimate Video Tool Server 0.6.24", "C:\\b c\\Uninstall.exe");
assert.deepEqual(findOld(both), { key: "HKEY_CURRENT_USER\\Software\\X\\Ultimate Video Tool Server 0.6.24", exe: "C:\\b c\\Uninstall.exe", args: ["/currentuser", "/S"] });
assert.equal(findOld(reg("Ultimate Video Tool 0.6.23", "C:\\a\\Uninstall.exe")), null, "never this app itself");
assert.equal(findOld(reg("Ultimate Video Tool Server Rust preview", "C:\\r\\u.exe")), null);
assert.equal(findOld(""), null);

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vt-handover-")), home = path.join(root, "Ultimate Video Tool Server");
  fs.mkdirSync(home); fs.writeFileSync(path.join(home, "server-status.json"), JSON.stringify({ running: true, url: "http://127.0.0.1:1", pid: 77 }));
  const make = (patch = {}) => { const did = []; let there = 3; return { did, on: { platform: "win32", old: () => (there > 0 ? { exe: "u.exe", args: [] } : null), startsWithWindows: () => true,
    uninstall: () => did.push("uninstall"), kill: (pid) => did.push("kill " + pid), wait: async () => { there--; }, ...patch } }; };
  const yes = async () => true, no = async () => false;

  let t = make();
  assert.deepEqual(await handOver({ engineHome: home, ask: yes, running: yes, on: t.on }), { startsWithWindows: true });
  assert.deepEqual(t.did, ["uninstall", "kill 77"], "the old program goes, and the engine it left running");
  t = make();
  await assert.rejects(handOver({ engineHome: home, ask: no, running: yes, on: t.on }), /Try again/);
  assert.deepEqual(t.did, [], "nothing without a yes");
  t = make({ wait: async () => {} });
  await assert.rejects(handOver({ engineHome: home, ask: yes, running: no, on: t.on }), /could not be removed/);
  t = make();
  assert.equal(await handOver({ engineHome: path.join(root, "Library"), ask: yes, running: yes, on: t.on }), null, "its own folder: nothing to take over");
  t = make({ platform: "linux" });
  await assert.rejects(handOver({ engineHome: home, ask: yes, running: yes, alone: true, on: t.on }), /still running/);
  assert.equal(await handOver({ engineHome: home, ask: yes, running: no, alone: true, on: t.on }), null);
  assert.equal(await handOver({ engineHome: home, ask: yes, running: yes, on: t.on }), null, "the editor may use the one that runs");
  fs.writeFileSync(path.join(home, "installed-by-app"), "");
  assert.equal(await handOver({ engineHome: home, ask: yes, running: yes, alone: true, on: t.on }), null, "its own engine, left from a crash");
  fs.rmSync(root, { recursive: true, force: true });
  console.log("handover from the server-only app: ok");
})().catch((e) => { console.error(e); process.exit(1); });
