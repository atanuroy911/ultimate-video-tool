const assert = require("assert"), os = require("os"), path = require("path"), fs = require("fs");
const S = require("./setup-progress");

(async () => {
  let t = 0, last = null;
  const tracker = S.createTracker((s) => { last = s; }, () => t);
  tracker.phase("packages");
  tracker.line("Downloading torch (2.0GiB)");
  tracker.line("Downloading numpy (16.0MiB)");
  t += 500; tracker.line(" Downloaded numpy");
  let s = tracker.snapshot();
  assert.equal(s.download.done, 16 * 1024 ** 2);
  assert.equal(s.download.total, 2 * 1024 ** 3 + 16 * 1024 ** 2);
  assert.equal(s.activity, "Downloading torch");
  assert.deepEqual(s.phases.map((p) => p.state), ["done", "done", "done", "doing", "todo", "todo"]);

  tracker.phase("renderer");
  tracker.bytes(0, 1000000); t += 2000; tracker.bytes(500000, 1000000);
  s = tracker.snapshot();
  assert.equal(s.download.rate, 250000); assert.equal(s.download.eta, 2);

  assert.equal(S.classify(new Error("write ENOSPC")).code, "NO_SPACE");
  assert.equal(S.classify("spawn UNKNOWN").code, "BLOCKED");
  assert.equal(S.classify("Failed to download `numpy`: operation timed out").code, "SLOW_NETWORK");
  assert.equal(S.classify("getaddrinfo ENOTFOUND github.com").code, "NO_NETWORK");
  assert.equal(S.classify("something else").code, "UNKNOWN");

  tracker.line(path.join(os.homedir(), "x", "y.log"));
  tracker.fail(new Error("spawn UNKNOWN"));
  const text = S.report(tracker.snapshot(), { version: "1", os: "test" });
  assert(text.includes("BLOCKED") && !text.includes(os.homedir()), text);
  assert(last.failed && !last.active);

  const home = fs.mkdtempSync(path.join(os.tmpdir(), "vt-setup-"));
  const full = S.createTracker(() => {});
  await assert.rejects(S.preflight(full, home, { gpu: "RTX", reach: async () => true, statfs: () => ({ bavail: 1, bsize: 1024 ** 3 }) }), /disk space/);
  const fine = S.createTracker(() => {});
  await S.preflight(fine, home, { gpu: "", reach: async () => false, statfs: () => ({ bavail: 100, bsize: 1024 ** 3 }) });
  assert.equal(fine.snapshot().checks.find((c) => c.id === "network").ok, false);       // a warning, not a stop
  fs.rmSync(home, { recursive: true, force: true });
  console.log("setup progress: ok");
})().catch((e) => { console.error(e); process.exit(1); });

// a line that arrives in two pieces is one line
require("./bootstrap").sh(process.execPath, ["-e", "process.stderr.write(' Downloaded ');setTimeout(()=>process.stderr.write('torch\\nlast'),200)"], {}, (l) => seen.push(l))
  .then(() => { require("assert").deepEqual(seen, [" Downloaded torch", "last"]); console.log("setup lines: ok"); });
var seen = [];
