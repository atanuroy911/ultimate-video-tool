/* The films the setup window shows while a person chooses and waits: the style previews the app carries anyway (design/styles/<slug>/preview),
 * so nothing is added to the installer. The first ones are the most varied; the rest follow in the gallery's order. */
const fs = require("fs"), path = require("path");
const { pathToFileURL } = require("url");

const FIRST = ["paper-popup", "cel-anime-80s", "ink-wash", "game-show", "art-deco", "risograph", "brick-toy", "stained-glass", "watercolor", "worked-proof", "paper-lantern",
  "memphis-diorama", "silkscreen-poster", "story", "glass-product", "papercut-red", "tilt-shift", "midcentury-toon", "lyric-video", "pixel-rpg"];

/** [{name, poster, loop}] with file addresses; an install without previews gives an empty list and the window does without. */
function films(source) {
  const root = path.join(source, "design", "styles");
  let all = [];
  try { all = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; }
  const out = [];
  for (const slug of [...FIRST.filter((s) => all.includes(s)), ...all.filter((s) => !FIRST.includes(s))]) {
    const poster = path.join(root, slug, "preview", "poster.webp"), loop = path.join(root, slug, "preview", "loop.mp4");
    if (!fs.existsSync(poster) || !fs.existsSync(loop)) continue;
    let name = "";
    try { name = JSON.parse(fs.readFileSync(path.join(root, slug, "style.json"), "utf8")).name; } catch { /* shown without a name */ }
    out.push({ name: name || "", poster: pathToFileURL(poster).href, loop: pathToFileURL(loop).href });
  }
  return out;
}
module.exports = { films };
