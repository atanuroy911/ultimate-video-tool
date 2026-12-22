// What each account takes: set a rule in Accounts, see it named when posting, and a video that does not belong is pointed out before it goes.
// Scratch server only (adds two practice accounts and removes them).  VT_PROJECT=<id with an export> node e2e/account_rules.mjs [folder for pictures]
import { chromium } from "playwright-core";
import { base, chromePath } from "./common.mjs";

const pid = process.env.VT_PROJECT || "reference", out = process.argv[2];
const add = async (name) => (await (await fetch(`${base}/api/social/accounts/connect/mock`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: "mock", name, credentials: {} }) })).json()).id;
const ids = [await add("Rule page"), await add("Rule work")];
const b = await chromium.launch({ executablePath: chromePath() });
const p = await b.newPage({ viewport: { width: 1440, height: 1100 }, colorScheme: "light" });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let fail = 0;
const check = (name, ok, extra = "") => { console.log(ok ? "  ok  " : "  FAIL", name, ok ? "" : extra); if (!ok) fail++; };
try {
  await p.goto(`${base}/social?tab=accounts`, { waitUntil: "load" });
  await p.getByRole("button", { name: "What goes on Rule work" }).click();
  await p.getByText("Horizontal", { exact: true }).click();
  await p.getByRole("dialog").getByText("English", { exact: true }).click();
  if (out) { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/takes.png` }); }
  await p.getByRole("button", { name: "Save", exact: true }).click();
  await p.getByText("Takes horizontal · English").waitFor({ timeout: 10000 });
  check("the rule is written on the account", true);
  if (out) await p.screenshot({ path: `${out}/accounts.png`, fullPage: true });
  await p.goto(`${base}/social?video=${pid}`, { waitUntil: "load" });
  const work = p.locator(".account-choice", { hasText: "Rule work" });
  await work.waitFor({ timeout: 20000 });
  check("the account says so when posting", (await work.innerText()).includes("not for this video"));
  check("the other one does not", !(await p.locator(".account-choice", { hasText: "Rule page" }).innerText()).includes("not for"));
  await work.click();
  check("with the reason", await p.getByRole("note").filter({ hasText: "horizontal" }).isVisible());
  if (out) await p.screenshot({ path: `${out}/post.png`, fullPage: true });
  await p.getByRole("button", { name: "Review post" }).click();
  check("and once more before it goes", await p.getByRole("button", { name: "Publish anyway" }).isVisible());
  check("no page errors", !errors.length, errors.join(" | "));
} finally {
  await b.close();
  for (const id of ids) await fetch(`${base}/api/social/accounts/${id}`, { method: "DELETE" });
}
console.log(fail ? `${fail} failed` : "all good");
process.exit(fail ? 1 : 0);
