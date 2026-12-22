// Every preset of the effects library on one sheet per kind, for the eye (docs/plans/PLAN-EFFECTS.MD): node e2e/effects_sheet.mjs <folder with the runtime files> [kind] [fraction of its time]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";
const dir = process.argv[2], only = process.argv[3] || "", at = process.argv[4] ? +process.argv[4] : null;
const cat = JSON.parse(fs.readFileSync(path.join(dir, "effects.json"), "utf8"));
const url = (f) => pathToFileURL(path.join(dir, f)).href;
const b = await chromium.launch({ executablePath: chromePath(), headless: true });
const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
const bad = [];
page.on("pageerror", (e) => bad.push(String(e).slice(0, 200)));
for (const kind of ["looks", "entrances", "loop", "exit", "transitions", "cameras", "graphics", "effects"]) {
  if (only && only !== kind) continue;
  fs.writeFileSync(path.join(dir, `${kind}.html`), `<!doctype html><meta charset=utf-8><link rel=stylesheet href="${url("fonts.css")}"><link rel=stylesheet href="${url("vt-layers.css")}"><link rel=stylesheet href="${url("vt-fx.css")}">
<style>:root{--font-head:"Inter","Anek Bangla";--accent:#ff5a36;--accent2:#ffd400;--ink:#111}body{margin:8px;font:12px Inter;display:grid;grid-template-columns:repeat(7,1fr);gap:8px}.t{position:relative;height:114px;width:203px;overflow:hidden;background:#3a4152}</style><body><script>window.VTX={}</script>
${["gsap.min.js", "vt-motion.js", "vt-fx.js", "vt-graphics.js", "vt-keyframes.js", "vt-layers.js"].map((f) => `<script src="${url(f)}"></script>`).join("")}`);
  await page.goto(url(`${kind}.html`));
  const errs = await page.evaluate(async ({ items, kind, at }) => {
    const errs = [];
    for (const it of items) {
      const w = document.createElement("div"); w.innerHTML = `<div class=t></div>${it.id}`; document.body.appendChild(w);
      try { const d = window.VTX.fxDemo(kind, it, w.firstChild, 203, 114); d.tl.time(d.dur); d.tl.time(0); d.tl.time(at == null ? d.poster : at * d.dur); } catch (e) { errs.push(it.id + ": " + e.message); }
    }
    await document.fonts.ready; return errs;
  }, { items: cat[kind], kind, at });
  await page.waitForTimeout(400);
  if (errs.length) bad.push(...errs);
  await page.screenshot({ path: path.join(dir, `${kind}${at ?? ""}.png`), fullPage: true });
}
await b.close();
console.log(bad.length ? bad.join("\n") : "every preset draws");
