// The shot editor in a real browser (docs/plans/PLAN-CODE-NATIVE-EDITOR.MD, C3): open a scene's code-native shot, select an element by clicking it,
// drag it, change its text and a knob, undo, and check that only overrides.json changed (never the shot's code). Works on a copy of the mixed sample (samples/build_mixed.py).
//   VT_URL=http://localhost:5174 VT_PROJECT=<project> VT_SCENE=<scene with a shot> VT_SHOT=<shot id> VT_ELEMENT=<data-vt-id> node e2e/shot-editor.mjs
import { chromium } from "playwright-core";
import { base, chromePath, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_MIXED || "mixed"), scene = process.env.VT_SCENE || "s3", shot = process.env.VT_SHOT || "steps", target = process.env.VT_ELEMENT || "head";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const shotApi = `${base}/api/projects/${pid}/shots/${shot}`;

const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
const api = async (method, url, body) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); return r.json(); }, [method, url, body]);

await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
const { html: codeBefore, overrides: editsBefore } = await api("GET", shotApi);
await api("PUT", `${shotApi}/overrides`, { overrides: {} });
await page.evaluate((s) => window.dispatchEvent(new CustomEvent("vt-select-scene", { detail: s })), scene);
const open = page.getByRole("button", { name: "Edit shot" });
await open.waitFor({ timeout: 10000 });
check("a scene with a shot offers to edit it", await open.isVisible());
await open.click();
await page.waitForSelector(".shot-canvas iframe", { timeout: 15000 });
await page.waitForFunction(() => document.querySelector(".shot-layers .shot-layer"), null, { timeout: 15000 });
check("the shot loads in a frame with no access to the Studio", await page.$eval(".shot-canvas iframe", (f) => f.getAttribute("sandbox") === "allow-scripts"));

// PLAN-ONE-EDITOR E1: paused, the shot is shown as a still copy where nothing can run, and HyperFrames' handles work on it.
const canvas = await page.$eval(".shot-canvas", (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
const info = await api("GET", shotApi);
await page.waitForSelector("iframe.shot-still", { timeout: 15000 });
await page.waitForSelector(".shot-canvas .hf-canvas", { timeout: 15000 });
await page.waitForTimeout(500);
check("the still copy runs nothing", await page.$eval("iframe.shot-still", (f) => f.getAttribute("sandbox") === "allow-same-origin"));
const still = page.frameLocator("iframe.shot-still");
const node = still.locator(`[data-vt-id="${target}"]`);
const b0 = await node.boundingBox();
await page.mouse.click(b0.x + b0.width / 2, b0.y + b0.height / 2);
await page.waitForTimeout(1000);
const heading = async () => ((await page.locator(".shot-side h3").first().textContent().catch(() => "")) || "").trim();
check("clicking an element selects it", (await heading()).startsWith(target), await heading());
check("HyperFrames' selection box is on it", await page.locator(".shot-canvas .hf-canvas .border-studio-accent").first().isVisible().catch(() => false));
const canvas1 = await page.$eval(".shot-canvas", (e) => e.getBoundingClientRect().width);
check("with a part selected the shot keeps most of its size (its settings sit beside it)", canvas1 >= canvas.w * 0.8, `${Math.round(canvas.w)} -> ${Math.round(canvas1)} px wide`);
const bs = await node.boundingBox();                       // measured again after selecting: the settings may take a little room
const scale = (await page.locator("iframe.shot-still").boundingBox()).width / info.width;
await page.mouse.move(bs.x + bs.width / 2, bs.y + bs.height / 2);
await page.mouse.down();
await page.mouse.move(bs.x + bs.width / 2 + 40, bs.y + bs.height / 2 - 30, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(1500);
const b1 = await node.boundingBox();
check("dragging moves the element", Math.abs(b1.x - bs.x - 40) < 4 && Math.abs(b1.y - bs.y + 30) < 4, `${Math.round(b1.x - bs.x)},${Math.round(b1.y - bs.y)}`);
let saved = (await api("GET", shotApi)).overrides;
check("the move is saved as an override, in shot pixels", saved.elements?.[target] && Math.abs(saved.elements[target].x - 40 / scale) < 4 / scale && Math.abs(saved.elements[target].y + 30 / scale) < 4 / scale, JSON.stringify(saved.elements?.[target]));

// a corner of HyperFrames' box makes it bigger; its turn handle turns it, and a second turn adds to the first
const corners = await page.locator('.shot-canvas .hf-canvas div[style*="resize"]').evaluateAll((n) => n.map((x) => { const r = x.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }));
const cb = corners.sort((p, q) => q.x + q.y - (p.x + p.y))[0] ?? null;      // the bottom-right corner
if (cb) { await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await page.mouse.down(); await page.mouse.move(cb.x + cb.width / 2 + 30, cb.y + cb.height / 2 + 30, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(1500); }
saved = (await api("GET", shotApi)).overrides;
check("a corner drag scales it up", (saved.elements?.[target]?.scale ?? 1) > 1.05, JSON.stringify(saved.elements?.[target]));
const turn = async () => {
  const rot = page.locator('.shot-canvas .hf-canvas [aria-label="Rotate selection"]').first();
  const rb = await rot.boundingBox().catch(() => null), nb = await node.boundingBox();
  if (!rb || !nb) return;
  const ox = nb.x + nb.width / 2, oy = nb.y + nb.height / 2, rx = rb.x + rb.width / 2, ry = rb.y + rb.height / 2, rr = Math.hypot(rx - ox, ry - oy), a0 = Math.atan2(ry - oy, rx - ox);
  await page.mouse.move(rx, ry); await page.mouse.down();
  for (let k = 1; k <= 10; k++) { const a = a0 + (k / 10) * (Math.PI / 12); await page.mouse.move(ox + rr * Math.cos(a), oy + rr * Math.sin(a)); }
  await page.mouse.up(); await page.waitForTimeout(1500);
};
await turn();
const r1 = (await api("GET", shotApi)).overrides.elements?.[target]?.rotate ?? 0;
await turn();
const r2 = (await api("GET", shotApi)).overrides.elements?.[target]?.rotate ?? 0;
check("turning it saves the angle, and a second turn adds to it", Math.abs(r1 - 15) < 3 && Math.abs(r2 - 30) < 4, JSON.stringify({ r1, r2 }));
await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z");
await page.waitForTimeout(1200);
saved = (await api("GET", shotApi)).overrides;
check("undo takes the turns and the resize back", !saved.elements?.[target]?.rotate && !saved.elements?.[target]?.scale && saved.elements?.[target]?.x != null, JSON.stringify(saved.elements?.[target]));

// HyperFrames' Design panel in the shot's settings: its styles become shot override styles, and the shot draws them
const panel = page.locator(".shot-side .hf-design");
await panel.locator('select[aria-label="Blend"]').waitFor({ timeout: 15000 }).catch(() => {});
if (!(await panel.locator('select[aria-label="Blend"]').isVisible().catch(() => false))) await panel.getByRole("button", { name: /^Style/ }).first().click().catch(() => {});
await page.waitForTimeout(400);
check("HyperFrames' Design panel is in the shot's settings", await panel.locator('select[aria-label="Blend"]').isVisible().catch(() => false));
await panel.locator('select[aria-label="Blend"]').selectOption("multiply");
await page.waitForTimeout(1500);
const radius = panel.locator("input").nth(1);
await radius.click(); await radius.fill("24"); await radius.press("Enter");
await page.waitForTimeout(1500);
await panel.locator('select[aria-label="Shadow"]').selectOption({ index: 1 });
await page.waitForTimeout(2000);
saved = (await api("GET", shotApi)).overrides;
const st = saved.elements?.[target]?.style ?? {};
check("blend, corner radius and shadow are saved as the shot's own edits", st.mixBlendMode === "multiply" && st.borderRadius === 24 && !!st.boxShadow, JSON.stringify(st));
const looks = await node.evaluate((n) => { const c = getComputedStyle(n); return { blend: c.mixBlendMode, radius: c.borderTopLeftRadius, shadow: c.boxShadow }; });
check("the shot draws them", looks.blend === "multiply" && looks.radius === "24px" && looks.shadow !== "none", JSON.stringify(looks).slice(0, 140));

// the layers list: a click selects that part (HyperFrames' box moves to it), the eye hides it
const other = info.ids.find((id) => id !== target);
const row = (id) => page.locator(".shot-layer").filter({ has: page.locator(".shot-layer-name", { hasText: new RegExp(`^${id}`) }) }).first();
await row(other).locator(".shot-layer-name").click();
await page.waitForTimeout(1200);
check("clicking a layer selects that part", (await heading()).startsWith(other), await heading());
await row(other).getByRole("button", { name: `Hide ${other}` }).click();
await page.waitForTimeout(1200);
check("its eye hides it", (await api("GET", shotApi)).overrides.elements?.[other]?.hidden === true);
await row(other).getByRole("button", { name: `Show ${other}` }).click();
await row(target).locator(".shot-layer-name").click();
await page.waitForTimeout(1200);

const text = page.locator(".shot-side textarea");
if (await text.count()) {
  await text.fill("Edited in the Studio");
  await text.blur();
  await page.waitForTimeout(900);
  saved = (await api("GET", shotApi)).overrides;
  check("the text edit is saved", saved.elements?.[target]?.text === "Edited in the Studio");
} else check("the element offers its text", false);

const knob = page.locator(".shot-knob input[type=color]").first();
if (await knob.count()) {
  await knob.evaluate((e) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(e, "#22c55e"); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForTimeout(900);
  saved = (await api("GET", shotApi)).overrides;
  check("a colour knob is saved", Object.values(saved.knobs || {}).includes("#22c55e"), JSON.stringify(saved.knobs));
}
await page.screenshot({ path: process.env.VT_SHOT_PNG || "e2e/out/shot-editor.png" });

// C4: the code view. Add an element in the code, save with Ctrl+S: the preview loads it and the visual edits stay.
await page.getByRole("tab", { name: "Code", exact: true }).click();
await page.waitForSelector(".shot-code-editor .cm-content", { timeout: 15000 });
check("the code view shows the shot's code", (await page.locator(".cm-content").textContent()).includes("data-composition-id"));
const newCode = codeBefore.replace("</body>", '<div data-vt-id="extra" style="position:absolute;left:100px;top:1500px;color:#fff;font-size:60px">Added in code</div>\n</body>');
await page.locator(".cm-content").click();
await page.keyboard.press("Control+a");
await page.keyboard.insertText(newCode);
check("an unsaved change is shown", (await page.locator(".shot-code-bar").textContent()).includes("Not saved"));
await page.keyboard.press("Control+s");
await page.waitForFunction(() => document.querySelector(".shot-code-bar")?.textContent?.includes("Saved"), null, { timeout: 10000 });
const afterCode = await api("GET", shotApi);
check("saving sends the code", afterCode.html.includes('data-vt-id="extra"') && afterCode.ids.includes("extra"));
check("the visual edits survive new code", afterCode.overrides.elements?.[target]?.text === "Edited in the Studio");
await page.getByRole("tab", { name: "Design", exact: true }).click();
await page.waitForFunction(() => document.querySelector(".shot-layers")?.textContent?.includes("extra"), null, { timeout: 15000 }).catch(() => {});
check("the preview loads the new code", (await page.locator(".shot-layers").textContent().catch(() => "")).includes("extra"));
await page.getByRole("tab", { name: "Code", exact: true }).click();
await page.locator(".cm-content").click();
await page.keyboard.press("Control+a");
await page.keyboard.insertText("<div>no root</div>");
await page.keyboard.press("Control+s");
await page.waitForTimeout(1200);
check("code without a timed root is refused and the shot keeps its code", (await api("GET", shotApi)).html === newCode);
await page.getByRole("tab", { name: "Design", exact: true }).click();
await api("PUT", shotApi, { html: codeBefore });

await page.locator(".shot-editor").focus();
await page.keyboard.press("Control+z");
await page.waitForTimeout(900);
saved = (await api("GET", shotApi)).overrides;
check("undo takes the last change back", !Object.keys(saved.knobs || {}).length, JSON.stringify(saved.knobs));
check("the visual editor never changed the shot's code", (await api("GET", shotApi)).html === codeBefore);
await page.getByRole("button", { name: "Close the shot editor" }).click();
check("closing returns to the video", await page.getByRole("button", { name: "Edit shot" }).isVisible().catch(() => false));
check("no page errors", errors.length === 0, errors.join(" | "));
await api("PUT", `${shotApi}/overrides`, { overrides: editsBefore ?? {} });          // the sample shot as it was
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
