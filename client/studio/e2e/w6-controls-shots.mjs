// W6.4: the base controls, light and dark: Settings, Projects, and the editor with a menu open. Usage: node e2e/w6-controls-shots.mjs <outDir> <prefix>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { base, chromePath } from "./common.mjs";

const out = process.argv[2] || "e2e/out/w6";
const prefix = process.argv[3] || "after";
fs.mkdirSync(out, { recursive: true });
const pid = process.env.VT_PROJECT || "c2-mix";
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  await ctx.addInitScript((s) => { try { localStorage.setItem("vt-theme", s); } catch {} }, scheme);
  const page = await ctx.newPage();
  for (const [name, url] of [["settings", "/settings"], ["projects", "/"]]) {
    await page.goto(base + url, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, `${prefix}-${name}-${scheme}.png`) });
  }
  await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
  await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const more = page.locator(".ds-pop-btn").first();
  if (await more.count()) await more.click().catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, `${prefix}-editor-${scheme}.png`) });
  await ctx.close();
}
await browser.close();
console.log("shots in", out);
