// W8.3: the Library pane at 1440x900 (wide enough that it is open), light and dark: Scenes, Script → Captions, Media. Usage: node e2e/w8-library-shots.mjs <outDir>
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
  await page.waitForTimeout(1500);
  const lib = page.getByRole("complementary", { name: "Library" });
  if (!(await lib.isVisible().catch(() => false))) await page.getByRole("button", { name: "Library", exact: true }).click();
  await lib.getByRole("button", { name: "Scenes", exact: true }).click();
  await lib.locator(".scene-card").first().waitFor({ timeout: 45000 });
  await page.waitForTimeout(2500);
  const box = await lib.boundingBox();
  const clip = { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 560) };
  await lib.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.screenshot({ path: path.join(out, `w8-library-scenes-${scheme}.png`), clip });
  await lib.getByRole("button", { name: "Script", exact: true }).click();
  await lib.getByRole("button", { name: "Captions", exact: true }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, `w8-library-captions-${scheme}.png`), clip });
  await lib.getByRole("button", { name: "Media", exact: true }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `w8-library-media-${scheme}.png`), clip });
  await lib.getByRole("button", { name: "Scenes", exact: true }).click();
  await ctx.close();
}
await browser.close();
console.log("shots in", out);
