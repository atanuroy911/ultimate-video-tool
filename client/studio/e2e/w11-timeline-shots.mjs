// W11.3: the timeline at 1440x900, light and dark, with a clip selected. Usage: node e2e/w11-timeline-shots.mjs <outDir> <prefix>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { base, chromePath } from "./common.mjs";

const out = process.argv[2] || "e2e/out/w11";
const prefix = process.argv[3] || "after";
fs.mkdirSync(out, { recursive: true });
const pid = process.env.VT_PROJECT || "c2-mix";
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  await ctx.addInitScript((s) => { try { localStorage.setItem("vt-theme", s); localStorage.setItem("vt-timeline", "new"); } catch {} }, scheme);
  const page = await ctx.newPage();
  await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
  await page.waitForSelector(".cc-timeline-clip", { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2000);
  await page.locator(".cc-timeline-clip").nth(2).click().catch(() => {});
  await page.waitForTimeout(500);
  const tl = page.locator(".cc-timeline-clip").first().locator("xpath=ancestor::*[contains(@class,'occ')][1]");
  await page.screenshot({ path: path.join(out, `${prefix}-timeline-${scheme}.png`), clip: { x: 0, y: 590, width: 1040, height: 310 } });
  await ctx.close();
}
await browser.close();
console.log("shots in", out);
