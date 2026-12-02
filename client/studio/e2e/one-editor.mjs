// PLAN-ONE-EDITOR E2: one editor, ours. In a real browser: no whole-video HyperFrames button and no second window anywhere; a scene made of HTML
// (a code-native shot) offers "Edit this scene's design" in its menu, which opens our own shot editor with HyperFrames' parts inside it (its handles on
// a still copy, its Design panel, a layers list); a scene without HTML does not offer it.
//   VT_URL=http://localhost:5174 VT_PROJECT=c6-shot node e2e/one-editor.mjs
import { chromium } from "playwright-core";
import { base, chromePath } from "./common.mjs";

const pid = process.env.VT_PROJECT || "c6-shot";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const api = async (method, url) => (await fetch(base + url, { method })).json();

const plan = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes;
const withShot = plan.findIndex((s) => s.shot), without = plan.findIndex((s) => !s.shot);
if (withShot < 0 || without < 0) { console.log(`${pid} needs one scene with an HTML shot and one without`); process.exit(1); }

const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
await page.waitForTimeout(1500);
check("Video Tool's own editor is the main editor (no whole-video HyperFrames button)", (await page.getByRole("button", { name: "Edit in HyperFrames" }).count()) === 0
  && (await page.locator(".studio-embed").count()) === 0);

const LABEL = "Edit this scene's design";
const menuOf = async (i) => {
  await page.getByRole("button", { name: `Scene ${i + 1} actions` }).click();
  await page.waitForTimeout(400);
  return (await page.getByRole("button", { name: LABEL }).count()) > 0;
};
const plainHas = await menuOf(without);
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
check("a scene without HTML does not offer a shot design", !plainHas, `scene ${without + 1}`);

const shotHas = await menuOf(withShot);
check("a scene made of HTML offers its design", shotHas, `scene ${withShot + 1} (shot ${plan[withShot].shot})`);
const popup = ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null);
await page.getByRole("button", { name: LABEL }).click();
await page.waitForSelector(".shot-editor .shot-canvas", { timeout: 15000 }).catch(() => {});
check("it opens our own shot editor, in the same window", await page.locator(".shot-editor .shot-canvas").isVisible().catch(() => false));
check("no second window opens", !(await popup));
check("the shot editor has no separate HyperFrames tab", (await page.getByRole("tab", { name: "Studio" }).count()) === 0);
await page.waitForSelector(".shot-canvas .hf-canvas", { timeout: 20000 }).catch(() => {});
check("HyperFrames' handles are inside it", (await page.locator(".shot-canvas .hf-canvas").count()) === 1);
check("its parts are listed as layers", (await page.locator(".shot-layers .shot-layer").count()) > 0);
const shotApi = `/api/projects/${pid}/shots/${plan[withShot].shot}`;
const status = (u, m = "GET") => page.evaluate(async ([u, m]) => (await fetch(u, { method: m })).status, [u, m]);
check("the server has no separate HyperFrames studio to start, for a shot or the whole video (E5)",
  [await status(`${shotApi}/studio`), await status(`${shotApi}/studio`, "POST"), await status(`/api/projects/${pid}/studio`, "POST")].every((s) => s === 404 || s === 405));
await page.screenshot({ path: "e2e/out/one-editor.png" });
await page.getByRole("button", { name: "Close the shot editor" }).click();
await page.waitForTimeout(800);
check("closing returns to the video", (await page.locator(".shot-editor").count()) === 0);
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
console.log(errors.length ? "ERRORS:\n" + [...new Set(errors)].join("\n") : "ERRORS: none");
process.exit(fail ? 1 : 0);
