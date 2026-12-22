/* Codex in the Assistant pane (docs/plans/PLAN-WORKBENCH.MD W12): what differs from Claude Code. acp-agents.js runs both.
 *
 * The program is the person's own signed-in Codex. The adapter (@agentclientprotocol/codex-acp) only translates; the Codex program inside its npm package is not shipped.
 * What Codex may do here is written into a settings file in the video's own work folder (<home>/agents/<video>/.codex/config.toml), new at every start:
 *   - Video Tool's tools run without asking; no shell; none of the person's other Codex tools, plugins or hooks;
 *   - the rest is Codex's read-only mode, so a file change asks the person first.
 * A file and not session options: Codex applies those in random order, and a tool that was switched off came back in one run of two (measured 2026-12-22). */
const fs = require("fs");
const os = require("os");
const path = require("path");

const SERVER = "video-tool-app";                 // not "video-tool": the person's Codex may already have that name for another Video Tool server, and Codex would merge the two
const OFF = ["shell_tool", "plugins", "apps", "hooks", "multi_agent", "computer_use", "browser_use", "browser_use_external", "in_app_browser", "image_generation"];
const KEYS = ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL", "CODEX_CONFIG", "MODEL_PROVIDER", "DEFAULT_AUTH_REQUEST"];    // a key left in the environment would switch the plan's own login to paid use

const userConfig = () => path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "config.toml");

/** The tool servers named in the person's own Codex settings, as written there (quotes kept). */
function otherServers(text) {
  const names = new Set();
  for (const m of String(text || "").matchAll(/^\s*\[\s*mcp_servers\s*\.\s*("(?:[^"\\]|\\.)*"|'[^']*'|[\w-]+)/gm)) names.add(m[1]);
  return [...names].filter((n) => n.replace(/^["']|["']$/g, "") !== SERVER);
}

function configText({ node, bridge, others = [] }) {
  return ["# Written by Video Tool each time Codex starts for this video. Changes here are lost.", "[features]", ...OFF.map((f) => `${f} = false`), "",
    ...others.flatMap((n) => [`[mcp_servers.${n}]`, "enabled = false", ""]),
    `[mcp_servers.${SERVER}]`, `command = ${JSON.stringify(node)}`, `args = [${JSON.stringify(bridge)}]`,
    'env_vars = ["VT_SERVER", "VT_TOKEN", "ELECTRON_RUN_AS_NODE"]',          // taken from the environment: the server's key is never written to this file
    'default_tools_approval_mode = "approve"', ""].join("\n");
}

function writeConfig(cwd, { node, bridge, config = userConfig() }) {
  let mine = "";
  try { mine = fs.readFileSync(config, "utf8"); } catch { /* no settings of their own */ }
  fs.mkdirSync(path.join(cwd, ".codex"), { recursive: true });
  fs.writeFileSync(path.join(cwd, ".codex", "config.toml"), configText({ node, bridge, others: otherServers(mine) }));
}

function environment(base, { command, server, key }) {
  const env = { ...base, INITIAL_AGENT_MODE: "read-only", NO_BROWSER: "1", VT_SERVER: server, VT_TOKEN: key || "", ...(command ? { CODEX_PATH: command } : {}) };
  for (const k of KEYS) delete env[k];
  return env;
}

/** The models this account may use: [{id, name}]. The session's setting lists the model in use even when the account cannot use it; its `models` list (one entry for each
 *  effort, "gpt-x[low]") does not, so that one decides. */
function models(session) {
  const o = (session?.configOptions || []).find((x) => x.id === "model");
  const list = (o?.options || []).flatMap((x) => x.options || [x]).filter((x) => x && x.value);
  const usable = new Set((session?.models?.availableModels || []).map((m) => String(m.modelId || "").replace(/\[[^\]]*\]$/, "")));
  return { current: String(o?.currentValue || ""), available: list.filter((x) => !usable.size || usable.has(String(x.value))).map((x) => ({ id: String(x.value), name: String(x.name || x.value).slice(0, 60) })) };
}

/** The model to switch to, or "" to stay. Codex starts with the one in the person's settings even when their account cannot use it, and then only answers with an error. */
function pickModel({ current, available }, wanted) {
  const has = (id) => available.some((m) => m.id === id);
  if (wanted && has(wanted)) return wanted === current ? "" : wanted;
  return !available.length || has(current) ? "" : available[0].id;
}

/** One name for a tool whichever program calls it: Codex says {server, tool}, Claude Code says mcp__server__tool. */
function toolName(call) {
  const r = call?.rawInput;
  if (call?._meta?.is_mcp_tool_call && r?.server && r?.tool) return `mcp__${r.server === SERVER ? "video-tool" : r.server}__${r.tool}`;
  return "";
}
const startupFailed = (call) => call?.status === "failed" && call?.title === `mcp__${SERVER}__startup`;

/** Asks the adapter to report a failed turn as data. Without it a refused model or a service error arrives as an ordinary reply. */
const CAPABILITIES = { jetbrains: { air: { version: 1, capabilities: ["sessionFailure"] } } };
/** Why this turn failed ("" when it did not), in words acp-agents' failure() can sort: the category decides limit and sign-in, whatever the text says. */
function turnFailure(result) {
  const f = result?._meta?.jetbrains?.air?.sessionFailure;
  if (!f || f.severity !== "error") return "";
  const sort = f.category === "limit" && !(f.actions || []).includes("new_session") ? "usage limit reached: " : f.category === "access" ? "not logged in: " : "";
  return `${sort}${f.title || "failed"}`;
}

module.exports = { CAPABILITIES, turnFailure, SERVER, otherServers, configText, writeConfig, environment, models, pickModel, toolName, startupFailed };
