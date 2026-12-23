// A frame inside a page smooths edges a fraction of a pixel differently, so areas of 8 x 8 pixels are compared, not single ones: something missing or moved shows, an edge does not.
// The editor's preview leaves scenes and captions that are away from the playhead out of the drawing work (vt.js leaveOut). The picture must stay exactly what
// the page draws without that, which is what an export draws: both are photographed at the same moments, in jumps forwards and backwards.
//   node e2e/preview_same.mjs <folder with a composition's index.html> [moments, 40] [--broken: leaves everything out, to see this check fail]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";

const dir = path.resolve(process.argv[2]), count = Number(process.argv.slice(3).find((a) => /^\d+$/.test(a)) || 40);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2" };
const D = JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8")), { width, height } = D.format;
const server = http.createServer((q, r) => {
  const name = decodeURIComponent(q.url.split("?")[0]);
  if (name === "/host") { r.setHeader("content-type", "text/html"); r.end(`<body style="margin:0"><iframe src="/index.html" style="border:0;display:block;width:${width}px;height:${height}px"></iframe></body>`); return; }
  const f = path.join(dir, name);
  if (!f.startsWith(dir) || !fs.existsSync(f)) { r.statusCode = 404; r.end(); return; }
  r.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream");
  fs.createReadStream(f).pipe(r);
}).listen(0, "127.0.0.1");
await new Promise((k) => server.once("listening", k));
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
let failed = 0, worst = 0;
try {
  const url = `http://127.0.0.1:${server.address().port}`, open = async (at) => { const p = await browser.newPage({ viewport: { width, height } }); await p.goto(url + at); return p; };
  const [plain, host] = await Promise.all([open("/index.html"), open("/host")]);
  const framed = host.frames().find((f) => f !== host.mainFrame());
  for (const f of [plain, framed]) await f.waitForFunction(() => window.__vt?.duration > 0 && window.__guardDone);
  // inside scenes, right at the cuts (a transition shows two scenes), and in no order: a jump must not depend on where the playhead was
  const starts = D.scenes.map((s) => s.start), moments = Array.from({ length: count }, (_, i) => {
    const k = Math.floor((((i * 0.6180339887) % 1)) * starts.length);
    return Math.min(D.duration - 0.05, i % 2 ? starts[k] + [0.02, 0.12, 0.3, 0.5][(i >> 1) % 4] : (D.scenes[k].start + D.scenes[k].end) / 2);
  });
  const judge = await browser.newPage();
  const apart = (a, b) => judge.evaluate(async ([a, b, w, h]) => {
    const small = async (d) => { const i = new Image(); i.src = "data:image/png;base64," + d; await i.decode(); const c = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }); c.drawImage(i, 0, 0); return c.getImageData(0, 0, w, h).data; };
    const [x, y] = await Promise.all([small(a), small(b)]);
    let worst = 0;
    for (let by = 0; by + 8 <= h; by += 8) for (let bx = 0; bx + 8 <= w; bx += 8) for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const at = ((by + j) * w + bx + i) * 4 + c; sum += x[at] - y[at]; }
      worst = Math.max(worst, Math.abs(sum) / 64);
    }
    return worst;
  }, [a.toString("base64"), b.toString("base64"), width, height]);
  if (process.argv.includes("--broken")) await framed.addStyleTag({ content: ".scene { visibility: hidden !important }" });
  for (const t of moments) {
    const [a, b] = await Promise.all([[plain, plain], [host, framed]].map(async ([page, f]) => { await f.evaluate((t) => window.__vt.seek(t), t); return page.screenshot(); }));
    const d = a.equals(b) ? 0 : await apart(a, b);
    worst = Math.max(worst, d);
    if (d > 16) { failed++; const at = path.join(dir, `differs-${t.toFixed(2)}`); fs.writeFileSync(at + "-plain.png", a); fs.writeFileSync(at + "-preview.png", b); console.log("FAIL", t.toFixed(2), d.toFixed(1), at); }
  }
  const [away, all] = await framed.evaluate(() => [document.querySelectorAll(".vt-away").length, document.querySelectorAll("#root .scene, #root .cap").length]);
  console.log(`${away} of ${all} scenes and captions left out at the last moment`);
  if (!away || (await plain.locator(".vt-away").count())) { failed++; console.log("FAIL: only the preview may leave scenes out, and it must"); }
  console.log(`${moments.length - failed} passed, ${failed} failed; largest difference of an area ${worst.toFixed(1)} of 255`);
} finally { await browser.close(); server.close(); }
process.exit(failed ? 1 : 0);
