// W13.3 on the New timeline: Shift-drag on its ruler points the assistant at a stretch of time, as on the Classic one; a plain drag still seeks.
// A clip's menu "Ask the assistant about this" points it at the scene (or element, or the clip's stretch).
// Reads only (the Director's answer is stopped in the browser).
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix node e2e/occ_ask_range.mjs
import { chromium } from "playwright-core";
import { base, chromePath, openAssistant } from "./common.mjs";

const pid = process.env.VT_PROJECT || "c2-mix";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addInitScript(() => { try { localStorage.setItem("vt-timeline", "new"); } catch {} });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let posted = null;
await page.route("**/director/chat**", async (route) => { posted = route.request().postDataJSON(); await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: "test stops here" }) }); });
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".cc-timeline-ruler", { timeout: 45000 });
await openAssistant(page);
await page.getByRole("tab", { name: "Director" }).click();
await page.waitForTimeout(800);
const ruler = await page.locator(".cc-timeline-ruler").boundingBox();
const y = ruler.y + ruler.height / 2;
const playhead = () => page.locator(".cc-ruler-head span").textContent();
const before = await playhead();
await page.keyboard.down("Shift");
await page.mouse.move(ruler.x + 260, y);
await page.mouse.down();
await page.mouse.move(ruler.x + 420, y, { steps: 8 });
const band = await page.locator(".vt-ask-range").boundingBox().catch(() => null);
check("the stretch is shown while dragging", !!band && band.width > 100, JSON.stringify(band));
await page.mouse.up();
await page.keyboard.up("Shift");
await page.waitForTimeout(600);
const pill = page.locator(".occ-chat .agent-pill, .agent-pills-draft .agent-pill").first();
const label = await pill.textContent({ timeout: 5000 }).catch(() => "");
check("Shift-drag on the New timeline's ruler points the Director at a stretch of time", /\d:\d\d\.\d–\d:\d\d\.\d/.test(label || ""), label);
check("and does not move the playhead", (await playhead()) === before, `${before} -> ${await playhead()}`);
check("the band goes away", (await page.locator(".vt-ask-range").count()) === 0);
await page.getByLabel("Message to the director").fill("tighten [1]");
await page.keyboard.press("Enter");
await page.waitForTimeout(800);
const ref = posted?.refs?.[0];
check("the Director gets it as a range with its times", ref?.kind === "range" && ref.to - ref.from > 0.5 && ref.from >= 0, JSON.stringify(posted?.refs));
// A short Shift-click is not a stretch; a plain drag still seeks.
await page.mouse.move(ruler.x + 500, y);
await page.mouse.down();
await page.mouse.move(ruler.x + 640, y, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(300);
check("a plain drag on the ruler still moves the playhead", (await playhead()) !== before, `${before} -> ${await playhead()}`);
// A scene clip's menu: "Ask the assistant about this".
const sceneClip = page.locator('[data-item-id^="scene:"], [data-id^="scene:"]').first();
const hasClip = await sceneClip.count();
if (!hasClip) check("a scene clip is on the New timeline", false);
else {
  const sid = (await sceneClip.getAttribute("data-item-id") ?? await sceneClip.getAttribute("data-id")).slice(6);
  await sceneClip.click({ button: "right" });
  await page.getByText("Ask the assistant about this", { exact: true }).click();
  await page.waitForTimeout(700);
  const pills = await page.locator(".occ-chat .agent-pill, .agent-pills-draft .agent-pill").allTextContents();
  check("a scene clip's menu points the Director at that scene", pills.some((p) => /Scene \d/.test(p)), pills.join(" | "));
  await page.getByLabel("Message to the director").fill("calmer [2]");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  check("and the Director gets the scene", (posted?.refs ?? []).some((r) => r.kind === "scene" && r.scene === sid), JSON.stringify(posted?.refs));
}
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
