/* The closer view of a screen recording can be switched off and on in the inspector. VT_URL=<running app> VT_PROJECT=<a protected wide recording in a tall video> node e2e/follow.mjs */
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";

const URL = process.env.VT_URL || "http://localhost:5179", id = process.env.VT_PROJECT || "follow-a";
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
await p.goto(`${URL}/p/${id}`);
const pick = (name) => p.getByText(name, { exact: true }).first();
const setting = () => p.evaluate((i) => fetch(`/api/projects/${i}`).then((r) => r.json()).then((d) => d.options.follow_action), id);
const until = async (want) => { for (let i = 0; i < 40; i++) { if ((await setting()) === want) return true; await p.waitForTimeout(250); } return false; };
await p.getByText("On screen").first().waitFor({ timeout: 25000 });
await p.locator("body").press("Escape");                                    // no scene chosen: the inspector shows the whole video
await pick("Whole screen").click({ timeout: 25000 });
const off = await until(false);
await p.waitForTimeout(1500);
await p.screenshot({ path: process.env.VT_SHOT || "e2e/out/follow.png" });
await pick("Follow the action").click();
const on = await until(true);
await b.close();
if (!off || !on || errors.length) { console.error("FAILED", { off, on, errors }); process.exit(1); }
console.log("the view can be switched");
