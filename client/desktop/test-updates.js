// updates.js: the states a person sees, a release without an update file is "up to date", install only once a version is downloaded,
// the server's own channel without going back a version, and the same file in the app and the server.
const assert = require("assert"), fs = require("fs"), path = require("path"), { EventEmitter } = require("events");
const { createUpdates } = require("./updates");

const app = { getVersion: () => "0.6.0", isPackaged: true };
function fake() { const u = new EventEmitter(); u.checks = 0; u.installed = null; u.checkForUpdates = async () => { u.checks++; }; u.setFeedURL = (o) => { u.feed = o; }; u.quitAndInstall = (a, b) => { u.installed = [a, b]; }; return u; }
(async () => {
  const seen = [];
  const u = fake();
  const up = createUpdates({ app, channel: "server", notify: (s) => seen.push(s.status), updater: u });
  assert.equal(u.channel, "server");
  assert.deepEqual([u.feed.provider, u.feed.owner, u.feed.repo], ["github", "atanuroy911", "ultimate-video-tool"], "the releases, set in code");
  assert.equal(u.allowDowngrade, false, "a channel must not let it go back a version");
  assert.equal(u.autoDownload, true);
  assert.equal(u.autoInstallOnAppQuit, true);
  assert.equal(up.install(), false, "nothing to install yet");
  await up.check();
  assert.equal(u.checks, 1);
  u.emit("checking-for-update");
  u.emit("update-available", { version: "0.6.1" });
  u.emit("download-progress", { percent: 41.6 });
  assert.equal(up.state().status, "downloading");
  assert.equal(up.state().percent, 42);
  await up.check();
  assert.equal(u.checks, 1, "no second check while downloading");
  u.emit("update-downloaded", { version: "0.6.1" });
  assert.deepEqual([up.state().status, up.state().next], ["ready", "0.6.1"]);
  assert.equal(up.install(), true);
  assert.equal(up.install(), false, "a second click does not start it twice");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(u.installed, [false, true], "an install that shows its progress and starts the app again");
  const w = fake(); let answer = false;
  const asks = createUpdates({ app, updater: w, prepare: async (next) => { assert.equal(next, "0.6.2"); if (answer === "broken") throw new Error("busy"); return answer; } });
  w.emit("update-downloaded", { version: "0.6.2" });
  assert.equal(asks.install(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(w.installed, null, "a video is still being made: not now");
  answer = true; asks.install();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.installed, [false, true]);
  assert.deepEqual(seen.slice(0, 2), ["checking", "downloading"]);

  const v = fake();
  const old = createUpdates({ app, updater: v });
  assert.equal(v.channel, undefined, "the app keeps the default latest.yml");
  v.emit("error", new Error("Cannot find latest.yml in the latest release artifacts (https://github.com/x/y/releases/download/v0.6.0/latest.yml): HttpError: 404"));
  assert.equal(old.state().status, "current", "a release made before updates existed is not a fault");
  v.emit("error", new Error("net::ERR_INTERNET_DISCONNECTED"));
  assert.equal(old.state().status, "error");

  const off = createUpdates({ app: { getVersion: () => "0.6.0", isPackaged: false } });
  assert.equal(off.state().status, "off", "run from source: no checks");

  const other = path.join(__dirname, "..", "..", "server", "desktop", "updates.js");
  assert.equal(fs.readFileSync(other, "utf8"), fs.readFileSync(path.join(__dirname, "updates.js"), "utf8"), "the server's copy is the same file");
  console.log("Updates: states, quiet errors, install only when ready, server channel without downgrades.");
})().catch((e) => { console.error(e); process.exit(1); });
