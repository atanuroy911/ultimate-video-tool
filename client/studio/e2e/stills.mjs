// The library's tiles are small stills: no player is kept for a clip and no picture at its full size (src/components/Still.tsx, PLAN-RUST R5).
// A file that cannot be drawn small is still shown. Needs ffmpeg.  VT_URL=... VT_PROJECT=reference node e2e/stills.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { base, chromePath } from "./common.mjs";

const pid = process.env.VT_PROJECT || "reference", dir = fs.mkdtempSync(path.join(os.tmpdir(), "vt-stills-"));
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { cond ? (pass++, console.log("  ok  ", name)) : (fail++, console.log("  FAIL", name, extra)); };
const added = [];
async function add(name, ...args) {
  const file = path.join(dir, name);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", ...args, file]);
  const form = new FormData(); form.append("file", new Blob([fs.readFileSync(file)]), name);
  const r = await fetch(`${base}/api/projects/${pid}/media`, { method: "POST", body: form });
  if (!r.ok) throw new Error(`${name}: ${r.status} ${await r.text()}`);
  added.push((await r.json()).id);
}
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
try {
  await add("still-clip.webm", "testsrc2=s=1080x1920:r=10:d=1", "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8");
  await add("still-photo.jpg", "testsrc2=s=3000x2000:d=1", "-frames:v", "1");
  await add("still-broken.jpg", "testsrc2=s=2000x2000:d=1", "-frames:v", "1");
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 }, serviceWorkers: "block" })).newPage();
  let refused = 0;
  await page.route(/still-broken/, (r) => (r.request().resourceType() === "fetch" ? (refused++, r.abort()) : r.continue()));      // the small copy fails, the file itself does not
  await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
  await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
  await page.getByRole("button", { name: "Media", exact: true }).first().click();
  const tile = (id) => page.locator(".wb-media-grid li", { hasText: id }).locator("img, video");
  const seen = async (id) => {
    const t = tile(id); await t.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => page.locator(".wb-media-grid li", { hasText: id }).scrollIntoViewIfNeeded());
    await t.waitFor({ timeout: 20000 });
    return t.evaluate(async (n) => { await n.decode?.().catch(() => {}); const c = document.createElement("canvas"); c.width = c.height = 8; const g = c.getContext("2d"); g.drawImage(n, 0, 0, 8, 8);
      return { tag: n.tagName, side: Math.max(n.naturalWidth || 0, n.naturalHeight || 0), shown: n.getBoundingClientRect().width, colours: new Set([...new Uint32Array(g.getImageData(0, 0, 8, 8).data.buffer)]).size }; });
  };
  const clip = await seen(added[0]), photo = await seen(added[1]), broken = await seen(added[2]);
  check("a clip is a small picture, not a player", clip.tag === "IMG" && clip.side > 0 && clip.side <= 640, JSON.stringify(clip));
  check("and shows what is in the clip", clip.colours > 3 && clip.shown > 40, JSON.stringify(clip));
  check("a big photo is a small picture too", photo.tag === "IMG" && photo.side > 0 && photo.side <= 640 && photo.colours > 3, JSON.stringify(photo));
  check("a photo that cannot be made small is shown as it is", refused > 0 && broken.side === 2000, JSON.stringify({ refused, ...broken }));
  await page.getByRole("button", { name: /Open the media bin/ }).click();
  const bin = page.locator(".media-grid .media-card", { hasText: added[0] }).locator("img, video");
  await bin.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await bin.waitFor({ timeout: 20000 });
  check("the media bin shows it the same way", (await bin.evaluate((n) => n.tagName)) === "IMG");
  check("no player is left open for the library", (await page.locator(".wb-media-grid video, .media-grid video").count()) === 0);
} finally {
  await browser.close();
  for (const id of added) await fetch(`${base}/api/projects/${pid}/media/${id}`, { method: "DELETE" });
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
