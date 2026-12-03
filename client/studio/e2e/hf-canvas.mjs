// PLAN-ONE-EDITOR E1: HyperFrames' canvas handles (DomEditOverlay from @hyperframes/studio) on Video Tool's own preview, in our own editor.
// Click an element on our preview: HyperFrames' selection box appears (in its own shadow root, so neither stylesheet touches the other); drag it:
// the element's position in our plan changes, through our Inspector (undoable like any edit). The sample is put back at the end.
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix VT_SCENE=s2 node e2e/hf-canvas.mjs
import { chromium } from "playwright-core";
import { base, chromePath, showElement, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "c2-mix"), sid = process.env.VT_SCENE || "s2";          // the scene on screen when the editor opens
const ei = Number(process.env.VT_EL || 0);                                               // which element of the scene (E3 runs it on every kind)
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
const api = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return r.json().catch(() => null); }, [m, u, body]);
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
const plan0 = (await api("GET", `/api/projects/${pid}/scenes`)).plan;
const idx = plan0.scenes.findIndex((s) => s.id === sid);
const before = plan0.scenes[idx].elements[ei];
const putBack = () => api("PUT", `/api/projects/${pid}/scenes`, plan0).catch(() => {});   // the sample as it was, even when a step fails
try {

// go to the scene, then click its first element on the picture
await page.getByRole("group", { name: `Scene ${idx + 1}` }).click({ position: { x: 20, y: 12 } });
await page.waitForTimeout(2500);
await showElement(page, pid, sid, ei);                                  // the element in place, not still coming in
const frame = page.frameLocator('iframe[title="Video preview"]');
const el = frame.locator(`.scene[data-scene="${sid}"] .el[data-el="${ei}"]`);
await el.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
const box = await el.boundingBox();
check("the scene's element is on our preview", !!box, JSON.stringify(box));
if (!box) { await browser.close(); process.exit(1); }
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(1200);
const hfBox = page.locator(".hf-canvas .border-studio-accent").first();         // HyperFrames' selection chrome, inside its shadow root
check("HyperFrames' selection box appears on our preview", await hfBox.isVisible().catch(() => false));
check("our editor shows the element as selected", (await page.locator(".inspector").innerText().catch(() => "")).length > 0);
await page.screenshot({ path: "e2e/out/hf-canvas-selected.png" });

// drag it with HyperFrames' handle: the plan gets the new position
const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
await page.mouse.move(cx, cy);
await page.mouse.down();
for (let k = 1; k <= 10; k++) { await page.mouse.move(cx + 3 * k, cy + 4 * k); await page.waitForTimeout(25); }
await page.mouse.up();
await page.waitForTimeout(2500);
const after = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei];
check("a drag with HyperFrames' handle moves the element in our plan", after.x != null && after.y != null && (after.x !== before.x || after.y !== before.y),
  JSON.stringify({ before: [before.x, before.y], after: [after.x, after.y] }));
const pic = await page.locator('iframe[title="Video preview"]').boundingBox();       // the picture on screen: the element's place as a fraction of it
const want = [(cx - pic.x + 30) / pic.width, (cy - pic.y + 40) / pic.height];       // where the hand left it (30 px right, 40 px down)
check("it lands where the hand left it", Math.abs(after.x - want[0]) < 0.02 && Math.abs(after.y - want[1]) < 0.02,
  JSON.stringify({ want: want.map((v) => +v.toFixed(3)), got: [after.x, after.y] }));
// play a moment: the card is drawn at its new place by our own runtime (nothing of HyperFrames' temporary styles left on it)
await page.locator(".phone").press("Escape").catch(() => {});
await page.getByRole("button", { name: "Play" }).first().click();
await page.waitForTimeout(1500);
const pauseBtn = page.getByRole("button", { name: "Pause" }).first();
if (await pauseBtn.isVisible().catch(() => false)) await pauseBtn.click();          // at the video's last moment it has already stopped
await showElement(page, pid, sid, ei);                                  // drawn again by our runtime at the element's moment
const shown = await el.evaluate((n) => { let op = 1; for (let x = n; x && x.nodeType === 1; x = x.parentElement) op *= Number(getComputedStyle(x).opacity); const r = n.getBoundingClientRect(); return { op, x: r.left + r.width / 2, y: r.top + r.height / 2, left: n.getAttribute("style") || "" }; });
check("our runtime draws the moved card, visible, with no HyperFrames styles left on it", shown.op > 0.5 && !/--hf-studio/.test(shown.left), JSON.stringify(shown).slice(0, 160));
const lost = await page.getByText("These changes were not saved").isVisible().catch(() => false);
check("the editor does not say the change was lost", !lost, lost ? (await page.locator(".inspector").innerText().catch(() => "")).slice(0, 400).replace(/\s+/g, " ") : "");
await page.screenshot({ path: "e2e/out/hf-canvas-moved.png" });

// resize with HyperFrames' corner handle: the element's scale grows in our plan
await showElement(page, pid, sid, ei);                                  // back to the element (playing may have left a short scene)
const el2 = await el.boundingBox();
await page.mouse.click(el2.x + el2.width / 2, el2.y + el2.height / 2);
await page.waitForTimeout(1000);
const corners = page.locator('.hf-canvas div[style*="resize"]');
const nCorners = await corners.count();
check("HyperFrames shows resize corners on our element", nCorners > 0, `corners: ${nCorners}`);
check("no off-canvas markers for our runtime's own layers", !(await page.locator('.hf-canvas [aria-label^="Select off-canvas"]').first().isVisible().catch(() => false)));
const se = page.locator('.hf-canvas div[style*="nwse-resize"]').last();
const seBox = await se.boundingBox().catch(() => null);
const s0 = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei];
if (seBox) {
  const hx = seBox.x + seBox.width / 2, hy = seBox.y + seBox.height / 2;
  await page.mouse.move(hx, hy); await page.mouse.down();
  for (let k = 1; k <= 10; k++) { await page.mouse.move(hx + 4 * k, hy + 4 * k); await page.waitForTimeout(25); }
  await page.mouse.up();
  await page.waitForTimeout(2500);
}
const s1 = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei];
check("a corner drag makes the element bigger in our plan", (s1.scale ?? 1) > (s0.scale ?? 1) + 0.02, JSON.stringify({ before: s0.scale, after: s1.scale }));

// rotate with HyperFrames' rotate handle
const rot = page.locator('.hf-canvas [aria-label="Rotate selection"]').first();
const rBox = await rot.boundingBox().catch(() => null);
if (rBox) {
  const b = await el.boundingBox();
  const ox = b.x + b.width / 2, oy = b.y + b.height / 2, rx = rBox.x + rBox.width / 2, ry = rBox.y + rBox.height / 2;
  const r = Math.hypot(rx - ox, ry - oy), a0 = Math.atan2(ry - oy, rx - ox);
  await page.mouse.move(rx, ry); await page.mouse.down();
  for (let k = 1; k <= 10; k++) { const a = a0 + (k / 10) * (Math.PI / 6); await page.mouse.move(ox + r * Math.cos(a), oy + r * Math.sin(a)); await page.waitForTimeout(25); }
  await page.mouse.up();
  await page.waitForTimeout(2500);
}
const s2 = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei];
check("the rotate handle turns the element in our plan", Math.abs((s2.rotation ?? 0) - (s1.rotation ?? 0)) > 5, JSON.stringify({ before: s1.rotation, after: s2.rotation }));
await page.screenshot({ path: "e2e/out/hf-canvas-resized.png" });

// crop with HyperFrames' top edge: our element's crop (transform.crop, fractions of its box) gets a top cut; a second crop starts from the first
const cropOnce = async () => {
  const edge = page.locator('.hf-canvas [aria-label="Crop top"]').first();
  const eb = await edge.boundingBox().catch(() => null);
  if (!eb) return false;
  const ex = eb.x + eb.width / 2, ey = eb.y + eb.height / 2;
  await page.mouse.move(ex, ey); await page.mouse.down();
  for (let k = 1; k <= 8; k++) { await page.mouse.move(ex, ey + 2 * k); await page.waitForTimeout(25); }
  await page.mouse.up();
  await page.waitForTimeout(2500);
  return true;
};
check("HyperFrames' crop edge is offered", await cropOnce());
const c1 = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei].transform?.crop ?? [0, 0, 0, 0];
check("a crop drag cuts the element's top in our plan", c1[0] > 0.01 && c1[1] === 0 && c1[2] === 0 && c1[3] === 0, JSON.stringify(c1));
const b3 = await el.boundingBox();
await page.mouse.click(b3.x + b3.width / 2, b3.y + b3.height * 0.7);
await page.waitForTimeout(1200);
await cropOnce();
const c2 = (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei].transform?.crop ?? [0, 0, 0, 0];
check("a second crop starts where the first left it", c2[0] > c1[0] + 0.01, JSON.stringify({ first: c1[0], second: c2[0] }));
await page.screenshot({ path: "e2e/out/hf-canvas-cropped.png" });

} catch (e) { check("the test ran to the end", false, String(e).split("\n")[0] + " " + ((e.stack || "").match(/hf-canvas\.mjs:\d+/) || [""])[0]); }
await putBack();
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
console.log(errors.length ? "ERRORS:\n" + [...new Set(errors)].join("\n") : "ERRORS: none");
process.exit(fail ? 1 : 0);
