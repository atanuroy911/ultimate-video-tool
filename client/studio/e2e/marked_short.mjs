// The lines marked [R] in a script are the first moment on Make short clips, play as one piece, and become one clip.
// VT_URL=... node e2e/marked_short.mjs <project whose script has [R] lines> <folder for pictures>
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";

const [project, out] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const base = process.env.VT_URL || "http://127.0.0.1:5174";
try {
  await page.goto(`${base}/p/${project}/shorts`);
  await page.getByRole("heading", { name: "The lines you marked [R]" }).waitFor({ timeout: 15000 });
  const data = await (await page.request.get(`${base}/api/projects/${project}/shorts`)).json();
  const play = data.highlights[0].play;
  if (out) await page.screenshot({ path: `${out}/marked-short.png` });
  if (play.length > 1) {
    const media = page.locator(".shorts-player video, .shorts-player audio");
    await page.getByRole("button", { name: "Play moment" }).click();
    await page.waitForFunction(() => document.querySelector(".shorts-player video, .shorts-player audio").currentTime > 0);
    await media.evaluate((m, t) => { m.currentTime = t; }, play[0][1] - 0.2);
    await page.waitForFunction(([a, b]) => { const t = document.querySelector(".shorts-player video, .shorts-player audio").currentTime; return t >= a - 0.06 && t < b; }, play[1], { timeout: 4000 })
      .catch(() => { throw new Error("After the first marked line came something else than the second"); });
  }
  await page.getByRole("button", { name: "Edit this clip" }).click();
  await page.waitForURL((u) => /\/p\/.+/.test(u.pathname) && !u.pathname.endsWith("/shorts"), { timeout: 100000 });
  await page.waitForTimeout(4000);
  if (out) await page.screenshot({ path: `${out}/marked-clip.png` });
  console.log("all good", page.url());
} finally { await browser.close(); }
