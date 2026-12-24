/* The helper written in Rust (client/helper-rs), as a real process against fake servers, a fake task and pretended assistants: the same list test-helper.js has for helper.js.
 * VT_HELPER_BIN names the program; without one that is built, nothing is tested and it says so; VT_HELPER_REQUIRED=1 makes that a failure, as on GitHub. */
const assert = require("assert");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { WebSocketServer } = require("ws");
const { call, readJson } = require("./helper");
const { program } = require("./helper-control");
const { notes } = require("./helper-task");

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (predicate, what, ms = 8000) => {
  const began = Date.now();
  while (Date.now() - began < ms) { if (await predicate()) return; await pause(20); }
  throw new Error("Timed out waiting for " + what);
};

function fakeServer(options = {}) {
  const s = { messages: [], headers: [], devices: [], sockets: new Set(), connections: 0 };
  s.listen = async (port = 0) => {
    s.http = http.createServer();
    s.wss = new WebSocketServer({ server: s.http, ...options });
    s.wss.on("connection", (sock, req) => {
      s.connections++; s.headers.push(req.headers.authorization); s.devices.push(req.headers["x-vt-device"]); s.sockets.add(sock);
      sock.on("message", (raw) => s.messages.push(JSON.parse(String(raw))));
      sock.on("close", () => s.sockets.delete(sock)); sock.on("error", () => {});
    });
    await new Promise((r) => s.http.listen(port, "127.0.0.1", r));
    s.port = s.http.address().port; s.url = `http://127.0.0.1:${s.port}`;
  };
  s.send = (m) => { for (const sock of s.sockets) sock.send(JSON.stringify(m)); };
  s.drop = () => { for (const sock of s.sockets) sock.terminate(); };
  s.close = async () => { s.drop(); s.wss.close(); await new Promise((r) => s.http.close(r)); };
  s.got = (type, request) => s.messages.filter((m) => m.type === type && (request === undefined || m.request === request));
  return s;
}

// The fake task: it writes down what it was given and when it came and went, waits while the file "hold" is there, and answers.
const FAKE_TASK = `
const fs = require("fs"), path = require("path"), dir = ${"process.env.VT_FAKE_DIR"};
let text = "", begun = false, stopped = false;
const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n"), mark = (m) => fs.appendFileSync(path.join(dir, "tasks"), JSON.stringify(m) + "\\n");
async function go(m) {
  const name = m.task.prompt.slice(0, 60); mark({ on: name, assistant: m.assistant, task: m.task, type: m.type });
  if (m.task.prompt === "die") process.exit(3);
  say({ log: "a line of progress" }); say({ note: "calls look (3 chars)" });
  while (!stopped && fs.existsSync(path.join(dir, "hold"))) await new Promise((r) => setTimeout(r, 15));
  mark(stopped ? { stopped: name } : { off: name });
  if (stopped) process.exit(0);
  say({ result: m.type === "direct" ? { ok: true, error: "", error_kind: "", exit_code: 0, model: "m" } : { ok: true, text: JSON.stringify({ echo: m.task.prompt }), models: ["m"] } });
  process.stdout.write("", () => process.exit(0));
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { if (begun) { if (String(c).includes("cancel")) stopped = true; return; } text += c; if (text.includes("\\n")) { begun = true; go(JSON.parse(text)); } });
process.stdin.on("end", () => { stopped = true; });`;

(async () => {
  // the short lines about a planning session, and the script that runs one task: no program there is told in words, and it does not hang on an empty input
  const lines = [], note = notes((l) => lines.push(l));
  note({ type: "assistant", message: { content: [{ type: "tool_use", id: "1", name: "mcp__video-tool__add_shot", input: { secret: 1 } }] } });
  note({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "1", is_error: true }] } });
  note({ type: "result", subtype: "success", num_turns: 4 });
  assert.deepEqual(lines, ["calls add_shot (12 chars)", "add_shot answered (an error)", "finished success after 4 turns"]);
  const nowhere = fs.mkdtempSync(path.join(os.tmpdir(), "vt-helper-none-"));
  const bare = { ...process.env, ELECTRON_RUN_AS_NODE: "1", USERPROFILE: nowhere, HOME: nowhere, LOCALAPPDATA: nowhere, PATH: process.platform === "win32" ? path.join(process.env.SystemRoot, "System32") : nowhere, Path: undefined };
  const one = spawnSync(process.execPath, [path.join(__dirname, "helper-task.js")], { env: bare, encoding: "utf8", input: JSON.stringify({ type: "ask", assistant: "claude", task: { prompt: "hello", schema: null } }) + "\n", timeout: 20000 });
  const told = JSON.parse(one.stdout.trim().split("\n").pop()).result;
  assert.equal(told.ok, false); assert.match(told.error, /not found|could not be started/);
  assert.equal(spawnSync(process.execPath, [path.join(__dirname, "helper-task.js")], { env: bare, input: "", timeout: 20000 }).status, 1);
  fs.rmSync(nowhere, { recursive: true, force: true });

  const bin = program();
  if (!bin) {
    if (process.env.VT_HELPER_REQUIRED) throw new Error("The helper program is not built.");
    console.log("helper (Rust): not built here (cargo build --release in client/helper-rs), so it is not tested; VT_HELPER_BIN names it."); return;
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "vt-helper-rs-"));
  const file = (name) => path.join(home, name), states = file("assistants.json");
  const ready = (claude = true) => fs.writeFileSync(states, JSON.stringify({ claude: { found: true, logged_in: claude, version: "claude-1", reason: claude ? "" : "Open it and sign in." }, codex: { found: true, logged_in: true, version: "codex-1", reason: "" } }));
  ready(); fs.writeFileSync(file("fake-task.js"), FAKE_TASK); fs.writeFileSync(file("tasks"), "");
  const env = { ...process.env, VT_HELPER_HOME: home, VT_HELPER_NAME: "TEST-PC", VT_HELPER_VERSION: "1.2.3", VT_HELPER_RUNNER: process.execPath, VT_HELPER_TASK: file("fake-task.js"), VT_FAKE_DIR: home,
    VT_HELPER_TEST: JSON.stringify({ backoff: [30, 60, 120], check: 150, settled: 150, quiet: 700, watch: 60, log_limit: 4000, assistants: states }) };
  const start = async () => { const p = spawn(bin, [], { env, stdio: "ignore" }); p.gone = new Promise((r) => p.once("exit", r)); await wait(() => readJson(file("helper-run.json"), {}).pid === p.pid, "the helper to start"); return p; };
  const tasks = () => fs.readFileSync(file("tasks"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const running = () => { const on = []; let peak = 0; for (const t of tasks()) { if (t.on) on.push(t.on); else on.splice(on.indexOf(t.off || t.stopped), 1); peak = Math.max(peak, on.length); } return { now: on.length, peak }; };
  const stopped = (name) => tasks().some((t) => t.stopped === name), task = (name) => tasks().find((t) => t.on === name);
  const hold = () => fs.writeFileSync(file("hold"), ""), release = () => fs.rmSync(file("hold"), { force: true });
  const s1 = fakeServer(), s2 = fakeServer(); await s1.listen(); await s2.listen();
  let helper = await start();
  try {
    let run = readJson(file("helper-run.json"));
    const mine = (method, route, body) => call(run, method, route, body), info = async () => (await mine("GET", "/status")).body;
    const raw = (key, options = {}) => fetch(`http://127.0.0.1:${run.port}/status`, { headers: key ? { Authorization: "Bearer " + key } : {}, ...options });

    // the local API needs the key, and says no in words
    assert.equal((await raw()).status, 401); assert.equal((await raw("not-the-key")).status, 401); assert.equal((await raw(run.key)).status, 200);
    assert.equal((await mine("GET", "/nothing")).status, 404);
    assert.equal((await mine("POST", "/servers", { server: "http://a", token: "x".repeat(70000) })).status, 413);
    assert.equal((await fetch(`http://127.0.0.1:${run.port}/servers`, { method: "POST", headers: { Authorization: "Bearer " + run.key }, body: "{no" })).status, 400);
    assert.equal((await info()).version, "1.2.3");

    // two servers connect, each with its own key, and each hears about Claude and Codex
    await mine("POST", "/servers", { server: s1.url, token: "tok-one" });
    await mine("POST", "/servers", { server: s2.url, token: "tok-two" });
    await wait(() => s1.got("director").length >= 2 && s2.got("director").length >= 2, "both servers to hear the announcements");
    assert.deepEqual(s1.headers, ["Bearer tok-one"]); assert.deepEqual(s2.headers, ["Bearer tok-two"]);
    assert.deepEqual([...new Set(s1.got("director").map((m) => m.director))].sort(), ["claude", "codex"]);
    assert.deepEqual(s1.got("director").find((m) => m.director === "claude"), { type: "director", director: "claude", device_name: "TEST-PC", version: "claude-1", logged_in: true });
    let body = await info();
    assert.deepEqual(body.servers.map((x) => x.connected), [true, true]);
    assert(!JSON.stringify(body).includes("tok-one"), "no key in /status");
    assert.deepEqual(body.assistants.claude, { found: true, logged_in: true, version: "claude-1", reason: "" });
    assert.deepEqual(readJson(file("helper.json")).servers.map((x) => x.token), ["tok-one", "tok-two"]);
    if (process.platform !== "win32") for (const f of ["helper.json", "helper-run.json"]) assert.equal(fs.statSync(file(f)).mode & 0o777, 0o600, f + " is for this user alone");

    // a server on the person's own network is added by its address alone
    const s3 = fakeServer(); await s3.listen();
    await mine("POST", "/servers", { server: s3.url });
    await wait(() => s3.got("director").length >= 2, "the keyless server to hear the announcements");
    assert.deepEqual(s3.headers, [undefined]);
    assert.match(s3.devices[0], /^[0-9a-f]{8}$/); assert.equal(s3.devices[0], readJson(file("device.json")).id); assert.equal(s1.devices[0], s3.devices[0]);
    assert.deepEqual(readJson(file("helper.json")).servers.find((x) => x.server === s3.url), { server: s3.url });
    assert.equal((await mine("POST", "/servers", { server: s3.url, token: 5 })).status, 400);
    await mine("DELETE", "/servers", { server: s3.url }); await s3.close();

    // a server that refuses, and an address nobody has, are told in words
    const no = http.createServer(); no.on("upgrade", (q, sock) => sock.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")); await new Promise((r) => no.listen(0, "127.0.0.1", r));
    const refusing = `http://127.0.0.1:${no.address().port}`, unknown = "http://no-such-computer.invalid";
    await mine("POST", "/servers", { server: refusing }); await mine("POST", "/servers", { server: unknown });
    const why = async (server) => (await info()).servers.find((x) => x.server === server).last_error;
    await wait(async () => /own network/.test(await why(refusing)), "the refusal in words");
    await wait(async () => /address was not found/.test(await why(unknown)), "the unknown address in words", 15000);
    await mine("DELETE", "/servers", { server: refusing }); await mine("DELETE", "/servers", { server: unknown }); await new Promise((r) => no.close(r));

    // a second copy for the same user exits and leaves the first alone
    const second = spawn(bin, [], { env, stdio: "ignore" });
    assert.equal(await new Promise((r) => second.once("exit", r)), 0);
    assert.equal((await info()).pid, helper.pid);

    // a restarted server is reconnected by itself
    const before = s1.connections; await s1.close();
    await wait(async () => { const s = (await info()).servers[0]; return !s.connected && /lost|not answering|could not be reached/.test(s.last_error); }, "the lost link and its reason");
    await s1.listen(s1.port);
    await wait(async () => s1.connections > before && (await info()).servers[0].connected, "the helper to reconnect");

    // planning sessions run one at a time across servers; the others wait instead of being refused
    hold();
    s1.send({ type: "direct", request: "d1", project: "p1", prompt: "plan one", assistant: "claude", model: "sonnet", director_token: "scoped-one" });
    await wait(() => running().now === 1, "the first session to start");
    s2.send({ type: "direct", request: "d2", project: "p2", prompt: "plan two", assistant: "claude" });
    s1.send({ type: "direct", request: "d3", project: "p1", prompt: "plan three", assistant: "claude" });
    await wait(async () => (await info()).queue.direct.waiting === 2, "two sessions to wait");
    assert.equal((await info()).busy, true);
    assert.deepEqual(task("plan one").task, { prompt: "plan one", server: s1.url, token: "", directorToken: "scoped-one", model: "sonnet" }, "a task receives only its project credential");
    await wait(() => s1.got("director_log", "d1").length >= 1, "progress lines to be passed on");
    assert.deepEqual(s1.got("director_log", "d1")[0], { type: "director_log", request: "d1", project: "p1", message: "a line of progress" });
    release();
    await wait(() => s1.got("director_done").length === 2 && s2.got("director_done").length === 1, "all three sessions to finish", 15000);
    assert.equal(running().peak, 1); assert.equal(task("plan two").task.token, "tok-two");
    assert.deepEqual(s1.got("director_done", "d1")[0], { type: "director_done", request: "d1", ok: true, error: "", error_kind: "", exit_code: 0, model: "m" });
    assert.deepEqual(s2.got("director_done").map((m) => m.request), ["d2"]);

    // questions run two at a time, with their pictures, and each answer returns to the server that asked
    fs.writeFileSync(file("tasks"), ""); hold();
    const ask = (server, request, more = {}) => server.send({ type: "ask", request, assistant: "codex", model: "sonnet", system: "Be brief.", prompt: "question " + request, schema: { type: "object", b: 1, a: 2 }, images: ["aGk="], timeout: 60, ...more });
    ask(s1, "a1"); ask(s2, "a2"); ask(s1, "a3");
    await wait(async () => running().now === 2 && (await info()).queue.ask.waiting === 1, "two questions to run and one to wait");
    assert.deepEqual(task("question a1").task, { system: "Be brief.", prompt: "question a1", schema: { type: "object", b: 1, a: 2 }, images: ["aGk="], model: "sonnet", timeout: 60 });
    assert.deepEqual(Object.keys(task("question a1").task.schema), ["type", "b", "a"], "a schema keeps its order"); assert.equal(task("question a1").assistant, "codex");
    release();
    await wait(() => s1.got("ask_done").length === 2 && s2.got("ask_done").length === 1, "all three answers", 15000);
    assert.equal(running().peak, 2);
    assert.deepEqual(s2.got("ask_done", "a2")[0], { type: "ask_done", request: "a2", ok: true, error: "", error_kind: "", text: JSON.stringify({ echo: "question a2" }), models: ["m"] });

    // what cannot be done is told at once; a task that dies is an answer too; a big one arrives whole
    ask(s1, "e1", { prompt: "" }); ask(s1, "e2", { images: Array(13).fill("aGk=") }); ask(s1, "e3", { prompt: "die" });
    const big = "আ".repeat(700000); ask(s1, "e4", { prompt: big });
    await wait(() => ["e1", "e2", "e3", "e4"].every((r) => s1.got("ask_done", r).length === 1), "the four answers", 15000);
    assert.match(s1.got("ask_done", "e1")[0].error, /no prompt/); assert.match(s1.got("ask_done", "e2")[0].error, /Too many pictures/); assert.match(s1.got("ask_done", "e3")[0].error, /without an answer/);
    assert(JSON.parse(s1.got("ask_done", "e4")[0].text).echo === big, "a big question and answer arrive whole");
    ready(false); await mine("POST", "/refresh");
    ask(s1, "a4", { assistant: "claude" });
    await wait(() => s1.got("ask_done", "a4").length === 1, "the refusal");
    assert.equal(s1.got("ask_done", "a4")[0].error_kind, "login"); assert.match(s1.got("ask_done", "a4")[0].error, /not signed in/);
    ready(); await mine("POST", "/refresh");

    // a task the server gives up on is cancelled, and nothing is sent back for it
    hold(); s1.send({ type: "direct", request: "c1", project: "p1", prompt: "cancel me", assistant: "claude" });
    await wait(() => task("cancel me"), "the session to start");
    s1.send({ type: "cancel", request: "c1" });
    await wait(() => stopped("cancel me"), "the session to be stopped");
    await pause(150); assert.equal(s1.got("director_done", "c1").length, 0);

    // an answer finished while the link was down is offered again when the link returns
    ask(s2, "h1"); await wait(() => task("question h1"), "the question to start");
    const port = s2.port; await s2.close();
    await wait(async () => !(await info()).servers[1].connected, "the drop to be noticed");
    release(); await wait(async () => (await info()).queue.ask.running === 0, "the question to finish");
    await s2.listen(port);
    await wait(() => s2.got("ask_done", "h1").length === 1, "the answer to arrive after the link returned");

    // a connection that went quiet is replaced; one that answers pings stays
    const mute = fakeServer({ autoPong: false }); await mute.listen();
    const steady = s1.connections; await mine("POST", "/servers", { server: mute.url });
    await wait(() => mute.connections >= 2, "the quiet connection to be replaced");
    assert.equal(s1.connections, steady); await mine("DELETE", "/servers", { server: mute.url }); await mute.close();

    // a task sent again is not done twice: not after it is finished
    ask(s1, "dup1"); await wait(() => s1.got("ask_done", "dup1").length === 1, "the first answer");
    ask(s1, "dup1"); await pause(300);
    assert.equal(tasks().filter((t) => t.on === "question dup1").length, 1); assert.equal(s1.got("ask_done", "dup1").length, 1);

    // a server that restarted is not waited for any more; the same server reconnecting is
    s1.send({ type: "hello", boot: "boot-one" }); hold();
    s1.send({ type: "direct", request: "r1", project: "p1", prompt: "old work", assistant: "claude" });
    await wait(() => task("old work"), "the session to start");
    s1.send({ type: "hello", boot: "boot-one" }); await pause(150); assert.equal(stopped("old work"), false, "the same server keeps its work");
    s1.send({ type: "hello", boot: "boot-two" }); await wait(() => stopped("old work"), "the old server's work to be stopped");
    await pause(150); assert.equal(s1.got("director_done", "r1").length, 0); release();

    // a server can be taken away again
    await mine("DELETE", "/servers", { server: s2.url }); await wait(() => s2.sockets.size === 0, "the link to close");
    assert.deepEqual((await info()).servers.map((x) => x.server), [s1.url]);
    assert.equal((await mine("POST", "/servers", { server: "ftp://nowhere", token: "x" })).status, 400);

    // the log tells what happened, keeps no key, prompt or picture, and is cut when it grows
    for (let i = 0; i < 40; i++) { ask(s1, "log" + i); }
    await wait(() => s1.got("ask_done").filter((m) => m.request.startsWith("log")).length === 40, "the questions that fill the log", 30000);
    const log = fs.readFileSync(file("helper.log"), "utf8") + fs.readFileSync(file("helper.log.1"), "utf8");
    assert(/ask log39 done in [\d.]+ s/.test(log) && /log39: calls look/.test(log));
    for (const secret of ["tok-one", "tok-two", "plan one", "question ", "aGk=", "Be brief."]) assert(!log.includes(secret), "the log has " + secret);
    assert(fs.statSync(file("helper.log")).size < 4200);

    // told to stop while a task runs: the task is stopped too; started again it remembers its servers
    hold(); s1.send({ type: "direct", request: "z1", project: "p1", prompt: "last work", assistant: "claude" });
    await wait(() => task("last work"), "the last session to start");
    await mine("POST", "/stop"); await helper.gone;
    assert(!fs.existsSync(file("helper-run.json"))); assert(stopped("last work"), "nothing it started stays behind"); release();
    const connections = s1.connections; helper = await start(); run = readJson(file("helper-run.json"));
    await wait(() => s1.connections > connections, "the saved server to be reconnected");
    assert.equal(s1.headers.at(-1), "Bearer tok-one");

    // killed from outside, its task ends by itself; the file it left does not keep the next one away
    hold(); s1.send({ type: "direct", request: "k1", project: "p1", prompt: "orphan", assistant: "claude" });
    await wait(() => task("orphan"), "the session to start"); helper.kill("SIGKILL"); await helper.gone;
    await wait(() => stopped("orphan"), "the task to end with its helper"); release();
    helper = await start(); run = readJson(file("helper-run.json"));

    // --status and --stop speak to the one that runs
    assert.equal(JSON.parse(spawnSync(bin, ["--status"], { env, encoding: "utf8" }).stdout).pid, helper.pid);
    await pause(500); const idle = (await info()).rss_mb; assert(idle > 1 && idle < 25, `idle memory is ${idle} MB`);
    assert.match(spawnSync(bin, ["--stop"], { env, encoding: "utf8" }).stdout, /stopping/); await helper.gone;
    assert.equal(spawnSync(bin, ["--status"], { env }).status, 1);

    // the real look at this computer, with nothing pretended: it answers in words whatever is installed
    env.VT_HELPER_TEST = JSON.stringify({}); helper = await start(); run = readJson(file("helper-run.json"));
    await wait(async () => (await info()).assistants.claude.reason !== "Checking…" && (await info()).assistants.codex.reason !== "Checking…", "the look at Claude and Codex", 25000);
    const seen = (await info()).assistants; for (const a of Object.values(seen)) assert(a.found ? a.version && (a.logged_in || a.reason) : /Install|not installed/.test(a.reason), JSON.stringify(a));
    for (const [kind, runner] of [["claude", "./director-runner"], ["codex", "./codex-runner"]]) { const js = await require(runner).statusAsync(); assert.deepEqual([seen[kind].found, seen[kind].logged_in], [js.found, js.logged_in], kind + ": both helpers see the same"); }
    const memory = (await info()).rss_mb; await mine("POST", "/stop"); await helper.gone;
    console.log(`helper (Rust): the same list passes; ${memory} MB while idle (limit 25).`);
  } finally { helper.kill("SIGKILL"); await helper.gone; await s1.close(); await s2.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
})().catch((e) => { console.error(e); process.exit(1); });
