// PLAN-ONE-EDITOR E4: HyperFrames' animation section (in its Design panel) edits our element's motion points. The card gets two points; in the
// section: one ease for all (a GSAP ease our points now keep), a longer motion, a value where it ends, a point removed and the whole motion
// removed; each lands in the plan, our own Motion tab shows the same points, and nothing in the section does nothing. The sample is put back.
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix VT_SCENE=s2 node e2e/hf-motion.mjs
import { chromium } from "playwright-core";
import { base, chromePath, showElement, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "c2-mix"), sid = process.env.VT_SCENE || "s2";
const ei = Number(process.env.VT_EL || 0);
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const page = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
const api = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return r.json().catch(() => null); }, [m, u, body]);
await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
const plan0 = (await api("GET", `/api/projects/${pid}/scenes`)).plan;
const idx = plan0.scenes.findIndex((s) => s.id === sid);
const pointsOf = async () => (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei].keyframes ?? [];
const panel = page.locator(".hf-design");
/** the section's number field showing this value (fields have no names; values are what the person reads) */
const field = async (value) => {
  for (const f of await panel.locator('input[title="Scroll or use Arrow keys to adjust"]').all()) if ((await f.inputValue()) === value) return f;
  return null;
};
const type = async (f, v) => { await f.click(); await f.fill(v); await f.press("Enter"); await page.waitForTimeout(2500); };

try {
  const plan = structuredClone(plan0);
  plan.scenes[idx].elements[ei].keyframes = [
    { time: 1, x: 0.3, y: 0.4, scale: 1, rotation: 0, opacity: 0.2, ease: "smooth" },
    { time: 2.5, x: 0.5, y: 0.4, scale: 1.2, rotation: 10, opacity: 1, ease: "out" },
  ];
  await api("PUT", `/api/projects/${pid}/scenes`, plan);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
  await page.getByRole("group", { name: `Scene ${idx + 1}` }).click({ position: { x: 20, y: 12 } });
  await page.waitForTimeout(2000);
  await showElement(page, pid, sid, ei);
  const el = page.frameLocator('iframe[title="Video preview"]').locator(`.scene[data-scene="${sid}"] .el[data-el="${ei}"]`);
  const b = await el.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(1200);
  const card = page.locator(".el-card.picked");
  await card.getByRole("button", { name: "Design", exact: true }).click();
  await panel.getByRole("button", { name: /^Motion/ }).click({ timeout: 15000 });
  await page.waitForTimeout(800);
  check("the animation section shows our motion as one effect, its length and its eases", await panel.locator('select[aria-label="Apply one ease to all segments"]').isVisible().catch(() => false)
    && !!(await field("1.5")));
  const offered = async (what) => panel.locator(`[aria-label="${what}"], [title="${what}"]`).first().isVisible().catch(() => false);
  check("its controls are there, and those that would do nothing for our points are not",
    await offered("Remove this animation") && await offered("Apply one ease to all segments")
    && !(await offered("Remove Move X")) && !(await offered("Add another animated property to this effect")) && !(await offered("Add a new animation effect to this element")));
  await page.screenshot({ path: "e2e/out/hf-motion.png" });

  await panel.locator('select[aria-label="Apply one ease to all segments"]').selectOption("back.out");
  await page.waitForTimeout(2500);
  const p1 = await pointsOf();
  check("one ease for all: a GSAP ease, kept by name", p1.length === 2 && p1.every((p) => p.ease === "back.out"), JSON.stringify(p1.map((p) => p.ease)));

  const len = await field("1.5");
  if (len) await type(len, "3");
  const p2 = await pointsOf();
  check("a longer motion: the points keep their places in it", p2.length === 2 && p2[0].time === 1 && p2[1].time === 4, JSON.stringify(p2.map((p) => p.time)));

  const sc = await field("1.2");
  if (sc) await type(sc, "1.5");
  const p3 = await pointsOf();
  check("a value where it ends: the last point's size", p3[1]?.scale === 1.5 && p3[0]?.scale === 1, JSON.stringify(p3.map((p) => p.scale)));

  const op = await field("100");
  if (op) await type(op, "60");
  const p4 = await pointsOf();
  check("opacity shown in percent is kept as a fraction", Math.abs((p4[1]?.opacity ?? 0) - 0.6) < 0.001, JSON.stringify(p4.map((p) => p.opacity)));

  // its Arc motion: the way to the second point bends (our points' curve; the runtime draws it on the curve)
  const arc = panel.locator('[aria-label="Arc motion"]');
  check("the Arc motion switch is offered, its auto-rotate is not", await arc.isVisible().catch(() => false)
    && !(await panel.locator('[aria-label="Auto-rotate along path"]').isVisible().catch(() => false)));
  await arc.click();
  await page.waitForTimeout(2500);
  const pa = await pointsOf();
  check("Arc motion on bends the way gently", pa[0].curve === 0 && pa[1].curve === 1, JSON.stringify(pa.map((p) => p.curve)));
  const sl = panel.locator('input[type="range"]').last();
  if (await sl.isVisible().catch(() => false)) { await sl.focus(); for (let k = 0; k < 5; k++) await sl.press("ArrowRight"); await sl.press("Enter").catch(() => {}); await page.mouse.click(5, 5); }
  await page.waitForTimeout(2500);
  const pb = await pointsOf();
  check("its curviness slider sets the bend", (pb[1].curve ?? 0) > 1, JSON.stringify(pb.map((p) => p.curve)));

  await card.getByRole("button", { name: "Motion", exact: true }).click();
  await page.waitForTimeout(600);
  const ours = await card.locator(".motion-editor").innerText().catch(() => "");
  check("our own Motion tab shows the same two points and the curve set in the panel", (await card.locator(".motion-points button").count()) === 2
    && (await card.locator(".motion-editor select").first().inputValue().catch(() => "")) === "back.out", ours.slice(0, 120).replace(/\s+/g, " "));

  await card.getByRole("button", { name: "Design", exact: true }).click();
  await page.waitForTimeout(800);
  const remove = panel.locator('button[title="Remove this animation"]');   // its name is "Remove"; what it removes is in its tooltip
  if (!(await remove.isVisible().catch(() => false))) await panel.getByRole("button", { name: /^Motion/ }).click().catch(() => {});
  await remove.click();
  await page.waitForTimeout(2500);
  check("removing the animation removes our points", (await pointsOf()).length === 0);
  const add = panel.locator('[aria-label="Add a new animation effect to this element"], [title="Add a new animation effect to this element"]').first();
  if (!(await add.isVisible().catch(() => false))) await panel.getByRole("button", { name: /^Motion/ }).click().catch(() => {});
  await add.click();
  await page.waitForTimeout(600);
  await panel.getByRole("button", { name: "Animate In", exact: true }).click();   // it asks which kind of effect
  await page.waitForTimeout(2500);
  const p5 = await pointsOf();
  check("with no motion, Add effect → Animate In: from invisible to the element as it is, over a second", p5.length === 2 && Math.abs(p5[1].time - p5[0].time - 1) < 0.01
    && p5[0].opacity === 0 && p5[1].opacity === 1, JSON.stringify(p5.map((p) => [p.time, p.opacity])));
  check("no save failed", !(await page.getByText("These changes were not saved").isVisible().catch(() => false)));
} catch (e) { await page.screenshot({ path: "e2e/out/hf-motion-failed.png" }).catch(() => {}); check("the test ran to the end", false, String(e).split("\n")[0]); } finally {
  await api("PUT", `/api/projects/${pid}/scenes`, plan0);           // the sample as it was
  await browser.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
console.log(errors.length ? "ERRORS:\n" + [...new Set(errors)].join("\n") : "ERRORS: none");
process.exit(fail ? 1 : 0);
