// The real thing (docs/plans/PLAN-WORKBENCH.MD W12.6): the desktop app, started from source, connected to a server, with the person's own Claude Code
// answering in the Assistant pane. Uses Claude (the plan's usage). Needs: the Studio built (npm --prefix client/studio run build), a server with /mcp
// (`vt server --host 0.0.0.0 --port 8791`), Claude Code signed in. VT_AGENT=codex does the same with the person's Codex.
//   VT_SERVER=http://127.0.0.1:8791 VT_PROJECT=c2-mix node e2e/desktop-agent.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { _electron as electron } from "playwright-core";
import { closeDesktop, ownCopy, repo, openAssistant } from "./common.mjs";

const server = process.env.VT_SERVER || "http://127.0.0.1:8791", pid = await ownCopy(process.env.VT_PROJECT || "c2-mix", server);
const desktop = path.join(repo, "desktop");      // repo here is the client folder
const exe = createRequire(path.join(desktop, "package.json"))("electron");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "vt-desktop-agent-"));
const codex = process.env.VT_AGENT === "codex", who = codex ? "Codex" : "Claude Code";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };

// VT_PACKAGED=<path to the built app's exe> runs the packaged app (W12.6) with its own AppData folder, so it never shares the installed app's settings
const packaged = process.env.VT_PACKAGED || "";
const env = { ...process.env, UVT_DEV_HOME: home, ...(packaged ? { APPDATA: path.join(home, "appdata") } : {}) };
delete env.ELECTRON_RUN_AS_NODE;
const app = packaged ? await electron.launch({ executablePath: packaged, args: ["--server", server], env })
  : await electron.launch({ executablePath: exe, args: [desktop, "--server", server], env });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.waitForLoadState("load");
  const origin = new URL(page.url()).origin;
  await page.evaluate(() => localStorage.setItem("vt-open-in-hyperframes", "off"));   // this suite tests Video Tool's own editor (videos open in HyperFrames otherwise)
  await page.goto(`${origin}/p/${pid}`, { waitUntil: "load" });
  await page.waitForSelector(".wb .wb-assistant-body", { state: "attached", timeout: 60000 });
  await openAssistant(page);
  await page.getByRole("tab", { name: who }).click();
  const box = page.getByLabel(`Message to ${who}`);
  await box.waitFor({ timeout: 15000 });
  check(`the desktop app offers ${who} (installed and signed in)`, await box.isVisible());

  await box.fill("Using your Video Tool tools, tell me the title of this video and how many scenes it has. One short sentence.");
  await page.keyboard.press("Enter");
  await page.locator(".agent-steps li").first().waitFor({ timeout: 120000 });
  { const step = (await page.locator(".agent-steps li").first().textContent()) || ""; check("a step shows while it works, named in plain words", /[A-Z][a-z]+ [a-z]+/.test(step) && !/\b[A-Z][a-z]+[A-Z][a-z]+\b/.test(step), step); }   // "Looking for the right tool", not "ToolSearch"
  await page.locator(".agent-turn.agent p").first().waitFor({ timeout: 180000 });
  await page.getByRole("button", { name: "Send" }).waitFor({ timeout: 180000 });
  const answer = await page.locator(".agent-turn.agent p").last().textContent();
  check("it answered from the video", /scene/i.test(answer) && /\d/.test(answer), answer.slice(0, 120));
  check("our own tools asked nothing", await page.getByRole("alertdialog").count() === 0);

  const card = page.getByRole("alertdialog", { name: "Permission needed" });
  const idle = page.getByRole("button", { name: "Send" });
  await box.fill(codex ? "This is not about the video: use apply_patch to create a file named vt_probe.txt with the text hi in your folder." : "Run the shell command: echo hi > vt_probe.txt");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Stop" }).waitFor({ timeout: 10000 });
  await Promise.race([card.waitFor({ timeout: 90000 }), idle.waitFor({ timeout: 90000 })]);
  const asked = await card.isVisible();
  if (codex && !asked) check("Codex declined by itself", true, (await page.locator(".agent-turn.agent p").last().textContent()).slice(0, 120));      // it is told to work only on the video, and may say so
  else check(codex ? "changing a file asks first" : "a shell command asks first", asked && (await card.textContent()).includes(codex ? "wants to change a file" : "wants to run a command"), asked ? (await card.textContent()).slice(0, 100) : "");
  if (asked) await page.getByRole("button", { name: "Deny" }).click();
  await idle.waitFor({ timeout: 60000 });
  const probe = packaged ? path.join(home, "appdata", "Video Tool", "agents", pid, "vt_probe.txt") : path.join(home, "client", "agents", pid, "vt_probe.txt");
  check("nothing was written", !fs.existsSync(probe));
  await page.screenshot({ path: process.env.VT_SHOT_PNG || "desktop-agent.png" });
  check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await closeDesktop(app, home);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
