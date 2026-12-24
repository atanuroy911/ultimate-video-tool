// The Claude Code tab of the Assistant pane (docs/plans/PLAN-WORKBENCH.MD W12.4) in a real browser, with a scripted stand-in for window.vtDesktop.agents
// (the real bridge needs the desktop app; the runner behind it is tested by client/desktop/test-acp-agents.js).
//   VT_URL=http://localhost:5174 VT_PROJECT=<project id> node e2e/assistant-agent.mjs
import { chromium } from "playwright-core";
import { base, chromePath, ownCopy, openAssistant } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "c2-mix");
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };

const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const plain = await ctx.newPage();
await plain.addInitScript(() => { try { localStorage.setItem("vt-timeline", "new"); } catch {} });
await plain.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await openAssistant(plain);
check("in a plain browser there is no Claude Code tab (it runs only in the desktop app); the pane is the Director's",
  (await plain.getByRole("tab", { name: "Claude Code" }).count()) === 0 && await plain.locator(".wb-assistant-title", { hasText: "Director" }).isVisible());
// W13: in a plain browser Ctrl+L points the Director at the selected scene, and the reference goes with the message.
let posted = null;
await plain.route("**/director/chat**", async (route) => { posted = route.request().postDataJSON(); await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: "test stops here" }) }); });
await plain.evaluate(() => window.dispatchEvent(new CustomEvent("vt-select-scene", { detail: "s2" })));
await plain.waitForTimeout(400);
await plain.evaluate(() => document.activeElement?.blur?.());
await plain.keyboard.press("Control+l");
const dpill = plain.locator(".occ-chat .agent-pill, .agent-pills-draft .agent-pill").first();
check("Ctrl+L points the Director at the selected scene", await dpill.waitFor({ timeout: 5000 }).then(async () => /Scene \d/.test(await dpill.textContent()), () => false));
await plain.getByLabel("Message to the director").fill("Make [1] calmer");
await plain.keyboard.press("Enter");
await plain.waitForTimeout(800);
check("the Director gets the reference with the message", posted?.refs?.[0]?.scene === "s2" && posted.message === "Make [1] calmer", JSON.stringify(posted));
await plain.close();

const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem("vt-timeline", "new"); } catch {} });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
await page.addInitScript(() => {
  const listeners = new Set();
  const calls = [];
  const emit = (event) => setTimeout(() => listeners.forEach((cb) => cb({ conversationId: "c1", event })), 30);
  window.__calls = calls;
  window.vtDesktop = { agents: {
    status: async (kind) => ({ found: true, logged_in: true, version: "2", reason: "", adapter: true, ...(kind === "codex" ? { models: [{ id: "m-1", name: "Model One" }] } : {}) }),
    list: async () => [{ sessionId: "old", title: "Make the title bigger", at: "2026-11-20" }, { sessionId: "cx", title: "Calmer music", at: "2026-11-20", agent: "codex" }],
    open: async (kind, projectId, o) => { calls.push(["open", kind, projectId, o && o.resume, o && o.model]); return { conversationId: "c1", resumed: !!(o && o.resume), note: "" }; },
    send: async (id, text, refs, images) => {
      calls.push(["send", text, refs, (images || []).map((i) => i.mime + ":" + i.data.length)]);
      emit({ type: "step", id: "t1", title: "Set caption style", tool: "mcp__video-tool__set_caption_style", status: "in_progress" });
      emit({ type: "text", text: "Making " });
      emit({ type: "text", text: "it bigger in [scene 3](vt://scene/s3), see [the end](vt://t/12) and [bad](https://evil.example)." });
      emit({ type: "step", id: "t1", title: "Set caption style", status: "completed" });
      if (/command/.test(text)) emit({ type: "permission", requestId: "r1", tool: "Bash", what: "run a command", title: "Run: dir", detail: JSON.stringify({ command: "dir C:\\Users" }) });
      else if (/limit/.test(text)) emit({ type: "error", kind: "login", message: "Claude Code is not signed in. Sign in, then try again." });
      else if (/break/.test(text)) emit({ type: "error", kind: "other", message: "Claude Code stopped unexpectedly." });
      else emit({ type: "done", stopReason: "end_turn" });
      return { ok: true };
    },
    stop: async () => { calls.push(["stop"]); emit({ type: "done", stopReason: "cancelled" }); },
    permission: async (id, rid, choice) => { calls.push(["permission", choice]); emit({ type: "text", text: choice === "deny" ? " Denied." : " Done." }); emit({ type: "done", stopReason: "end_turn" }); },
    signIn: async () => { calls.push(["signIn"]); },
    onEvent: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
  } };
});
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await openAssistant(page);
check("the Director is the default tab", await page.getByRole("tab", { name: "Director", selected: true }).isVisible());
await page.getByRole("tab", { name: "Claude Code" }).click();
const box = page.getByLabel("Message to Claude Code");
await box.waitFor({ timeout: 5000 });
check("the earlier conversation is offered", await page.getByRole("button", { name: /Continue “Make the title bigger”/ }).isVisible());
await page.locator(".agent-starters button").first().click();
check("an empty conversation offers starters, and one fills the message box", (await page.locator(".agent-starters button").count()) === 3 && (await box.inputValue()) === "Tighten the opening");
await box.fill("");

check("the chat shows no model list or VS Code button until asked (uncluttered)", (await page.getByLabel("Claude model").count()) === 0 && (await page.getByRole("button", { name: "Open in VS Code" }).count()) === 0);
await page.getByRole("button", { name: "Conversation options" }).click();
check("the ⋯ menu lists the earlier conversations", await page.getByRole("menuitem", { name: "Make the title bigger" }).isVisible());
check("the ⋯ menu has no New conversation while the chat is empty", (await page.getByRole("menuitem", { name: "New conversation" }).count()) === 0);
await page.getByRole("menuitem", { name: /^Sonnet/ }).click();
await box.fill("Make the title bigger");
await page.keyboard.press("Enter");
await page.getByText("Making it bigger in").waitFor({ timeout: 5000 });
check("the reply streams in and the finished steps fold into one row", await page.locator(".agent-worked summary", { hasText: /Worked \d+s · 1 step/ }).isVisible()
  && await page.locator(".agent-worked .agent-steps li.completed", { hasText: "Set caption style" }).count() === 1);
check("a vt:// link is a button and an outside link is plain text", await page.locator(".agent-link", { hasText: "scene 3" }).isVisible() && await page.locator(".agent-turn a").count() === 0);
await page.locator(".agent-link", { hasText: "the end" }).click();
await page.waitForTimeout(400);
check("clicking a time link moves the playhead", /0:1[12]/.test(await page.locator(".wb-viewer").textContent()), (await page.locator(".wb-viewer").textContent()).slice(-40));
check("the chosen model is passed to the agent", (await page.evaluate(() => window.__calls)).some((c) => c[0] === "open" && c[4] === "sonnet"));
check("a new conversation was opened for this video", (await page.evaluate(() => window.__calls)).some((c) => c[0] === "open" && c[2] === pid && !c[3]));

await box.fill("run a command please");
await page.keyboard.press("Enter");
const card = page.getByRole("alertdialog", { name: "Permission needed" });
await card.waitFor({ timeout: 5000 });
check("a command asks first, with what it would run", (await card.textContent()).includes("wants to run a command") && (await card.textContent()).includes("dir C:"));
check("Deny has the focus", await page.evaluate(() => document.activeElement?.textContent === "Deny"));
await page.getByRole("button", { name: "Deny" }).click();
await page.getByText("Denied.").waitFor({ timeout: 5000 });
check("Deny is passed to the agent", (await page.evaluate(() => window.__calls)).some((c) => c[0] === "permission" && c[1] === "deny"));
check("the card is gone after the answer", await card.count() === 0);

await box.fill("hit the limit");
await page.keyboard.press("Enter");
await page.getByRole("alert").waitFor({ timeout: 5000 });
check("a missing sign-in is said in plain words with a Sign in button", await page.getByRole("button", { name: "Sign in" }).isVisible());
await page.getByRole("button", { name: "Sign in" }).click();
check("Sign in asks the app to open the sign-in", (await page.evaluate(() => window.__calls)).some((c) => c[0] === "signIn"));

// W13.3: Ctrl+L with a scene selected points Claude Code at it.
await page.evaluate(() => window.dispatchEvent(new CustomEvent("vt-select-scene", { detail: "s2" })));
await page.waitForTimeout(400);
await page.mouse.click(5, 500);
await page.keyboard.press("Control+l");
const pill = page.locator(".agent-pills-draft .agent-pill").first();
check("Ctrl+L with a scene selected makes a pill", await pill.waitFor({ timeout: 5000 }).then(async () => /Scene \d/.test(await pill.textContent()), () => false), await pill.textContent().catch(() => ""));
check("and the message box has the keyboard", await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Message to Claude Code", null, { timeout: 2000 }).then(() => true, () => false));
await page.keyboard.type("Make [1] calmer");
await page.keyboard.press("Enter");
await page.waitForTimeout(600);
const sent = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === "send").pop();
check("the reference goes to the agent with the scene and its times", sent && sent[2]?.[0]?.kind === "scene" && sent[2][0].scene === "s2" && sent[2][0].to > sent[2][0].from, JSON.stringify(sent && sent[2]));
check("the pill is cleared after sending", await page.locator(".agent-pills-draft").count() === 0);
await box.fill("please break");
await page.keyboard.press("Enter");
await page.getByRole("button", { name: "Try again" }).waitFor({ timeout: 5000 });
const sendsBefore = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === "send" && c[1] === "please break").length;
await page.getByRole("button", { name: "Try again" }).click();
await page.waitForTimeout(500);
check("a failed reply offers Try again, which sends the same message", (await page.evaluate(() => window.__calls)).filter((c) => c[0] === "send" && c[1] === "please break").length === sendsBefore + 1);
// W13.3: a scene's menu points the assistant at it, like Ctrl+L
await page.getByRole("button", { name: "Scene 3 actions" }).click();
await page.getByRole("menu").getByRole("button", { name: /Ask the assistant about this/ }).click();   // the scene menu's (the inspector has one too)
await page.waitForTimeout(600);
check("a scene's menu points Claude Code at that scene", /Scene 3/.test(await page.locator(".agent-pills-draft .agent-pill").first().textContent().catch(() => "")));
await page.locator(".agent-pills-draft button").first().click();
// W13.3: hold Alt and drag on the picture: a region pill with its box in video pixels
const phone = await page.locator(".ed-canvas .phone").boundingBox();
await page.keyboard.down("Alt");
await page.mouse.move(phone.x + phone.width * 0.1, phone.y + phone.height * 0.7);
await page.mouse.down();
await page.mouse.move(phone.x + phone.width * 0.9, phone.y + phone.height * 0.9, { steps: 6 });
await page.mouse.up();
await page.keyboard.up("Alt");
await page.waitForTimeout(600);
check("Alt-drag on the picture points the assistant at a region", /Region at/.test(await page.locator(".agent-pills-draft .agent-pill").first().textContent().catch(() => "")));
await box.fill("keep the caption out of [1]");
await page.keyboard.press("Enter");
await page.waitForFunction(() => window.__calls.some((c) => c[0] === "send" && c[1] === "keep the caption out of [1]"), null, { timeout: 30000 }).catch(() => {});   // the picture is cut first (a few seconds)
const regionSent = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === "send" && c[1] === "keep the caption out of [1]").pop();
const rb = regionSent && regionSent[2] && regionSent[2][0] && regionSent[2][0].box;
check("the region goes with its box in video pixels", rb && rb.w > 600 && rb.h > 200 && rb.y > 1000, JSON.stringify(regionSent && regionSent[2]));
check("and with the picture under it", regionSent && regionSent[3] && regionSent[3].length === 1 && /^image\/png:\d{3,}/.test(regionSent[3][0]), JSON.stringify(regionSent && regionSent[3]));
// W13.3: Shift-drag on the timeline's ruler: a stretch of time
await page.waitForLoadState("networkidle"); await page.waitForTimeout(800);          // the reply's reload rebuilds the new timeline; drag once it has settled
const ruler = await page.locator(".cc-timeline-ruler").boundingBox();
await page.keyboard.down("Shift");
await page.mouse.move(ruler.x + ruler.width * 0.2, ruler.y + ruler.height / 2);
await page.mouse.down();
await page.mouse.move(ruler.x + ruler.width * 0.4, ruler.y + ruler.height / 2, { steps: 6 });
await page.mouse.up();
await page.keyboard.up("Shift");
await page.waitForTimeout(600);
check("Shift-drag on the ruler points the assistant at a stretch of time", /\d:\d\d\.\d–\d:\d\d\.\d/.test(await page.locator(".agent-pills-draft .agent-pill").first().textContent().catch(() => "")));
await box.fill("tighten [1]");
await page.keyboard.press("Enter");
await page.waitForFunction(() => window.__calls.some((c) => c[0] === "send" && c[1] === "tighten [1]"), null, { timeout: 15000 }).catch(() => {});
const rangeSent = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === "send" && c[1] === "tighten [1]").pop();
check("the stretch goes as a range with its times", rangeSent && rangeSent[2][0].kind === "range" && rangeSent[2][0].to - rangeSent[2][0].from > 1, JSON.stringify(rangeSent && rangeSent[2]));
check("the chosen model opened the conversation", (await page.evaluate(() => window.__calls)).some((c) => c[0] === "open" && c[4] === "sonnet"));
await page.getByRole("button", { name: "Conversation options" }).click();
await page.getByRole("menuitem", { name: "New conversation" }).click();
check("New conversation clears the chat and the next message opens a fresh one", (await page.locator(".agent-turn").count()) === 0 && (await page.locator(".agent-starters button").count()) === 3);
// Codex: its own tab, its own conversations and models; what is pointed at goes to the chat on screen, and the other chat stays as it was
await page.getByRole("tab", { name: "Claude Code" }).click();
await box.fill("keep me");
await page.getByRole("tab", { name: "Codex" }).click();
const cbox = page.getByLabel("Message to Codex");
await cbox.waitFor({ timeout: 5000 });
check("Codex offers its own earlier conversation only", await page.getByRole("button", { name: /Continue “Calmer music”/ }).isVisible() && !(await page.getByRole("button", { name: /Continue “Make the title bigger”/ }).isVisible()));
check("Codex says what it may do", await page.getByText(/cannot run commands/).isVisible());
await page.getByRole("button", { name: "Conversation options" }).click();
await page.getByRole("menuitem", { name: "Model One" }).click();
await page.getByRole("button", { name: "Scene 3 actions" }).click();
await page.getByRole("menu").getByRole("button", { name: /Ask the assistant about this/ }).click();
await page.waitForTimeout(500);
check("a scene's menu points Codex at that scene, once", (await page.locator(".agent-pills-draft .agent-pill").count()) === 1 && await page.locator(".agent-pills-draft .agent-pill").isVisible());
await cbox.fill("Make [1] calmer, Codex");
await page.keyboard.press("Enter");
await page.waitForTimeout(600);
check("Codex opens with the chosen model", (await page.evaluate(() => window.__calls)).some((c) => c[0] === "open" && c[1] === "codex" && c[4] === "m-1"));
await page.screenshot({ path: process.env.VT_CODEX_PNG || "assistant-codex.png" });
await page.getByRole("tab", { name: "Claude Code" }).click();
check("Claude Code's chat is as it was left", (await box.inputValue()) === "keep me" && !(await cbox.isVisible()));
await page.getByRole("tab", { name: "Director" }).click();
check("the Director conversation is still there", await page.getByPlaceholder(/Tell the director/i).isVisible().catch(() => false));
await page.screenshot({ path: process.env.VT_SHOT_PNG || "assistant-agent.png" });
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
