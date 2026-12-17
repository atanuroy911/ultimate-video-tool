// Screenshots of the Channels page: node e2e/_channels_shot.mjs <out dir>
import { chromium } from "playwright-core";
import fs from "node:fs";
import { chromePath } from "./common.mjs";
const base = process.env.VT_URL || "http://localhost:5179";
const out = process.argv[2] || "e2e/out/channels";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
for (const mode of ["light", "dark"]) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: mode });
  await ctx.addInitScript((m) => { try { localStorage.setItem("vt-theme", m); } catch {} }, mode);
  const p = await ctx.newPage();
  await p.goto(base + "/channels", { waitUntil: "load" }).catch(() => {});
  await p.waitForTimeout(3500);
  await p.screenshot({ path: `${out}/channels-${mode}.png`, fullPage: true });
  console.log("channels", mode);
  await ctx.close();
}
await b.close();
