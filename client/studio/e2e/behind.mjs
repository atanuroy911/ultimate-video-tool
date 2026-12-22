// Words behind the person (vt/person_front.py): the switch in the layer inspector, the wait, and the picture. Needs a project whose scene shows a person.
// VT_URL=... VT_PROJECT=... node e2e/behind.mjs [out dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { base, chromePath } from "./common.mjs";
const pid = process.env.VT_PROJECT, out = process.argv[2] || "e2e/out/behind"; fs.mkdirSync(out, { recursive: true });
const api = async (m, u, b) => (await fetch(base + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) })).json();
await api("PUT", `/api/projects/${pid}/layers`, { doc: { v: 1, tracks: [{ id: "t1", kind: "visual" }], clips: [
  { id: "c1", track: "t1", type: "text", text: "WOW", start: 0.5, dur: 2, x: 0.5, y: 0.2, w: 1, style: { size: 0.34, color: "#ffe14d", weight: 900 } }] } });
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }), bad = [];
p.setDefaultTimeout(15000); p.on("pageerror", (e) => bad.push(String(e)));
try {
  await p.goto(`${base}/p/${pid}?t=1.2`);
  await p.locator('.cc-timeline-clip[data-item-id="layer:c1"]').click();
  await p.getByRole("tab", { name: "Position", exact: true }).click();
  const box = p.getByRole("checkbox", { name: "Behind the person" }).or(p.getByLabel("Behind the person")).first();
  await box.scrollIntoViewIfNeeded(); await box.click();
  await p.getByText("Finding the person in the picture").waitFor(); await p.screenshot({ path: `${out}/waiting.png` });
  await p.getByText("Finding the person in the picture").waitFor({ state: "detached", timeout: 90000 });
  assert.equal((await api("GET", `/api/projects/${pid}/layers`)).behind.c1, "ready");
  const frame = p.frameLocator("iframe").first();
  await frame.locator(".behind-layer [data-layer=c1]").waitFor({ state: "attached" }); assert.equal(await frame.locator(".layers-layer [data-layer=c1]").count(), 0);
  await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/behind.png` });
  await box.click();
  await frame.locator(".layers-layer [data-layer=c1]").waitFor({ state: "attached" });
  assert.deepEqual(bad, []); console.log("words go behind the person and come back");
} catch (e) { await p.screenshot({ path: `${out}/failed.png` }); console.log(bad.join("\n")); throw e; }
finally { await b.close(); }
