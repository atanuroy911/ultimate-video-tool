// W13.3: drag a scene row into the Director's message box -> a scene pill; the media bin's "Ask the assistant about this" -> a media pill;
// typing @ in the box and choosing a scene adds a pill and its number; all go to the Director with the message. Reads only (the Director's answer is stopped in the browser).
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix node e2e/ask-drag.mjs
import { chromium } from "playwright-core";
import { base, chromePath } from "./common.mjs";

const pid = process.env.VT_PROJECT || "c2-mix";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addInitScript(() => { try { localStorage.setItem("vt-timeline", "classic"); } catch {} });     // the scene list sits beside the Classic timeline
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let posted = null;
await page.route("**/director/chat**", async (route) => { posted = route.request().postDataJSON(); await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: "test stops here" }) }); });
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
await page.getByRole("tab", { name: "Director" }).click();
await page.waitForTimeout(800);
const box = page.getByLabel("Message to the director");
const row = page.locator(".scene-card[data-scene]").nth(1);
const sid = await row.getAttribute("data-scene").catch(() => null);
check("a scene row can be dragged", sid && (await row.getAttribute("draggable")) === "true", String(sid));
if (sid) await row.dragTo(box);
await page.waitForTimeout(700);
const pills = () => page.locator(".occ-chat .agent-pill, .agent-pills-draft .agent-pill").allTextContents();
check("dropping it on the Director's box makes a scene pill", (await pills()).some((p) => /Scene 2/.test(p)), (await pills()).join(" | "));
// the media bin
await page.mouse.click(5, 500);
await page.keyboard.press("Control+k");
await page.getByLabel("Search commands").fill("media bin");
await page.keyboard.press("Enter");
await page.locator(".media-card .media-select").first().click();
await page.getByRole("button", { name: "Ask the assistant about this" }).click();
await page.waitForTimeout(700);
check("the media bin closes", (await page.getByRole("dialog", { name: "Media" }).count()) === 0);
check("and the Director has a pill for the picture", (await pills()).length >= 2, (await pills()).join(" | "));
await box.fill("use [2] in [1]");
await page.keyboard.press("Enter");
await page.waitForTimeout(800);
const refs = posted?.refs ?? [];
check("the Director gets the scene and the media", refs.some((r) => r.kind === "scene" && r.scene === sid) && refs.some((r) => r.kind === "media" && r.media), JSON.stringify(refs));
// W10.3: @ in the message box
await box.fill("");
await box.click();
await page.keyboard.type("make @scen");
const menu = page.getByRole("listbox", { name: "Point at" });
check("@ opens a menu of the video's scenes and pictures", await menu.isVisible().catch(() => false) && (await menu.getByRole("option").count()) >= 2);
await page.keyboard.press("ArrowDown");
await page.keyboard.press("Enter");
await page.keyboard.type("calmer");
await page.waitForTimeout(300);
const text = await box.inputValue();
check("Enter puts the pill's number where the @ was", /^make \[\d\] calmer$/.test(text), text);
check("and the pill is there", (await pills()).some((p) => /Scene 2/.test(p)), (await pills()).join(" | "));
check("the menu closes", !(await menu.isVisible().catch(() => false)));
await page.keyboard.type(" @zzzzqq");
check("no menu when nothing matches", !(await menu.isVisible().catch(() => false)));
await page.keyboard.press("Escape");
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
