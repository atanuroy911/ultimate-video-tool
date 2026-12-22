// The star on an effect: first in its part, still there after a reload, gone when taken off. VT_URL=... VT_PROJECT=... node e2e/favourites.mjs [screenshot]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { base, chromePath } from "./common.mjs";
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }), bad = [];
p.setDefaultTimeout(15000);
p.on("pageerror", (e) => bad.push(String(e)));
const star = () => p.getByRole("button", { name: "3D gold title: favourite" }), group = p.locator(".fx-group", { hasText: "Favourites" });
try {
  await p.goto(`${base}/p/${process.env.VT_PROJECT || "reference"}?tab=effects`);
  await star().first().waitFor();
  assert.equal(await group.count(), 0, "nothing is starred at first");
  await p.locator(".fx-tile", { hasText: "3D gold title" }).hover(); await star().first().click();
  await group.waitFor(); assert.equal(await star().count(), 2, "it stays in its own group too");
  await p.waitForFunction(() => { const t = [...document.querySelectorAll(".fx-group .fx-tile-pic")].slice(0, 3); return t.length === 3 && t.every((e) => e.childElementCount); });   // the pictures are drawn, in both places
  await p.waitForTimeout(800); if (process.argv[2]) await p.screenshot({ path: process.argv[2] });
  await p.reload(); await group.waitFor();
  assert.equal(await star().first().getAttribute("aria-pressed"), "true");
  await star().first().click(); await group.waitFor({ state: "detached" });
  assert.deepEqual(bad, []); console.log("favourites work");
} finally { await b.close(); }
