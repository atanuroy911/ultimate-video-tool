// What a drawn scene (a shot) shows and when: node shot-facts.mjs <chrome> <built shot folder>. Plays the shot's paused timeline in a headless browser and prints one JSON line:
// {duration, texts: [{id, text, at, until}], shapes: [ids], changes: [seconds at which something starts to move, arrive or leave], faults: [{t, says}]}.
// The quality check and the director's look read it: a shot is one flat video to them otherwise. It changes nothing.
import path from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import { shotFacts } from "./shot-facts-page.mjs";

const [, , chrome, dir] = process.argv;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu", "--enable-unsafe-swiftshader", "--allow-file-access-from-files",
  "--font-render-hinting=none", "--disable-lcd-text", "--force-device-scale-factor=1", "--force-color-profile=srgb"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1920 });
  await page.goto(pathToFileURL(path.join(dir, "index.html")).href, { waitUntil: "load" });
  await page.waitForFunction(() => window.__timelines && Object.keys(window.__timelines).length > 0, { timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  const out = await page.evaluate(shotFacts);
  console.log(JSON.stringify(out));
} finally {
  await browser.close();
}
