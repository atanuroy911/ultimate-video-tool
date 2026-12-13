# Plan: an uninstall that leaves nothing behind

Owner, 2026-12-13: "We need a proper uninstall that cleans up everything the software does. I don't want to find things and clean up."
That day the owner had deleted `E:\UltimateVideoTool`, `E:\UVT-Client` and `E:\UVT-Server` by hand.

## 1. What the software leaves today

The NSIS uninstallers (`client/desktop/build/installer.nsh`, `server/desktop/build/installer.nsh`) remove the program folder and the
login entry. Only when the person picks "Remove everything" do they also delete `%APPDATA%\Video Tool` (client) or
`%APPDATA%\Ultimate Video Tool Server` (server). They say on purpose that "folders you chose yourself, and ComfyUI or Ollama" are not
touched.

What stays behind after "Remove everything":

| Where | Made by | Today |
|---|---|---|
| Folders chosen in setup: models, engines, projects (settings `models_dir`, `install_dir`, `engines.*.data_dir`) | `vt/engines/setup.py`, installers | left |
| ComfyUI and Ollama that Video Tool installed itself (inside those folders) | `vt/engines/installers.py` | left |
| The Chrome copy, fonts and OpenCV the renderer downloads: `%USERPROFILE%\.cache\hyperframes` | HyperFrames | left |
| Python and package caches of the dev installer and of uv: `%LOCALAPPDATA%\UltimateVideoToolDev`, `%LOCALAPPDATA%\uv` (only what we put there) | scripts/dev-install, uv | left |
| MCP entries named `video-tool` in `~/.claude.json`, `~/.codex/config.toml`, Claude Desktop's config | `vt/assistants.py`, `client/desktop/assistants.js` | left: an assistant then fails to start our tools ("video-tool: connection closed") |
| Scheduled tasks `VideoTool<Service>` and their `.cmd` launchers (macOS LaunchAgents, systemd user units) | `vt/engines/hub.py` | left |
| Login entries (`HKCU\...\Run`, `~/.config/autostart/*.desktop`) | desktop apps | removed |
| Update caches `%LOCALAPPDATA%\<app>-updater` | electron-updater | left |
| Temporary folders `%TEMP%\vt_*`, `vt-engine-*`, `vt-cutout-*`, `tmp*` uploads | server routes and modules | some left after a crash |
| The old data folder `%LOCALAPPDATA%\VideoTool` | before the migration (`vt/migrate.py`) | left |
| Start-menu shortcuts of the development install | `scripts/dev-install.ps1` | left |

## 2. Decisions

1. **One record of everything.** Each place outside the app's own folder is written into a footprint file the moment it is created:
   `footprint.json` in the data folder (`vt/footprint.py`; the client keeps its own in `%APPDATA%\Video Tool`). Each entry says what
   it is (folder, file, MCP entry, scheduled task, login entry), where, and whether Video Tool created it or only wrote inside it.
   Fixed places (the HyperFrames cache, update caches, temp prefixes, the old data folder) are known by name and need no record.
2. **The uninstaller removes the record, not guesses.** A folder Video Tool created is removed whole. A folder the person already had
   (for example a models folder they pointed at) keeps everything they put there; only what Video Tool put in it goes.
3. **One question, in plain words.** "Keep my videos" (the default) keeps only the projects folder and says where it is. "Remove
   everything" removes the projects too. Settings, models, engines, caches, tasks and MCP entries go either way: nothing is left
   that only Video Tool used. Silent uninstalls and updates still keep everything.
4. **The same code for every way out.** `vt uninstall [--keep-videos | --all] [--dry-run]` does the work; the server's uninstaller calls
   it before it removes the program; the client's uninstaller runs the same steps from its helper (Node), since the client has no
   Python. `--dry-run` lists everything it would remove, which is also the test.
5. **Shared things are not removed while still in use.** The HyperFrames cache is shared by the client and server on one computer: it
   goes with the last of them (each uninstaller checks whether the other edition is still installed). uv's cache is shared with other
   software: only the entries recorded as ours are removed.

## 3. Steps

Built 2026-12-13: U1–U4 (`vt/footprint.py`, `vt uninstall`, the record at each creation site, both NSIS uninstallers,
`client/desktop/uninstall.js` behind `--vt-uninstall`, `dev-install -Action Uninstall [-All]`). Tests: `tests/test_uninstall.py`,
`client/desktop/test-uninstall.js`. U5 (a real install and uninstall on this PC) is next.

- **U1.** `vt/footprint.py`: record, list and remove; the fixed places; tests with a fake home.
- **U2.** Record at every creation site: setup's chosen folders, engine installs, `assistants.connect` (and `disconnect` removes the
  entry from the record), `hub` tasks, the dev installer.
- **U3.** `vt uninstall` with `--dry-run`; tests that install into a temporary home, use every feature that writes, uninstall, and find
  nothing left.
- **U4.** NSIS: the server's uninstaller calls `vt uninstall`; the client's runs the same steps in Node; the question in plain words.
  The dev installer gets an `Uninstall` action.
- **U5.** A real check on this PC: install both editions, make a video, connect Claude, uninstall, list what remains (must be nothing
  but the kept videos).
