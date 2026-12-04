// W8.2: the editor's top bar at 1440x900, light and dark, plus the ☰ and ⋯ menus open. Usage: node e2e/w8-topbar-shots.mjs <outDir>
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
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(out, `w8-topbar-${scheme}.png`), clip: { x: 0, y: 0, width: 1440, height: 120 } });
  await page.screenshot({ path: path.join(out, `w8-editor-${scheme}.png`) });
  await page.getByRole("button", { name: "App menu" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `w8-appmenu-${scheme}.png`), clip: { x: 0, y: 0, width: 420, height: 560 } });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `w8-more-${scheme}.png`), clip: { x: 1020, y: 0, width: 420, height: 360 } });
  await ctx.close();
}
await browser.close();
console.log("shots in", out);
