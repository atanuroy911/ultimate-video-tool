/* One folder on Windows (place.js): the app and the engine live in Library beside the program; what an older version knew comes along once. */
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { places, adopt, addLine } = require("./place");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "vt-place-"));
const program = path.join(root, "Ultimate Video Tool"), exe = path.join(program, "Ultimate Video Tool.exe"), roaming = path.join(root, "Roaming");
fs.mkdirSync(program, { recursive: true });
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };
const env = { APPDATA: roaming, LOCALAPPDATA: path.join(root, "Local") };
const find = () => places({ packaged: true, exe, env, platform: "win32" });

const lib = path.join(program, "Library");
assert.deepEqual(find(), { home: path.join(lib, "app"), engineHome: lib, library: lib });
assert.equal(places({ packaged: false, env: { ...env, UVT_DEV_HOME: "D" } }).home, path.join("D", "client"));
assert.equal(places({ packaged: true, exe, env: { XDG_CONFIG_HOME: roaming }, platform: "linux" }).library, "", "other systems keep their places");

// an older version: its keys come along; its connection to this computer does not, so the first start asks what this computer does
write(path.join(roaming, "Video Tool", "keys.json"), { a: 1 });
write(path.join(roaming, "Video Tool", "connection.json"), { server: "http://127.0.0.1:8790" });
assert.equal(adopt(find(), env, "win32").engineHome, lib);
assert.ok(fs.existsSync(path.join(lib, "app", "keys.json")) && !fs.existsSync(path.join(lib, "app", "connection.json")));

// an engine in the old folder (an older version's, or the retired server-only app's) stays in use until this folder has one
write(path.join(roaming, "Ultimate Video Tool Server", "runtime", ".installed.json"), { done: true });
assert.equal(adopt(find(), env, "win32").engineHome, path.join(roaming, "Ultimate Video Tool Server"));
fs.mkdirSync(path.join(lib, "data", "projects"), { recursive: true });
assert.equal(adopt(find(), env, "win32").engineHome, lib);

fs.rmSync(path.join(lib, "app"), { recursive: true });
write(path.join(roaming, "Video Tool", "connection.json"), { server: "http://192.168.1.9:8790" });
adopt(find(), env, "win32");
assert.ok(fs.existsSync(path.join(lib, "app", "connection.json")), "a server on another computer is kept");
// a log does not grow without limit
const logFile = path.join(root, "desktop.log");
for (let i = 0; i < 30; i++) addLine(logFile, "x".repeat(50), 500);
assert.ok(fs.statSync(logFile).size < 700 && fs.statSync(logFile + ".1").size < 700);
fs.rmSync(root, { recursive: true, force: true });
console.log("one folder: ok");
