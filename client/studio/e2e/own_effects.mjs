// Layers saved as an effect of the person's own (docs/plans/PLAN-EFFECTS.MD): saved from the inspector, first in Ready-made, one click puts them in, removable.
// VT_URL=http://127.0.0.1:8771 node e2e/own_effects.mjs [out dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { base, chromePath } from "./common.mjs";
const out = process.argv[2] || "e2e/out/own", pid = process.env.VT_PROJECT || "reference";
fs.mkdirSync(out, { recursive: true });
const api = async (m, u, b) => (await fetch(base + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) })).json();
for (const x of await api("GET", "/api/effects/mine")) await api("DELETE", `/api/effects/mine/${x.id}`);
await api("PUT", `/api/projects/${pid}/layers`, { doc: { v: 1, tracks: [{ id: "v1", name: "Words", kind: "visual" }, { id: "v2", name: "Under", kind: "visual" }], clips: [
  { id: "a", track: "v1", type: "text", text: "Big news", look: "neon", enter: "fx-jelly", start: 2.4, dur: 2, style: { size: 0.12, color: "#ff3366" }, keyframes: [{ time: 2.4, x: 0.3, y: 0.3 }, { time: 4.4, x: 0.7, y: 0.3 }] },
  { id: "b", track: "v2", type: "graphic", preset: "subscribe", start: 2, dur: 3 }] } });
const DEFAULT = 15000;
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }), bad = [];
p.setDefaultTimeout(DEFAULT);
p.on("pageerror", (e) => bad.push(String(e).slice(0, 300)));
const layers = async (ok, what) => { for (let i = 0; i < 40; i++) { const d = (await api("GET", `/api/projects/${pid}/layers`)).doc; if (ok(d)) return d; await p.waitForTimeout(200); } assert.fail(what); };
try {
  await p.goto(`${base}/p/${pid}?tab=effects`);
  await p.getByText("To add your own").waitFor({ timeout: 12000 });
  await p.locator('.cc-timeline-clip[data-item-id="layer:a"]').click();
  await p.getByRole("button", { name: "Save to Effects" }).click();
  await p.getByText("With the other layer shown at the same time").waitFor();
  await p.getByRole("textbox", { name: "Name" }).fill("My news opener");
  await p.screenshot({ path: `${out}/save.png` });
  await p.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  const tile = p.locator(".fx-tile", { hasText: "My news opener" });
  await tile.waitFor(); await tile.hover(); await p.waitForTimeout(900);
  await p.screenshot({ path: `${out}/tile.png` });
  assert.doesNotMatch(await tile.innerText(), /No preview/, "the tile shows the effect");
  await p.keyboard.press("Escape");
  await tile.click();
  const d = await layers((x) => x.clips.length === 4, "the saved effect was not added");
  const fresh = d.clips.filter((c) => !["a", "b"].includes(c.id)), text = fresh.find((c) => c.type === "text"), sub = fresh.find((c) => c.type === "graphic");
  const row = (c) => d.tracks.findIndex((t) => t.id === c.track);
  assert.ok(row(text) < row(sub), "the words are above the graphic, as they were");
  assert.ok(Math.abs(text.start - sub.start - 0.4) < 0.01, "their distance in time is kept");
  assert.ok(Math.abs(text.keyframes[0].time - text.start) < 0.01, "its motion moved with it");
  assert.equal(text.style.color, "#ff3366"); assert.equal(text.look, "neon");
  await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/used.png` });
  await tile.hover(); await p.getByRole("button", { name: "Remove My news opener from your effects" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await tile.waitFor({ state: "detached" });
  assert.equal((await api("GET", "/api/effects/mine")).length, 0);
  assert.deepEqual(bad, []);
  console.log("own effects work");
} catch (e) { await p.screenshot({ path: `${out}/failed.png` }); console.log(bad.join("\n")); throw e; } finally { await b.close(); }
