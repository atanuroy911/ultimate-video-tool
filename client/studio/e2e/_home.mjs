// A look at the home page: empty, with videos, light and dark, wide and phone; and that each way to start hands over to New video.
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";
const base = process.env.VT_URL, out = process.argv[2];
const b = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
let bad = 0; const check = (n, ok) => { console.log(ok ? "ok  " : "FAIL", n); if (!ok) bad++; };
for (const [name, dark, w, h, empty] of [["dark", 1, 1366, 860, 0], ["light", 0, 1366, 860, 0], ["empty-dark", 1, 1366, 860, 1], ["phone", 1, 390, 844, 0], ["empty-phone", 0, 390, 844, 1]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, permissions: ["microphone"] });
  await c.addInitScript((d) => { localStorage.setItem("vt-theme", d ? "dark" : "light"); localStorage.setItem("vt-setup-later", "1"); }, dark);
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  if (empty) await p.route("**/api/projects", (r) => r.fulfill({ json: [] }));
  await p.goto(base + "/"); await p.waitForSelector(".shelf-card img"); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}/home-${name}.png` });
  check(name + ": nothing wider than the window", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check(name + ": no page errors " + errs.join("|"), !errs.length);
  if (name === "empty-dark") {
    await p.getByLabel("Script or link").fill("The sea was calm. The light went out."); await p.getByRole("button", { name: "Continue" }).click();
    await p.waitForURL(/\/new$/); await p.waitForTimeout(400);
    check("the words go on to the next question", !(await p.getByLabel("Link or script").count()));
    await p.goto(base + "/"); const s = p.locator(".shelf-card").nth(3); const label = (await s.innerText()).trim(); await s.click(); await p.waitForURL(/\/new$/);
    await p.getByLabel("Link or script").fill("The sea was calm."); 
    let found = false; for (let i = 0; i < 6 && !found; i++) { await p.locator(".tf-nav .btn.primary").first().click().catch(() => {}); await p.waitForTimeout(300); found = (await p.locator("body").innerText()).includes(label); }
    check("the pressed style is chosen: " + label, found);
    await p.goto(base + "/"); await p.getByRole("button", { name: "Record" }).click(); await p.waitForURL(/\/new$/);
    check("Record starts recording", await p.getByRole("button", { name: "Stop recording" }).waitFor({ timeout: 5000 }).then(() => true, () => false));
    await p.goto(base + "/"); await p.setInputFiles("input[aria-label='Choose a recording or a video']", { name: "talk.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("x") });
    await p.waitForURL(/\/new$/); check("an uploaded file goes on too", !(await p.getByLabel("Link or script").count()));
  }
  await c.close();
}
await b.close(); process.exit(bad ? 1 : 0);
