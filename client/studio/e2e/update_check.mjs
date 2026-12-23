// The once-per-update check on the first page (components/UpdateCheck.tsx), every state, from pretend answers: nothing is downloaded or repaired.
//   VT_URL=http://127.0.0.1:5175 node e2e/update_check.mjs
import { chromium } from "playwright-core";
import fs from "node:fs";
import { base, chromePath } from "./common.mjs";

fs.mkdirSync("e2e/out/update-check", { recursive: true });
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { cond ? (pass++, console.log("  ok  ", name)) : (fail++, console.log("  FAIL", name, extra)); };
const row = (name, detail = "", fix = "", gb = 0) => ({ name, ok: !detail, detail, fix, gb });
const OK = { state: "ok", version: "0.6.23", from: "0.6.22", rows: [row("Video tools")], gb: 0, download: [], repair: false };
const MISSING = { ...OK, state: "attention", gb: 6.4, download: ["comfy", "basics"], rows: [row("Video tools"), row("Picture AI (ComfyUI)", "To download: Picture model.", "comfy", 6.2), row("Voices, listening and cut-outs", "To download: Offline voices (Kokoro).", "basics", 0.2)] };
const BROKEN = { ...OK, state: "attention", repair: true, rows: [row("Video renderer", "Not the version this update needs.", "program")] };
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

/** opens the first page with `answers.now` as what the engine says; the posts it gets are kept */
async function open(now, { width = 1200, dark = false } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 700 }, colorScheme: dark ? "dark" : "light" })).newPage(), answers = { now, posts: [], job: { status: "running", frac: 0.42 } };
  await page.route(/\/api\/setup\/update-check/, (r) => {
    if (r.request().method() === "GET") return r.fulfill(answers.now ? json(answers.now) : json({ detail: "Not Found" }, 404));
    answers.posts.push(r.request().url().split("/").pop());
    return r.fulfill(json(/download/.test(r.request().url()) ? { id: "j1", kind: "setup", ...answers.job } : { ok: true }));
  });
  await page.route(/\/api\/jobs\/j1$/, (r) => r.fulfill(json({ id: "j1", kind: "setup", ...answers.job })));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".topbar");
  await page.waitForTimeout(900);
  return { page, answers, note: page.getByTestId("update-check") };
}
const cases = {
  async quiet() {
    for (const [name, now] of [["nothing to say", { state: "none" }], ["still looking", { state: "running", version: "0.6.23" }], ["an older engine without the check", null]]) {
      const { page, note } = await open(now);
      check(`${name}: no banner`, (await note.count()) === 0);
      await page.close();
    }
  },
  async ok() {
    const { page, answers, note } = await open(OK);
    check("all in place: one line that says so", /Updated to 0\.6\.23\. Setup and models checked: everything is in place\./.test((await note.innerText()).replace(/\s+/g, " ")));
    await page.screenshot({ path: "e2e/out/update-check/ok.png" });
    await note.getByRole("button", { name: "Done" }).click();
    await page.waitForTimeout(300);
    check("Done puts it away, for good", (await note.count()) === 0 && answers.posts.includes("seen"));
    await page.close();
  },
  async missing() {
    const { page, answers, note } = await open(MISSING);
    const text = (await note.innerText()).replace(/\s+/g, " ");
    check("missing models are named, what is fine is not", /2 things need attention/.test(text) && /Picture AI \(ComfyUI\)\. To download: Picture model/.test(text) && !/Video tools/.test(text), text);
    await page.screenshot({ path: "e2e/out/update-check/missing.png" });
    check("nothing is fetched before it is asked for", answers.posts.length === 0);
    await note.getByRole("button", { name: "Download 6.4 GB" }).click();
    await page.waitForTimeout(400);
    check("the download shows how far it is", /42 %/.test(await note.innerText()) && answers.posts[0] === "download");
    answers.job = { status: "done", frac: 1 }; answers.now = OK;
    await page.waitForTimeout(2200);
    check("and ends with everything in place", /everything is in place/.test(await note.innerText()));
    await page.close();
  },
  async broken() {
    const { page, answers, note } = await open(BROKEN, { dark: true });
    check("a damaged install offers Repair, in the singular", /One thing needs attention/.test(await note.innerText()) && (await note.getByRole("button", { name: "Repair" }).count()) === 1);
    await page.screenshot({ path: "e2e/out/update-check/broken-dark.png" });
    answers.now = { state: "running", version: "0.6.23" };
    await note.getByRole("button", { name: "Repair" }).click();
    await page.waitForTimeout(3600);
    check("while it repairs it says so", /Repairing/.test(await note.innerText()) && answers.posts[0] === "repair");
    answers.now = OK;
    await page.waitForTimeout(3300);
    check("then that all is in place", /everything is in place/.test(await note.innerText()));
    await page.close();
  },
  async phone() {
    const { page, note } = await open(MISSING, { width: 390 });
    const b = await note.boundingBox();
    check("it fits a phone", b.x >= 0 && b.x + b.width <= 390 && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await page.screenshot({ path: "e2e/out/update-check/phone.png" });
    await page.close();
  },
};
await Promise.all(Object.entries(cases).map(([name, run]) => run().catch((e) => check(name, false, e.message))));
console.log(`${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
