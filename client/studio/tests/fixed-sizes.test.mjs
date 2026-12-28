// A page's fixed sizes, places and colours live in src/utilities.css (and the pages' own css), never in style={{...}}: that is how the pages stay alike.
// style={{...}} is for what is calculated while the page runs. Not looked at: the ported timeline (src/occ) and the cartoon preview (it draws the video).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const files = fs.readdirSync(src, { recursive: true }).map((f) => f.split(path.sep).join("/")).filter((f) => f.endsWith(".tsx") && !/^occ\/|^review\/story\//.test(f));
const read = (f) => fs.readFileSync(path.join(src, f), "utf8");

/** Every fixed value written in a style={{...}}, as "line: name: value". An element that is handed its style by a spread ({...props}) or ends its style with one is left alone. */
export function fixedStyles(code) {
  const found = [];
  const fixed = (v) => v.type === "StringLiteral" || v.type === "NumericLiteral" || (v.type === "UnaryExpression" && v.argument.type === "NumericLiteral") || (v.type === "TemplateLiteral" && !v.expressions.length);
  (function walk(n) {
    if (!n || typeof n.type !== "string") return;
    if (n.type === "JSXOpeningElement" && !n.attributes.some((a) => a.type === "JSXSpreadAttribute")) {
      const o = n.attributes.find((a) => a.name?.name === "style")?.value?.expression;
      if (o?.type === "ObjectExpression" && o.properties.at(-1)?.type !== "SpreadElement")
        for (const p of o.properties) if (p.type === "ObjectProperty" && !p.computed && fixed(p.value)) found.push(`${p.loc.start.line}: ${code.slice(p.start, p.end)}`);
    }
    for (const [k, v] of Object.entries(n)) if (k !== "loc") for (const x of Array.isArray(v) ? v : [v]) if (x && typeof x === "object") walk(x);
  })(parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] }).program);
  return found;
}

test("the check sees a fixed size and lets a calculated one be", () => {
  assert.equal(fixedStyles('const a = <div style={{ gap: 6, width: w, marginTop: -2 }} />').length, 2);
  assert.equal(fixedStyles('const a = <div style={{ width: `${w}%`, ...pos }} />').length, 0);
});

test("no page writes a fixed size into style={{...}}", () => {
  const all = files.flatMap((f) => fixedStyles(read(f)).map((x) => `src/${f}:${x}`));
  assert.deepEqual(all, [], "give it a name from src/utilities.css instead");
});

test("every name a page uses is in utilities.css, and every name there is used", () => {
  const css = fs.readFileSync(path.join(src, "utilities.css"), "utf8");
  const there = new Set([...css.matchAll(/^\s*\.(u-[\w-]+)/gm)].map((m) => m[1]));
  const used = new Set(files.flatMap((f) => [...read(f).matchAll(/(?<![\w-])u-[a-z][\w-]*/g)].map((m) => m[0])));
  assert.deepEqual([...used].filter((n) => !there.has(n)), [], "used but not defined");
  assert.deepEqual([...there].filter((n) => !used.has(n)), [], "defined but not used");
});
