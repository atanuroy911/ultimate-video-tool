// The Sounds tab and the sounds an effect brings: one click puts a sound on the timeline, a ready-made moment comes with its own, and it can be left out.
// Scratch server only (it changes the project's layers).  VT_PROJECT=<id> node e2e/sound_library.mjs [folder for pictures]
import { chromium } from "playwright-core";
import { base, chromePath, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "reference"), out = process.argv[2];
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let fail = 0;
const check = (name, ok, extra = "") => { console.log(ok ? "  ok  " : "  FAIL", name, ok ? "" : extra); if (!ok) fail++; };
const saved = async () => (await fetch(`${base}/api/projects/${pid}/layers`)).json().then((r) => r.doc.clips);
const until = async (f) => { for (let i = 0; i < 40; i++) { const v = await f(); if (v) return v; await p.waitForTimeout(250); } return null; };

await p.goto(`${base}/p/${pid}?tab=sounds`, { waitUntil: "load" });
await p.locator(".snd-row").first().waitFor({ timeout: 15000 });
await p.keyboard.press("Escape");
check("every sound is listed", (await p.locator(".snd-row").count()) >= 60);
if (out) await p.screenshot({ path: `${out}/sounds.png` });
const boom = p.locator(".snd-row", { has: p.locator('.snd-name:text-is("Heartbeat")') });
await boom.locator(".snd-hear").click();
check("a sound can be heard first", await until(async () => (await boom.locator(".snd-hear").getAttribute("aria-pressed")) === "true"));
await p.getByRole("button", { name: "Add Heartbeat at the playhead" }).click();
check("one click puts it on the timeline", await until(async () => (await saved()).some((c) => c.type === "audio" && c.media.startsWith("heartbeat"))));
await p.getByRole("button", { name: "Add Click at the playhead", exact: true }).click();
check("even the shortest sound", await until(async () => (await saved()).some((c) => c.media?.startsWith("click"))));
await p.getByRole("searchbox", { name: "Search sounds" }).fill("whoosh");
check("the search narrows the list", (await p.locator(".snd-row").count()) < 12);

await p.getByRole("button", { name: "Effects", exact: true }).click();
await p.locator(".fx-tile").first().waitFor();
await p.locator(".fx-tile", { has: p.locator('.fx-tile-name:text-is("Big reveal")') }).first().click();
const three = await until(async () => { const c = (await saved()).filter((x) => x.type === "audio"); return c.length >= 4 && c; });
check("a ready-made moment brings its sounds", !!three, JSON.stringify((await saved()).map((c) => [c.type, c.media || c.preset, c.start])));
if (three) {
  const riser = three.find((c) => c.media.startsWith("riser")), hit = three.find((c) => c.media.startsWith("impact"));
  check("the hit lands when the build-up ends", Math.abs(riser.start + riser.dur - hit.start) < 0.05, JSON.stringify([riser, hit]));
}
if (out) { await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/effects_sound.png` }); }
await p.getByText("With its sound").click();
const before = (await saved()).length;
await p.locator(".fx-tile", { has: p.locator('.fx-tile-name:text-is("Party")') }).first().click();
const after = await until(async () => { const c = await saved(); return c.length > before && c; });
check("without its sound when asked", after && after.filter((c) => c.type === "audio").length === (three || []).length);
await p.getByRole("button", { name: /^Undo/ }).first().and(p.locator(":enabled")).waitFor();
await p.keyboard.press("Control+z");
check("one undo takes the whole moment away", await until(async () => (await saved()).length === before));
await b.close();
console.log(errors.length ? "ERRORS: " + errors.join(" | ") : "ERRORS: none");
process.exit(fail || errors.length ? 1 : 0);
