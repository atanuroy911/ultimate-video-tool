// W14.3: Claude changes a scene through its tool while the editor is closed; opening the editor offers "Undo Claude's change" and "Keep".
// Works on its own copy. The change is made by e2e/mcp-change.py with the workbench Python (VT_PYTHON), as in agent-toast.mjs.
//   VT_URL=http://localhost:5174 VT_PROJECT=c2-mix VT_PROJECTS=E:/UltimateVideoTool/scratch/c2-projects node e2e/away-change.mjs
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { base, chromePath, ownCopy } from "./common.mjs";

const pid = await ownCopy(process.env.VT_PROJECT || "c2-mix");
const python = process.env.VT_PYTHON || "E:/UltimateVideoTool/venv-workbench/Scripts/python.exe";
const claudeChanges = () => execSync(`"${python}" "${fileURLToPath(new URL("./mcp-change.py", import.meta.url))}" ${pid}`, { stdio: "inherit" });
const tone = async () => (await (await fetch(`${base}/api/projects/${pid}/scenes`)).json()).plan.scenes[0].tone;
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); };
const browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
const errors = [];
const open = async () => {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(`${base}/p/${pid}`, { waitUntil: "load" });
  await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
  await page.waitForTimeout(1200);
  return page;
};
let page = await open();
check("no notice when nothing changed while it was closed", (await page.getByTestId("away-change").count()) === 0);
await page.close();
await new Promise((r) => setTimeout(r, 1100));
const t0 = await tone();
claudeChanges();
const t1 = await tone();
page = await open();
const notice = page.getByTestId("away-change");
check("opening the editor says Claude changed a scene while it was closed", (await notice.count()) === 1 && /Claude changed scene \d while the editor was closed/.test(await notice.textContent()), await notice.textContent().catch(() => ""));
await notice.getByRole("button", { name: "Undo Claude's change" }).click();
await page.waitForTimeout(1500);
check("Undo puts the scene back", t1 !== t0 && (await tone()) === t0, `${t0} -> ${t1} -> ${await tone()}`);
check("and the notice goes", (await page.getByTestId("away-change").count()) === 0);
await page.close();
// Keep: the change stays and is not offered again
await new Promise((r) => setTimeout(r, 1100));
claudeChanges();
const t2 = await tone();
page = await open();
await page.getByTestId("away-change").getByRole("button", { name: "Keep" }).click();
await page.waitForTimeout(500);
check("Keep leaves the change", (await tone()) === t2 && (await page.getByTestId("away-change").count()) === 0);
await page.close();
page = await open();
check("and it is not offered again", (await page.getByTestId("away-change").count()) === 0);
// a change made while the editor is open goes through its own undo, not this notice
claudeChanges();
await page.waitForTimeout(2500);
await page.close();
page = await open();
check("a change seen while the editor was open is not offered again", (await page.getByTestId("away-change").count()) === 0);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
