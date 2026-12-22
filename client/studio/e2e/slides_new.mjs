// New video: a deck among the pictures is named as slides, with how they are placed.   node e2e/slides_new.mjs [folder for pictures]
// Nothing is created: it stops before the last step.
import { chromium } from "playwright-core";
import { base, chromePath } from "./common.mjs";

const out = process.argv[2], errors = [];
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
await p.goto(`${base}/new`, { waitUntil: "load" });
const input = p.locator('input[type=file][accept*=".pptx"]');
await input.waitFor({ state: "attached", timeout: 15000 });
await input.setInputFiles({ name: "My talk.pptx", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
await p.locator('input[type=file][accept*="audio"]').first().setInputFiles({ name: "talk.wav", mimeType: "audio/wav", buffer: Buffer.alloc(4000) });
let ok = false;
for (let i = 0; i < 8 && !ok; i++) {
  const open = p.getByRole("button", { name: /Your own pictures/ }).first();
  if (await open.isVisible().catch(() => false)) {
    await open.click();
    ok = await p.getByText("My talk.pptx").isVisible({ timeout: 2000 }).catch(() => false);
    if (ok) break;
  }
  await p.getByRole("button", { name: /^OK/ }).first().click({ timeout: 3000 }).catch(() => {});
  await p.waitForTimeout(500);
}
if (out) await p.screenshot({ path: `${out}/slides-new.png` });
const said = await p.getByText("The director places the slides").isVisible().catch(() => false);
console.log(ok && said && !errors.length ? "all good" : `FAIL deck shown ${ok}, explained ${said}, errors ${errors.join(" | ")}`);
await b.close();
process.exit(ok && said && !errors.length ? 0 : 1);
