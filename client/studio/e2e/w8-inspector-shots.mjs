// W8.4: the Inspector for each selection (nothing: Video settings; a scene; an element; a caption), light and dark. Usage: node e2e/w8-inspector-shots.mjs <outDir>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { base, chromePath } from "./common.mjs";

const out = process.argv[2] || "e2e/out/w8";
fs.mkdirSync(out, { recursive: true });
const pid = process.env.VT_PROJECT || "c2-mix";
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  await ctx.addInitScript((s) => { try { localStorage.setItem("vt-theme", s); } catch {} }, scheme);
  const page = await ctx.newPage();
  await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
  await page.getByTestId("topbar").waitFor({ timeout: 45000 });
  const insp = page.getByRole("complementary", { name: "Inspector" });
  await insp.waitFor({ timeout: 45000 });
  await page.waitForTimeout(2500);
  const shot = async (name) => { const b = await insp.boundingBox(); await page.screenshot({ path: path.join(out, `w8-inspector-${name}-${scheme}.png`), clip: { x: b.x, y: b.y, width: b.width, height: Math.min(b.height, 620) } }); };
  await shot("scene");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Video settings" }).click();
  await page.waitForTimeout(800);
  await shot("video");
  await page.locator("[data-scene]").first().click();
  await page.waitForTimeout(600);
  const word = page.locator(".cc-caption-cue, .tl-word").first();
  if (await word.count()) { await word.click(); await page.waitForTimeout(800); await shot("caption"); }
  await ctx.close();
}
await browser.close();
console.log("shots in", out);
