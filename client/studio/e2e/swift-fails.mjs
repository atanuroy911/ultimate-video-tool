// The window opens before its server. When that server cannot start, the person must see why and be able to try again, not a window that waits for ever.
//   node e2e/swift-fails.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { _electron as electron } from "playwright-core";
import { closeDesktop, repo } from "./common.mjs";

const desktop = path.join(repo, "desktop"), home = fs.mkdtempSync(path.join(os.tmpdir(), "vt-swift-fails-"));
fs.mkdirSync(path.join(home, "client"), { recursive: true });
fs.writeFileSync(path.join(home, "client", "role.json"), JSON.stringify({ role: "all", ai: true }));
const env = { ...process.env, UVT_DEV_HOME: home, VT_USE_REPO: "1", VT_SERVER_PORT: "8799", VT_PYTHON: path.join(home, "no-such-python.exe") };
delete env.ELECTRON_RUN_AS_NODE;
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}  ${ok ? "" : extra}`); };
const app = await electron.launch({ executablePath: createRequire(path.join(desktop, "package.json"))("electron"), args: [desktop], env, timeout: 20000 });
try {
  let page;
  for (let i = 0; i < 60 && !page; i++) { page = app.windows().find((p) => p.url().startsWith("file:")); if (!page) await new Promise((r) => setTimeout(r, 250)); }
  check("the setup window comes up", !!page);
  const said = () => page.waitForFunction(() => document.querySelector("#note").textContent.trim() && !document.querySelector("#next").disabled, null, { timeout: 15000 }).then(() => page.locator("#note").textContent(), () => "");
  const why = await said();
  check("it says what went wrong", !!why);
  check("Start is offered", await page.getByRole("button", { name: "Start", exact: true }).isVisible());
  check("the empty editor is gone", !app.windows().some((p) => p.url().startsWith("http:")));
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForTimeout(500);
  check("pressed again, it tries again and says it again", !!(await said()));
} finally { await closeDesktop(app, home); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exit(bad ? 1 : 0);
