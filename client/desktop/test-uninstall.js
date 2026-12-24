/* The client's uninstall leaves nothing of Video Tool behind (docs/plans/PLAN-UNINSTALL.MD), and nothing else is touched.
 * Runs in a fake home with no assistant program on the PATH, so the real settings of this computer are never read or changed. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "vt-uninstall-home-"));
const roaming = path.join(home, "AppData", "Roaming"), local = path.join(home, "AppData", "Local");
Object.assign(process.env, { USERPROFILE: home, HOME: home, APPDATA: roaming, LOCALAPPDATA: local, PATH: "", TEMP: path.join(local, "Temp"), TMP: path.join(local, "Temp"), TMPDIR: path.join(local, "Temp"), CLAUDE_CONFIG_DIR: "", CODEX_HOME: "" });
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CODEX_HOME;
const un = require("./uninstall");

const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
write(path.join(home, ".claude.json"), JSON.stringify({ theme: "dark", mcpServers: { "video-tool": { type: "http", url: "http://x/mcp" }, other: { command: "y" } } }));
write(path.join(home, ".codex", "config.toml"), 'model = "o4"\n\n[mcp_servers.video-tool]\nurl = "http://x/mcp"\n');
write(path.join(roaming, "Claude", "claude_desktop_config.json"), JSON.stringify({ mcpServers: { "video-tool": { command: "vt" } } }));
write(path.join(roaming, "Video Tool", "helper-run.json"), "{}");
write(path.join(local, "video-tool-updater", "pending", "setup.exe"), "x");
write(path.join(local, "Temp", "vt-director-ab12", "settings.json"), "{}");
write(path.join(local, "Temp", "other-program", "x.txt"), "not ours");
write(path.join(home, "Documents", "mine.txt"), "the person's own file");

const items = un.plan().filter((i) => i.kind !== "run");          // the login entry is in the real registry: not touched by a test
assert.deepEqual(items.map((i) => i.kind).sort(), ["dir", "dir", "dir", "mcp", "mcp", "mcp"], JSON.stringify(items));
un.run(items);
assert.ok(items.every((i) => i.done === true), JSON.stringify(items));
const claude = JSON.parse(fs.readFileSync(path.join(home, ".claude.json"), "utf8"));
assert.deepEqual(claude, { theme: "dark", mcpServers: { other: { command: "y" } } }, "only Video Tool's entry goes");
assert.equal(fs.readFileSync(path.join(home, ".codex", "config.toml"), "utf8"), 'model = "o4"\n');
assert.deepEqual(JSON.parse(fs.readFileSync(path.join(roaming, "Claude", "claude_desktop_config.json"), "utf8")).mcpServers, {});
assert.ok(!fs.existsSync(path.join(roaming, "Video Tool")) && !fs.existsSync(path.join(local, "video-tool-updater")));
assert.deepEqual(fs.readdirSync(path.join(local, "Temp")), ["other-program"], "only Video Tool's own temporary folders go");
assert.ok(fs.existsSync(path.join(home, "Documents", "mine.txt")));
assert.ok(!un.safe(home) && !un.safe(path.parse(home).root) && !un.safe(path.dirname(home)), "never the home folder, a drive or above");
fs.rmSync(home, { recursive: true, force: true });
console.log("client uninstall: ok");
