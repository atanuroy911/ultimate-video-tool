// Results of a posted video: type the numbers, see the curve and the moments people left, open one in the editor, put a note on the channel.
// Scratch server only (it works on a copy of a project).  VT_PROJECT=<id> node e2e/results.mjs [folder for pictures]
import { chromium } from "playwright-core";
import { base, chromePath, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "reference"), out = process.argv[2];
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 1100 }, colorScheme: "light" });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let fail = 0;
const check = (name, ok, extra = "") => { console.log(ok ? "  ok  " : "  FAIL", name, ok ? "" : extra); if (!ok) fail++; };
const shot = async (n) => { if (out) await p.screenshot({ path: `${out}/${n}.png`, fullPage: true }); };

await p.goto(`${base}/p/${pid}`, { waitUntil: "load" });                    // the video as it is drawn now: what was on screen is read from it
await p.frameLocator('iframe[title="Video preview"]').locator(".scene").first().waitFor({ state: "attached", timeout: 45000 });
await p.goto(`${base}/social?tab=results&video=${pid}`, { waitUntil: "load" });
await p.getByRole("button", { name: "Type the numbers" }).click();
await p.getByLabel("Average viewed").fill("52");
await shot("results-form");
await p.getByRole("button", { name: "Save results" }).click();
await p.locator(".results-tiles dd").first().waitFor();
check("typed numbers are shown", (await p.locator(".results-tiles").innerText()).includes("52%"));

// a curve, as a screenshot gives it: a steady loss and one fall at 11 s of 17.58
const points = Array.from({ length: 41 }, (_, i) => { const s = (17.58 * i) / 40; return [s, 100 - 0.8 * i - (s > 11 ? 14 : 0)]; });
const put = await fetch(`${base}/api/projects/${pid}/results`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duration: 17.58, avg_percent: 61, views: 1840, points, source: "picture" }) });
check("a curve is kept", put.ok, await put.text());
await p.reload();
await p.locator(".ret-line").waitFor();
check("one fall is marked", (await p.locator(".ret-mark").count()) === 1);
await p.locator(".ret-mark").click();
check("its moment is pointed out", await p.locator(".results-drops li.on").isVisible());
const plot = await p.locator(".ret-plot").boundingBox();
await p.mouse.move(plot.x + plot.width * 0.4, plot.y + 100);
check("the pointer reads the curve", (await p.locator(".ret-tip").innerText()).includes("watching"));
await shot("results");
await p.setViewportSize({ width: 420, height: 900 });
await p.waitForTimeout(400);
check("it fits a narrow window", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await shot("results-narrow");
await p.setViewportSize({ width: 1440, height: 1000 });
await p.locator(".results-drops a").click();
await p.waitForURL(/\?t=/);
await p.locator("iframe").first().waitFor({ timeout: 20000 });
let near = false;
for (let i = 0; i < 40 && !near; i++) { near = /0:10 \/ 0:17/.test(await p.evaluate(() => document.body.innerText.replace(/\s+/g, " "))); await p.waitForTimeout(250); }
check("the editor opens at that moment", near);
if (out) { await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/results-editor.png` }); }
check("no page errors", !errors.length, errors.join(" | "));
await b.close();
console.log(fail ? `${fail} failed` : "all good");
process.exit(fail ? 1 : 0);
