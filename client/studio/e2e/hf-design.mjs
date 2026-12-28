// PLAN-ONE-EDITOR E1: HyperFrames' Design panel (PropertyPanel from @hyperframes/studio) in our Inspector's Design tab. What it sets lands in the
// element's own fields (blend) or its checked design looks (rounded corners, shadow), and our runtime draws them. The sample is put back at the end.
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix VT_SCENE=s2 node e2e/hf-design.mjs
import { chromium } from "playwright-core";
import { base, chromePath, showElement, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "c2-mix"), sid = process.env.VT_SCENE || "s2";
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
const elOf = async () => (await api("GET", `/api/projects/${pid}/scenes`)).plan.scenes[idx].elements[ei];

try {
  await page.getByRole("group", { name: `Scene ${idx + 1}` }).click({ position: { x: 20, y: 12 } });
  await page.waitForTimeout(2500);
  await showElement(page, pid, sid, ei);                                  // the element in place, not still coming in
  const el = page.frameLocator('iframe[title="Video preview"]').locator(`.scene[data-scene="${sid}"] .el[data-el="${ei}"]`);
  const b = await el.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(1200);
  const card = page.locator(".el-card.picked");
  await card.getByRole("button", { name: "Design", exact: true }).click();
  const panel = page.locator(".hf-design");
  await panel.locator('select[aria-label="Blend"], button:has-text("Style")').first().waitFor({ timeout: 15000 }).catch(() => {});
  if (!(await panel.locator('select[aria-label="Blend"]').isVisible().catch(() => false)))   // a part with text opens on its Text section, Style closed
    await panel.getByRole("button", { name: /^Style/ }).click().catch(() => {});
  await panel.locator('select[aria-label="Blend"]').waitFor({ timeout: 5000 }).catch(() => {});
  check("a part's text is edited in its Content tab, not in a dead text box here", !(await panel.locator("textarea").isVisible().catch(() => false)));
  const opened = await panel.locator('select[aria-label="Blend"]').isVisible().catch(() => false);
  check("HyperFrames' Design panel opens in our Inspector for the picked part", opened, opened ? "" : (await card.innerText().catch(() => "no picked card")).slice(0, 160).replace(/\s+/g, " "));
  if (!opened) { await page.screenshot({ path: "e2e/out/hf-design-missing.png" }); throw new Error("no Design panel"); }
  const tabs = await card.locator(".seg").boundingBox(), cardBox = await card.boundingBox();
  check("the card's five tabs fit inside it", tabs && cardBox && tabs.x + tabs.width <= cardBox.x + cardBox.width + 1, JSON.stringify({ tabs, cardBox }).slice(0, 120));
  check("its technical header (element tag, copy, clear) is not shown", !(await panel.getByRole("button", { name: "Clear selection" }).isVisible().catch(() => false)));

  // the picture is drawn anew after a change, and on a slow computer the part is off it for seconds: the new data comes late and the part later still.
  // The panel must find it again, still in Style.
  const late = (r) => setTimeout(() => r.continue().catch(() => {}), 6000);
  await page.route(/\/composition\/.*data\.json/, late);
  await el.evaluate((n) => { const p = n.parentNode, next = n.nextSibling, fresh = n.cloneNode(true); n.remove(); setTimeout(() => p.insertBefore(fresh, next), 7000); });
  await panel.locator('select[aria-label="Blend"]').selectOption("screen");
  await page.waitForTimeout(2500);
  check("Blend sets the element's own blend", (await elOf()).transform?.blend === "screen", JSON.stringify((await elOf()).transform));

  await page.waitForTimeout(8000);
  await page.unroute(/\/composition\/.*data\.json/, late);
  check("the panel is still on its part and section after a slow redraw", await panel.locator('select[aria-label="Shadow"]').isVisible().catch(() => false), (await panel.locator("div").first().innerText().catch(() => "")).slice(0, 120).replace(/\s+/g, " "));

  const radius = panel.locator("input").nth(1);                 // the corner radius ("All")
  await radius.click(); await radius.fill("24"); await radius.press("Enter");
  await page.waitForTimeout(2500);
  const r1 = await elOf();
  check("Corner radius becomes a design look on the element", /^24(px)?$/.test(r1.css?.["border-radius"] ?? ""), JSON.stringify(r1.css));

  await panel.locator('select[aria-label="Shadow"]').selectOption({ index: 1 });
  await page.waitForTimeout(2500);
  const r2 = await elOf();
  check("Shadow becomes a design look and keeps the corner radius", !!r2.css?.["box-shadow"] && !!r2.css?.["border-radius"], JSON.stringify(r2.css).slice(0, 160));

  const drawn = await el.evaluate((n) => ({ radius: getComputedStyle(n).borderTopLeftRadius, shadow: getComputedStyle(n).boxShadow, blend: getComputedStyle(n.closest(".free-position") ?? n).mixBlendMode }));
  check("our runtime draws them on the element", drawn.radius === "24px" && drawn.shadow !== "none" && drawn.blend === "screen", JSON.stringify(drawn).slice(0, 160));
  check("the panel shows the blend the element has", (await panel.locator('select[aria-label="Blend"]').inputValue().catch(() => "")) === "screen");
  check("no save failed", !(await page.getByText("These changes were not saved").isVisible().catch(() => false)));

  // Layout's X: an offset in the element's own units, so the element moves on the picture by that much at the size it is drawn (a fitted one less)
  const where = () => el.evaluate((n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, k: r.width / (n.offsetWidth || r.width) }; });   // the element itself is not turned here, so its drawn width over its own is the scale around it
  const w0 = await where();
  await panel.getByRole("button", { name: /^Layout/ }).click().catch(() => {});
  const xField = panel.locator('input[title="Scroll or use Arrow keys to adjust"]').first();
  await xField.click(); await xField.fill("50"); await xField.press("Enter");
  await page.waitForTimeout(2500);
  const w1 = await where();
  check("Layout's X moves it on the picture by that offset at its drawn size", Math.abs((w1.x - w0.x) - 50 * w0.k) < 3, JSON.stringify({ moved: +(w1.x - w0.x).toFixed(1), want: +(50 * w0.k).toFixed(1) }));
  await page.screenshot({ path: "e2e/out/hf-design.png" });
} catch (e) { check("the test ran to the end", false, String(e).split("\n")[0]); } finally {
  await api("PUT", `/api/projects/${pid}/scenes`, plan0);           // the sample as it was
  await browser.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
console.log(errors.length ? "ERRORS:\n" + [...new Set(errors)].join("\n") : "ERRORS: none");
process.exit(fail ? 1 : 0);
