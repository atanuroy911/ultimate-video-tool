/* electron-builder's NSIS template asks Windows for the folder of a person's own programs on a first install and reads 1024 characters from an answer that is
 * much shorter. Where the memory behind it ends, the installer crashes (System.dll, 0xC0000005) before its first window: about one first install in three on
 * GitHub's Windows, 2026-12-24. Video Tool chooses its folder itself (customInit in build/installer.nsh), so the question is left out. Runs after npm install. */
const fs = require("fs"), path = require("path");

const file = path.join(__dirname, "node_modules", "app-builder-lib", "templates", "nsis", "multiUser.nsh");
const ASK = /      System::Store S\r?\n      # Win7 has a per-user[^\n]*\n[\s\S]*?      System::Store L\r?\n/;

if (fs.existsSync(file)) {
  const text = fs.readFileSync(file, "utf8");
  if (ASK.test(text)) fs.writeFileSync(file, text.replace(ASK, ""));
  else if (text.includes("SHGetKnownFolderPath")) { console.error("fix-installer: electron-builder's template changed; look at multiUser.nsh again"); process.exit(1); }
}
