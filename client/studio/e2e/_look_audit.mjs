// Screenshots for the Apple-style look check: node e2e/_look_audit.mjs <out dir>
import { chromium } from "playwright-core";
import fs from "node:fs";
import { chromePath } from "./common.mjs";
const base = process.env.VT_URL || "http://127.0.0.1:8771";
const out = process.argv[2] || "e2e/out/look-audit";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
for (const mode of ["light", "dark"]) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: mode });
  await ctx.addInitScript((m) => { try { localStorage.setItem("vt-theme", m); } catch {} }, mode);
  const p = await ctx.newPage();
  const shot = async (name, url, prep) => {
    await p.goto(base + url, { waitUntil: "load" }).catch(() => {});
    await p.waitForTimeout(2500);
    if (prep) await prep().catch((e) => console.log(name, "prep failed", e.message));
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${out}/${name}-${mode}.png` });
    console.log(name, mode);
  };
  await shot("projects", "/");
  await shot("new", "/new");
  await shot("themes", "/themes/style-memphis-diorama", async () => { await p.locator("details.more-colours > summary").first().click(); await p.locator("details.more-colours").first().scrollIntoViewIfNeeded(); });
  await shot("editor", "/p/reference", async () => { await p.keyboard.press("Escape"); });
  await ctx.close();
}
await b.close();
