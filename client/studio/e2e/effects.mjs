// The Effects tab in the running editor (docs/plans/PLAN-EFFECTS.MD): every part shows its tiles, one click reaches the saved video. VT_URL=http://127.0.0.1:8771 node e2e/effects.mjs [out dir]
import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
import { base, chromePath } from "./common.mjs";
const out = process.argv[2] || "e2e/out/effects", pid = process.env.VT_PROJECT || "reference";
fs.mkdirSync(out, { recursive: true });
const api = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) }); return r.json(); };
await api("PUT", `/api/projects/${pid}/layers`, { doc: { v: 1, tracks: [], clips: [] } });
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const bad = [];
p.on("pageerror", (e) => bad.push(String(e).slice(0, 300)));
await p.addInitScript(() => { try { localStorage.setItem("vt-theme", "dark"); } catch {} });
await p.goto(`${base}/p/${pid}?tab=effects`, { waitUntil: "load" });
p.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 300)));
await p.waitForSelector(".fx-tile-pic > div", { timeout: 9000 }).catch(async (e) => { await p.screenshot({ path: `${out}/failed.png` }); console.log(bad.join("\n")); throw e; });
await p.keyboard.press("Escape");
const part = (n) => p.locator(".fx-parts button", { hasText: n }).click();
const tile = (n) => p.locator(".fx-tile", { has: p.locator(`.fx-tile-name:text-is("${n}")`) }).first().click();
const saved = async (ok, what) => { for (let i = 0; i < 30; i++) { const d = (await api("GET", `/api/projects/${pid}/layers`)).doc; if (ok(d)) return d; await p.waitForTimeout(200); } assert.fail(what + " was not saved"); };
for (const [n, f] of [["Ready-made", "templates"], ["Text", "looks"], ["Motion", "motion"], ["Cuts", "cuts"], ["Graphics", "graphics"], ["Picture", "picture"]]) {
  await part(n); await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/${f}.png` });
}
await part("Ready-made"); await tile("Shock opening");
const drawn = (x) => x.clips.filter((c) => c.type === "graphic" || c.type === "text");                    // its sounds are clips too
let d = await saved((x) => drawn(x).length === 3, "the template");
const row = (c) => d.tracks.findIndex((t) => t.id === c.track);
assert.ok(d.clips.filter((c) => c.type === "graphic").every((c) => row(c) > row(d.clips.find((x) => x.type === "text"))), "the words are above the effects");
await p.waitForTimeout(1500);                                     // the template is being shown: the playhead is moving
await part("Text"); await tile("Neon"); d = await saved((x) => x.clips.some((c) => c.look === "neon"), "the look"); assert.equal(drawn(d).length, 3, "the look went on the selected text");
await part("Motion"); await tile("Jelly"); await saved((x) => x.clips.some((c) => c.enter === "fx-jelly"), "the way in");
await p.locator(".fx-panel button", { hasText: "All along" }).click(); await tile("Heartbeat"); await saved((x) => x.clips.some((c) => c.loop === "heartbeat"), "the loop");
await part("Graphics"); await tile("Subscribe"); await saved((x) => x.clips.some((c) => c.preset === "subscribe"), "the graphic");
await part("Picture"); await tile("Old film"); await saved((x) => x.clips.some((c) => c.preset === "film"), "the picture effect");
{ const s = (await api("GET", `/api/projects/${pid}/layers`)).doc.clips.map((c) => c.start); assert.equal(Math.min(...s), Math.max(...s), "everything starts where the playhead was left"); }
await p.waitForTimeout(1600); await p.screenshot({ path: `${out}/applied.png` });
for (let i = 0; i < 40 && !(await p.getByRole("button", { name: /^play/i }).count()); i++) await p.waitForTimeout(250);
await p.waitForTimeout(300); await p.screenshot({ path: `${out}/after.png` });
await part("Cuts"); await p.locator(".fx-panel button", { hasText: "Mix them" }).click();
let plan; for (let i = 0; i < 30; i++) { plan = (await api("GET", `/api/projects/${pid}/scenes`)).plan; if (plan?.scenes.slice(1).every((s) => s.transition_effect?.startsWith("fx-"))) break; await p.waitForTimeout(200); }
assert.ok(plan.scenes.slice(1).every((s) => s.transition_effect?.startsWith("fx-")), "every scene has a cut");
assert.deepEqual(bad, []);
await b.close();
console.log("the Effects tab works");
