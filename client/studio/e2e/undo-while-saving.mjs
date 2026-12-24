// Ctrl+Z pressed while the change it should take back is still being saved (ISSUES 2026-12-02): drag a scene boundary and press Ctrl+Z at once.
// The undo waits for the save and takes it back; the boundary ends where it was. A second time with the server slowed by a shot edit just before.
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix node e2e/undo-while-saving.mjs
import { chromium } from "playwright-core";
import { base, chromePath, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "c2-mix");
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
const timing = async () => (await (await fetch(`${base}/api/projects/${pid}/scenes`)).json()).timing.scenes;
const until = async (ok, ms = 60000) => { const t0 = Date.now(); let v; do { v = await timing(); if (ok(v)) return v; await page.waitForTimeout(300); } while (Date.now() - t0 < ms); return v; };
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
await page.waitForSelector(".ed-timeline .cc-timeline-clip", { timeout: 45000 });
await page.waitForTimeout(1500);
const before = await timing();
const putBack = () => fetch(`${base}/api/projects/${pid}/scenes/${before[1].id}/edge`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: before[1].end }) });

const drag = async () => {
  // the boundary between scenes 2 and 3 is scene 2's end edge on the timeline (an 8 px handle)
  const row = page.locator(`.ed-timeline .cc-timeline-clip[data-item-id="scene:${before[1].id}"]`);
  for (let i = 0; i < 10; i++) { try { await row.scrollIntoViewIfNeeded({ timeout: 5000 }); break; } catch { await page.waitForTimeout(500); } }   // (it may be redrawn just then)
                                        // the scenes' row is under the rows of the elements: below the window here
  await page.waitForTimeout(300);
  const clip = await row.boundingBox();
  const pps = clip.width / (before[1].end - before[1].start);
  const x = clip.x + clip.width - 3, y = clip.y + clip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 1.5 * pps, y, { steps: 6 });
  await page.mouse.up();
};
try {
  await drag();                                                              // the drag itself moves the boundary (else the rounds below prove nothing)
  const moved = await until((v) => v[1].end < before[1].end - 1, 30000);
  check("the drag moves the boundary", moved[1].end < before[1].end - 1, `${before[1].end} -> ${moved[1].end}`);
  await page.locator(".busy-layer").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
  await page.keyboard.press("Control+z");
  await until((v) => Math.abs(v[1].end - before[1].end) < 0.05, 30000);
  await page.waitForTimeout(1000);
  // a slow save, as when the server had to draw a shot again first: its answer is held for 3 s
  await page.route("**/scenes/*/edge", async (route) => { const res = await route.fetch(); await new Promise((r) => setTimeout(r, 3000)); await route.fulfill({ response: res }); });
  for (const round of [1, 2]) {
    await drag();
    await page.keyboard.press("Control+z");                                  // at once: the save is still on its way
    const t0 = Date.now();
    await page.waitForTimeout(6000);
    const after = await until((v) => Math.abs(v[1].end - before[1].end) < 0.05, 30000);
    check(`round ${round}: Ctrl+Z pressed during the save takes the change back`, Math.abs(after[1].end - before[1].end) < 0.05, `${after[1].end} vs ${before[1].end} (${Date.now() - t0} ms)`);
    await page.waitForTimeout(1000);
  }
} catch (e) { check("the test ran to the end", false, String(e).split("\n")[0]); } finally {
  const now = await timing();
  if (Math.abs(now[1].end - before[1].end) >= 0.05) await putBack();          // the sample as it was
  await browser.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
