/* One task for the helper written in Rust (client/helper-rs): it is started for that task and is gone after it, so nothing of Node or Electron stays in memory between tasks.
 * How Claude and Codex are called belongs to director-runner.js and codex-runner.js, the same as before.
 * It reads one line of JSON {type, assistant, task} and writes lines of JSON: {log} for the server, {note} for helper.log, and at the end {result}.
 * "cancel", or the end of its input (the helper itself is gone), stops the program it started. */

/** What the director does, one short line each, so a stalled run explains itself in helper.log. No prompt and no answer is ever in them. */
function notes(say) {
  const names = {}, short = (n) => String(n || "tool").replace("mcp__video-tool__", "");
  return (m) => {
    if (m.type === "assistant") for (const b of m.message.content || []) { if (b.type === "tool_use") { names[b.id] = b.name; say(`calls ${short(b.name)} (${JSON.stringify(b.input).length} chars)`); } }
    else if (m.type === "user" && Array.isArray(m.message.content)) for (const b of m.message.content) { if (b.type === "tool_result") say(`${short(names[b.tool_use_id])} answered${b.is_error ? " (an error)" : ""}`); }
    else if (m.type === "result") say(`finished ${m.subtype}${m.is_error ? " (an error)" : ""} after ${m.num_turns} turns`);
  };
}

function main() {
  const say = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  const stop = new AbortController();
  let parts = [], begun = false;
  const begin = async (line) => {
    let result;
    try {
      const { type, assistant, task } = JSON.parse(line);
      const runner = assistant === "codex" ? require("./codex-runner") : require("./director-runner");
      if (type === "direct") result = await runner.run({ ...task, signal: stop.signal }, (log) => say({ log }), { onEvent: notes((note) => say({ note })) });
      else result = await runner.ask({ ...task, system: String(task.system || ""), schema: task.schema || undefined, images: task.images || [], timeout: Number(task.timeout) || 300, signal: stop.signal });
    } catch (e) { result = { ok: false, error: e.message, error_kind: "other" }; }
    process.stdout.write(JSON.stringify({ result }) + "\n", () => process.exit(0));
  };
  process.stdout.on("error", () => stop.abort());                    // nobody listens any more
  process.stdin.on("data", (chunk) => {
    if (begun) { if (String(chunk).includes("cancel")) stop.abort(); return; }
    const end = chunk.indexOf(10);
    parts.push(end < 0 ? chunk : chunk.subarray(0, end));
    if (end < 0) return;
    begun = true;
    const line = Buffer.concat(parts).toString("utf8"); parts = [];
    if (String(chunk.subarray(end + 1)).includes("cancel")) stop.abort();
    begin(line);
  });
  process.stdin.on("end", () => { if (begun) stop.abort(); else process.exit(1); });
  process.stdin.on("error", () => stop.abort());
}

if (require.main === module) main();
module.exports = { notes };
