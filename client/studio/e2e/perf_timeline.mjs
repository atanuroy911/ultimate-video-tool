// How smooth is the editor's timeline? Records every animation frame and every long main-thread task while it scrubs the playhead,
// zooms in and out, scrolls the timeline and plays the video. Read-only (nothing is saved).
//   VT_URL=http://127.0.0.1:8771 VT_PROJECT=<id> node e2e/perf_timeline.mjs [--cpu-slowdown=4] [--gpu]   (--gpu: with this computer's graphics card, which is what people have)
// Targets (60 Hz screen): median frame <= 17 ms, 95th percentile <= 25 ms, janky frames (> 33 ms) under 5 %, no long task over 100 ms.
import { chromium } from "playwright-core";
import { base, chromePath } from "./common.mjs";

const pid = process.env.VT_PROJECT;
const slow = Number((process.argv.find((a) => a.startsWith("--cpu-slowdown=")) || "").split("=")[1] || 1);
const browser = await chromium.launch({ executablePath: chromePath(), args: process.argv.includes("--gpu") ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
if (slow > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });   // an older laptop
const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
let mark = null;
await page.goto(`${base}/p/${pid}`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("[data-item-id]", { timeout: 30000 });
await page.waitForFunction(() => document.querySelector("iframe")?.contentWindow?.__vt?.duration > 0, null, { timeout: 30000 });
await page.waitForTimeout(2500);

await page.evaluate(() => {
  window.__perf = { frames: [], long: [] };
  let last = performance.now();
  const tick = (t) => { window.__perf.frames.push(t - last); last = t; window.__perf.raf = requestAnimationFrame(tick); };
  window.__perf.raf = requestAnimationFrame(tick);
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.long.push(e.duration); }).observe({ type: "longtask", buffered: false });
});
const take = async () => {
  const p = await page.evaluate(() => { const p = { ...window.__perf }; window.__perf.frames = []; window.__perf.long = []; return p; });
  const m = await metrics();
  if (mark) p.cost = { scriptMs: Math.round((m.ScriptDuration - mark.ScriptDuration) * 1000), styleMs: Math.round((m.RecalcStyleDuration - mark.RecalcStyleDuration) * 1000),
                       layoutMs: Math.round((m.LayoutDuration - mark.LayoutDuration) * 1000), layouts: m.LayoutCount - mark.LayoutCount, styles: m.RecalcStyleCount - mark.RecalcStyleCount };
  mark = m;
  return p;
};
const stats = (p) => {
  const f = p.frames.slice(1).sort((a, b) => a - b);
  const q = (x) => f[Math.min(f.length - 1, Math.floor(x * f.length))] || 0;
  return { frames: f.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), max: +(f[f.length - 1] || 0).toFixed(1),
           jank: +(100 * f.filter((x) => x > 33.4).length / Math.max(1, f.length)).toFixed(1), longTasks: p.long.length, longest: +Math.max(0, ...p.long).toFixed(0), ...(p.cost || {}) };
};
const results = {};
const time = () => page.evaluate(() => document.querySelector("iframe").contentWindow.__vt.time);
const lane = await page.locator("[data-timeline-track-lane]").first().boundingBox();
const ruler = await page.locator(".cc-ruler-head + div").first().boundingBox();
const y = ruler.y + ruler.height * 0.6, x0 = ruler.x + 10, x1 = Math.min(ruler.x + ruler.width, 1490) - 10;

// 1. drag the playhead across the timeline (the ruler above the clips)
await page.mouse.move(x0, y);
await take();
await page.mouse.down();
for (let i = 0; i <= 90; i++) { await page.mouse.move(x0 + (x1 - x0) * (i / 90), y); await page.waitForTimeout(16); }
results.scrub = stats(await take());
results.scrub.reached = +(await time()).toFixed(1);                                     // proof that the picture followed
await page.mouse.up();

// 2. from pressing the ruler to the picture being drawn at the new moment
const clicks = [];
for (const k of [0.2, 0.7, 0.35, 0.9, 0.5, 0.1]) {
  await page.evaluate(() => {
    const w = document.querySelector("iframe").contentWindow, from = w.__vt.time;
    window.__click = new Promise((done) => window.addEventListener("pointerdown", () => {
      const t0 = performance.now(), look = () => (w.__vt.time !== from ? requestAnimationFrame(() => done(performance.now() - t0)) : requestAnimationFrame(look));
      look();
    }, { once: true, capture: true }));
  });
  await page.mouse.click(x0 + (x1 - x0) * k, y);
  clicks.push(await page.evaluate(() => Promise.race([window.__click, new Promise((k) => setTimeout(() => k(9999), 3000))])));
}
results.click = { median: +[...clicks].sort((a, b) => a - b)[3].toFixed(0), worst: +Math.max(...clicks).toFixed(0) };

// 3. zoom in and out with the wheel, then 4. scroll the zoomed timeline sideways
await page.mouse.move((x0 + x1) / 2, lane.y + lane.height / 2);
await take();
await page.keyboard.down("Control");
for (let r = 0; r < 2; r++) for (const d of [-1, 1]) for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, d * 60); await page.waitForTimeout(25); }
results.zoom = stats(await take());
for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, -60); await page.waitForTimeout(25); }
await page.keyboard.up("Control");
await take();
for (const d of [1, -1]) for (let i = 0; i < 40; i++) { await page.mouse.wheel(d * 60, 0); await page.waitForTimeout(16); }
results.scroll = stats(await take());

// 5. play for four seconds (the playhead and the picture move together)
const at = await time();
await take();
await page.getByRole("button", { name: /^Play/ }).first().click();
await page.waitForTimeout(4000);
results.play = stats(await take());
results.play.moved = +((await time()) - at).toFixed(1);

const dom = await page.evaluate(() => ({ nodes: document.getElementsByTagName("*").length, clips: document.querySelectorAll("[data-item-id]").length, picture: document.querySelector("iframe").contentDocument.getElementsByTagName("*").length }));
console.log(JSON.stringify({ project: pid, cpuSlowdown: slow, dom, ...results }, null, 1));
await browser.close();
