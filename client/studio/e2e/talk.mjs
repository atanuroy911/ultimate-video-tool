// New video: "Start from a talk" rewrites a talk with the real AI, shows it, and puts it in the script box. Uses the director's AI once.
// VT_URL=... node e2e/talk.mjs [out dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromePath } from "./common.mjs";
const base = process.env.VT_URL || "http://127.0.0.1:5174", out = process.argv[2] || "e2e/out/talk";
fs.mkdirSync(out, { recursive: true });
const TALK = `Good morning everyone, and thank you for coming. My name is Alex and today I will present our work on finding cracks in bridges from phone pictures.
I will first go through the background, then the method, then the results. Every year inspectors look at about 9,000 bridges in our region by eye. This is slow and costs a lot.
Earlier work used special cameras that cost more than 20,000 dollars. We asked if an ordinary phone is enough.
We took 4,300 pictures with three phones, and we labelled only 180 of them. The model first learns what concrete looks like from all pictures by filling in missing pieces, and then learns cracks from the 180 labelled ones. Training took 11 hours on one gaming laptop.
On our test set the model found 91 percent of the cracks. The inspectors, working at normal speed, found 84 percent. When we gave the inspectors as much time as they wanted they found 96 percent.
Surprisingly, adding more labelled pictures from the same bridges made the model worse on new bridges, because it remembered the bridges instead of the cracks.
There are limits. In rain or on painted concrete it finds only about half of the cracks, and it says nothing about how deep a crack is. So it does not replace an inspector. It tells them where to look first.
In future work we will test more weather. Thank you for listening, I am happy to take questions.`;
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
p.setDefaultTimeout(15000);
try {
  await p.goto(`${base}/new`);
  await p.getByRole("button", { name: "Start from a talk" }).click();
  await p.getByLabel("Your talk").fill(TALK);
  await p.screenshot({ path: `${out}/talk-paste.png` });
  const t = Date.now();
  await p.getByRole("button", { name: "Rewrite", exact: true }).click();
  const script = p.getByLabel("The new script");
  await script.waitFor({ timeout: 90000 });
  const text = await script.inputValue();
  await p.screenshot({ path: `${out}/talk-script.png` });
  console.log(`${Math.round((Date.now() - t) / 1000)} s\n\n${text}\n`);
  console.log(await p.getByRole("dialog").innerText().then((x) => x.split("\n").filter((l) => /Check|Left out|About/.test(l)).join("\n")));
  assert.match(text, /^\[R\] /m); assert.ok(text.length < 5000); assert.doesNotMatch(text.slice(0, 200), /good morning|my name|today I/i);
  await p.getByRole("button", { name: "Use this script" }).click();
  assert.equal(await p.getByLabel("Link or script").inputValue(), text.trim());
  await p.screenshot({ path: `${out}/talk-used.png` });
  console.log("all good");
} catch (e) { await p.screenshot({ path: `${out}/failed.png` }); throw e; } finally { await b.close(); }
