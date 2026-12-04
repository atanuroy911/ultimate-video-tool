// The editor at 1440x900 in light and dark, fresh (no remembered layout): for the uncluttering pass of 2026-12-04. Usage: node e2e/declutter-shots.mjs <outDir> <prefix> [WIDTHxHEIGHT]
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { base, chromePath } from "./common.mjs";

const [out = "e2e/out/declutter", prefix = "after", size = "1440x900"] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const pid = process.env.VT_PROJECT || "c2-mix";
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  await ctx.addInitScript((s) => { try { localStorage.setItem("vt-theme", s); } catch {} }, scheme);
  const page = await ctx.newPage();
  await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
  await page.getByTestId("topbar").waitFor({ timeout: 45000 });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: path.join(out, `${prefix}-editor-${scheme}.png`) });
  await ctx.close();
}
await browser.close();
console.log("shots in", out);
