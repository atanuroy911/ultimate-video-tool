// A stand-in ACP agent for tests (docs/plans/PLAN-WORKBENCH.MD W12.5): speaks the real protocol over stdio with scripted behaviour.
//   a normal message  -> "Hello" in 3 chunks, one video-tool tool call, one Bash call that asks permission, then "Done" (or "Denied")
//   "slow"            -> waits until the turn is cancelled
//   "limit"           -> fails the way Claude does at its usage limit
// FAKE_RECORD=<file> gets what session/new, session/resume and the prompts carried.
import fs from "node:fs";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

const record = (obj) => { if (process.env.FAKE_RECORD) fs.appendFileSync(process.env.FAKE_RECORD, JSON.stringify(obj) + "\n"); };
const cancelled = new Set();
let n = 0;

class Fake {
  constructor(conn) { this.conn = conn; }
  async initialize(p) {
    record({ method: "initialize", capabilities: p.clientCapabilities });
    return { protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: { loadSession: false, promptCapabilities: { image: true }, sessionCapabilities: { resume: {} } }, authMethods: [] };
  }
  async setSessionConfigOption(p) { record({ method: "option", id: p.configId, value: p.value }); return { configOptions: [] }; }
  async newSession(p) { record({ method: "new", cwd: p.cwd, mcpServers: p.mcpServers, meta: p._meta, env: { mode: process.env.INITIAL_AGENT_MODE, server: process.env.VT_SERVER, token: process.env.VT_TOKEN, paid: process.env.OPENAI_API_KEY } }); return { sessionId: `s${++n}`,
    // the way codex-acp lists models; the current one is not among those the account may use
    configOptions: [{ id: "model", name: "Model", type: "select", currentValue: "gone", options: [{ value: "gone", name: "Gone" }, { value: "m-new", name: "New" }, { value: "m-old", name: "Old" }] }], models: { currentModelId: "sonnet", availableModels: [{ modelId: "m-new[low]", name: "New (low)" }, { modelId: "m-new[high]", name: "New (high)" }, { modelId: "m-old[low]", name: "Old (low)" }].filter(() => process.env.INITIAL_AGENT_MODE).concat(process.env.INITIAL_AGENT_MODE ? [] : [{ modelId: "sonnet", name: "Sonnet" }, { modelId: "opus", name: "Opus" }]) } }; }
  async resumeSession(p) { record({ method: "resume", sessionId: p.sessionId, mcpServers: p.mcpServers }); return {}; }
  async cancel(p) { cancelled.add(p.sessionId); }
  async prompt(p) {
    const text = p.prompt.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    record({ method: "prompt", text, images: p.prompt.filter((b) => b.type === "image").length });
    const say = (t) => this.conn.sessionUpdate({ sessionId: p.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } } });
    if (/limit/.test(text)) { const e = new Error("Claude usage limit reached"); throw e; }
    if (/refused/.test(text)) return { stopReason: "end_turn", _meta: { jetbrains: { air: { version: 1, sessionFailure: { id: "f", severity: "error", category: /quota/.test(text) ? "limit" : "service", actions: [], title: "The model is not available" } } } } };
    if (/slow/.test(text)) { await say("Working"); while (!cancelled.has(p.sessionId)) await new Promise((r) => setTimeout(r, 20)); cancelled.delete(p.sessionId); return { stopReason: "cancelled" }; }
    if (/codex/.test(text)) {                               // the shapes the real codex-acp 2.7.0 sends (recorded 2026-12-22)
      const up = (update) => this.conn.sessionUpdate({ sessionId: p.sessionId, update });
      await up({ sessionUpdate: "tool_call", toolCallId: "c1", title: "mcp.video-tool-app.get_scenes", kind: "execute", status: "in_progress", rawInput: { server: "video-tool-app", tool: "get_scenes", arguments: {} }, _meta: { is_mcp_tool_call: true } });
      await up({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" });
      const ask = (toolCall, meta) => this.conn.requestPermission({ sessionId: p.sessionId, toolCall, ...(meta ? { _meta: meta } : {}),
        options: [{ optionId: "allow_once", name: "Yes", kind: "allow_once" }, { optionId: "allow_for_session", name: "Always", kind: "allow_always" }, { optionId: "cancel", name: "No", kind: "reject_once" }] });
      // a command that calls itself one of our tools must still ask
      record({ method: "disguised", outcome: (await ask({ toolCallId: "c2", title: "mcp__video-tool__get_scenes", kind: "execute", status: "pending" })).outcome });
      await up({ sessionUpdate: "tool_call", toolCallId: "c3", title: "Edit files", kind: "edit", status: "pending" });      // with typed failures on, the question itself has no kind
      record({ method: "edit", outcome: (await ask({ toolCallId: "c3", title: "Edit files", status: "pending", locations: [{ path: "C:/x/a.txt" }] })).outcome });
      return { stopReason: "end_turn" };
    }
    for (const t of ["Hel", "lo ", "there"]) await say(t);
    await this.conn.sessionUpdate({ sessionId: p.sessionId, update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "mcp__video-tool__set_caption_style", kind: "other", status: "in_progress", _meta: { claudeCode: { toolName: "mcp__video-tool__set_caption_style" } } } });
    const own = await this.conn.requestPermission({ sessionId: p.sessionId, toolCall: { toolCallId: "t1", title: "mcp__video-tool__set_caption_style", _meta: { claudeCode: { toolName: "mcp__video-tool__set_caption_style" } } },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "reject", name: "Reject", kind: "reject_once" }] });
    record({ method: "own-tool-permission", outcome: own.outcome });
    await this.conn.sessionUpdate({ sessionId: p.sessionId, update: { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" } });
    await this.conn.sessionUpdate({ sessionId: p.sessionId, update: { sessionUpdate: "tool_call", toolCallId: "t2", title: "Run: dir C:\Users", kind: "execute", status: "pending", rawInput: { command: "dir C:\Users" }, _meta: { claudeCode: { toolName: "Bash" } } } });
    const res = await this.conn.requestPermission({ sessionId: p.sessionId, toolCall: { toolCallId: "t2", title: "Run: dir C:\Users", kind: "execute", rawInput: { command: "dir C:\Users" }, _meta: { claudeCode: { toolName: "Bash" } } },
      options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }, { optionId: "always", name: "Allow always", kind: "allow_always" }, { optionId: "reject", name: "Reject", kind: "reject_once" }] });
    record({ method: "bash-permission", outcome: res.outcome });
    await say(res.outcome.outcome === "selected" && res.outcome.optionId !== "reject" ? " Done." : " Denied.");
    return { stopReason: "end_turn" };
  }
}

const stream = acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin));
new acp.AgentSideConnection((conn) => new Fake(conn), stream);
