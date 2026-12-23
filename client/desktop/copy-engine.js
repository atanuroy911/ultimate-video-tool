/* Before packaging: the engine's desktop code (server/desktop) goes into engine/ here. electron-builder packs only what lies inside the app's
 * folder. The copy is not kept in git; from source the app uses server/desktop itself (app-setup.js). */
const fs = require("fs"), path = require("path");
const from = path.resolve(__dirname, "../../server/desktop"), to = path.join(__dirname, "engine");
const files = ["engine.js", "bootstrap.js", "setup-progress.js", "setup-view.js", "setup-ui.js", "setup-ai.js", "setup-show.js", "setup-films.js", "setup.html", "setup-preload.js", "server-control.js",
  "server-port.js", "server-manager.js", "server-manager-preload.js", "server-manager.html", "server-manager-ui.js", "log-view.js", "server-icon.png"];
fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(to, { recursive: true });
for (const file of files) fs.copyFileSync(path.join(from, file), path.join(to, file));
console.log(`engine/: ${files.length} files from server/desktop`);
