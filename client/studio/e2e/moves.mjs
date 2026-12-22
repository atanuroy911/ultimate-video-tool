// The moves in the inspectors as moving pictures: a layer's way in, an element's, a scene's transition and camera move. VT_URL=... VT_PROJECT=... node e2e/moves.mjs [out dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { base, chromePath } from "./common.mjs";
const pid = process.env.VT_PROJECT || "reference", out = process.argv[2] || "e2e/out/moves"; fs.mkdirSync(out, { recursive: true });
const api = async (m, u, b) => (await fetch(base + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) })).json();
await api("PUT", `/api/projects/${pid}/layers`, { doc: { v: 1, tracks: [], clips: [] } });
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }), bad = [];
p.setDefaultTimeout(15000); p.on("pageerror", (e) => bad.push(String(e)));
const field = (n) => p.locator(".mv-field", { hasText: n }).locator("button"), panel = p.locator(".mv-panel");
const tile = (n) => panel.locator(".fx-tile", { has: p.locator(`.fx-tile-name:text-is("${n}")`) });
const drawn = () => p.waitForFunction(() => { const v = document.querySelector(".mv-list").getBoundingClientRect(); return [...document.querySelectorAll(".mv-panel .fx-tile-pic")].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > v.top && r.top < v.bottom; }).every((e) => e.childElementCount); });
const until = async (ask, ok, what) => { for (let i = 0; i < 40; i++) { if (ok(await ask())) return; await p.waitForTimeout(200); } assert.fail(what + " was not saved"); };
const layers = () => api("GET", `/api/projects/${pid}/layers`).then((r) => r.doc.clips), scenes = () => api("GET", `/api/projects/${pid}/scenes`).then((r) => r.plan.scenes);
try {
  await p.addInitScript(() => localStorage.setItem("vt.inspector.section.look", "1"));
  await p.goto(`${base}/p/${pid}?tab=effects`); await p.locator(".fx-tile").first().waitFor(); await p.keyboard.press("Escape");
  // a scene: its transition and its camera
  await p.getByRole("button", { name: "Scenes", exact: true }).or(p.getByRole("tab", { name: "Scenes", exact: true })).first().click();
  await p.locator("[data-scene]").nth(1).click();
  await field("Camera movement").scrollIntoViewIfNeeded(); await field("Camera movement").click(); await drawn();
  await tile("Slow push in").hover(); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/camera.png` });
  await tile("Slow push in").click(); await panel.waitFor({ state: "detached" });
  await until(scenes, (s) => s.some((x) => x.camera_move === "tension-camera-moves"), "the camera move");
  await field("Transition style").click(); await drawn(); await p.screenshot({ path: `${out}/transition.png` });
  await p.keyboard.press("Escape"); await panel.waitFor({ state: "detached" });
  assert.ok(await field("Transition style").evaluate((e) => e === document.activeElement), "Escape gives the focus back to the field");
  // an element of the scene
  await p.locator(".el-head", { hasText: "Number card" }).click(); await p.getByRole("button", { name: "Motion", exact: true }).or(p.getByRole("radio", { name: "Motion", exact: true })).or(p.getByRole("tab", { name: "Motion", exact: true })).first().click();
  await field("Comes in").click(); await drawn(); await panel.getByRole("searchbox").fill("circle"); await p.waitForTimeout(700); await p.screenshot({ path: `${out}/element.png` });
  await tile("Pencil circle").click(); await until(scenes, (s) => s.some((x) => x.elements.some((e) => e.entrance === "pencil-circle")), "the element's way in"); await p.waitForTimeout(3000); await p.screenshot({ path: `${out}/element-after.png` });
  // a layer
  await p.getByRole("button", { name: "Effects", exact: true }).or(p.getByRole("tab", { name: "Effects", exact: true })).first().click(); await p.locator(".fx-parts button", { hasText: "Text" }).click(); await p.locator(".fx-panel .fx-tile").first().click();
  await p.getByRole("tab", { name: "Motion", exact: true }).click();
  await field("Comes in").click(); await drawn(); await panel.getByRole("searchbox").fill("jelly"); assert.equal(await panel.locator(".fx-tile").count(), 1);
  await tile("Jelly").click(); await until(layers, (c) => c.some((x) => x.enter === "fx-jelly"), "the way in");
  await field("Goes out").click(); await drawn(); await p.screenshot({ path: `${out}/layer.png` }); await panel.locator(".fx-tile").nth(1).click(); await until(layers, (c) => c.some((x) => x.exit), "the way out");
  await field("Comes in").click(); await panel.getByRole("button", { name: "No motion" }).click(); await until(layers, (c) => c.every((x) => !x.enter), "no motion");
  assert.deepEqual(bad, []); console.log("the move pickers work");
} catch (e) { await p.screenshot({ path: `${out}/failed.png` }); console.log(bad.join("\n")); throw e; }
finally { await b.close(); }
