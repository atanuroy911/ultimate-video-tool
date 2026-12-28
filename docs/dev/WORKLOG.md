# Work log

Newest first. Every agent (Claude Code, Codex) adds an entry when it stops: what it did, what it verified, what is left. Read
`CODEX-HANDOFF.md` first.

## 2026-11-21 — 0.5.0 published; code-native shots C1 to C5 (Claude)

Branch `workbench`. Plan: `docs/plans/PLAN-CODE-NATIVE-EDITOR.MD` (new; the owner asked for "VS Code as a video editor").

- **Release:** the 0.5.0 release hung in the Docker step; fixed (time limit, publish no longer waits for the image), merged as PR #2 with the owner's approval. v0.5.0 is published with the evidence zip attached; the 1.0.0 release and tag are deleted. `main` merged back into `workbench`.
- **Decision:** no VS Code fork and no bundled Marketplace extensions (terms; Codex is not on Open VSX). Instead: a shot is a folder of HTML written by an agent, edited visually through `overrides.json` only; Claude Code / Codex via ACP later (C6); "Open in VS Code" for power users (C8).
- **C1** `server/vt/shots.py`: overrides checked value by value, written as CSS + a text script; CSP; build/render/frames. **C2** `Scene.shot`: the composer renders each shot once (cached by a fingerprint) and shows it full-frame behind its scene with no added decoration; endpoints in `server/vt/server/shot_routes.py`. **C3** `client/studio/src/review/ShotEditor.tsx`: click, drag, scale, rotate, text, colour, knobs, undo, autosave; the shot runs in a sandboxed frame with no origin (self-contained page + `vt-shot-bridge.js`). **C4** a Code tab (CodeMirror 6, loaded on demand). **C5** the Video Script carries `shots` and `scene.shot`; bad shots come back as errors the director can fix; the video's theme reaches shots as `--vt-*` variables; the director's instructions teach the format.
- **Verified:** `tests/test_shots.py` (35, incl. real frames and the bridge in a sandboxed frame), the script/director suites, Studio unit tests 64/64, `client/studio/e2e/shot-editor.mjs` 17/17 against a dev server on 8791, a real 30 s video mixing two HTML shots with old scenes (`docs/dev/spikes/html-shot/c2-mixed-video.png`).
- **Gotchas:** Git Bash heredocs mangle `` and `
` in Python/JS edits (write a script file instead). Test data for the dev server: `VT_PROJECTS=E:/UltimateVideoTool/scratch/c2-projects VT_DATA=E:/UltimateVideoTool/scratch/c2-data` (copy a project's `auto-*` theme into `c2-data/themes`). The vite dev server re-optimises new packages on first use and reloads the page once.
- **Claude test of C5:** Sonnet over MCP (`claude -p --model sonnet --mcp-config E:/UltimateVideoTool/scratch/c5-mcp.json`) directed the watch explainer with three shots of its own, checked frames and fixed a caption collision; 9 turns, 5.4 min, $0.82; the render is good (`docs/dev/spikes/html-shot/c5-claude-directed.png`). Its first attempt stopped cleanly because the test data lacked the project theme (fixed by copying it).
- **Local AI and shots:** gemma4:e2b ignores optional shots and, when told to write one, produces pages without a timed root; a bad shot no longer fails the script (`repair_script` drops it with its reason).
- **W12 / C6 (Claude):** `client/desktop/acp-agents.js` runs the person's Claude Code through the ACP adapter; our MCP tools are allowed at once, everything else raises a card (Allow once / for this chat / Deny); no full-access mode. Tested against a fake agent (`test-acp-agents.js`), the real adapter, and the real desktop app from source (`client/studio/e2e/desktop-agent.mjs`). Two bugs found in `mcp-bridge.js` (it is also the Claude Desktop path): CRLF event streams were never read, and a refused `server/discover` probe left a made-up session id that made the real `initialize` fail with 404. Claude Code tab in the Assistant pane (`client/studio/src/assistant/AgentChat.tsx`).
- **More today:** `vt://` links in the agent's replies jump to a scene, a moment or an element (`assistant/links.ts`, hostile-input tests); MCP tools `list_shots`, `get_shot`, `write_shot`, `set_scene_shot`, `set_shot_edits`, `get_shot_frame` so Claude Code in the Assistant pane can draw and edit shots (`e2e/desktop-agent-shot.mjs` is the real-app test for that). Real-app result: asked in the Assistant pane, Claude Code read the shot rules, wrote a "battery" shot, set it behind scene 2, looked at frames, rewrote it once (its first write was blank), and the person can then edit it visually (`docs/dev/spikes/html-shot/c6-claude-code-draws-a-shot.png`; 5/5 checks). The shot editor is cramped inside the narrow viewer pane: give it more room. ComfyUI (FLUX.2 Klein Q4 set, 10.5 GB) was started on the installed server on E: through `POST /api/setup/install`; the model download runs at about 3 MB/s.
- **ComfyUI on this PC (C7):** installed through `POST /api/setup/install`, started with `vt.engines.hub.start_services`; first picture 32 s, then 12 to 14 s, 3.4 GB of the card. **Mistake to know about:** a read-only status check from my test reached the owner's GPU server (192.168.123.47) because the code defaulted to that address when no ComfyUI address was set (`comfy_routes.DEFAULT_URL`, `modules/defs/plan.py`, `reel/plan.py`). Two GET requests, nothing generated there. Fixed: the default is now the connected engine, else this computer; a test guards against the address coming back.
- **Gotchas:** the command tool here strips backslashes: write regex/escape-heavy edits with `chr(92)` or the Edit tool. `vt studio` does not serve `/mcp`; use `vt server --host 0.0.0.0 --port 8791` for tests that need MCP. Read-only shell commands (`dir`) are allowed by Claude Code itself, so use a file-writing command to test permission cards.
- **Left:** Codex (not installed here; adapter not bundled), the model chooser, a rebuilt installer test (W12.6 on the installed app), W13 to W15. Catalogue scenes still clip text ("outdoo|") and draw a tiny icon: PLAN-PERFECT work, not shots. Then C7 (ComfyUI on E: and the generators as MCP tools, measured per card), C8, and PLAN-WORKBENCH W3.3/W3.5, W10–W15.

## 2026-11-20 — W0 to W2 of PLAN-WORKBENCH: 0.5.0, and the server stops trusting web pages (Claude, Sonnet)

Branch `workbench` (never `main`: a push to main publishes a release). Plan: `docs/plans/PLAN-WORKBENCH.MD`.

- **W0:** reference copy of OpenFilm at `E:\openfilm-a1b8d75` (MIT, commit a1b8d75), credited in THIRD-PARTY.md. Baseline numbers and screenshots in `docs/dev/baseline-2026-11.md`. Everything runs from `E:\UltimateVideoTool\` (uv, Python environment, scratch data); the GPU server is not used. Gotcha: this shell has `ELECTRON_RUN_AS_NODE=1` set, so an Electron app started from it runs as plain Node and exits; clear it first (`Remove-Item Env:ELECTRON_RUN_AS_NODE`).
- **W1:** every package now says 0.5.0 (`scripts/set_version.py` also writes the Studio and renderer manifests and lock files). Automatic releases count on from the files' major version (`scripts/next_version.py`, tested), so the old v1.0.0 tag cannot pull the number back. README and release notes say it is a beta. Installing 0.5.0 over 1.0.0 on this PC worked with no uninstall and no refusal (client 8 s, server 55 s), both still on E:. Not done yet: W1.6 (publish 0.5.0, delete 1.0.0) waits for the owner.
- **W2:** a server that listened only on this computer let every request through without looking at Host or Origin, so a website in the browser could call it. Now the web-page check runs in every mode (only `Authorization: Bearer <key>` skips it), other computers need the server's key even on the same Wi-Fi, and a setting (off by default; server window, `vt server --trust-network`, `POST /api/server/trust-network`, settings.json `trust_network`) restores the old behaviour. The server window has Copy key and the switch; `vt key` prints the key. The client's connect page asks for the key once, checks it, keeps it in `keys.json` (private file), and the app's own connection adds it (the page never sees it); the helper gets it too. Reverses PLAN-PERFECT decision 7 ("typing the address is enough") on purpose.
- **Verified:** `tests/test_server_webpage_guard.py` (14 cases, 9 failed before the fix), `tests/test_server_auth.py`, `tests/test_mcp_scope.py`; node tests for the transport, helper, keys and the server window; the installed 0.5.0 server on port 8790: a foreign Origin, a rebinding Host and `Origin: null` get 401, normal local use gets 200, a draft export of the sample project ran in 64 s and produced a valid H.264 + AAC mp4, and the editor loads against it.
- **Left:** W1.6 and the rest of the plan from W3. The connect page's key box and the Studio's "needs its key" screen are covered by node tests only; they have not been looked at in the installed client's window yet.

## 2026-11-14 — Automatic releases from main; CI green on GitHub for the first time (Claude)

- `release.yml` now runs on every push to `main` (docs-only pushes skipped; `[skip release]` in the message skips one). It numbers the release as the next patch after the newest `vX.Y.Z` tag (the first is the version in the files, 1.0.0), builds CI, both installers on Windows and Linux, the engine package and its Docker image, then tags the commit and publishes. A pushed tag still publishes exactly that version. A manual run can tick "publish".
- `ci.yml` concurrency group now includes the workflow name, so the release's CI call and the push's CI run do not cancel each other.
- CI had failed on every push since the first commit. Fixed three tests that only passed on this PC: test-helper (real-process part assumed Claude installed), test_gpu_fence (Linux browser lookup), test_setup (read `.name` from sentences), and test_story_kit (path relative to cwd).
- First release builds found: no ffmpeg on the build machines for `make_assets.py` (now installed per OS), the Linux .deb needs `homepage` (added to both desktop package.json, with `repository`), and the publish step got nested folders (now flattened before checksums).
- Not done: GitHub Pages is not enabled yet (Settings → Pages → Source: GitHub Actions); the Pages run fails until then. The repo is public, so the unknown-licence music files and reel screenshots listed on 2026-11-13 are public too.

## 2026-11-09, evening (Codex) — Director undo and visible changes — Done by codex

Continued the newest OpenChatCut work rather than the older drag thread. A Director turn is now one complete editor-history step: Ctrl+Z
and the reply button undo/redo its scene plan, video script, compiled script plan and Director report together. The reply lists changed
scenes as buttons that select and scroll to the clip; scene and element clips briefly pulse. Added optimistic concurrency before Director
apply, so a timeline edit made while the AI is working is preserved and the job reports a conflict instead of overwriting it.

Checks after the last implementation change: Director/script/undo pytest suites 25 passed; timeline unit suite 44/44; TypeScript clean;
production build clean; live `e2e/occ_director_chat.mjs` 20/0 with the real AI (including exact plan/script-version undo/redo),
`e2e/occ_timeline_save.mjs` 6/0 and `e2e/occ_timeline.mjs` 42/0. The disposable test server, Studio and helper were stopped. Still open:
proposals (optional; ask the owner), Director timeline operations, and selection/time-range context. Nothing committed.

## 2026-11-09, late night (Claude) — the director chat beside the new timeline (phase 4, first part)

Director tab in the editor's left panel: OpenChatCut's chat parts (ChatMessage, ChatRunStatus, ToolGroupRow, WidgetCard, message grouping;
9 files ported, a small Markdown renderer instead of react-markdown) on our director's conversation (`/api/projects/{id}/director[/chat]`).
Steps show live; the full-screen job window stays away (`?quiet=1` on the chat's request, `busycore` QUIET); the timeline rebuilds after the
change. Real runs with Claude on this PC (claude-server): "show a big title: Tiny habits, big change" → Title added; tag and value card text
changed. Tests: `e2e/occ_director_chat.mjs` 10/0 (real AI), `e2e/occ_timeline_save.mjs` 6/0 (now scrolls the scene into view: more element
rows push it below the fold), `e2e/occ_timeline.mjs` 42/0, editor 22/1 (the Settings directors check fails the same way before), timeline2
10/0, unit 44, tsc, build. Next: a chat change as one undoable step, marking what it changed, proposals, timeline operations for the director.

## 2026-11-09, night (Claude) — OpenChatCut timeline, phase 2: edits are saved

Owner: "continue". Every finished edit on the new timeline is now saved to the project through the calls our classic timeline already makes
(`src/occ/bridge/toProject.ts`; details in docs/plans/PLAN-OPENCHATCUT.MD, Status). Ctrl+Z goes to our project's undo; captions track locked
for now; the save status sits beside the Classic / New switch. Found while testing: OpenChatCut edits a narration with words as word streams
(a split gives each piece its own words), so narration cuts are worked out from the words no longer played. Tests: unit 44, new
`e2e/occ_timeline_save.mjs` 6/0 (mutating, on the copy `2026-11-09-small-habits-low-vram-test-copy`, each change undone; the copy lost one
element in an early failed run), `e2e/occ_timeline.mjs` 42/0, tsc, build. Nothing committed.

## 2026-11-09, evening (Claude) — OpenChatCut's timeline inside ours, phase 1

Owner: adopt OpenChatCut (github.com/0xsline/OpenChatCut, AGPL; "i am part of the same team. Copy their code.") into our timeline. After two
wrong readings (a separate app; their editor replacing ours) the owner chose **"Our timeline, their parts"**: Video Tool keeps its editor and
data; OpenChatCut's code is ported piece by piece onto our scenes and pictures. Plan: `docs/plans/PLAN-OPENCHATCUT.MD` (critique of our
timeline, what is taken, the bridge, five phases). Reference checkout: `E:\OpenChatCut-9242a95` (commit 9242a95).

Done (phase 1, behind a Classic / New timeline switch on the editor page, remembered per browser):
- Ported 172 files (~21k lines) into `client/studio/src/occ/` keeping upstream layout and a source header each (`scripts/port_openchatcut.py`,
  list `scripts/openchatcut-timeline-files.txt`; never overwrites files marked `// Video Tool:`): timeline UI, editing engine (store, reducer,
  history, keyframes, multi-select, slip, snap), captions track, transcript search, shortcuts, English dictionary. 17 stand-ins for what we do
  not take (other languages, GL effects, uploads, scene detection, tracking, caption translation, plugin templates, version store); a typed
  `@remotion/player` PlayerRef; 9 small React 18 typing fixes. Studio tsconfig now ES2022/ES2024 lib. `src/occ/NOTICE.md` records the licence.
- Bridge `src/occ/bridge/`: `fromProject.ts` (C1 captions from the narration's words; our layers; elements packed into rows; V1 scenes with
  their picture; A1 narration after cuts, words clamped to the kept audio, "five"+"-minute" joined), `playerAdapter.ts` (our Preview + timeStore
  as a PlayerRef), `OccTimeline.tsx` (their `useEditor` store and shortcuts, lazy-loaded chunk ~450 kB). Their colours map to our tokens
  (`src/occ/occ.css`), so light/dark and our blue accent follow. Edits stay local and the panel says "not saved yet"; our page's key handler
  steps aside while the new timeline is on.

Checks: Studio tsc, build, unit tests 38 (new `tests/occ-bridge.test.mjs`: OpenChatCut's own engine moves, trims and deletes our converted
project); new `e2e/occ_timeline.mjs` 38/0 (cartoon + reel, light + dark: tracks, playhead follows our preview, select, Delete, note, back to
Classic, no errors); classic editor suites on a copy (`2026-11-09-small-habits-low-vram-test-copy` on the E:\VT-test-lowvram server): editor
21/2, layers 19/1, layers_media 11/0, timeline2 10/0, timeline3 13/0 — the 3 failures are the same with the committed page (pre-existing).
Not done: phase 2 (save edits: `PUT /api/projects/{id}/timeline`), keyframes/audio, director chat, polish. Running `npm install` in a full
OpenChatCut checkout was refused by the auto-mode check; not needed for this path. Nothing committed.

## 2026-11-09, afternoon (Claude) — the setup UI audit, all 17 findings fixed

Owner: "what else needed to be done.. be critical about the UI" (ui-ux-pro-max), then "fix em all". The audit measured the installed app (contrast, tap sizes, focus, keyboard) at 1280 and 400 px, light and dark. Fixed:

1. Squeezed sheets: `.ios-body` is a flex column; long steps shrank the step icon and the Install button (21 px). `.ios-body > * { flex-shrink: 0 }` (ds.css) — every sheet in the app.
2. Focus left the setup window after 8 Tabs: `Steps` (ds/index.tsx) traps Tab/Shift+Tab and gives focus back on close.
3. ComfyUI needed Git: `installers.unzip_from` + `comfy_zip_url` (latest release zip, else main) and the add-on at its pinned commit as a zip. No Git anywhere; verified for real (add-on 1.8 s, ComfyUI 16 s).
4. Server Programs page: "Not set up" + Install (jumps to Install with that program), "Not running" / "Not answering" with what to do; the address hides under "I already have it running".
5. One main button per screen: `StepDef.next` (hidden / quiet / own label). Step 1 has only "Install everything"; step 2 footer is "Do it later" / "Close, it keeps going"; when nothing is left, "Everything is already installed".
6. Step dots: `StepDef.locked` — "Check it works" is locked until the install is done (dot disabled, says why); dots are 44 px tap areas.
7. Sizes add up: rows show the program + model total from the plan; one `gb()` (one decimal below 100) on the wizard and /manage.
8. Downloads say speed and time left (`util.TimeLeft`, ComfyUI files and the Ollama model); failures in plain words (`setup.install_trouble`: no internet, full drive) with "Try again: what finished is kept".
9. No grey example text that looks like a value: the real default folders are shown (sent as "" so they stay defaults); Connect is prefilled with the usual address.
10. Leaving early says the choices are kept and where to come back (toast).
11. A plain line under every model (`setup.PLAIN`): "Good pictures made to fit 6 GB cards, about 17 seconds each."
12. Contrast: greyed rows no longer fade their text; /manage now uses the Studio's tokens (muted, ok-green, button blue that passes in dark).
13. 44 px controls on phones/touch in sheets and on /manage (tabs, switches with a larger hit area, summaries).
14. No text below 12 px.
15. Arrow keys: /manage tabs (and Home/End, roving tabindex), program cards; wizard choice pills are a real radio group.
16. One look: the server's pages use the Studio's colours and pill buttons and follow the app's theme (`/page-theme.js`: ?theme=, else the Studio's saved `vt-theme`, else the system).
17. Same person in every picture: the reel reader is taught to describe the person completely (man/woman, age, skin, hair, build, clothes) and to choose one that suits the video; limits 160 → 260 characters. Real reel: the same woman in all three pictures (16.6–16.7 s each warm).

Also: a test downloaded ComfyUI for real (the zip is now faked there). Checks: new `client/studio/e2e/setup_audit.mjs` measures all of the above (121 pass on an installed server, 107 on an empty one); gpu_card 41/0, engines 9/0, design 15/0, server_pages 21/0, settings_clarity 4 PASS; Studio tsc, build, 35 unit tests; server desktop npm test; pytest setup/server_pages/fit/placement/client_server/reel suites pass; broad not-slow pytest exit 0 (about 1,863 pass). Rebuilt and reinstalled on this PC (E:\UVT-Client, E:\UVT-Server). A 2:35 PM timer is set to continue with the timeline / OpenChatCut job.

## 2026-11-09, morning (Claude) — models for 6 GB cards, setup for lazy people, tested on this PC

Owner: "find other models to fit on 6 GB and lower… the model selection and download pages… or the setup pages should be a no brainer… users are lazy… use icons… then test everything locally."

**Models for small cards.** On the 6 GB RTX 4050 every picture set only ran by streaming from RAM (setup even preselected the 13.7 GB Klein 4B). New sets in `fit.py`: `klein-4b-q4` ("FLUX.2 Klein 4B, small": Klein 4B Q4_K_M 2.6 GB + Qwen3-4B Q4_K_M text reader 2.5 GB, unsloth GGUF, Apache-2.0, pinned revisions and sha256) and `klein-4b-q3` ("smallest"). They are read by the ComfyUI-GGUF add-on (city96, pinned commit), which `ComfyInstaller` now clones into `custom_nodes` and lists in the plan ("Add-on · ComfyUI-GGUF"); `Recipe.gguf` makes `w_with` swap nodes 1/2 to `UnetLoaderGGUF` / `CLIPLoaderGGUF` (CLIPLoader's `type` kept); `prepare.plan` tells an existing ComfyUI without the add-on in plain words. 8 GB and bigger cards keep the unsqueezed sets. Measured here: 16.5–16.7 s a picture warm at 720x1280, 33 s the first, card peak 5.5 GB of 6; pictures look right (apple, Dhaka street market). Writing AI on 6 GB stays Gemma 3 4B (it fits); Ollama on a too-small card is now described as "part of it runs on the processor".

**Setup for lazy people (SetupWizard.tsx, rewritten top).** Three steps (cards question first when there are two or more cards): (1) the answer already chosen: hardware strip, one row per program with an icon tile, the picked model with ⚡ runs well / ⏳ slow / ⛔ does not fit, its size; moving clips locked with the reason; "Saves downloads to" with Browse; one button "Install everything · N GB" (size from `/api/setup/plan`); details behind "Choose myself" (icon pills Install it / I already have it / Not now, model cards with slow ones folded behind "Show N bigger models"); when all is in place the rows say "installed" and the button "Everything is installed · Continue". (2) progress card with bar, stage, Stop, Try again; a running setup job reopens here. (3) the check runs by itself; the Picture AI check now DRAWS a test picture with the chosen set and shows it (`setup._try_picture`, `GET /api/setup/test-picture`, new seed each time). `ModelList.tsx` is shared; `PrepareComfy.tsx` (existing ComfyUI) rewritten without "processing server/engine/workflow" and with the model choice; FindEngines reuses it. The server's /manage Install tab: program cards with icon tiles, model cards with badges, the size worked out by itself and one "Install · N GB" button (no "Check what downloads" step). The full-screen busy layer no longer covers the setup screens' own requests (busycore QUIET).

**Bugs found by testing for real.** (a) After a restart our own Ollama was not found (`llm.ollama_program_dir` looked in DATA/ollama, setup installs into DATA/engines/ollama) and the Writing AI was set to off; old location still found. (b) `Workflow.problems` treated an empty model list as "nothing to check", so with only GGUF files the first big set was chosen and ComfyUI rejected it; an empty `*_name` list now means not installed. (c) A managed install now saves `picture_recipe`. (d) Ollama address box kept its placeholder when the status arrived late (AIAssistants, `key`). (e) test_client_server_flow wrote `engine-ports.json` into the repo (DATA not patched).

**Checks.** Real install through the API on this PC into a scratch data folder `E:\VT-test-lowvram` (ComfyUI + add-on + Klein q4, Ollama + Gemma 3 4B), restart brings both back, wizard check: both work, picture shown. Real videos there: a cartoon (Gemma director, 14 min, card peak 5.9 GB) and a reel with 3 Klein-q4 pictures (16.7 s each; a first run was slowed to 53–113 s only because the pytest suite held 2.2 GB of the card at the same time). pytest not-slow: exit 0 (~1,860 pass, 4 skipped); new tests in test_engine_fit (6 GB choice, GGUF loader swap, empty-list choice) and test_setup (sorting, slow default gives way, add-on in plan, Ollama folder). Studio tsc, build, 35 unit tests; browser suites gpu_card 41/0 (rewritten for the new steps, with install fakes), engines 9/0, design 15/0, server_pages 21/0, settings_clarity 4 PASS; a11y skipped (axe not installed); server desktop npm test pass. Seen: the reel's person changed between pictures (boy, then girl, same hoodie): a consistency issue for the picture plan, not the small model. Not committed (standing rule). `E:\VT-test-lowvram` (about 15 GB) is mine and can be deleted.

## 2026-11-08, night (Claude) — the rest of the UI audit

Owner: "fix the rest". Done (details in the second-pass section of [UI-AUDIT-2026-11-08.md](docs/evidence/perfect/UI-AUDIT-2026-11-08.md)): one icon family (sidebar draws the app icon; server icon = the app icon recoloured graphite/orange, `scripts/make_app_icons.py`); the installed windows captured for real (server window and client window, both checked); a real bug found that way and fixed: "Start when I sign in" read as off while the Run entry existed (Electron's check), both apps now read the Run entry with `reg query` (verified true for both entries, empty for a missing one); Preferences' Look list no longer shows 64 per-video looks; untrue "stays on this computer" texts (voice recording, picture-library keys) now say the server; speech readers named by purpose with sizes; Help's check says what it does. Installed on E: and running. Not done: E13 (641 inline styles, 201 raw colours in styles.css); the uninstall pages were compiled but not opened (that would uninstall the owner's copy). The stray Vite servers on 5173–5179 could not be stopped (refused twice, they may belong to other sessions).

## 2026-11-08, evening (Claude) — UI friendliness audit of server, helper, install and setup

Owner: the server and helper screens "do not look professional or user friendly" ("kept free for you"); audit everything (helper, server, installation, setup), think Apple design principles, then fix or redo. Full findings, changes, checks and what is still open: [docs/evidence/perfect/UI-AUDIT-2026-11-08.md](docs/evidence/perfect/UI-AUDIT-2026-11-08.md).

In short: one name per thing ("AI programs", the server named after its computer); the server window, `/` and `/manage` rebuilt in one light/dark macOS-settings look; the Studio Server page reordered with one closed Advanced section; a raw "-1" in the graphics-card note fixed; the 127.0.0.1 address no longer offered to other computers; restart now works under the Windows server app (exit 75, `VT_SUPERVISOR=desktop`); the client welcome screen, menus (no DevTools for users), dialogs, tray, first-start steps and both uninstallers reworded; the client uninstaller now removes its helper sign-in entry. Tests and browser suites updated to the new wording (not loosened) and passing, except `design` (same pre-existing failure) and `comfy` (needs a real ComfyUI). Also during this work: 11 stray Vite dev servers from earlier sessions are still running on ports 5173–5179 (stopping them all at once was refused); an old scratch server on 8771 was stopped.

## 2026-11-08, later (Claude) — cleanup, wiring check, one picture at a time in cartoons, judge and craft fixes

**Owner asked:** clean up the project folder; check everything is tied together; cartoon pictures keep piling up ("should be one element at a time; overlap only during the transition"); then work through what is left in the plans.

**Cleanup (nothing deleted: the delete was refused as irreversible, so everything moved to `E:\VideoTool-cleanup-2026-11-08`, 3.2 GB; the owner deletes it).** Moved: `prof.out`, root and Studio `debug.log`, stray screenshots `client/studio/undefined/` (an e2e script with no output folder wrote there; `e2e/flow.mjs` and `e2e/comfy.mjs` now default to `e2e/out/...`), `comfy-settings.png`, `uploads/` (stale half uploads), empty `user-music/`, `voices/`, caches `ai_cache/`, `beat_cache/`, dev state `engine-ports.json`, `taste.json`, old build folders in `dist/` (legacy-combined, fresh-*, recording-run, recording-run-v2, lab, engine tarballs; kept `e-install`, `recording-acceptance`, `recording-run-v3`), and a 348 MB nested build copy `client/desktop/client/`. `client/studio/e2e/out/` (418 tracked screenshots, already in `.gitignore`) is untracked with `git rm --cached` (files kept). `CLAUDE-HANDOFF.md` moved to `docs/history/CLAUDE-HANDOFF-2026-11-03.md`. The stale "STOPPED, documentation only" notices at the top of `CODEX-HANDOFF.md` and `docs/ACTIVE-WORK.md` were replaced with the current state.

**Wiring check (re-measured after the VoiceStudio removal).** All 201 `/api` paths the Studio, desktop app and server pages call match one of the server's 286 routes (FastAPI now keeps included routers as `_IncludedRouter`; the script walks into them). Desktop bridges: client 12 sent / 12 handled, server 2 / 2. The two gaps from 2026-11-07 (frame-check picture, undo of an MCP change) are now called. Uncalled routes are for assistants and the CLI (`/api/servers`, `/api/uploads/{uid}/file`, `/api/styles`, `/story-task`, plan review for agents) or built-up paths. `scripts/check_docs.py` found VoiceStudio leftovers in docs (`docs/STATUS.md` E11 row, `docs/ops/voicestudio-server.md`): **not fixed yet**.

**One picture at a time (cartoon).** Cause: the AI gave the shop sign a height (`y: 0.3`); any placed element made `paginate` keep the whole scene as one page, so the sunrise, the shop and the sweets were all on screen and the clock was drawn over the pinned sign. `compose/composer.py::_one_at_a_time`: a stick scene gets a shot per picture; a picture shares the frame only with what arrives with it (0.35 s), a build-up, or when the director/person kept the earlier one on screen past the next one's arrival (`until`). Placed pictures are paged too. Director taught: craft rule `pacing.cartoon_one_picture`, `until_word` description. Tests in `test_caption_style.py`. Lab judge gained "One picture at a time" (fails the morning's video: "Every morning and The shop share the frame for 4.9 s"); PLAN-PERFECT D1 lists it.

**Measurement fixes found on the two real cartoons:**
- `renderer/scripts/measure-frame.mjs`: a guard finding was reported in every scene that had an "element 0" (it ignored the scene). The director was told "sticker runs off the frame" in nearly every scene.
- `craft.py hook.frame0`: measured the first picture's word, but the composer shows the opening picture from 0 s (and a drawn place is there anyway). Tests `test_craft_opening.py`.
- `craft.py`: a cartoon's named figures count as showing the name (`sync.names_shown`), and their actions as something new (`pacing.change`). Both cartoons: no major findings now.
- `retention.reading_speed` (plan D8): measured each 3-word chunk alone; now measured over 2 s of consecutive captions, and the character ceiling is 20 cps (adult English subtitle standard; 17 flagged ordinary ~19 cps narration). Both cartoons pass.
- `lab_judge`: a figure mid walk-in/walk-out may cross the frame edge.
- **"Black flash" at 0 s**: not a render race (tested on GPU, CPU, with and without fast capture: identical frames). The automatic opening move `fracture` covers the first frame with ink-coloured bars. Automatic openings are now `orbit-ring-title-open`, `crash-zoom-punch`, `depth-layer-moves`; the covering ones (`COVERING_OPENINGS`) stay for an explicit choice. Test in `test_motion.py`.

**Start with the computer (M7).** Read back from the registry: the helper entry still pointed at the uninstalled C: copy, and the server entry was named `electron.app.Electron`. Client: the person's off choice is kept in `login-item-off`; at start an on entry that points elsewhere is rewritten. Server: named entry "Ultimate Video Tool Server", old Electron entry moved. Both `npm test` pass; **not yet seen working after an install** (pending the reinstall below).

**Real videos on E: (Claude on the server, Sonnet).** `2026-11-08-local-cartoon-one-at-a-time`: one director, no fallback, one picture at a time (contact sheet viewed: each picture replaces the last), retention 9/100, loudness -14 LUFS. Before the later fixes it failed the black-flash and the measurement lines above.

**Second real video, new story** (`2026-11-08-local-cartoon-lantern`, a story no plan was cached for): one director, no fallback, no black flash (the opening fix holds), retention 7/100, -14 LUFS. It exposed three more causes, all fixed: (1) a picture the AI only *placed* got an end at the scene's end, which the one-picture rule read as "held on purpose" (lantern and "Night" shared the frame). Now only an end someone chose (`until_word`, an end time) marks `_held`, and a placed picture ends with its shot (placed pictures live on their own layer). (2) the character ceiling for captions is 25 cps, the same speed as 4.5 words/s; one real fast stretch remains ("it at all. He had only wanted Ravi to see", 4.65 words/s, the voice). (3) "the hundred steps" was not read as 100, so a card showing 100 was called a number never said (`planner/rules.py::_number_items`, also "one hundred"). **Still failing, real, left for D2:** in s5 the grandfather stands cut off at the right edge over Maya while the story says he sits under the tree, and the "grandfather" label touches the left edge (medium shot with a push-in). That is the director's layout; it is told the facts and did not fix it.

Tests run: caption_style, free_editor_timing, element_transform, lab_judge, craft_opening, spoken_numbers, script, voice_lock, voice_direction, hub, setup, engine_placement, retention, motion, director/schema files: all pass. Nothing committed.

## 2026-11-08 (Claude) — VoiceStudio removed, element drag independence, backdrop direction failure, installed on this PC

**VoiceStudio removed (owner's decision).** ComfyUI (Breeze, OmniVoice) covers everything Video Tool used it for; only VoiceStudio's own extras (dubbing, audiobooks, its UI) are gone. Server: the `omnivoice` container and its 17.3 GB image deleted; `voice.atanusroy.com` taken out of `/etc/cloudflared/config.yml` (backup in `/home/roy/backups/`; the Cloudflare DNS record is the owner's to delete); `--voicestudio off` dropped from `run-server.sh` (backup beside it) so the next deploy starts. `/mnt/bigdata/video-tool/voicestudio` (data) not touched. Code: `server/vt/voicestudio/`, its engine spec, installer, placement, setup step, CLI flags, tts engine, voice-lock profile path, VoiceStudio-only dialects, `scripts/voicestudio_models.py`, `server/assets/voicestudio/`, the Studio card and wizard text. 97 voice/engine tests pass.

**Dragging one element moved others (owner report).** Two causes: (1) the timeline re-packed every element chip into rows after each change, so chips and the lanes below jumped (`Timeline.tsx` `pack` now keeps each chip's row); (2) the composer re-paged a scene around an edited element, so a sticker's end moved and the next picture was pulled to the scene start. Now `editor_timing.edit_element` pins the other elements of the scene to the times they showed, paging only stops for hand-placed elements (`_placed`), and the opening-picture rule only moves the scene's first element when it is automatic. `tests/test_free_editor_timing.py::test_moving_one_picture_leaves_the_other_pictures_where_they_were` fails on the old code (sticker 2.12-6.505 -> 2.12-11.025) and passes. 349 composer/director/editor tests pass.

**"The built-in rules directed this video" (owner report).** The AI wrote a place as `backdrop: {type: room, time: day}`; nothing checked it, `compile_script` raised and the plan fell back to rules. `ScriptScene.backdrop` now describes itself in the schema the AI reads, and `validate_script` returns the mistake to the AI (media from the bin; a place belongs in `sets`). Test in `tests/test_script.py`.

**Installed on this PC (owner's request).** Client and server rebuilt and installed with `/S /D=` to `E:\UltimateVideoTool\Client` and `...\Server`; the server's `%APPDATA%\Ultimate Video Tool Server` is a junction to `E:\UltimateVideoTool\ServerData`. First start set up Python in 220 s and found the RTX 4050 (6 GB). A cartoon made through it with "Claude on the server" (Sonnet) directed without a fallback: 23.7 s, 1080x1920, 536 s from start to export. Seen in its frames: two pictures stacked on each other twice (sunrise over the shop, a clock over the shop), a tiny boat icon, a character cut at the right edge. Note for agents: Electron apps started from this editor's shell need `ELECTRON_RUN_AS_NODE` removed.

**GPU server scratch (A7):** context, new_flow, retention, sounds, transform pass there; connect (needs the network address), design, director, edge, export, journey, simple, stick fail and are not yet looked at; comfy suites not run (the owner's ComfyUI). Scratch stopped.

## 2026-11-02 (Codex) — director choice (implementation complete; local live paths verified)

**Plan:** Build the director registry and fallback selection as one shared `server/vt/` capability, expose it through `/api/directors`, project
creation, CLI, MCP, and the Studio New/Settings flows, then connect the desktop WebSocket client so a logged-in local Claude can answer a
remote server's directing request with Video Tool MCP tools only. Verify registry/selection, fake-device completion, timeout fallback, and
tool allowlisting with focused tests; then typecheck/build Studio, run the related suite and full pytest, restart the lab Studio, and make
and judge the billionaire comparison through the real UI and GPU path.

**Built:** `server/vt/directors.py` owns the live registry, fallback policy and targeted request broker; `/api/directors` and a revocable
desktop-director MCP token are exposed; project options and metadata record the requested/resolved director and fallback reason. Reel and
ordinary plan paths now honor client Claude, server Claude and local fallback. The Studio New flow has a director step, Settings has order
and timeout controls, Review shows attribution, CLI creation commands accept `--director` and `vt directors` lists availability, and the
MCP `project.create` input carries the same choice. Electron detects/login-checks Claude, announces over `/ws`, runs it with only
`mcp__video-tool__*`, streams logs and reports completion (`client/desktop/director-runner.js`). Local Electron uses the bundled Python stdio MCP;
a client attached to a remote server uses a revocable HTTP MCP token. MCP now exposes `get_reel_plan` and `check_reel_plan`, including full
self-contained picture prompts and actionable `picture.place` / `picture.drawable` issues. Reconnect races, failed sends, Claude process
launch on Windows, one-token-per-session behavior, provider failure fallback, and accurate rules attribution were also closed.

**Verified:** all 6 `tests/test_director_choice.py` tests pass (targeted completion, absence, reconnect race, send failure, prompt/tool names,
reel-plan MCP payload/checks, API registration). The existing non-ASGI plan tests reached 15 passes before the first TestClient test was
stopped. Electron syntax and `npm run test:director` pass, including both stdio/HTTP MCP definitions and the exact tool allowlist. Python
compiles; schema construction, CLI listing/help, `git diff --check`, and the backspace scan pass. Studio `npx tsc --noEmit` and `npm run
build` pass. A real Studio was started on port 8878 and the New page loaded visibly in Chrome.

**Live verification resumed at the owner's request:** rebuilt `client/studio/dist`, started the real Studio on port 8878, and drove the complete
New flow in Chrome. Project `2026-11-02-why-do-small-habits-matter` selected **Claude on the server**, completed all 15 stages, rendered an
8.48 s vertical video, and saved `director.requested = director.who = claude-server`. Settings visibly showed Local AI and server Claude
Ready; `/p/<id>/pro` visibly showed `Who directed this video: Claude on the server`. Frames were inspected at about 1 s, 5 s, and 7 s. The
visual story and scene transitions worked, but the viewer check correctly flagged five retention-risk moments and four captions that pass
too quickly (first at 1.8 s); that pacing problem belongs to the later retention/caption task, not director selection.

Installed the locked Electron packages, launched `npm run start:repo`, and drove a second real flow through the desktop app. Electron
visibly offered **Claude on This computer — Ready on this device**. Project `2026-11-02-a-small-habit-becomes-easier-when` selected it,
completed the WebSocket/stdin Claude handoff, saved `director.requested = director.who = claude@local-app` with `planner = claude`, and
rendered a 3.58 s vertical video. A fresh local Electron server first tried to download its missing recommended `gemma3:4b`; cancelling the
synthetic run cannot interrupt `llm.pull()` because that stream has no cancellation hook. After the one-time model setup/restart, the
client-Claude handoff and render completed. `npm run test:director` and the Studio production build pass. The full pytest run is executing
outside the sandbox (Windows socket tests now work there); it reached 48% with one failure marker and several expected skips at the time of
this update, so its final failure details still need to be recorded. The real billionaire GPU comparison still requires the owner's
`GPU_PASS`. The separately rerun documented baseline failure remains exactly
`tests/test_music_auto.py::test_mood_picks_a_fitting_track_stably`: sports selects `upbeat`, while the test expects `hiphop`. No commit or
push was made.

## 2026-11-01, later (Claude Code) — styles, remote Claude, GPU builds, timeline, lab round 2 + matrix

**Done and verified (committed on `client-server`):**
- **66 film styles from lemo-opuscar** (MIT): `scripts/import_lemo_styles.py` -> `server/design/styles/<slug>.json` (style bibles) +
  `server/design/themes/style-<slug>/theme.json` (palette from the bible or its poster, its typeface, WCAG contrast, `picture: line` for drawn looks).
  26 typefaces added (`server/renderer/scripts/build-fonts.mjs`). `server/vt/styles.py`, modules `style.list` / `style.get`, `vt styles`, `/api/styles`.
  Planning and script tasks now carry `craft_rules`, the chosen `style` bible and the current `craft_report`.
  Gallery: `scripts/style_gallery.py` -> `C:\Users\Roy\Videos\Video Tool Lab\styles-gallery\index.html` (3 frames per style).
- **Remote Claude**: MCP `prepare_upload` gives a curl / PowerShell line with a one-time ticket (`PUT /api/uploads/<id>/file?ticket=`);
  `create_project` / `add_media` take `upload:<id>`. Test in `tests/test_upload_resume.py`.
- **Every NVIDIA GPU**: `server/vt/gpu_detect.py` (cu128 RTX 50 / cu124 default / cu118 old drivers / cpu), torch builds are uv extras
  (`--extra cu124` etc., one `uv.lock`); setup.ps1 / setup.sh / desktop bootstrap pick it; `vt doctor` shows "GPU build". Local: cu124.
  **Sync command is now** `.tools\uv.exe sync --extra dev --extra cu124`.
- **Timeline**: `client/studio/e2e/perf_timeline.mjs` measures frame times + Chrome layout/script costs. Fixed: timeline rebuilt on every clock tick
  during playback (Review.tsx memo) and zoom glide 15 -> 5 renders (Timeline.tsx). Play median 33 -> 16.8 ms, zoom jank 36 -> 16 %
  (machine under load). Conclusion: the slowness was React re-rendering, not Electron/JS; Rust/Tauri would not have fixed it.
- Context AI: tolerant beat-id repair (gemma4 answers no longer discarded). Captions: phrase splitter. Craft check + hook fix.

**Running / next:** round 2 (`round-02\`, same 10 cases as round 1) then the 69-video covering matrix (`matrix\`, `video_lab.py --matrix`)
start automatically. Then: compare rounds (`video_lab.py --compare <r1> <r2>`), judge sheets, fix, re-run. Not yet done: Review page
craft checklist UI; style picker grouping in the New flow (66 styles now appear in the theme list); deploy to the GPU server again.

## 2026-11-01 (Claude Code) — retention lab, craft rules, reference skills

**Done and verified (all committed on `client-server`):**
- Video lab `scripts/video_lab.py`: 10 cases (explainer, Bangla script, two real recordings, cartoon story, product, infographic, stick,
  emoji, 16:9 debate). Round 1 in `C:\Users\Roy\Videos\Video Tool Lab\round-01\` (scores: infographic 48, mixed-wide 54, product 61,
  Bangla 63, stick 80, others 90-100; by eye the high scores were too kind).
- Retention scorecard: new *picture hold* (changes over 8 % of the screen, captions excluded) and *fill*; weights rebalanced.
- Heartbeat: where no safe picture fits, the spoken word in big type (never a wrong-sense picture); key-term filter fixed ("the" was a key term).
- Topic detection from the opening sentence (`terms.topic_terms`); a verb that only starts sentences is not a name ("Skip").
- Spoken compound numbers ("eighty four percent" = 84 %, was shown as 4 %): `server/vt/planner/rules.py`, `tests/test_spoken_numbers.py`.
- Captions: phrase splitter (2-3 words, max 4; never end on a function word; never split a number; no lone words; appear 0.06 s after the word).
- Craft rules module `server/vt/craft.py` (24 rules with sources, 10 measured), modules `craft.rules` / `craft.check`, pipeline writes `craft.json`
  and opens the hook on the topic (`fix_hook`). On round-1 plans the check scores infographic 0, product 42, explainer 55 and finds every
  invented figure.
- A note about the video ("The video describes ...") no longer becomes the opening title (`archetypes.b_title_card`, context schema).
- One-click assistants (Claude Code verified with the real CLI, locally and against the GPU server).

**In progress / next:** lemo-opuscar styles; craft module in MCP tools / CLI / API / Review page; remote media upload for remote Claude;
CUDA matrix; lab round 2 and the full combination run; timeline profiling.

## 2026-10-31 (Claude Code) — client/server CS1-CS6

See `docs/plans/PLAN-CLIENT-SERVER.MD` (Progress sections) and the git log from `a64f68a` to `e7ec5b0`.

## 2026-11-01 (Claude Code): one card, find any ComfyUI, VRAM fit

- Owner's direction: one GPU per server (a typical PC has one); use the owner's EXISTING ComfyUI (8188, V100, behind the Cloudflare
  tunnel comfy.atanusroy.com) for everything; the second ComfyUI (8189, comfyui-audio.service) was stopped and disabled at the owner's request.
- `server/vt/engines/fit.py`: the VRAM calculator (weights at run precision + working memory + CUDA share; RAM = parked models + a read buffer).
  Picture "recipes" for the same Z-Image graph: zimage-full (bf16, 24 GB+), zimage-fp8 (UNET weight_dtype fp8_e4m3fn + Comfy-Org
  qwen_3_4b_fp8_mixed: 12/16 GB), zimage-fp8-small-text (fp4_mixed text reader: low RAM), zimage-nvfp4 (RTX 50). A set is picked only with
  15 % headroom (COMFORT) unless nothing else fits; partial offload only as a last resort. Language model by card: gemma3 12b/4b/1b.
- `server/vt/engines/discover.py`: scan a host (usual ports, or every port with deep=True) for ComfyUI (/system_stats) and Ollama ("Ollama is
  running" at /: Open WebUI also answers /api/version). On the server itself: process folder, CUDA_VISIBLE_DEVICES, systemd unit, and
  Cloudflare tunnel ingress (marks "published at ...").
- `server/vt/engines/prepare.py`: plan/prepare/use: download the set's missing files into the instance's own folders (/internal/folder_paths),
  check the graph, save comfy_url + picture_recipe; dead workers dropped. Remote instance + missing files = "install Video Tool's server there".
- `picture_workflow()` (server/vt/comfy/workflows.py) writes the recipe's loaders into zimage_t2i; reachable() attaches it as client.workflow.
  zimage_t2i_12gb.json removed. `llm.release()` unloads Ollama before pictures; `llm.server_vram_gb()` sizes the model by the server's card.
- Downloads: `installers.fetch` takes a lock file (two writers corrupted one .part on the server and lost the file).
- API: GET /api/discover, GET|POST /api/discover/prepare. CLI: `vt engine find [host] [--deep]`, `vt engine use URL [--recipe] [--yes]`,
  and the first `vt server` asks which ComfyUI to use. Studio: Engines page, "Picture makers found" (components/FindEngines.tsx).
- Tests: tests/test_engine_fit.py. End-to-end script: scratchpad e2e_onegpu.py (results in Videos/Video Tool Lab/story/one-gpu).
- Per-picture unload bug: `relieve_memory()` ran before EVERY picture and, with the server's RAM held by another job, reloaded the 12 GB
  model each time (2-5 min a picture). Now once before the batch and on a retry only: 20 s a picture on the RTX 3060.
- The owner moved ComfyUI 8188 to the RTX 3060 (CUDA_VISIBLE_DEVICES=1 in its service override; backup override.conf.bak-v100).
- Self-contained prompts (owner: "each image is generated separately, the prompt must not rely on context"): plan `idea.places` and
  `idea.cast` + `moment.place`; ops set_place / set_moment_place / set_cast; prompt_for(draw, style, cast_for(draw, cast), place).
  Director prompt (server/vt/reel/reading.py SYSTEM) teaches it; craft rules picture.place + picture.drawable (measured: no place, no size beside
  something big, negations, similes). Found and fixed literal backspace characters (a mangled `\b`) in craft.py and director/archetypes.py.
- Model bench (scratchpad bench_models.py, 5 hard shots, 3060): Z-Image Turbo 8-bit 21 s/picture; FLUX.2 Klein 4B 9 s/picture, better
  rooms and weather; both 11.5 GB peak; neither draws an upside-down bicycle (hence "close-up of the telling detail"). Qwen-Image 2.1
  Turbo int8 next. Models on the server's SSD (/run/media/roy/OPT/comfyui-models, fstab entry by UUID, nofail; extra_model_paths.yaml
  section fast_ssd, backup .bak-before-ssd); the HDD (5400 rpm) made each first load 5 min.
- Planned (not built): docs/plans/PLAN-CLOUD-AI.MD: OpenRouter key set once and kept in the OS keychain (headless: 600 file), hard budget, cloud director/critic/voice roles with local fallback, and a "collage promo" video type. `.env` added to .gitignore (it held the OpenRouter key, unignored).
- Round 1 done: The Last Lamp with FLUX.2 Klein (places + cast + drawable prompts) → story/one-gpu/the-last-lamp-klein-v2.mp4 (63.6 s; 29
  pictures in 5.9 min). Close-ups now take the place's visible details as a soft background (the place name drew the lighthouse's outside);
  the 9:16 paper-fit picture is 68 % tall so a two-line caption clears it. Left: Mira drawn twice in s21, straight stairs for "winding".
- Picture sets klein-4b (default 12 GB+), klein-4b-fp8, qwen21-turbo, each with its own graph (server/assets/comfy/workflows/klein_t2i.json,
  qwen21_t2i.json); the headroom rule (COMFORT) is off at the owner's request.
- Round 2, hand-back: elements now have an end. Schema `until_word`; the composer sets `until` (until_word, else over a picture: the
  sentence's end held 1.5-3 s); vt.js animates the exit. A text-only card scene longer than its line in a video with pictures borrows the
  nearest picture, which fades in when the card leaves (`backdrop.from`, keeping the card's own ink). tests/test_handback.py (7, one renders).
- Owner's reference script ("Why Do Billionaires Pay Less Tax Than You?") → script rules (craft area `script`): title spoken first,
  easy words in short sentences, question chain (measured, `craft.script_problems`); two named characters, toy round numbers then real
  facts, one takeaway line per part (rules for the director). Owner: "the entire script should be easy". An easy version written to those
  rules: samples/scripts/billionaire-tax-easy.txt (314 words, ~2 min; only facts from the owner's script).
- English only for now (owner: Bangla paused). A script is always spoken in the language of its letters (`tts.match_script`, in
  Project.create_from_script: API, CLI, MCP); English defaults everywhere (an English script had been read by the Bangla voice).
- Ollama pinned to the RTX 3060 on the server: CUDA_VISIBLE_DEVICES=<3060 UUID>, OLLAMA_SCHED_SPREAD=0, OLLAMA_LLM_LIBRARY=cuda_v12 (its
  Vulkan backend ignored the CUDA pin and used the V100); backup override.conf.bak-two-gpus. `llm.make_room()` asks ComfyUI on the same
  computer to unload before the local AI answers when the card is nearly full (mirror of llm.release()).
- Sentences: "Mr. Rich" no longer splits (ABBREV in server/vt/stages/words.py, in both splits). Script voices: `fit_script_words` puts typed words
  whose voice timing drifted into a pause back on the speech ("2011." had been cut from the transcript and captions).
- Local director: returns a cast and places now (moments get their place); named people, no words in pictures in its prompt.
- Director comparison on the billionaire script: local AI (2026-11-01-billionaire-tax-local-ai) vs Claude (…-claude, directed through the plan
  ops by scripts/lab/claude_direct_billionaire.py), drawn on the 3060 → story/one-gpu/billionaire-*.mp4. Plan for choosing the director
  and for Claude on the client PC directing a remote server: docs/plans/PLAN-DIRECTOR-CHOICE.MD.
- Director comparison judged (story/one-gpu/billionaire-local-ai.mp4 vs billionaire-claude.mp4, 107 s each): Claude wins clearly. Same Jack
  and Mr. Rich in every frame, every frame carries its line, a BUY. BORROW. DIE. card. The local AI let a fallback figure take half the
  video, drew two Mr. Riches, and put garbled words on calendars and notebooks.
- Caption lines keep "Mr. Rich" together (composer _tidy_chunks uses words.ABBREV). Rule picture.drawable also flags objects that carry
  writing (newspaper, calendar, sign, screen, counter...) unless shown closed / from the side / far away; the director prompt says the same.
- WARNING for anyone editing: Python written through a bash heredoc turned regex `\b` into a literal backspace (chr 8) three times today
  (craft.py, director/archetypes.py). Check with: python -c "import pathlib;print([p for p in pathlib.Path('vt').rglob('*.py') if chr(8) in p.read_text(encoding='utf-8')])"
- 2026-11-02: CODEX-HANDOFF.md rewritten as the starting brief for Codex: current environment (8188 and Ollama on the 3060, models on the SSD,
  no commits, English only), what the owner wants videos to be like, tasks 1-9 in order (director choice first), known problems and traps.
- 2026-11-02 caption mismatch investigation and verification: trace the saved transcript through composition and the actual browser preview;
  success means editing walk to run displays RUN without a reload. Reproduced HTTP 500 after transcript save: generated theme missing from
  the library. Added Project.theme() project-local snapshots and recovery from embedded preview themes, used by compose_project.
  tests/test_caption_live_edit.py passes both all-format correction and missing-theme recovery regressions. Reapplied the already-saved run
  correction on the restarted local Studio :8878. In Chrome, changed run→walk→run through the caption field and confirmed the preview
  visibly reads RUN EACH at ~2.55 seconds without refreshing. Latest Studio typecheck/build passes. No export or narration change claimed;
  this verifies the editable video preview. Full UI-audit suite remains pending, not passed.
- 2026-11-02: Simplified the everyday desktop flow after visual testing. Projects no longer interrupts with a setup banner. New Video is now
  exactly three steps: add content, choose posting shape, create. Every optional choice remains visible on the final screen in plain language
  (language, style, director, look, music, captions, voice, pace, speech cleanup, length, sound effects, unusual words and own pictures).
  Settings now starts with three normal choices and keeps the complete settings list visible below with human labels; there is no hidden
  Advanced section. Remote GPU services are configured at 192.168.123.47 (Ollama 11434, ComfyUI 8188), and the UI reports the GPU server as
  connected without exposing technical details in the normal flow. Electron visual checks passed for Projects, all three New Video steps,
  the full visible choices screen and Settings. Verification: Studio production build passes; desktop `npm run test:director` passes;
  `.venv\\Scripts\\python.exe -m pytest tests/test_director_choice.py -q` passes 6/6. Running the system Python instead of `.venv` fails
  collection because that interpreter does not have httpx; this is an environment mismatch, not an app failure.
- 2026-11-02 editor workflow/precision pass: inspect pointer-to-time handling, save races and panel layout; verify exact timing against
  the live Studio on a disposable copy and with regression tests, then visually exercise the rebuilt app when the desktop is available.
  Implemented automatic app-sidebar collapse, explicit panel/focus toggles, task-based left navigation, context-based right controls,
  precise time fields and understandable timing labels. Fixed final pointer release coordinates, handle offsets, exact splits, source
  offsets when trimming, fades after shortening, locked tracks, stale save/refetch responses and phantom undo steps. Scene splitting now
  shows actual sentence choices; it no longer silently moves a click to another time. Scene-boundary drag previews match their landing.
  Added live local layer preview updates, pending element-save flush, selection exclusivity, narrow-window timeline access, responsive
  preview sizing and form/dialog-safe shortcuts. Voice edits are serialized without accepting stale output coordinates while saving.
  Validation: Studio production build passes; 13 Node timeline/save-race tests pass; focused Python audio/layers/caption selection passes
  with one optional skip. Live API QA on 2026-11-02-why-do-small-habits-matter-copy verifies split at 2.137s, cut exactly 0.500s, mute/gain,
  undo/redo, and layer text/timing/position/opacity in portrait, square and landscape data. Baseline restored; user's original untouched.
  Full pytest is running in docs/evidence/editor-full-tests.log. Found/fixed frontend API expectation 6 vs backend 7; targeted test passes.
  Visual sign-off is outstanding: Windows is locked and Cua cannot activate Chrome. Asked user to unlock; did not bypass the lock or
  claim visual QA. The revised layout must still be inspected and exercised in the live UI. No new rendered video/export claimed.
  Follow-up validation: remaining backend selection completed in 233s (375 passed, one stale music-catalogue test failed). Repaired that
  test using a real isolated catalogue for preference/variety, with separate fallback and actual bundled-track checks; all five music
  tests now pass. No music-selection behavior changed. Full pytest remains in slow real-recording ASR equivalence at 20:24; its first
  API-version failure is fixed and separately verified. Windows still locked on the final Cua check. No visual pass or full-suite pass claimed.
- 2026-11-02 follow-up plan: cloned and inspected Concat/Filmcraft source and screenshots; cross-checked existing components, layers,
  renderer and director/MCP catalogue. Recorded scope and acceptance in docs/plans/PLAN-RESPONSIVE-EDITOR.MD before implementation.
  Priorities: canonical scene-boundary destinations and loss prevention; shared searchable component browser; a fully integrated Shape
  component; compact responsive layout; actual UI checks when Cua permits. Existing 39 components and layered editing will be reused.

- 2026-11-03 continuation plan and outcome: finish free editor semantics first, then compare docs vision against registered modules, UI routes and actual Director discovery. Implement shared connections rather than new isolated controls; verify model persistence and all aspect ratios, then run UI checks.
  Replaced sentence-bound edges with exact seconds, enabled independent visual/action/caption timing, live drafts, sound extraction and caption history; removed data-dropping overlay/SFX limits and automatic removal of edited visuals; fixed action index stability and split duplication. Added real renderer library previews and opaque dropdowns, reversible Video settings and responsive panels.
  Audit found module discovery schemas were truncated and new editor actions/graphics were unavailable to the Director. Shared exact editor functions now drive timeline.edit_scene; timeline.place preserves canonical components, rejects unsupported fragments before saving and recomposes previews. Agent discovery retains complete catalogue/schema data and includes described tools in its recent working set. Studio exposes the registry under AI → All video tools, with ordinary forms, prerequisites and results. New offers all existing caption styles and optional closing line. Fixed settings stale overwrite, narrow address field and false connection claim.
  Evidence: docs/AUDIT-2026-11-03.md and capability-inventory.json (165 modules, 135 autonomous, 40 components, 162 routes, 18 pages, clean registry). 41+1 initial editor, 113 expanded, 69 final focused Python cases; 17 Node behavior tests; Studio build, desktop Director runner and docs checker pass. Live disposable-copy precision QA passes and restores baseline. Real free-visual frames inspected; independent character/shape frames rendered. Full and fast regression logs are still running at this checkpoint; one stale 39-component assertion was repaired and passes in the focused rerun. No full-suite or fresh interactive visual pass claimed. No remote deployment or social posting performed.

- 2026-11-03 fresh UI acceptance and final corrections: Cua now works. Verified the disposable copy in desktop, 960px and 400x664 layouts, actual Title example, opaque operation dropdown, settings return, live RUN-to-SPRINT caption draft and Escape cancellation, exact boundary drag to 1.879s and undo to 1.600s. Caption editing moved from a preview-covering modal into Details; transcript typing now previews too. Reset tab scroll, corrected whole-video helper copy, protected mobile time-field width, and added typed custom tool details. Normal desktop restored; original project unchanged.
  Fixed fill.graphic slot timing override and English language-detection fallback. Broad non-slow run completed: 1142 passed, 4 skipped, 3 stale assertions failed; 15-case and final 48-case reruns pass corrected assertions. Latest Studio build and 17 Node checks pass; capability inventory remains 165/135 autonomous/164 forms/40 components/162 routes/18 pages, clean lint. Local Studio restarted PID 34584; live precision API QA passes and restores baseline. Slow full regression 26011 remains running, last 65%; inspect final failures before full sign-off. Audit and handoff updated; no deployment, posting or commits.

- 2026-11-03 new scope plan: rebuild sharing around selecting any project, then export readiness, account selection and a single post composer; replace credentials JSON with platform-specific fields and reuse account groups as optional shortcuts. Redesign Shorts around source → picks → editable clips, simplify Media into visual tabs and a contextual item panel, and reduce Inspector clutter without removing capabilities. Audit installed skill docs plus the two supplied repositories and linked capabilities; adapt them as fixed reusable character/environment/motion/text presets through the canonical renderer, Director, API and UI. Rename the product Ultimate Video Tool; validate and repair Windows/Linux client/server packaging and CI, build installers, test local installation, and release only the concrete tested distribution. Verify backend contracts with isolated mocks, visual UI using Cua, real render samples, installer smoke checks and artifact checksums. Preserve the existing uncommitted source and user projects.

- 2026-11-03 skills/Direction continuation: implemented the selection-first Share/Shorts workflows, compact inspectors/media tabs, reusable story kit, Three.js environments, canonical animation keyframes, 16 templates and shared Director capability modules. Added per-scene editable Direction, model/prompt choices, recorded generation history, image/video regeneration and universal scene voice replacement. Fixed voice edits regrouping beats and breaking scenes; hidden caption anchors now survive shorter replacements. Exact timing and one-step voice/caption undo are tested. Added generation conflict guards and retained Direction drafts/jobs across tool switches. Full checkpoint before Direction: 1172 passed, 4 skipped. Latest Direction/voice/motion/words/pipeline: 33 passed. Studio build and 19 Node tests pass. Earlier story/motion rendered evidence was inspected. Latest Cua retry still reports local browser use disabled; no fresh UI sign-off. New caption-render verification is running in direction-render.log. Updated audit records capabilities and limitations; old installers are stale, final release pending. No remote service changes, posting, commits or pushes.

  Follow-up: qa_direction.py completed; inspected real rendered “Run every day.” captions in portrait, square and landscape, with exact undo restoration. Documentation checker passes after resolving archived research links to upstream. Restarted local :8878 and verified the disposable-copy Direction endpoint exposes seven picture recipes and two video workflows. Corrected narration defaults to follow exact scene timing after boundary edits, rather than old beat ownership; regression added. Fresh interactive QA still blocked by the local-browser Work setting.

- 2026-11-03 browser access restored: in-app browser now works. Restarted the stopped lab Studio on :8878 (launcher 35572) and visually tested the disposable copy. Direction draft survives tool navigation; picture/voice controls load; live RUN → SPRINT appears in the actual preview and Escape restores RUN; Video settings toggles back to caption selection. Typewriter preview renders; insertion exposes Motion controls; Slide creates editable animation points; two undos restore one original scene component and clear undo. Checked 1440×900 and 400×760. Found excessive tool-header height; changed tool navigation to two rows and Direction tabs to one row, rebuilt and inspected the improved mobile drawer. Share accepts an unexported project and shows its Export action; Accounts onboarding and Shorts Upload/Your videos entry screens inspected. This is focused visual acceptance, not all options or real GPU generation, social posting, installer/release acceptance. Browser viewport override reset; IAB tab marked for continuation. Latest Studio build passes (visual-resume-build.log).

- 2026-11-03 home-only remote installation: owner explicitly authorized SSH installation and chose existing ComfyUI. Fresh app/data/private Python CPU env/private Node/renderer in /home/roy/ultimate-video-tool-server; full web UI on :8790, own enabled user service active at login. Added full-server archive option with Studio/assets. Existing engines untouched. UI paired and inspected with zero projects; New defaults show Best available director and Best available voice (Breeze/OmniVoice), with Director voice casting. Fixed old Edge defaults in creation, scene defaults and Director modules; explicit selections retained. Actual Breeze speech 2.24s, Klein image, frame and 1080×1920 H.264/AAC export passed; frame inspected. 28 core/packaging and 19 module tests pass; final defaults regression and Studio build pass. See docs/ops/home-server-2026-11-03.md. Linger disabled, so boot-before-login is outside this home-only scope. No password stored in files.

- 2026-11-03 architecture correction: implemented independent desktop native Claude/Codex companion and selected processing-server ownership. Added Codex routing, paired-device run ownership, reconnect/readiness/cancellation, worker-based status checks and same-version runtime fingerprint refresh. Server setup now discovers existing engines, validates server-native storage roots, snapshots install choices, selects GPU/fitted picture files, assigns separate managed-engine ports, offers empty-Ollama model preparation, and checks existing Comfy missing files directly in the four-step wizard. Fixed two setup response/save contract bugs and ambiguous loopback/capability wording. Deployed only the isolated /home/roy Video Tool service; visual connection and existing Klein workflow readiness passed. Real local Codex MCP read-only call passed; focused Python and three Node suites/Studio build pass. Rebuilt Windows installer with companion files verified; installation smoke test still underway. Details/limits in docs/evidence/client-server-acceptance.md.

Final architecture acceptance: architecture-acceptance-final.xml reports 45 passed / 0 failed. All three native Node checks and docs checker pass. Windows installer upgrade exited 0, installed companion files verified. Previous connection choice preserved in connection-before-server-architecture.json; current desktop choice targets http://192.168.123.47:8790 as authorized. Installed app startup log confirms that target and its Studio window is enumerated. Native window inspection hit app approval timeout, so do not claim native visual acceptance; browser setup/connection/model readiness/final Done were visibly verified. No verification processes intentionally left running.

## Product directory split — latest, 2026-11-03

Owner explicitly rejected a workspace bundled with the server. This supersedes the combined server-edition architecture above. Physical roots are client/ (studio + desktop client/companion/protected UI proxy) and server/ (vt + renderer + design/assets + desktop server manager + packaging + pyproject/uv.lock). No root symlinks. Root pyproject is pytest configuration only; root .venv is retained as the existing test tool environment. User projects/data remain in their original locations; no storage ownership migration was inferred.

Client now loads its own built UI through a session-protected loopback transport, with isolated per-processing-server Electron cookie partitions; API/media/WebSockets go to the selected server. It ships only ws as a production dependency and no Python/server bootstrap/resources. Server API no longer has an editor SPA fallback. Its / and /manage are standalone management pages, and native managers use Engine settings, not Open workspace.

Remote .47 API now serves management only; old app/studio files were moved to a separate /home/roy legacy backup. Linux GTK manager remains a user-home app/tray control (Electron sandbox unavailable; no system security changes). Both Windows products have separate manifests/locks/builds; inspected client resources are app.asar + studio, inspected server resources are app.asar + app-src with no Studio. Final installers built (client ~82MB, server ~237MB); per-user upgrade smoke test is underway. Preserve old data.

Node transport, companion, Director runner, server ports/control/bootstrap tests pass. Developer scripts implemented with private Node/uv/Python, role selection, updates, isolated dev data, launchers and JSON readiness. Real isolated client-only install/update with spaces and preserved data passes, plus PS parse/check. Full clean Linux development installation not yet accepted. Backend tests and final docs/installer checks still underway; inspect product-split-final.xml/log and package logs. Local Vite :5173 is running client UI against .47; paired and visually confirmed projects + New flow. IAB server tab is management; local client tab is the separate editor. Do not claim every historical task/test or native UI audit is complete.

- 2026-11-03 contained server UI: Engine settings and logs now remain inside the native app, with Back navigation, on Windows/Electron and Linux/GTK-WebKit. Removed external browser/log editor launch paths, restricted embedded navigation and native IPC, added action plus actual UI-state tests. Linux manager deployed and WebKit process checked. Server management embedding policy deployed to the isolated home-only service. Focused product acceptance: 54 Python passes, 12 overlapping boundary guards, 9 storage/caption/path passes; independent developer client install/update tested on both OSes. Native visual click-through remains explicitly unaccepted.
- Windows containment upgrade exited 0. Installed internal engine/log views verified in app.asar; retained runtime refreshed and API returned to healthy operation. Final artifact hashes refreshed and docs checker passed (252 links, 489 paths/tests, 13 phases).


## 2026-11-03 — Recording pipeline and GPU correction

Restored original 1920×1080 canvas and normal captions after owner rejected the extra band. Ran the real Pipeline.run and production export. Rejected/quarantined a frozen-source export; fixed HyperFrames runtime video discovery by inlining the actual video factory. Real eight-second source-frame checks passed on Windows and Linux. First recording now has two checked exports locally; second recording remains in the active batch. Music for the original second recording is queued next; full-screen motion cutaway experiment is deferred. See docs/ACTIVE-WORK.md.

Owner requires GPU whenever available. Removed QA CPU override, made UI acceleration automatic, added actual NVIDIA encoder probes and CUDA selection respect. Initial browser GPU test selected V100 despite pinned NVENC; fixed Linux browser binding with Vulkan and ANGLE device selection. Subsequent real browser probe names RTX 3060; NVENC also verified RTX 3060. Hardware eight-second render passed source comparisons (errors 1.154 and 0.885 at 480×270). Renderer now records acceleration logs/reports and shows fallback reason; incomplete hidden render files are excluded from export listings. Current 32 focused Python tests, 23 timeline tests and client build passed. No claim of clean cross-platform production acceptance; no commit/push/release performed.

## 2026-11-03 — Owner stop; documentation-only handoff

The owner stopped all work, requested cleanup and CLAUDE-HANDOFF.md, then explicitly prohibited further coding and asked for documentation only. Remote QA process tree and local Vite PID 42580 were stopped; existing installed engine services were not stopped. A comprehensive cleanup pass was not executed. No further coding/tests/builds/renders/cleanup are authorized. Full change/state summary is in CLAUDE-HANDOFF.md and supersedes earlier running/completion claims.

A local RTX 4050 test export was mistakenly launched despite the remote-only processing instruction; it had exited when checked. The owner explicitly objected. GPU-by-default production behavior is not permission to run the client PC GPU. This boundary is recorded in both handoffs and the stopped queue.

Final read-only inventory found the remote data/projects directory empty, with no cause established. The download helper's direct sftp.get destinations were truncated when the remote MP4 references failed. Three local MP4 paths are zero-byte and invalid; prior successful source/visual checks do not make them deliverable now. Source recordings, code, subtitles, PNG evidence and manifests were not removed by a cleanup pass. Atomic download replacement remains unimplemented because coding was stopped. Recovery/recreation requires a new owner instruction. Do not resume the historical queue automatically.

## 2026-11-03 night (Claude): clean reinstall, recording 2, server stats, GPU assignment, client UX
- Cleaned both machines (only Video Tool's own folders), reinstalled from scratch: server package + `scripts/lab/install_server_fresh.py` (cu124 build now chosen by `install-engine.sh`),
  native manager + Applications entry, client installer rebuilt and installed. Details and what was not touched: top of CLAUDE-HANDOFF.md.
- Recording 2 (`2026-11-02 09-13-35.mp4`) through the full pipeline with music on the 3060: run 1 judged NOT proper (6 black flashes introduced by fade transitions, a wipe-glitch frame,
  a full-screen card over the recording); cause "auto" = generic explainer; fix: a no-face picture video starts in the protected "subtitles" mode. Run 2 started (dist/recording-run-v2).
- New: `vt/sysstats.py` + `vt/gpuassign.py` (API, `vt system`, `vt gpu`, MCP tools, Server page, GPU assignment card); Settings 9 -> 5 sections; dashboard opens the editor while exporting;
  client `--server/--code` command line; safe downloads; English speech model large-v3 on GPU; Linux CUDA library loading; steps spacing; render tests CPU-only.
- Disclosure: my earlier runs of `tests/test_handback.py::test_rendered_frame_after_the_exit_shows_the_picture` and `test_backdrop_render.py` took one browser snapshot each on THIS PC with the
  default `gpu=True` (possibly the RTX 4050). Both now pass `gpu=False`.
- Plans: `docs/plans/PLAN-CLIENT-UX.MD` (this redesign), `PLAN-DIRECTOR-CHOICE.MD` (already built by Codex: Claude on this PC is listed and first in the order when the app is open), `PLAN-CLOUD-AI.MD`.

### 2026-11-04 (Claude) — recording 2, run 3 and command line
- Protected recording path used theme "auto" (not a real theme) and failed at compose: now `minimal` (server/vt/pipeline.py). Deployed to the GPU server.
- Command line documented in client/README.md: `--server=URL --code=CODE` (the `=` form; the space form can exit the app).
- New checker: `python scripts/lab/judge_recording.py <edited.mp4> <original.mp4>` (introduced black flashes, music vs speech level, captions, contact grid). Run 1 failed it (6 introduced flashes, music only ~9 dB under speech). Run 3 verdict: PASS on picture (0 introduced black flashes, full screen kept, 343 captions, duration kept); music sat 10 dB under speech (judge said too loud) so the default music_volume went 0.14 -> 0.10 (schema, mux, SoundPanel). Needs a re-run to confirm.
- Still open: silent uninstaller leaves program files (cause unknown).

### 2026-11-04 (Claude) — sound mix controls, preview speed
- New options: `duck`, `duck_amount`, `duck_release`, `target_lufs`, `music_fade_in`, `music_fade_out` (schema, mux, pipeline, export body). Music level is shown in dB (0.10 = -20 dB). Component `client/studio/src/components/MusicMix.tsx` is used in the editor Sound panel and on the Export page; each setting is marked Automatic (system default) or Yours (with reset).
- A smoke test caught an unconnected ducking output when ducking was off; fixed. tests/test_music_mix.py covers every setting.
- Preview playback: the loop draws every other frame when the page is slow (sound stays the clock) and updates the clock/slider ~15 times a second (client/studio/src/review/Preview.tsx).
- Client installer rebuilt (dist/fresh-2026-11-03/client) and installed silently; server code deployed to the GPU server.

### 2026-11-04 (Claude) — jobs on the Server page, desktop/web coherence, icons
- Jobs: every job keeps its own log (steps + log lines + trace on failure) in server/vt/server/jobs.py; GET /api/jobs/{id}/log?after=N; Server page has a Jobs panel (client/studio/src/components/JobsPanel.tsx): progress, stage, elapsed, ETA, Stop, "Show details" opens a followable log with Everything/Steps/Problems filter, copy and save. tests/test_job_log.py.
- Desktop vs web: Select (batch) and search on the dashboard only appeared with 3 / 9+ videos; now they show with 1+ (filters with 2+). "Show in folder"/"Open folder" now opens only when the request is from the server's own computer; otherwise the app says where the files are on the server (client/studio/src/openFolder.ts).
- Engine cards (Language AI / Pictures and clips): the "Picture models" block now sits inside the card's rows; results use a status line with a dot.
- Icons: client orange, server blue. The Windows exe icon was missing because signAndEditExecutable=false skips rcedit: embed it with rcedit-x64 on win-unpacked, then `electron-builder --prepackaged`.

### 2026-11-04 (Claude) - option pages, director's script review, HyperFrames pre-flight
- New video, last screen: every choice is a tile (Automatic/Yours) that opens its own page of visual cards (client/studio/src/pages/NewOptions.tsx + new-options.css): language, style, edit mode, director, look, music (listen to tracks), captions (real previews), voice, pace, clean-up, length, sound effects, words, pictures, and Director's script. No drop-downs.
- Director's script review (server/vt/server/script_review_routes.py, client pages/ScriptReview.tsx, route /p/{id}/script): scenes next to their words with what the director chose; layout and transition editable (scene PATCH); feedback to the director for one scene or the whole script (existing request queue; answers come back as options to choose); rounds recorded in script_review.json; approve and reopen. Option review_script (New > Director's script) sends the video here after planning; the editor has a Script button. tests/test_script_review.py.
- HyperFrames: it is the renderer (render + snapshot, GPU selection, fonts, composition contract). Not used before: its own check (lint, runtime errors, layout, motion, WCAG contrast; about 2 s, software browser). Now run before every export (vt/render/hyperframes.py::check, result in exports/.check-<aspect>.json, problems reported in progress), vt check <project>, and GET /api/projects/{id}/script-review/render-check with a Check before making card on the script page. Still unused: beats, audio, transcribe, catalog/add, compare, media-treatment, normalize-audio.

- 2026-11-04 closing pass: dark-theme override so checked option cards stay readable (new-options.css); scripts/build_client_windows.sh builds the installer with the icon embedded; handoffs updated; client reinstalled. Server script-review routes verified live.

- 2026-11-04 evening: explicit choices now win for recordings. Cause of "nothing applied": a screen recording is auto-set to "Keep my video" (recording_edit=subtitles), and New.tsx then forced music=null/sfx=false; the director is never asked in that mode (1 scene, planner=rules), and "Automatic" music was never resolved there (pipeline.stage_plan now resolves it first). screen_recording.layout keeps sfx cues in screen+graphics mode when sfx is on. Script page shows a "kept as recorded" card with POST script-review/add-graphics (switches to screen+graphics and re-plans). New video hub has a "What will happen" box. Server NOT redeployed yet (needs GPU_PASS).

## 2026-11-05 Cartoon 2 (story engine) + Cartoon 1 extras + everything editable
Plan and status: docs/STORY-ENGINE-PLAN.md. Engine source: server/renderer/story/src (rebuild with `node server/renderer/story/build.mjs`; React comes
from client/studio/node_modules). Python: server/vt/story/. Studio: client/studio/src/review/story/, review/JsonField.tsx; Vite/TS alias `@story`.
Tests: tests/test_story_engine.py (8). Do not edit runtime/vt-story.js by hand. Times inside stories are absolute video seconds.

- 2026-11-05: one director per video, AI conversation log, direction-only house rules, SRT input, ElevenLabs engine, Bensound tracks, picture cards for character look, honest progress. Details in CLAUDE-HANDOFF.md.
- 2026-11-05 11:15: the director places elements and reviews its own frames (all three kinds of director); cartoon compiler no longer overrides the director; craft.check crash fixed. Details in CLAUDE-HANDOFF.md.
- 2026-11-05 16:10: opening frame, character arrival and floor, quote spacing root cause, measured frame facts for directors, silent overlay drops and default actor removed, number parsing, UI polish. Details in CLAUDE-HANDOFF.md.
- 2026-11-05 17:00: wrote docs/plans/PLAN-PERFECT.MD (the plan for Sonnet) and scripts/lab/vt_lab.py (its test bench).
- 2026-11-05 evening: plan updated with the owner's decisions: Phase M (helper bundled with the client), Phase K (choosing graphics cards, V100 stays for training), overlaps decided, names and default model agreed. No code changed for these yet.
- 2026-11-05 21:18: plan step A1 done: 184 changed files on main (last commit 4d544a6); vt_lab.py report 2026-11-05-final4 printed status rendered, director local, 59 AI conversations; key file present.
- 2026-11-05 21:19: plan step A2 done: deploy printed health: {'ok': True, ...}; the saved primary card GPU-a1b5ab18 is the RTX 3060 (index 1). The V100 showed 90% load from the owner's own python3 training.
- 2026-11-05 21:31: plan step A8 done: npm run test:timeline 23/23 pass; npm run build (tsc + vite) ok; client/desktop npm test (companion, director runner, transport) ok; server/desktop npm test (3 files) ok; check_docs.py --fix-facts rewrote only the counts in the STATUS.md facts table (40->41 element types, 37->43 MCP tools, 247->264 API routes, new pages NewOptions/ScriptReview/Server...), then check_docs.py reports no PROBLEM.
- 2026-11-05 21:40: plan Phase A started. A1, A2, A8 done. Test-side fixes made for A4 items 1-3 (leaking Chrome path, onnx provider tuple, tunnel isolation), `--disable-gpu` added to all browser suites, optional VT_SERVER_KEY in the Studio's Vite proxy, `scratch start|stop` added to vt_lab.py (not run yet). The GPU server restarted by itself during the A3 baseline run (also at 16:59 during the earlier run); see docs/evidence/perfect/A3-server-restarts.md. Heavy server runs paused until the owner answers.
- 2026-11-05 21:48: plan step M1 done: docs/evidence/perfect/M1-before.md: Claude and Codex on MSI-LAPTOP listed with the app open and gone after the window closed (also not back after the server restart); NoProvider shown to give every other AI step no AI.
- 2026-11-05 22:05: plan step M2 done: client/desktop/helper.js + test-helper.js (in npm test, passes 5 runs, two deliberate breakages fail it); idle memory 59.4-60.7 MB under plain Node (limit 80). The old companion and its test stay until M6. See docs/evidence/perfect/M2-helper.md.
- 2026-11-05 22:05: plan step M3 done: ask for Claude and Codex in director-runner.js/codex-runner.js, tested with stand-in programs (and mutations); real Claude: picture read as BANANA, outside-file read and shell command refused, run offers 0 built-in tools and still calls list_projects. Found that the old direct flags let a shell run. Codex only against a stand-in. See docs/evidence/perfect/M3-lockdown.md.
- 2026-11-05 22:31: plan step M4 done: ClientProvider + DirectorBroker.ask + director_model + the video's director scope for jobs; NoProvider removed; fake-device test shows understanding, planning, last look (with pictures) and title all go to the laptop and no other mind is asked; 6 mutations caught; 110 passed on the server (uptime unchanged). See docs/evidence/perfect/M4-every-ai-step.md.
- 2026-11-05 22:47: plan step M5 done: 90 s grace with re-send on reconnect (helper ignores duplicates), plain failure after the grace and a cancel when the computer returns, boot id in hello so a helper drops a restarted server's work, computers remembered as 'Not connected'; failed client director now recorded as rules with a notice. 7 new Python tests + helper tests; 8 breakages caught; 136 passed. See docs/evidence/perfect/M5-interruptions.md.
- 2026-11-05 23:16: plan step M5b done: Pairing removed. A computer on the server's own network connects with the address alone; outside it, forwarded, or via a web page still needs the key/is refused. test_server_auth.py rewritten (25 tests, 8 breakages caught); real server checked with no key from this PC; real helper and the real app (from source, fresh data folder, address only) both registered Claude on this PC with no code. The packaged installer is H1/M6. See docs/evidence/perfect/M5b-no-pairing.md.
- 2026-11-06 07:11: plan step M6 done: The app starts/reuses/replaces the helper and only tells it the server's address; --helper entry, helper IPC and preload, companion removed, package and CI updated. A built app (electron-builder --dir): Node mode runs helper.js from app.asar (no asarUnpack), and after the window closes the helper keeps running and the server still lists Claude on this PC. Also fixed a stop-order race (3 of 6 runs failed before). Idle memory: private 58 MB, working set 83 MB (3 MB over the plan's 80). See docs/evidence/perfect/M6-app-uses-the-helper.md.
- 2026-11-06 07:29: plan step M8 done: the Helper card in Settings and the Computers card on the Server page; 27 browser checks pass (wide and phone, light and dark, English and Bangla), Bangla text for the helper's own sentences, phone buttons 44 px; evidence docs/evidence/perfect/M8-show-the-helper.md.
- 2026-11-06 07:37: plan step M9 half done: vt_lab.py helper start|status|stop (real helper.js, own folder dist/lab/helper, name '<PC> (lab)', VT_HELPER_NAME added to helper.js and tested); the server listed Claude on MSI-LAPTOP (lab) ready; old vt_lab.py direct removed. The make run waits for the owner's answer about renders (docs/evidence/perfect/M9-lab-helper.md).
- 2026-11-06 07:44: plan step K1 done: gpuassign: cards Video Tool may use (allowed list, one-card default before the answer, needs_choice, reset on removal), route/CLI/MCP; tests/test_gpu_choice.py 24 pass, nine breakages caught.
- 2026-11-06 08:01: plan step K2 done: K2: the allowed cards are a fence: apply() at server start, restart_needed, blocked() and every GPU use (renderer fallbacks, encoders, speech, ONNX, torch, System panel, engine starts) follows the list; picked cards keep working on servers set up before the question. Found: the owner's ComfyUI service runs on the V100 (K3/K6). Tests pass; 20 breakages caught.
- 2026-11-06 08:21: plan step K3 done: K3: own engines follow the ai/pictures job cards and restart on change (pids checked), existing engines on a card that is not allowed are reported with an offer of Video Tool's own copy; 183 tests, 20 breakages caught, 11 browser checks. Found: the owner's ComfyUI service is on the V100 (their decision).
- 2026-11-06 08:43: plan step K4 done: K4: the app asks which graphics cards Video Tool may use: switches per card on the Server page, a wizard step with two or more cards, a small dot while unanswered, Bangla; install card choice removed; e2e/gpu_card.mjs 39 checks, 6 breakages caught, 164 backend tests. No restart button yet (E15).
- 2026-11-06 12:11: plan step E10 done: owner's decision 8: the interface is English only. Removed the Bangla dictionary, the language switch and the ui_language setting, and the Bangla checks of the browser suites; Bangla stays a language for videos. tests/test_no_bangla_ui.py (4, 5 breakages caught). Also: the graphics card section no longer breaks the Server page on an older server.
- 2026-11-06 12:30: the owner asked to list everything broken or blocked and finish the rest first: docs/evidence/perfect/BREAKING.md (22 items: 4 wait for the owner, the server stops being the main one). Work continues with what is not blocked; K5 in progress.
- 2026-11-06 12:45: plan step K5 done: K5: vt gpu setup + vt server --gpus, install scripts and Docker ask, the server's own pages and both server windows have the question; found and fixed a nvidia-smi loop (534 calls) in my K2 code; tests with a fake nvidia-smi, 33 browser checks, 19 breakages caught.
- 2026-11-06 12:50: CORRECTION: I wrote (K2, K3, the breaking list) that the owner's ComfyUI service runs on the V100, from docs/ops/comfyui-server.md. Read on the server today: it runs on the RTX 3060 (CUDA_VISIBLE_DEVICES=1, PCI_BUS_ID; /system_stats says RTX 3060); the V100 is empty. The document and my notes are corrected.
- 2026-11-06 12:56: plan step K6 mostly done on the owner's server (not ticked: its last check is a real video): code deployed, only the RTX 3060 allowed, Video Tool's own Ollama on 11444 pinned to it with its own folders and home, gemma4:latest pulled (2 minutes), the owner's Ollama service unchanged, the machine was not restarted. docs/evidence/perfect/K6-the-owners-server.md
- 2026-11-06 12:59: plan step B1 done: B1: every override listed and read (12 rows) in docs/evidence/perfect/B1-overrides.md
- 2026-11-06 18:05: plan step B2 done: B2: the guard only measures for AI plans (facts + Quality check list), rule plans keep it and report to Details, Problems; fixed the guard's own drop and shrink (they did not hold) and made layout fit groups; 50 tests, 17 breakages caught, 21 browser checks.
- 2026-11-06 18:13: plan step B3 done: B3: cut props and 'no room beside the person' follow decision 1 (kept for AI plans, told by the facts); fixed the guard log that lost the props; 11 tests, 5 breakages caught.
- 2026-11-06 18:19: plan step B4 done: B4: no silent script repairs: notes for 35 kinds; strict (MCP) errors for changes of meaning, 'repairs' for the small ones; local AI shows them in Details, Problems; 44 tests, 11 breakages caught.
- 2026-11-06 18:25: plan step B5 done: B5: Cartoon 2 no longer drops or replaces silently: notes, strict errors over MCP, all warnings returned, Details/Problems for the rest; prompts updated; 15 tests, 10 breakages caught.
- 2026-11-06 18:30: plan step B6 done: B6: reel path read: nothing overrides the director; approving with open checks is now written down; 7 tests, 6 breakages caught.
- 2026-11-06 18:40: plan step B7 done: B7: every style proven (explainer, stick, emoji, cartoon scripts; story and reel through B5/B6): 89 checks in test_director_authority.py; restoring the old guard fails them; scenery rule for set decoration.

## 2026-11-06 — Codex continuation: queue reliability and restart recovery

- F6 — Done by codex. Reproduced twelve duplicate jobs from simultaneous requests, then made busy-check/registration atomic. Added queue/order/cancellation regressions and locked collection snapshots.
- F1 implementation — Done by codex; plan step remains open for a real scratch-server restart. Jobs persist under projects/.jobs, startup marks unfinished work interrupted, legacy Processing projects recover, and the dashboard/Progress screen offer Continue using valid stage caches. Reconnect replaces stale job state. Detailed prior job logs are not persisted; retention is still F11.
- Checks: combined targeted Python run 20 passed (56 deselected); built Studio recovery browser test passes at 1280/light and 400/dark with fake HTTP/WebSocket responses, screenshots viewed; TypeScript/build and 32 timeline tests pass. No video render, GPU work or speech recognition on this PC. See docs/evidence/perfect/F6-many-jobs.md and F1-restart-recovery.md.
- Owner answered in this chat: keep renders paused and finish unblocked code first. No server access/deployment/restart, commit or push performed. The pre-existing server/debug.log change was preserved.
- Reconciled B8/B10/B11 ticks with Claude's existing evidence and the earlier 175-test passing audit; credit remains Claude implementation, Codex verification. E17 remains unticked because its documented remaining controls/warp limitations are still open.

## 2026-11-06 — Further implementation - Done by codex

- Completed and checked C5, E2, E7, E9, F2 and F4 in PLAN-PERFECT.MD. Evidence: docs/evidence/perfect/CODEX-IMPLEMENTATION-2026-11-06.md.
- C5: real GSAP word-motion recipes work on inline-block spans in English and Bangla; missing-CSS mutation fails the test. Software text fixtures only, no video render.
- E2: shared visual DirectorChoices and StyleChoices on New and Direct again; nine styles, all six directors; project-only run choices, no global provider/model edits.
- E7/E9: redundant dashboard New removed; phone filters folded; five phone tabs with More for Looks/Settings, all destinations reachable with 44px bottom targets.
- F2: cancellation bypasses error fallbacks, preserves checkpoints, reports cancelled in the module log and at late job return, and offers Continue. Tests cover all twelve stages with fake work and actual API/module cancellation.
- F4: disk-full upload/job messages, actual resumable offsets, partial writes and atomic prior-document preservation. Upload tests now use a temporary store.
- E17 implementation gaps coded: twelve value diamonds, projective pin inversion for tilt/slant, static media-layer transforms with schema/history/runtime support, rounded corners without crop. Full editor/export gate remains open.
- E15 implementation coded: verified systemd user-service restart only when MainPID is this process; atomic idle job fence, failure recovery, no button without a supervisor; server numeric wording removed. Tests mock every system command. Full Server-page acceptance remains open.
- E8 tile values wrap; full flow remains open. F10 clamps progress/logs and rejects stale earlier-stage heartbeats; real-run sample remains open.
- Final relevant Python selection: 72 passed. Existing API cancellation: 1 passed separately. Studio TypeScript/Vite build and 34 timeline tests passed. UI fixtures passed in four modes for transform controls, redo and dashboard/navigation, plus six restart states, four word-motion cases and four interruption/cancellation cases. Screenshots inspected. Facts-only STATUS.md refresh reviewed.
- Owner's render pause remains in force. No GPU/model/speech work, real video exports, owner-server access/restarts, autostart registration, commits or pushes. Existing unrelated edits preserved.
- Remaining work is still substantial: C1-C4/C6-C10, D/video acceptance, most E app polish, further reliability/security/retention, G/H/I and owner-only gates. Do not report the rest of the plan complete.

## 2026-11-06 — Frame measurements and readable Details - Done by codex

- C6, C7 and E5 completed and marked Done by codex in PLAN-PERFECT.MD. Evidence: docs/evidence/perfect/CODEX-FRAME-DETAILS-2026-11-06.md.
- Production frame measurements now cover named stick and Story cartoon faces plus photos with detector face metadata/object-fit crops. Story bundle rebuilt. Shared probe tested with actual stick/Story/media factories and software DOM fixtures; no video render.
- Added measured text size, solid-background contrast, portrait platform zones and partial opacity facts. These inform the director/Quality check and change no elements.
- Details opens with tabs visible, groups conversations by step, previews the question and displays retained image attachments. PNG/JPEG/WebP bytes are stored once per hash under the video, served through a project-scoped validated route. Older records say pictures were not retained; image-write failures keep the text record. Attachment retention remains F11.
- C8 partial: facts lead the single-revision prompt; refused edits now name the actual field/reason. Real gemma acceptance and grounded visual suggestions remain open.
- Checks: broader revision/conversation/Codex/one-director run 43 passed; final revision/conversation/image regressions 7 passed (overlapping selections). Studio build and 34 timeline tests pass. Frame checks and Details browser fixture pass; Details checked wide/phone, light/dark with screenshots viewed. Live-server log.mjs selectors updated, that suite not run.
- No real renders, GPU/speech work, model calls, deployments, server restarts, commits or pushes. Owner render pause remains active. No claim that the whole plan is complete.
- 2026-11-06 23:18: plan step E17 done: E17 done: full per-element transform editing, human in the loop.
- 2026-11-06 23:18: plan step B8 done: B8 done: Claude model choice, real runs checked.
- 2026-11-06 23:18: plan step B10 done: B10 done.
- 2026-11-06 23:18: plan step B11 done: B11 done.
- 2026-11-06 23:40: plan step F1 done: F1 verified by a real kill and restart of the scratch server.
- 2026-11-06 23:46: plan step F8 done: F8: closed the /mcp/director path bypass and symlink log paths.
- 2026-11-06 23:47: plan step K6 done: K6 done: real gemma video, cards sampled.
- 2026-11-07 00:07: plan step C10 done: C10: goldens refreshed after review; server suite run, failures triaged.
- 2026-11-07 04:08: plan step C1 done: C1: wide and square cartoons rendered on the server, feet on floor, captions clear; sticker over faces is the director's choice and is reported by facts
- 2026-11-07 04:13: plan step C2 done: C2: qa_sets.py written, set layers widened to 1200, 30 contact sheets looked at, no edge gaps
- 2026-11-07 08:40: plan step C9 done: C9: qa_preview_export.py, snapshot vs MP4 in 3 styles x 5 moments match
- 2026-11-07 09:12: plan step C8 done: C8: 3 gemma videos checked; found and fixed a stale Quality check after the viewer-test revision (remeasure); big sticker over faces is gemma's limit
- 2026-11-07 09:44 the GPU server went down: power cut (owner). Server steps wait; local work continues. C1, C2, C8, C9 ticked earlier today.
- 2026-11-07 09:56: plan step E1 done: E1: GLOSSARY.md, renamed Studio/server/doc words to one name each
- 2026-11-07 10:31: plan step E6 done: E6: editor suite updated and passing; editor_simple retired
- 2026-11-07 10:31: plan step E8 done: E8: New tiles full values, suites pass
- 2026-11-07 10:40: plan step A3 done: A3: full suite green on the server, goldens b refreshed, byte-identical test fixed (frozen director clock)
- 2026-11-07 10:40: plan step A4 done: A4: full suite green on the server, goldens b refreshed, byte-identical test fixed (frozen director clock)
- 2026-11-07 10:40: plan step A5 done: A5: full suite green on the server, goldens b refreshed, byte-identical test fixed (frozen director clock)
- 2026-11-07 11:28: plan step E11 done: E11: every page in loading/empty/error/unreachable; error boundary, plain error words
- 2026-11-07 11:28: plan step E12 done: E12: contrast fixes, arrow keys in radio groups, keyboard suite
- 2026-11-07 11:43: plan step E15 done: E15: Server page checked, job kind words, parallel engine probes
- 2026-11-07: E16 partial: connection banner and auto-reload added; address typing and app update wait for the real app (H1, H3).
- 2026-11-07: E14 partial: 10-minute timeline measured, nodes cut 35%, still janky without a GPU; scenes-stay-laid-out is the next lever (BREAKING).
- 2026-11-07 12:20: plan step A6 done: A6: browser suites run against the server's scratch with the proxy key
- 2026-11-07 12:21: plan step H7 done: H7: packaging tests and set_version checked
- 2026-11-07 13:01: plan step H6 done: H6: build_server_windows.sh, installer rebuilt with the right icon
- 2026-11-07 13:06 clean slate, at the owner's request ("delete installed app on both machines"). Windows PC: stopped my test servers and sweeps, uninstalled "Ultimate Video Tool 1.0.0" (client) with its own uninstaller, removed its folder and updater cache; settings folder `AppData\Roaming\Video Tool` kept; the source folder is untouched. GPU server: removed `/home/roy/ultimate-video-tool-server` (app, venv, models, caches), `/home/roy/vt-tests`, the user service `ultimate-video-tool.service` and the autostart file; the 20 projects were moved to `/home/roy/vt-projects-backup/projects` (1.9 GB, delete when not wanted). ComfyUI (8188) and Ollama (11434) were not touched and are running. The server had also restarted at about 12:59 (uptime 7 min at 13:06). Every server step now needs a fresh install first (H5, scripts/lab/install_server_fresh.py).
- 2026-11-07 13:15 fresh install on both machines. Server: package built with `make_engine_package.py --full` (without --full the renderer is missing and the install stops), installed with `scripts/lab/install_server_fresh.py` into /home/roy/ultimate-video-tool-server, code and launcher refreshed with `deploy_server_code.py`, and `--gpus 1` added to run-server.sh because a fresh install treats the V100 as the usable card; now `/api/system/gpus` says V100 allowed false, RTX 3060 allowed true. Client: installer rebuilt (build_client_windows.sh) and installed silently; one program, one Start-menu entry.
- 2026-11-07 13:26: plan step H1 done: H1: real client built, installed and opened
- 2026-11-07 13:26: plan step H3 done: H3: connecting from nothing; helper login item named properly
- 2026-11-07 13:55: wrote docs/plans/CODEX-NEXT-STEPS.md for Codex (Claude near its usage limit); CODEX-HANDOFF.md points to it.
- 2026-11-07 — Done by codex. Continued from Claude's current handoff and preserved the existing work. Read the existing M10 Sonnet attempt and verified its timeout and fallback. Shortened the scoped brief, made submission the first goal, blocked known reentrant director modules at their entry point and recorded `module_call` in AI conversations. The focused MCP, provider and director tests passed (43). M10 real acceptance stays open. Evidence: docs/evidence/perfect/M10-codex-handoff-check.md.
- 2026-11-07 — Done by codex. Engine selection distinguishes explicit choices from automatic discovery. Director history expires on read and suppresses duplicate offline entries while keeping all live IDs. The focused setup/device tests passed (22). Live `/api/setup` still returns `done: false`. The installed app banner and tray check stay open. Evidence: docs/evidence/perfect/NEXT-setup-and-devices.md.
- 2026-11-07 — Done by codex. Implemented D1's `vt_lab.py judge` and verified local PASS/FAIL thresholds and exit codes, including detecting −26.1 LUFS in an existing MP4. Full acceptance against a matched project and export stays open. Evidence: docs/evidence/perfect/D1-codex-lab-judge.md.
- 2026-11-07 — Done by codex. Updated A7's timeline2, timeline3 and layers suites for the current shared edge and inspector controls. Fresh local scratch runs passed 8, 13 and 20 checks. Evidence: docs/evidence/perfect/A7-codex-timeline.md.
- 2026-11-07 22:40 (Claude) UI wiring audit at the owner's request: every route the app calls exists (196 paths, 167 routes). Fixed: the New page's Fine tuning panel had no opener since 2026-11-03, stranding Purpose, Speakers, English words, Speech model, link Subtitles, Microphone and free sample voices. They now live on the choices screen (Purpose and Listening tiles), beside the record button, and on the first screen. The free media list's "Run vt catalog refresh" became a button. Dead desktop bridge entries were removed. new_moved_choices 34, catalog_refresh 18, new_flow 21, new_tiles 12, build, timeline 35 and desktop tests all pass. Gaps noted, not built: undo of an AI's MCP change from the app; showing the frame check's frames; the connect-claude-desktop and connect-codex routes are superseded. Evidence: docs/evidence/perfect/UI-WIRING-2026-11-07.md. Local scratch server 8771 and Vite 5178 left running for A7.
- 2026-11-07 23:30 (Claude) Consistency pass at the owner's request ("fix everything that is inconsistent, not tied to UI"). One credits text (vt/credits.py) for export, module, publishing description and exports list, shown on Export with Copy and pre-filled in Share (D7's credit half). AI panel: Undo the last plan change (an assistant's MCP change can be undone; new GET /scenes/undo), the checked frames shown. Settings: What every director is told (house rules). Removed the duplicate /api/mcp/connect-* routes. Render to Export wording (E1). vt server help without pairing, vt demo fixed, 18 scripts plus build_reference moved to the server/ and client/ layout (audit_capabilities, map_tests, inventory and STATUS facts regenerated). 55 Python tests and 99 browser checks pass, plus build and timeline. Reported: new_flow.mjs had made a real video on this PC against an older scratch server left on 8771; the scratch server now has no graphics card, and new_flow must run on the GPU server's scratch. Evidence: docs/evidence/perfect/UI-WIRING-2026-11-07.md.
- 2026-11-08 03:00 (Claude) A7 on this PC: a guard (scripts/lab/e2e_guard.mjs) refuses heavy work, so browser suites can run here; run_e2e.py resets `reference` and settings per suite (copies kept outside projects/). 56 of 71 suites pass; the 15 left need the GPU server's scratch (videos, jobs, ComfyUI, a stick project, a network address). Fixed: empty narrow timeline chips; a laid-out element jumped to its own size when a transform was typed; the caption look and a picture video's plan, both lost with the old editor, are back (editor Captions tab, AI panel); PATCH options validated (test_project_options.py); a Settings crash on a bad house-rules answer; B8 wording; Playback toolbar name; "editor still notes" wording. 17 out-of-date suites updated. crawl 62 s, shots 505 to 61 s. Server tests: test_api, test_modes, test_project_options, test_plan_undo, test_credits 46 passed. The GPU server went down at about 02:30 (the owner saw it); it answers again with only the RTX 3060 allowed and no jobs; nothing of this work touched it. Evidence: docs/evidence/perfect/A7-e2e.md.
- 2026-11-08 23:50 (Claude) Setup, Server page and server log made plain, at the owner's request (screenshots: vague "server", no folder browse, "Pictures and clips", models not matched to the card, two scroll bars, endless log). Done: (1) Server page double scroll bar: a `.sr-only` status line was positioned against the window and grew it 87 px; `.page` is now `position: relative` and `.sr-only` pinned (styles.css). Other pages checked: none. (2) Names: "Writing AI (Ollama)" and "Picture AI (ComfyUI)" everywhere a person reads them (specs.py, i18n, Server page, server pages, tests). (3) Setup wizard (SetupWizard.tsx): says "this computer" when the person sits at it (`GET /api/setup` → `same_computer`, from a loopback client) else the computer's name; per program "Install it / I already have it / Not now" with what each means; model list per program marked against the card (`setup.model_choices`: runs well / works but slowly / too big, why; best one preselected; `picture_model`, `language_model` saved and used by the install); clips refused below 12 GB card or 32 GB RAM (`fit.clips_fit`, an estimate); "I already have it" only suggested when one was found; readable download items ("Picture model · flux-2-klein-4b"); Ollama model size from `fit.LANGUAGE_DOWNLOAD_GB`. (4) Folder Browse: `GET/POST /api/setup/folders` lists folder names (never files) on the server and makes a new folder; FolderPicker.tsx in the wizard, the same in the server's /manage Install tab (which also got the model choice). (5) Server log: `serve.QuietPolling` drops successful status GETs from the access log (they were ~95% of it); the server window's log is parsed (server/desktop/log-view.js): Important / Problems (with count) / Everything, search, installs folded, tracebacks collapsible, newest 300 with Show older, live while open; it reads the last 2 MB. Also fixed: setup.py used `socket` without importing it. Checks: pytest test_setup, engine_fit, engine_placement, gpu_setup (50 pass, 3 new), test_api + bad_input + server_restart pass; server desktop `npm test` (with new test-log-view.js and contained-manager) pass; Studio tsc, build, 35 unit tests; browser suites engines 9/0, gpu_card 37/0, server_page 16/0, settings_clarity 4 PASS. Not committed (owner's standing "no commits until asked"). Not done: the installed copy on this PC still runs the old build until it is rebuilt/reinstalled.

## 2026-11-13 — Open-source release preparation (Claude)

- Licence: whole repository AGPL-3.0-or-later (`LICENSE`), required because client/studio/src/occ carries OpenChatCut (AGPL) code; package.json/pyproject licence fields aligned (were Apache-2.0/ISC). `THIRD-PARTY.md` lists code, libraries, engines, models (MMS voice is CC-BY-NC) and media.
- New README (product-facing); the old development README moved to docs/history/README-DEVELOPMENT-2026-11.md with links fixed. Added CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue/PR templates.
- Website: docs/index.html + docs/assets (screenshots from e2e/out, launch video, poster), docs/.nojekyll, .github/workflows/pages.yml (publishes only the site files; Pages source must be set to "GitHub Actions"). `.gitignore` lets docs/assets/*.mp4 through.
- Launch video: the installed server on this PC voiced and word-timed the typed script (project 2026-11-13-ultimate-video-tool-launch). Claude's own cut, revised once through director chat, was not launch quality (small elements in the top-left, overlapping and edge-clipped text, uploaded screenshots unused): worth feeding back into the director. The published video is a hand-written HyperFrames composition on those word timings, rendered by server/renderer; sources in docs/launch-video/.
- .mcp.json and .codex/config.toml PYTHONPATH made relative (`server`).
- Release blockers found, not changed: server/assets/music techhouse-01, house-01/02, hiphop-01/02 are Logic Pro X exports (2019) of unknown licence, not in index.json and not used by code; docs/research/reels/*.png are screenshots of third-party reels; git history also contains them.
- STATUS.md facts table regenerated (check_docs.py passes).

## 2026-11-22 (C7)
Agents got `make_picture` (ComfyUI on this laptop) and `speak` (Kokoro). Tried for real: picture 42 s cold, speech 2.2 s in 8 s. Owner said: skip Codex, finish the rest, note issues for later; they are in docs/dev/ISSUES.md.

C8 first half: "Open in VS Code" button in the Claude Code tab opens the agent folder in the owner's VS Code (launched for real).
C7 voices: Kokoro 1.5 s per second of speech; Chatterbox Turbo 17 s per second (too slow here). Numbers are in engines/fit.py VOICE_SPEED.
W14 first part: change event carries rev/scenes/removed/by/what (tested); Studio toast.
W14 toast seen in a real browser (e2e/agent-toast.mjs): "Claude changed scene s1 (update scene)".
Model chooser in the Claude Code tab (Default, Sonnet, Opus, Haiku); e2e 16/16.
C7: ask_local tool (small model on this computer); tried: 12.9 s.
C8: small VS Code extension (preview a shot beside the code), helper test only.
Fast suite: one test needed updating (client may depend on the two ACP packages); a stray backspace in this file was removed.

## 2026-11-22 (C7 check)
VT_LOCAL_MCP=1 lets a test server on 127.0.0.1 offer /mcp (same checks; for tests). Real Claude Code in the real app made a picture with ComfyUI and spoke a line with Kokoro through our tools: e2e/desktop-agent-media.mjs 5/5.
W14.2: agent changes glow on both timelines and the scene list, wait while the person types or drags, keep the selection (e2e/agent-toast.mjs 6/6).
W14.3: Ctrl+Z undoes an agent change and says so (7/7).
W14.4: "Claude just changed this." with Undo in the inspector (9/9).
W13: Ctrl+L points Claude Code at the selected scene or element (a pill, sent as a numbered reference with times and a vt:// link); assistant-agent e2e 20/20.
W13.2: the Director chat takes references too; one wire format in JS and Python, byte-identical on a shared fixture (JS toFixed rounding matched). C10 added to PLAN-CODE-NATIVE-EDITOR: long talks get subtitles and look-ahead B-roll (owner recording copied to E:\UltimateVideoTool\scratch\c10). Six more wake-up timers set (every 5 h to Nov 23 22:50).
C7 clips: Wan 2.2 TI2V 5B Q4 runs on the 6 GB card: 2 s at 640x352 in 1357 s (busy machine); frames in docs/dev/spikes/html-shot/c7-wan-clip.png. Speech recognition of the 16.5-min talk: 1660 s on the processor.
C10: the outline of the owner's talk with gemma4:e4b: 135 sentences, 22 sections, 17 examples (Amazon warehouse, highway car, beetle, birds, Google Maps, obstacle inflation, experiment comparisons), 114 s. e2b unreliable for it. A-roll bug on another drive fixed.
C10: a long talk with the speaker's picture is read ahead automatically before planning (talk_outline.ensure); its examples, by beat, go into every director's prompt (build_prompt look_ahead).
C10 on the owner's talk (local AI): 17/17 examples with B-roll, 1 outside, opening and close on the speaker; sheet docs/dev/spikes/html-shot/c10-owner-talk-sheet.png; problems in ISSUES (slides covered by stickers, random keywords, garbled text in a picture).
W4.3 (part): vt/notices.py; pipeline.py and talk_outline.py no longer swallow failures: each skipped extra is said on the video page ("N extras were skipped") and logged with its traceback; a remap catch narrowed to ValidationError; ruff BLE001 clean on those files.
W4.3 rest: 31 broad catches in director/, directors.py, compose/, tts.py, ai/providers.py, script/, craft.py now log with traceback, narrow to ImportError, or carry their reason; ruff BLE001 clean; fast suite green. Mixed line endings from shell appends fixed in 4 files; a stray test screenshot removed and /client/studio/*.png ignored.
C10 with Claude directing the owner's talk: 137 scenes, 35 B-roll, 0 outside examples, 16/17 examples covered, 38 min. Local AI run: 17/17, 1 outside. Render of the local version: 57% after 1 h 45 (slow; issue noted).
W15.1: editor screenshots (2 sizes x 2 themes x 3 states), README updated, critique in docs/dev/shots/compare.md. Found: a shot drawn under the scene's old elements; set_scene_shot now lists them and can clear them (test updated).

## 2026-11-22 morning (timer run)
Done: W4.3 (no silent failures in the pipeline modules; notices on the video page), W15.1 screenshots and three layout fixes from the critique, set_scene_shot reports elements left over a shot, C10 with Claude directing (16/17 examples, 0 outside). Running: the render of the owner's talk (local-AI version) at 59%, E:\UltimateVideoTool\scratch\c10\projects\2026-11-22-beetle-talk\exports. Next: watch that video; Claude version frames; W4.2 (split app.py) with fresh context; W11 (one timeline); W10; C8 extension run in VS Code; W15.6 PR for the owner.
C11: fast render for long recordings (vt/render/fast.py): 1321 s instead of 8103 s for the owner's 14-min talk; caption order bug fixed (frame-100 before frame-11), re-render running to confirm.

## 2026-11-22 midday
- C11 fast render: the owner's 14-minute talk in 22 min instead of 2 h 15 m (plain speaker stretches cut with ffmpeg and the runtime's own captions keyed over them; designed stretches from a clipped, pruned page). Encoding already used NVENC; capture in Chrome was the bottleneck.
- W11.1: New timeline gained narration mute/volume, stick actions, the sounds track, Listen for sounds, double-click a word to edit it; parity table docs/dev/timeline-parity.md (one row left: restoring a cut).
- W15.2: edge, export, context, sounds, dashboard suites rewritten and passing; journey moved to a fresh English Kokoro sample (running).
- Bugs fixed: copied project folders shared an id (stale dashboard cards; the folder name is now the id). Finding: in the dev environment speech recognition runs on the processor because CUDA cuBLAS is missing (processor-only torch), not because of ComfyUI.

## 2026-11-22 afternoon
- W15.2: all 8 old-layout browser suites rewritten and passing (editor 20, journey 16, export 8, context 5, sounds 5, edge 9, stick 9, dashboard 10).
- Bugs found by them and fixed: speech recognition hung for ever without CUDA cuBLAS (now checked first; the installed server still uses the card); the module workspace failed a file replace Windows refused (compose error); copied project folders shared one id; two directors with the same name are told apart.
- W10: starter suggestions, New conversation, steps fold into "Worked 12s · 3 steps", Markdown replies (parsed to data), Try again on failures.
- W13: a scene's menu, Alt-drag on the picture (with the cut-out picture for Claude Code, server route /frame-crop) and Shift-drag on the ruler all point the assistant; the region box is in both wire formats (shared fixture).
- W14.1: change events say who (person, director, agent).
- Fast suite green (a test updated for the cuBLAS check).

## 2026-11-22 evening
- W12.6: the packaged client (dist/win-unpacked, own AppData) passes the real Claude Code test 7/7. Installer build needed winCodeSign unpacked by hand (ISSUES). Claude Code's own tool names now in plain words.
- C10 with Claude: frames looked at (better graphics than the local AI). Fixed: on a slide recording a real graphic gets the theme background (also after the director's review); a director that can rewrite is told once what the repair would cut (labels with "...").
- C11: the owner's talk renders in 15.6 min (was 2 h 15 m): all designed stretches on one page in one render, 6 workers, stretches cut 3 at a time.
- Next: re-run the talk's plan with the latest fixes and watch it; W4.2; W11 last row (restore a cut); W15.3 matrix on rebuilt installed apps; W15.6 PR for the owner.

## 2026-11-22 night
- W11.1 done: the New timeline brings a cut back by double-clicking its mark (Cuts track; unit test + e2e/timeline-cuts.mjs). Parity table complete.
- W11.2 step 1: the New timeline is the default; the 10 suites that test Classic pin it.
- speak puts the line in the media bin as a sound. Auto themes: 4,000 text pairs checked, all 4.69:1 or better; a test guards it.
- Running: the owner's talk re-planned with today's fixes (local AI), then the fast render.


## 2026-11-23 early morning
- Owner: "We need EXACTLY this kind of editing" (OpenMotion). Found that OpenMotion's editor is the HyperFrames Studio (we already render with HyperFrames); plan docs/plans/PLAN-OPENMOTION.MD (O1-O8).
- O1: renderer on HyperFrames 0.9.81 (tests pass).
- O2: shot editor **Studio** tab opens the HyperFrames Studio on the shot (own window; it refuses frames), edits come back on Save to video / Done / close; changes made elsewhere meanwhile are never overwritten. pytest 4/4, browser suite 10/10 (retype in the Studio's Design panel reaches the shot). A canvas drag on an animated title became a GSAP keyframe; our renderer drew it.
- Next: O3 (bake runtime scenes into HyperFrames source), then O4 (whole video as a HyperFrames project).
- O3 part 1: `vt/bake.py` + `runtime/vt-bake.js` turn a runtime-drawn video into plain HyperFrames source (built DOM with readable ids + the timeline as GSAP code). The c2-mix sample: nothing lost, identical frames at 15 moments; it opens in the HyperFrames Studio with every scene as a clip at its time and every part selectable. tests/test_bake.py.
- Next: O3 b-d (captions as their own composition, callbacks, more video kinds), then O4: "Edit the whole video in the Studio" from the editor (bake -> Studio session like O2 -> render from the edited baked page).

## 2026-11-23 morning
- O4: the whole video in the HyperFrames Studio. Editor header **Studio** button -> server bakes the current video into studio-<shape>/ and opens the Studio (own window); Studio edits go into the export while they fit the current video (else a notice, old edits kept aside). Shot and video Studios share one process manager. pytest 7 (bake, shot, video Studio), e2e video-studio 9/9 with a real export whose frame shows the Studio edit; shot-studio still 10/10.
- Next: captions as their own composition (O3 b), then O5 (the Studio inside our app with our assistant docked).
- O3 b: captions baked as their own composition; one Studio copy serves exports with and without captions; no HyperFrames lint errors on the baked sample; real render of the baked page matches the original. e2e video-studio 9/9 again.
- O3 d: the 14-minute talk bakes with nothing lost and matches the original at 16 of 17 moments (timeline written from GSAP's live timeline, ease names kept, count-ups sampled, free-visual windows, measuring-time styles ignored). Runtime fix for every render: fonts load before the build (the text fit depended on font loading speed). The page probe uses the renderer's Chrome text flags. The whole-video Studio refuses videos whose bake loses steps (stick figures). Full suite: one failure, pre-existing (test_handback), logged.
- O5: the HyperFrames Studio inside the desktop app's editor with the assistant docked (frame rule lifted only for the local Studio; its cloud/product buttons hidden; off-computer requests refused). e2e desktop-studio 7/7.
- O6: Claude Code edits the Studio selection: studio_parts / studio_part / studio_edit / studio_selection MCP tools; real Sonnet test in the desktop app 4/4 (the Studio shows the change live).
- Owner said the Studio looked shrunk: Studio mode now gives it the whole window below the title bar (toolbar hidden, assistant closed in narrow windows, toggle in the Studio menu). The Studio's own ask-the-agent goes to the docked Claude Code. e2e desktop-studio 10/10.
- Studio edits now survive plan changes (carried into the new bake; the export shows both kinds of change, checked end to end). Agent Studio edits are named entries in the Studio's history, undoable (studio_undo). HyperFrames update check and self-install off.
- Timeline words (owner: overlapping): caption lines join until readable when zoomed out, split into words when zoomed in; double-click a caption word to edit it. No overlap (e2e).
- O7: Words tab beside the Studio; changes to the video reach the open Studio by themselves with Studio edits carried. e2e desktop-studio 12/12.
- Owner asked for a Higgsfield-like generation panel and clearer HyperFrames controls: plan docs/plans/PLAN-SCENE-TOOLS.MD. Done: "Edit in HyperFrames", a scene bar above the Studio (scene by scene, words, Pictures / Director / Back), scene menu entries, and the scene pictures panel (generate N, redraw, use, forget; history per scene). pytest 3, e2e scene-pictures 7/7, desktop-studio and video-studio pass. Real pictures need a ComfyUI on this PC.

## 2026-11-23 evening (timer run)
- S3: the scene bar lists the scene's parts in plain words ("Definition term", "Backdrop shade", "Bar value 2"; anonymous boxes left out). Picking one selects it in HyperFrames: its address hash takes `selFile`/`selId` (found in the Studio's own source), no reload. New route `GET /api/projects/{pid}/studio/parts?scene=`. e2e studio-parts 5/5 (HyperFrames' own `--selection` answers the part), desktop-studio 16/16.
- G2: "Make it move" on each picture in the scene pictures panel: the picture becomes the first frame of a 3 or 5 s clip (Wan 2.2 / LTX-2.3 workflows already there; "Any that runs" picks the first the engine can run). Clips sit next to their picture in the grid, play on hover and large on the left; "Use" shows a clip behind the scene like a picture. `scene_gen.animate`, `POST .../pictures/{media}/move`. pytest test_scene_gen 4/4 (stand-in engine), e2e scene-pictures 9/9. Real clips not tried: no ComfyUI here.
- Test hygiene: every desktop e2e run left its helper running (each test has its own home); 17 were stopped. `closeDesktop()` in e2e/common.mjs now closes the app with a time limit and stops its helper; all five desktop suites use it.
- Next: G3 (prompts written for the scene by the Director / Claude Code), S4 (each scene its own composition), then W15.3 and the 0.6.0 PR.
- G3: "Write N prompts for me" in the scene pictures panel: the AI chosen in Settings writes different, drawable prompts from the scene's words and its neighbours (rules from the drawable-prompts note); editable cards with Use / Draw one; "Draw all N" draws one picture per prompt in one run (each picture keeps its prompt). Real Sonnet run: 4 distinct prompts in 7 s. pytest test_scene_gen 6/6, e2e scene-pictures 12/12.
- S4: each scene its own HyperFrames composition (scenes/<id>.html, one per scene page), timed from its own start; scenes that share a step with another or hold a timed clip stay in the root page. Captions moved to compositions/captions.html and baselines to .baked/ (one page at the top: HyperFrames' lint error gone). Older copies carried over. Talk: 64 scene pages, nothing lost, frames as before (16/17). Bake no longer fails when the editor saves mid-copy. Tests: pytest bake+studio+shot+scene_gen 22/22; e2e video-studio 9/9, studio-parts 6/6, desktop-studio 16/16.
- Next: O7 (retention, outline/B-roll, notices as panels beside HyperFrames), then O8; W15.3 and the 0.6.0 PR.
- O7: Outline and Checks tabs beside HyperFrames (talk sections and examples with B-roll status; retention of the newest export with its risky moments; skipped extras); each time moves HyperFrames there. `GET /insights`. e2e desktop-studio 19/19. Tab row fits five tabs. O8 recorded as waiting on stick-figure bake, remote Studio access and plan-level work.
- Studio gateway: HyperFrames reachable from another computer through the server (port + 1): ticket -> cookie for browsers, key header from the desktop app, web pages from elsewhere refused. Desktop app frames and keys the gateway. Embed address keeps its page (ticket) and changes only the hash. pytest test_studio_gateway 4/4, e2e studio-gateway 6/6, desktop-studio 19/19.
- Stick figures bake: stick scenes become compositions that run the stick engine (data as given, props state, full format, loudness slice; shown while measuring). e2e-stick bakes with 0 lost in all three shapes, frames identical; HyperFrames opens stick videos. pytest 33/33 (bake, studio, gateway, stick, scene_gen, shot_studio); e2e studio-stick 3/3, video-studio 9/9. Gotcha found: the engine reads D.format.width; passing only the aspect put bubbles at the left edge.

## 2026-11-24 night (owner: run ComfyUI on this PC, keep working; wake-up at 4:30 AM)
- ComfyUI started on this PC from the installed server's data (E:\UltimateVideoTool\ServerData\data\engines\comfyui, 127.0.0.1:8188) the way the app does (`hub.start_services`). Real G1 test: 4 pictures for c2-mix scene s4 with FLUX.2 Klein 4B (small), 40 s for the first (model load), 12 s each after; all four usable (docs/dev/spikes/html-shot/g1-real.png).
- G2 on this card: no clip workflow fit the installed Wan 2.2 TI2V 5B (only the 14B files were described). New workflow `wan22_5b_i2v` (GGUF 5B + umt5 Q4, the picture as the first frame, 24 fps); "Any that runs" picks it. Real clip running.
- O8 step: a **Scenes** tab beside HyperFrames (the plan's scenes with their menu: pictures, Director, change, split, delete, edit in HyperFrames); picking a scene moves HyperFrames there. desktop-studio 21/21. Suggested picture prompt no longer ends in "..".
- Real clip: Wan 2.2 5B, 3 s vertical in 242 s, it moves. Workflow marked verified. Failed attempts can be cleared. The panel test runs with a real engine (12/12) and keeps the scene's real history (it lost it once; rebuilt).
- O8: one Video tab beside HyperFrames with the old editor's panels as views (Scenes, Direction, Words, Script, Sound, Media, Outline, Checks); desktop-studio 22/22.
- O8: Elements view beside HyperFrames (adds a text, shape or diagram to the scene HyperFrames is on, through the plan; HyperFrames shows it after its refresh). Found and fixed: a change within 4 s of a refresh never reached HyperFrames, and two refreshes could overlap (server lock per Studio folder; app runs one refresh at a time, then one more if a change came meanwhile). desktop-studio 23/23 twice.
- O8: videos open in HyperFrames by themselves in the desktop app (menu: open in Video Tool's editor instead). Claude Code steps in plain words again ("ToolSearch" -> "Looking for the right tool"; the check was too lax). desktop-studio 23/23, desktop-studio-agent 4/4, desktop-agent 7/7 (real Claude Code).
- Found while checking the old test_handback failure: in HyperFrames renders a card over a picture that leaves after its sentence never showed at all (Chrome showed it). The exit now fades with autoAlpha; test_handback 7/7, bake and stick tests pass. Other set(visibility) uses noted in ISSUES. Installers rebuilt for 0.6.0 after this fix.
- **W15.3 matrix on the rebuilt installed apps (0.6.0, E:\UVT-Server and E:\UVT-Client, Claude on this laptop directing through the client's helper)**, E:\UltimateVideoTool\matrix\2026-11-24-claude:

  | row | kind | format | lang | director | make | export | length | verdict |
  |---|---|---|---|---|---|---|---|---|
  | story-lighthouse | story | 9:16 | en | Claude | 563 s | 88 s | 28.8 s | good (watched: scenes, characters, captions clear) |
  | stick-monday | stick | 9:16 | en | Claude | 876 s | 76 s | 23.5 s | good |
  | explainer-bn-payment | explainer | 9:16 | bn | Claude | 909 s | 96 s | 21.8 s | good (Bangla text right; two moments mid-fade) |
  | explainer-watch | explainer | 9:16 | en | Claude | 891 s | 92 s | 30.1 s | made (first try failed: .module_cache.json read refused by Windows; fixed) |
  | infographic-coffee | infographic | 16:9 | en | Claude | 836 s | 72 s | 25.8 s | good, some sparse moments |
  | cartoon-leaves | cartoon | 16:9 | en | Claude | 1222 s | 84 s | 26.2 s | faults: titles on top of a list and a chip (from the viewer-test revision; fixed for future videos) |
  | emoji-sleep | emoji | 9:16 | en | rules (Claude's usage limit) | 507 s | 72 s | 22.1 s | fell back; to redo |

  Mp4 paths in the report. The remaining rows run after the usage window reset (04:30).
- W15.6: pull request #3 (workbench -> main, 0.6.0) opened for the owner, with the screens and the tests; not merged.

## 2026-11-24 morning (owner back)
- Owner: testing with scripted videos and stand-in pages "does nothing for real videos"; decided: stop video runs (matrix stopped; memory note). HyperFrames only for HTML scenes; our editor is the main editor again (whole-video button and auto-open removed; scene menu offers HyperFrames only for a scene with a shot; e2e scene-hyperframes 7/7). Then: one editor, ours, with HyperFrames' parts inside (plan written, PLAN-ONE-EDITOR.MD).
- Found: the installed server's HyperFrames gateway took port 8791 on 0.0.0.0 while a test server held 127.0.0.1:8791 (Windows allows both). The gateway now skips a port anything answers on (test).

## 2026-12-02 (PLAN-ONE-EDITOR E1: HyperFrames' handles inside our editor)
- HyperFrames' canvas layer (`DomEditOverlay` from `@hyperframes/studio` 0.9.81, Apache-2.0) now draws the selection, move, resize and rotate handles and snap guides on our own preview (`client/studio/src/review/HfCanvas.tsx`). It lives in a shadow root with its stylesheet, so neither app's styles touch the other. A hand's move, resize or turn is handed to our Inspector as an ordinary gesture (saved to the element, undoable); HyperFrames' temporary styles are put back after, so our runtime alone places the element. Crop and the off-canvas markers are not offered (our elements keep no crop). The corner-pin mode keeps our own handles.
- What it needed: each element gets `data-hf-id="vt-<scene>-<index>"` (HyperFrames finds a selection again by it) and `markPreviewBooted()` (its overlay loop waits for its own player otherwise). It works without HyperFrames' project server or files.
- Size: +4.5 MB (min) in its own lazy chunk; Review stays 334 KB.
- Fixed on the way: the "These changes were not saved" banner after saves that worked (ISSUES).
- Verified: e2e/hf-canvas.mjs 11/11 (select, drag lands where the hand left it, corner resize, rotate, our runtime draws it after play, no banner) five runs; e2e/editor.mjs 20/20 (outline check accepts HyperFrames' box); timeline2 8/8; layers 19/20 (old 5 px drag offset, ISSUES); unit tests timeline 50/50, workbench 25/25.
- Left in E1: the Design panel (their `PropertyPanel` needs studio contexts; its fields may be usable alone) and the same on a shot (HTML scene). Then E2.
- Later the same day: HyperFrames' crop edges work on our elements too (they keep a crop, `transform.crop`): its `clip-path: inset(px)` becomes our crop in fractions of the box (new `crop` gesture); a second crop starts from the first (our runtime's % crop on the shape is moved onto the element in px while it is selected). Also fixed: a resize used the wrong base size (shrank instead of grew); the click that ends a turn or crop deselected the element (Preview's own click pick now ignores clicks from HyperFrames' layer); after a save rebuilds the page HyperFrames is given the new node. e2e/hf-canvas.mjs 14/14 (twice), editor 20/20, timeline2 8/8, unit 50/50 + a crop gesture test. HyperFrames draws its crop outline upright on a turned element (its own behaviour; the selection box turns).
- **Design panel (E1):** HyperFrames' `PropertyPanel` is the new "Design" tab of an element's card in our Inspector (`HfDesign.tsx`), working on the element selected on the picture (shared through `hfShared.ts`). The package exports no provider for the studio shell context it needs; its contexts live in a global registry (`__hfStudioContexts`), so we provide that context ourselves (our toast, no project files). Its styles go to the element's own fields where it has them (lettering colour `ink`, letter spacing, opacity, blur, blend; `hfStyle.ts`), else to a new checked field on every element, `css` (schema `DESIGN_CSS`: fill, gradient, border, rounded corners, shadows, font, padding; no url(), no `;{}<>@\`), which the runtime puts on the element's box (`vt.js designCss`), so preview and export draw it. Its mask inset is our crop; "Ask agent about this element" opens our Ask AI; its technical header is hidden. The card's five tabs share its width.
- Verified: e2e/hf-design.mjs 9/9 (opens, tabs fit, blend → element blend, corner radius and shadow → css, our runtime draws them, panel shows the element's blend, no failed save); hf-canvas 14/14; editor 20/20; unit 52/52 (style mapping incl. refused values); server schema/script/catalogue/MCP-size tests pass, plus a css validation test.
- Next: the same handles and panel on a shot (HTML scene, edits into `overrides.json`), then E2 (no separate HyperFrames window).

## 2026-12-02 afternoon (PLAN-ONE-EDITOR E1: HyperFrames' handles on scenes made of HTML)
- A shot runs sandboxed with no access to us, and HyperFrames' layer must read the page. Paused in Design, the shot editor now shows a **still copy**: the bridge sends the page as drawn at that moment (`vt-shot-bridge.js` "shot-snapshot": no scripts, no event attributes, edits as plain inline styles, a `<base>` and a CSP that loads nothing from elsewhere), shown in a frame with `sandbox="allow-same-origin"` and no scripts. HyperFrames' handles (`HfShotCanvas.tsx`) select, move, resize and turn on it; each change is a shot override (`shotEdit.scaledBy`, `turnedBy`, `moved`), undoable, saved as before; later copies are swapped into the same document (a new document each time stopped HyperFrames' resize). Playing shows the live shot. A turn is measured as the element's own angle after minus before (HyperFrames' angle starts from different places for our runtime and for shots).
- Found: the shot's corner handles were clipped by the picture's box (the shot is drawn tiny while a part is selected, ISSUES); the layer may now reach past it.
- Verified: e2e/shot-editor.mjs 21/21 (still copy runs nothing, click selects, HyperFrames' box, drag lands 40,-30 and saves in shot pixels, corner resize, two turns 15° then 30°, undo, text, knobs, code view); unit shot-edit 7/7; server test_shots pass; hf-canvas 14/14, hf-design 9/9, editor 20/20, timeline2 8/8. Fixed: the settings form listed the new `css` field ("Css") in Content.
- Next: the Design panel on shots (its styles to the shot's override styles), then E2.
- **Design panel on shots:** HyperFrames' panel (now one shared part, `HfPanel.tsx`, used by HfDesign for our elements and by the shot editor) replaces the shot's hand-made position/colour/size/weight/opacity controls while it is paused; the text box, hide and reset stay. Its styles become the shot's own override styles (`shotEdit.shotStyle`); the shot override list grew by corners, border, shadows, gradient, blur, backdrop, blend, text align/transform and line height, each with a strict check (`server/vt/shots.py` STYLES; nothing with url()/expression/image-set), mirrored in the bridge's live preview. Its text box edits a plain-text part's text.
- Verified: e2e/shot-editor.mjs 24/24 (blend, corner radius and shadow saved and drawn by the shot); unit shot-edit 8/8; server test_shots incl. the new styles and the render lock.
- **E2 (one editor):** the shot editor has no HyperFrames tab any more and nothing opens a second window; the scene menu's entry for a scene made of HTML is now "Edit this scene's design" and opens our shot editor (HyperFrames' handles on the still copy, its Design panel with its text box, and a layers list of the shot's parts: click to select, eye to hide). HyperFrames' `LayersPanel` needs its whole studio (editing context, timeline mirror, preview store), so the layers list is ours. Our own text box shows only when HyperFrames' panel is not there (no two text boxes). `e2e/scene-hyperframes.mjs` became `e2e/one-editor.mjs` (10/10: no whole-video button, no second window, no Studio tab, HyperFrames' handles inside, layers, no HyperFrames server started). shot-editor 26/26, editor 20/20 (twice; its edge test now waits for the result), workbench unit 27/27. The server's studio routes, the gateway and StudioButton stay until E5.

## 2026-12-02 evening (PLAN-ONE-EDITOR E3: the same handles on every scene)
- **Checked on four kinds:** a value card (c2-mix s2), a big number squeezed beside a checklist (e2e-editor s8), a sticker picture and a value card over stick-figure scenes (e2e-stick s3, s2). e2e/hf-canvas.mjs and hf-design.mjs take `VT_EL` (which element) and go to the moment the element is in place (`showElement` in e2e/common.mjs: its entrance done, inside its part of the scene).
- **Fixed: a drag moved a shrunk element too far.** HyperFrames gives a drag's offset in the element's own units; where our layout drew the element smaller (the number at 0.38 beside the checklist) it landed 2.6 times as far as the hand went, and a turned element would have gone the wrong way. HfCanvas now saves how far the element's centre moved on the picture. The Design panel's X and Y fields had the same mismatch; they are now tried on the element and measured on the picture too (hf-design checks X: 11/11 on each kind).
- **Fixed: clicking a scene right after opening a project did nothing** (the picture stayed at 0:00). Two causes: the preview clamped a seek to a length of 0.1 s before the length was known, and the new timeline, attaching to the preview, put its own saved playhead (or 0) back, also whenever the length changed. The preview keeps the asked time until the length is known; the timeline follows the preview's clock when it re-attaches and lets a moment already chosen win over its saved playhead.
- **HyperFrames' Design panel on our elements hides its text box and "Add text field"** (our elements' text is edited in the Content tab; for a sticker the box was empty and did nothing). Shots keep their text box.
- **Export:** tests/test_one_editor_every_scene.py builds each kind with what the handles and panel write (x, y, scale, rotation, css), opens it the way the renderer does: placed where the hand left it, turned as set, corner radius and shadow drawn, and the exported frame differs from the untouched one (4/4).
- Verified: hf-canvas 14/14 and hf-design 11/11 on each of the four; editor 20/20, timeline2 8/8, occ_timeline 22/22, shot-editor 26/26, one-editor 10/10; unit 79/79; test_element_transform, test_shots and the new test pass. Three e2e tests built their output folder from the page URL with an upper-case drive letter only (failed on `c:`); they use fileURLToPath now.
- Next: E4 (animation).

## 2026-12-02 night (PLAN-ONE-EDITOR E4: animation)
- **What the package offers:** no separate keyframe, ease or motion-path parts, but `PropertyPanel` carries HyperFrames' animation section; it reads GSAP tweens (`gsapAnimations`) and hands every edit to callbacks. So our element's motion points are given to it as one keyframed tween and its edits come back as points (`src/review/hfMotion.ts`, pure, unit-tested 6/6): X and Y as the element's centre in picture pixels, size, turn and visibility (its percent turned back into a fraction).
- **In the Design tab's Motion section:** one ease for all or per keyframe, the motion's length and start (and its Start/End/Duration cells), a value where it ends, keyframes added and removed, the motion removed; Add effect asks which kind (Animate, Animate In from invisible, From → To, Set Instantly) and makes points at the playhead. Its Layout fields, once an element moves, keep what they mean without motion (a move from where it is drawn, measured on the picture; a box size as a size factor; a turn added) and save a point at the playhead. Controls that would do nothing for our points (remove or add one property, a second effect) are hidden. Edits that come one after another before a save returns build on each other.
- **GSAP eases kept by name:** a motion point's ease may now be one of GSAP's (power1–4, sine, expo, circ, back, elastic, bounce; in, out, inOut) besides our five (vt/visual_motion.py GSAP_EASES; anything else is refused). The runtime already played our five with GSAP (sine.inOut, power2.in, power2.out, none), so it hands these to GSAP too (vt-keyframes.js); the editor's own sampling has the same curves (motionMath.easeAt). Our Motion tab shows such a curve as "Curve from the Design panel (back.out)". Test: the export plays back.out (it overshoots on the way), a made-up ease is refused.
- **Not taken:** motion paths (arcs): our points move in straight lines; the section shows no arc control without one.
- **Tests that drifted the sample:** e2e/editor.mjs and timeline2.mjs now put the scene edge back when the undo was lost or a step stopped the test (it happened again tonight: s4 at 12.66 after the shot tests; restored).
- Verified: e2e/hf-motion.mjs 10/10; hf-design 11/11 on three kinds, hf-canvas 14/14, shot-editor 26/26, one-editor 10/10, editor 20/20, timeline2 8/8; unit 85/85; server motion, schema, layers, element and shot tests pass.
- Next: E5 (remove what only served the separate studio).

## 2026-12-02 late (PLAN-ONE-EDITOR E5: the separate HyperFrames Studio removed; the plan is done)
- **Removed (server):** the whole-video bake for the Studio (vt/bake.py, runtime vt-bake.js, vt/video_studio.py) and the export's use of a Studio copy (pipeline.py draws the composition itself); the shot Studio (vt/shot_studio.py) and its shutdown hook; every `/studio` route (shot and whole video, refresh, parts); the gateway for other computers (vt/server/studio_gateway.py, its start in `vt server`, `VT_STUDIO_GATEWAY`); the five `studio_*` MCP tools. Their tests went (test_bake, test_video_studio, test_shot_studio, test_studio_gateway).
- **Removed (editor):** StudioButton, StudioSceneBar, StudioInsights, the Studio embed, the Video tab and its panes, the Studio refresh loop and its message listener in Review.tsx, their styles. Seven browser suites that drove the Studio were deleted (listed in e2e/retired/README.md). e2e/one-editor.mjs now checks the Studio routes answer 404.
- **Left on disk:** `studio-<shape>/` folders in three scratch projects; nothing reads them now.
- **Route table test:** newer FastAPI keeps each included router as one entry without a path, so the golden file never listed the routes of the route modules (and it had been failing since two routers were added). It now lists the routes inside each router; regenerated: 284 API paths, no Studio route.
- **Fixed: the shot was drawn small with a part selected** (175 px wide): in a pane under 700 px the settings went under the picture and took its height. They now stay beside it, narrower, down to 460 px. shot-editor checks it (27/27; 311 px kept).
- Verified: one-editor 10/10, editor 20/20, workbench 20/20, shot-editor 27/27, hf-canvas 14/14, hf-motion 10/10; unit tests, packaging and MCP tests; the full server suite (see the commit).
- The scheduled note that still names O1–O8, W15.3 and W15.6 is older than the owner's 2026-11-24 decisions (O8 withdrawn, no scripted video runs, one editor); PLAN-ONE-EDITOR replaced it and is now done. PR #3 (workbench → main) waits for the owner.

## 2026-12-02 night (ISSUES: an undo pressed during a slow save was lost)
- **Two causes, both fixed.** (1) The server: an edit saved in the editor composes the video at once, and a shot whose edits had changed was drawn again first, inside the request (tens of seconds, the plan locked). Now an editor compose does not wait: such a shot shows its last render, the new one is drawn in the background, and when it is ready the video is composed again and the editor told (`vt/shots.py without_waiting`, `app.compose_all_now`; every compose in the app's routes uses it; the export composes on its own path and still waits). Saving a shot's edits also starts that catch-up, so the video follows the shot editor by itself. Measured: a scene-edge save right after a shot edit, 0.5 s (was tens of seconds). (2) The editor: a save records its undo step only when the server answers, so Ctrl+Z pressed before that found no step (or the one before). Undo and redo now wait for saves still on their way and then undo with the history as it is after them (useReview.ts).
- **Test:** e2e/undo-while-saving.mjs drags a scene boundary and presses Ctrl+Z at once, with the save's answer held 3 s: the old code lost the undo (12.66 vs 13.97), the new takes it back both times (3/3). Server test: a shot shows its last render at once, one background render, the caller told when it is ready.
- **The shot editor test left its edits in the sample shot** (moved title, blend, corners, shadow; they showed in c2-mix's video). It now puts the shot's edits back as it found them; the sample's shot is clean again.
- Verified: editor 20/20, timeline2 8/8, occ_timeline 22/22, shot-editor 27/27; unit 85/85; test_shots; full server suite (see the commit).

## 2026-12-02 night (curved motion: HyperFrames' Arc motion on our elements)
- **A motion point may bend the way to it** (`curve`, 0 straight to 3 strong; vt/visual_motion.py): a quadratic curve whose control point sits off the middle of the straight way, to its left on screen, by curve/4 of its length. The runtime draws the bow on the position box's own pixel translate with a custom ease (no callback, so seeking draws it; centring uses xPercent), preview and export alike (vt-keyframes.js); the editor samples the same curve (motionMath.sampleMotion), and a point added inside a curved way splits its bend in two halves.
- **In the Design tab:** HyperFrames' Arc motion switch turns every way gently curved (1) or all straight; its per-way curviness slider (0 to 3) sets each bend (hfMotion.setArc, setCurve). Its auto-rotate along the path is hidden (our elements keep their own turn). Our Motion tab has the same bend as "Path bend on the way here"; its ease menu now says "Speed curve" for a GSAP ease, so the two kinds of curve are not confused.
- Verified: e2e/hf-motion.mjs 13/13 (switch, slider, no auto-rotate); unit 87/87 (curve sampled where the runtime draws it, split on insert); server: a curved way is drawn 135 px off the straight line half way, on it at the ends, exactly where the editor samples it; hf-design 11/11, editor 20/20; full server suite (see the commit).

## 2026-12-02 evening (the owner: "merge build everything and install on this pc... can we have like an incremental update check too?")
- **Merged** pull request #3 (workbench → main) at the owner's request; main had nothing workbench lacked. The push to main started the release workflow (v0.6.0: installers for Windows and Linux, the engine package).
- **Updates (both desktop apps, `updates.js`, one file kept equal in client/desktop and server/desktop):** electron-updater against the GitHub releases (the repository is public, no token). The app reads `latest.yml`, the server its own `server.yml` (the release workflow and scripts/build_server_windows.sh rename the server's file), so neither takes the other's installer. Checked 30 s after start and every 6 hours; a newer version downloads in the background, only the changed blocks when the release carries the previous installer's `.blockmap` (the workflow now uploads the `.yml` and `.blockmap` files); it installs on "Restart to update" or the next quit. Never older (a channel would otherwise allow it). A release without an update file (v0.6.0 from the workflow) counts as up to date. Off when run from source or with VT_NO_UPDATES=1. The feed is set in code: the Windows installers are packed from a prepared folder, which writes no app-update.yml.
- **Where it shows:** the app: a notice at the bottom left while a version downloads and when it is ready (Restart to update, Later), and Help → Check for Updates…; the server window: an Updates row (Check now / Restart to update). README: an Updates paragraph.
- Tests: desktop test-updates.js (states, quiet errors, install only when ready, the server channel without downgrades, the feed, the two copies equal); desktop and packaging tests; tests/test_product_split.py lists the new dependency.
- **The first release run failed** at CI's raw-colour check (240 against a baseline of 233: fallbacks in the scene pictures panel, the Design panel's empty text, the update notice); fixed with tokens, the docs facts table regenerated, the update test added to CI; merged as pull request #4, and the release ran again.
- **Built both installers on this PC from the merged code** (E:/UltimateVideoTool/builds/0.6.0: installers, latest.yml / server.yml, blockmaps) and **installed them** silently over the installed 0.6.0 (E:/UVT-Client, E:/UVT-Server; data kept). Both start; the server answers on 8790 after 35 s. Their first update check reached GitHub and asked for their own file (the app latest.yml, the server server.yml); the newest published release was still v0.5.0, without update files, so both count as up to date. They update by themselves from the next release that carries the files. The library's error lines in the app log are now one line, not a stack.

## 2026-12-03 (server crash restart tested in code; shot-editor suite green)
- The scheduled note (O1–O8, W15.3, W15.6) is older than the owner's decisions and their own merge and release of 0.6.0; the open issues are worked through instead.
- **Crash restart:** what the server app does when the server process ends is now `afterExit` in server/desktop/server-control.js, used by main.js and tested: the server's own restart (exit 75), up to 3 restarts after crashes in 10 minutes, then a stop that says "stopped 3 times in 10 minutes", a normal stop, and nothing while the app itself stops it. Killing the live installed server to watch it restart was refused by the permission check (it is the owner's running server); left for when the owner allows it.
- **Smoother sweeps:** spotlight-sweep-moves and glow-flyline-moves slid their highlight by tweening `left`, which snaps to whole pixels when frames are captured one by one (HyperFrames' linter flagged it). They move with xPercent now; checked in Chrome against the old runtime at 0, 0.3, 0.5, 0.6 and 1.2 s: the same place, to 0.1 px.
- **timeline3 "lag":** not a lag. Per step the voice clip's end was exactly at the pointer until the clip reached its shortest length; the test dragged past it. The drag is now limited to the clip (13/13).
- **More suites on their own copy:** timeline3, contrast, edge, layers_media, retention, script, sounds, transform, and the two OCC suites (which needed a hand-made copy before). occ_timeline_save 6/6 and edge 9/9 on copies, none left behind.
- **shot-editor.mjs** passes 27/27 on its own copy of c2-mix; the old s3 failures are gone (issue closed).

## 2026-12-03 (lettering check, call-log time, test copies, project delete)
- **Updates check verified:** with the channel `server`, electron-updater asks for `server.yml` on Windows and `server-linux.yml` on Linux (Provider.getCustomChannelName adds the platform), the names the release uploads.
- **Call log time:** `cost.seconds` was measured from the call's start, so a 0.5 s check waiting behind a planning session logged 318 s. Now it is the module's own run; the time spent making missing inputs or waiting for the card or AI lock is `cost.waited`, and the log row says "waited … first" (executor.py; test with a held lock).
- **Browser tests on their own copies:** the 12 suites that edit a sample (`ownCopy` in e2e/common.mjs) copy it at the start and delete the copy at the end; VT_SHARED=1 for the old way. hf-canvas + undo-while-saving and hf-design + undo-while-saving passed run at the same time.
- **Deleting a project stopped halfway on Windows** when a thumbnail was still open: the project file was gone (unlisted) but the folder stayed. `remove_folder` tries again for a few seconds and answers "still open, try again" instead (test holds a file open).
- **layers.mjs 5 px:** the clip snapped to a scene edge (guide at 277.4, the clip's start at 277.4); the check accepts an edge on the guide shown. 20/20.
- **Lettering in drawn pictures:** vt/lettering.py runs PaddleOCR's PP-OCRv4 text detector (Apache 2.0, 4.7 MB, models.py "text-finder", downloaded on first use, processor only, ~0.13 s). A line of lettering is a found area at least 4x wider than tall, so dots, stars and icons do not count. `generate_still` draws a picture with lettering its prompt did not ask for once more with another seed and keeps the cleaner one; the record has `lettering` and `redrawn`. On the C10 talk's 17 pictures it flagged exactly the 3 with words (map, labelled brains, "RRRUSTIER"); small chart numbers are missed. Off in tests (VT_LETTERING_CHECK=0) except tests/test_lettering.py. Not yet tried inside the installed server (it ships with the next build).
- **Next:** the local planner's odd keywords need real runs; rendering long non-talk videos in pruned chunks needs a long video to measure.

## 2026-12-03 (fast render: captions that change within a line)
- The fast render's cut A-roll stretches showed each caption line whole. The full render reveals words one by one (reveal "words"), lights the spoken word (styles pop, word, keyword) and pops highlight pills. Now the caption pictures follow those changes: one picture per change within a line, taken 0.2 s after it, when its animation has played (vt/render/fast.py caption_moments); a line that never changes is still one picture.
- Tests: the moments for each kind of caption; a real capture of a word-by-word line whose first picture shows less of it than its last. test_fast_render 7/7.
- The scheduled note (O1–O8, W15.3, W15.6) is older than the owner's decisions and their own merge of main; the open issues are worked through instead.
- **Sounds step timing:** the 16 minutes for 16 minutes of audio came from the processor-only test environment. On the installed server (CUDA torch, RTX 4050) the sound tagger does 5 minutes of audio in 14.6 s (about 0.8 min for 16 min), after a 28 s model load. Noted in ISSUES; speech recognition and planning to be re-timed there with a real recording when the owner asks.
- **Pictures panel and model switches:** on a small card the engine unloads the clip model to load the picture model (or back), which takes minutes. The job now says so when the kind changes, and the panel shows the job's message under its progress bar (scene_gen.switching_note; test).
- **Left for later:** the local planner's odd keywords ("-star", "version version") need its prompt taught and real runs; generated pictures with lettering need a text check; rendering long non-talk videos in pruned chunks (a 5.8 s stretch took 220 s from the full page, 25 s from a pruned one) is the next speed step and needs a long video to measure.


## 2026-12-03 (W14: change events say the person or the director; agent-toast suite runs on its own)
- **Who changed it:** the server's file watcher sends the event that names the changed scenes. It used to say who made the change only when an
  assistant had just used an MCP tool. A save through this server now leaves a short mark per project (vt/server/app.py `note_writer`, 4 s), so
  the watcher says `person` for the person's own saves. Jobs that are the director's (planning, auto-fix, the director chat, rebuilding a scene)
  run inside `writing(pid, "director")` / `as_director`, so every save they make says `director`, even when it lands mid-job.
- **In the editor:** `changer(by)` in store.ts names Claude, Codex, an assistant or the director (null for the person). The notice ("The
  director changed scene s4"), the glow on the timeline and the "just changed this" note in the inspector now come for the director's changes
  too. Ctrl+Z for the director keeps its own history (unchanged); the person's own saves show nothing.
- **agent-toast.mjs works again:** since suites use their own copy, its external change command could not know the copy's id. The suite now makes
  the change itself through the MCP tool (`e2e/mcp-change.py`, workbench Python, first scene of the copy; `$VT_COPY` names the copy for a custom
  VT_CHANGE) and checks a person's save over the WebSocket. 10/10 through Vite 5174 → scratch server 8791.
- Tests: test_shots.py change-event tests (person, director during and just after a job, the mark expiring); director chat, scene direction,
  client-server flow, API suites green.
- Not tried live: a director change in the open editor (needs a real director run; the code path is the same event with by=director).

## 2026-12-03 (W13.3: Shift-drag on the New timeline's ruler)
- The New timeline (the default) had no way to point the assistant at a stretch of time; only the Classic ruler did. Its ruler
  (occ/src/components/timeline/TimelineRuler.tsx) now takes Shift-drag: a band shows the stretch while dragging, and on release (0.2 s or more)
  the same `vt-ask-range` event goes out, so the Director or Claude Code gets a range reference ("0:01.5–0:06.7"). A plain drag still seeks; the
  Shift-drag does not move the playhead.
- **Clip menus:** the New timeline's clip menu had OpenChatCut's "Add to AI composer", which sent its reference to a chat we do not use. It is
  now "Ask the assistant about this" (and "…about these (n)" for a selection): Review.tsx turns the reference into ours, a scene clip into the
  scene (as Ctrl+L), an element clip into the element, any other clip into its stretch of time with its name.
- New suite e2e/occ_ask_range.mjs (reads only; the Director's answer is stopped in the browser): 9/9 through Vite 5174.

## 2026-12-03 (the Director sees the region's picture; it keeps the person's timeline edits)
- **Region pictures for the Director:** shot_routes.region_picture (the frame-crop route's work, now a function) cuts the picture under each
  region reference (at most 3) when the chosen AI can look at pictures (`supports_images`); app.region_pictures, chat.talk(images=) and the
  prompt says what the pictures are. Tried live with Claude (Sonnet) on the scratch server: the progress line "Looking at the part of the picture
  you pointed at", ai_talk.jsonl shows 1 picture on the call, the scene under the region got the tone change. About 10 s for the cut.
- **That run showed a worse fault:** the Director rebuilt the whole video from its stale script (c2-mix's plan had been edited and a scene removed
  since). Fixed by teaching it, not by code overriding it: chat.on_screen_since_script puts the scenes changed since the script (as they are on
  screen; removed ones named) into the prompt with "these are the person's own changes, keep them; the screen wins, the scene ids too".
  Two of our own faults found on the way: repair_script numbered every scene again (s2..s6 became s1..s5), now a valid unique id stays and only
  missing or repeated ones get the next free number; and the chat's repair/check did not know the video's shots, so a scene lost its shot
  ("steps"); repairer, revise and the checks take known_shots now. changed_plan_scenes ignores the exact start and `edited` marks a script cannot
  carry. Four runs with Claude on fresh copies: last one changed only s2 (tone 1 → 4), shot kept, ids kept, reply counts 1 scene.
- Tests: test_director_chat (region pictures, blind AI, edits since the script, a known shot), test_script_repairs (ids kept); script, story,
  stick, director, shots and API suites green. The scratch server's AI was set to Claude for the runs and set back to auto.
- New issue: `start` and `edited` are not in the script format (ISSUES).

## 2026-12-03 (W13.3 finished: drag a scene into the message box; ask about a picture from the media bin)
- **Merged at the owner's request:** pull request #5 (workbench → main) with the work since 0.6.0; the docs facts table was regenerated first
  (CI's docs check would have failed on the new browser suite).
- **Drag-in:** a scene row (the list beside the Classic timeline) is draggable; dropped on the Director's or Claude Code's message box it makes
  the same pill as the scene menu (assistant/dragRef.ts sends `vt-ask-scene`). The media bin is a dialog over the page, so a picture is not
  dragged out of it: its selected item has "Ask the assistant about this", which closes the bin and makes a media pill.
- **A media reference kind** (`{kind: "media", media, label}`) reads the same in both formatters (client/desktop/acp-instructions.js and
  server/vt/assistant_refs.py; a new case in tests/fixtures/refs.json): "media m7 · vt://media/m7".
- **Claude Code's opening instructions** still sent it to the HyperFrames Studio tools (studio_selection, studio_part, studio_edit), removed with
  the separate Studio (E5); that line is gone.
- Tests: e2e/ask-drag.mjs 6/6, assistant-agent 31/31, test_assistant_refs, test-acp-agents.
- **A dragged scene start survives a Director answer:** apply_script(keep_timing_from=the plan before) gives a scene with the same id and
  sentences back the exact start the person set (the script format has none), only when the plan still validates with it. Test in
  test_director_chat; script, story, stick, director and API suites green.
- **Media pills reach Claude Code:** the desktop app's reference validator (client/desktop/acp-validate.js) did not know the media kind and would
  have refused the message; added, with a test in test-acp-agents.js.
- **Reloading only the changed scenes (W14.2) is not needed:** measured on the 137-scene talk (scratch/c10, beetle-claude): project 65 ms 8 KB,
  scenes 75 ms 191 KB, transcript 44 ms 387 KB, audio 9 to 27 ms after its first call (1.8 s once). Plan W13.3, W14.1 and W14.2 ticked.
- **Released:** pull request #5 merged into main at the owner's request; the release workflow builds 0.6.1.

## 2026-12-03 (W10.3: @ in the message boxes)
- Typing @ in the Director's or Claude Code's message box opens a menu of the video's scenes (with their times) and its pictures and clips
  (Review fills it: assistant/mention.tsx setMentionItems). Up/Down, Enter or Tab choose, Esc closes; choosing adds the same pill as Ctrl+L
  and puts "[n] " where the @ was. Built on our plain text boxes instead of porting Lexical (the plan's suggestion): the pills already live
  above the box, so a rich editor would add a dependency for no new behaviour. The cursor is put back in a layout effect (a frame later, typed
  letters landed in the wrong place: "make [1] rcalme").
- Checked: unit tests tests/mention.test.mjs (3, in test:workbench), e2e/ask-drag.mjs 11/11, assistant-agent 31/31, screenshots of the menu in
  dark and light; raw colours unchanged (233), docs facts regenerated.
- Not done from W10.3: the box growing to 8 lines, the attach button, elements and captions in the menu.
- **The box grows and takes attachments:** both message boxes grow with the text to 8 lines, then scroll (assistant/attach.tsx useGrow); the
  attach button uploads pictures or clips to the media bin (the bin's own upload route) and adds a media pill for each. e2e/ask-drag.mjs now
  works on its own copy: 14/14; assistant-agent 31/31.
- **A deleted project's folder came back** with only `thumbs/` in it: a thumbnail job still drawing when the copy was deleted made it again.
  thumbs.make_thumbnails now checks the project is still there after drawing and leaves nothing (test in test_project_delete.py); the two empty
  leftovers in the scratch projects removed.
- **@ finds what is on screen:** each scene's elements are in the menu ("On screen", their text or kind, hint "Scene n"), so "@bar" points
  at the bar chart in scene 5. e2e/ask-drag.mjs 16/16. W10.3 ticked (captions left out: they are the spoken words, quoted in the message).
- **0.6.1 published** (release run 47126011352, all jobs green: installers for Windows and Linux, the engine package and Docker image). The
  installed apps update themselves from it. In it: everything up to the merge of pull request #5 (a6fd621). Not in it yet (on workbench since):
  the dragged scene start kept, drag-in, media pills, @ in the message boxes, attach, the growing box, the thumbnails-after-delete fix.

## 2026-12-03 (a Director answer keeps everything the person set by hand)
- **Found:** the script format has no place for an element's hand settings, so a Director answer reset every element the person had moved,
  sized, turned, faded, given motion points or Design-panel looks or exact times (decision 9's per-element editing) to the defaults.
- **Fixed:** vt/script/keep.py keep_person_edits, used by apply_script(keep_timing_from=...) from the Director chat: on the same scene (id and
  sentences) and the same element (kind and word, or kind and text) the person's settings come back; the Director's choices (which elements,
  what they say) are untouched; only when the plan stays valid. Replaces the start-only carry. Test with every setting (fails with the carry off);
  script, story, stick, director, API suites green. With Claude on a copy of c2-mix: the only difference in the whole plan was the tone asked
  for (s2 1 → 5); every `edited` mark and start stayed.
- **A half-finished delete hid the project:** remove_folder removed project.json early; when a file stayed open the project vanished but its
  folder stayed, and a second delete said "not found". project.json now goes last (test). Two leftover folders removed.
- **The same for Claude Code and pasted answers:** the MCP tool submit_script (Claude Code, Codex) and the "paste an assistant's answer" route
  apply a script over the person's edits too; both now pass keep_hand_from=the current plan (option renamed from keep_timing_from). A fresh
  "Direct the video" stays a clean start. Test in test_script_repairs.py.

## 2026-12-03 (W14.3: undo an assistant's change made while the editor was closed)
- Every project tool call through the MCP server notes the plan as it was when that assistant's session began (vt/agent_undo.py,
  agent_change.json; one note per project, kept while the same assistant's calls are less than 30 minutes apart). GET
  /api/projects/{pid}/agent-change says what the session changed when the plan still differs; POST …/undo puts the plan back (the plan then is
  kept in scenes.prev.json), …/keep forgets the note.
- The editor, when it opens, shows "Claude changed scene 1 while the editor was closed · Last change at … · Undo Claude's change · Keep", only for
  changes after it was last open in this browser (it notes the time on opening, every 15 s, on each change it sees live, and on leaving).
- Tests: tests/test_agent_undo.py (session noted, undo to before the whole session, 409 when nothing, keep, a new session after a pause, a
  read-only call offers nothing); e2e/away-change.mjs 8/8 (no notice, notice, Undo, Keep, not offered again, a change seen live not offered).
  Route table updated.
- Found: agent-toast.mjs's inspector Undo check is flaky (2 of 4 runs), an older race in how the editor records an agent step (ISSUES).
- **The flaky agent Undo, found and fixed:** change events held while the person types are delivered together; the agent's step was recorded
  from the plan on screen while the reload from the person's own edit was still under way (so Undo brought back the agent's own result, "4 -> 5"),
  and the inspector's Undo could run before the step was recorded ("4 -> 3", the step before). Now (useReview): an agent step waits for a
  reload already under way and records the plan the server sent (useFetch.refetch returns its data); Undo waits for such a step and one redraw;
  store.deliver runs the detail handlers before the reload this change starts. agent-toast 10/10 in 6 runs out of 6; undo-while-saving 3/3,
  editor 20/20, occ_timeline_save 6/6, away-change 8/8, ask-drag 16/16, unit tests 90.

## 2026-12-04 (deleting a project stops its chores)
- **Deleting a project now cancels its background chores** (thumbnails): a queued one never starts on the deleted project, a running one is told
  to stop (and, finishing anyway, leaves no folder, as before). Test: tests/test_project_delete.py (fails without the change).
- **Test copies:** ownCopy's cleanup child had 40 s for up to 20 deletes of up to 6 s each; it now has 180 s. ask-drag, away-change,
  agent-toast and occ_ask_range run back to back (16, 8, 10, 9 passed) left no copy. Note: away-change and agent-toast need VT_PROJECTS set to
  the scratch projects folder (their helper reads the project from disk).
- Left: the items waiting on the owner (live crash-restart test, local planner's words, long non-talk renders); PLAN-WORKBENCH W3.7, W6.4,
  W8.x, W11.3. Everything since 0.6.1 is on workbench only until the owner asks for a merge.

## 2026-12-04 (W6.4: the base controls on the tokens)
- **Buttons** (styles.css .btn): flat, 28 px (--h-control), radius --r-sm, 13 px weight 500, 16 px icons with a 6 px gap. Kinds: primary (ink,
  --primary / --on-primary), plain .btn is the secondary (--bg-field), ghost, danger (red text). No gradients (the AI button is the accent), no
  spring press. Icon buttons 28 x 28 in --text-muted, --text on hover, --bg-selected + --accent-text when pressed. .sm 24 px, .lg 36 px.
- **Fields:** --bg-field, a border only on hover, the --focus-ring on focus. **Segmented control:** --bg-field track, the picked segment raised
  (--bg-raised, --shadow-sm) in --text (the dark theme's orange picked segment is gone). **Switch:** on = --switch-on (the accent).
- **Tooltip, menus, sheets, command palette:** --bg-raised, --shadow-lg, token radii; menu rows 28 px with a quiet --bg-hover, not a solid orange.
- --ease-spring is no longer used by the chrome. Raw colours 233 -> 212 (baseline lowered).
- **Contrast:** light --ok #1f8a4c -> #186c3b, light --accent-text #a83d06 -> #9e3906, --err #d1342f -> #b42c28 (light) and #f2665f ->
  #f5847e (dark), each the least change that gives 4.5:1 on its own tint; chips, the script page's role tags and the job states use them.
  axe (e2e/a11y.mjs, AXE=axe.min.js from axe-core 4.10.2): 32 serious problems before, none left except the timeline's clip colours (W11.3,
  ISSUES) and two seen only while a page loads. check_contrast 66/66.
- Verified: editor 20/20, ask-drag 16/16, occ_timeline 22/22, hf-design 11/11, shot-editor 27/27, agent-toast 10/10, unit 30 + 60, build.
  Screenshots before/after: docs/dev/shots/w6-*.png; e2e/w6-controls-shots.mjs takes them.
- Found (ISSUES): two automatic looks in the scratch data with captions at 1.13:1; the timeline's colours below 4.5:1.

## 2026-12-04 (W11.3: the timeline on the tokens; Director undo kept an old script exactly)
- **The timeline's skin** (occ/occ.css) now reads the tokens: every --cc-* colour points at a token (the skin's accent RGB was still the old
  blue, so the hover guide was blue on an orange theme). Clips and track chips take their kind's --clip-* (scenes, pictures, elements,
  captions, narration, music) with white words (--on-clip, new token; check_contrast tests it on every clip colour).
- **Clips:** the label says "Scene 2 · 4.9 s"; the centred time badges are gone; radius 4 px; a selected clip has a 2 px --tl-select outline.
  **Track chips:** one line ("C1", "V1", "A1"); the name ("Captions") is in the tooltip. **Lanes:** --tl-lane with 2 px --tl-gap between
  tracks. **Ruler:** 11 px numbers in the muted colour (the plan's faint colour gave 4.42:1). **Playhead:** 1 px --tl-playhead, 9 px head.
- **Locked lanes are striped, not faded:** the captions track is always locked, and the fade put caption words at 3:1. Dark --text-muted
  #a3a3a3 -> #aaaaaa (the Design card's tabs were 4.37:1). axe on the editor: nothing in light or dark.
- **Director undo wrote the script back through the model**, which added "shots": [] to a script saved before shots existed, so after
  Ctrl+Z the script was not the one from before (occ_director_chat.mjs). It now writes back what was kept, after validating it. Test:
  test_undo_puts_back_an_older_script_exactly_as_it_was (fails without the fix).
- **Out-of-date tests fixed:** occ_director_chat.mjs opened a "Director" button removed in W10.4 (it opens the Assistant's Director tab now);
  occ_timeline.mjs reads track names from the chips' tooltips.
- Verified: occ_timeline 22/22, occ_timeline_save 6/6, occ_ask_range 9/9, occ_director_chat 22/22 twice (real Director), hf-motion 13/13,
  timeline-words, timeline-cuts 4/4, editor 20/20, agent-toast 10/10; unit 60 + 30; tsc; test_director_chat. Shots docs/dev/shots/w11-*.png.
- Next: W8.x (the editor re-layout), in plan order.

## 2026-12-04 (W8.1 and W8.2: the control map and the editor's one top bar)

- **W8.1:** `docs/dev/editor-map.md` lists every button, tab, toggle and menu entry of the editor (Review.tsx, Shell.tsx, the scene inspector, the AI sheet, the player bar) and where each goes in the W8 layout.
- **W8.2:** `client/studio/src/workbench/TopBar.tsx` replaces the editor's two rows. Left: ☰ (the pages, an Edit group, light or dark, server and AI status), ←, the title (click to rename; Enter saves, Esc cancels), "Saving…/Saved" (fades after 2 s). Right: Undo, Redo, toggles for Library, Timeline, Inspector, Assistant (pressed when shown), ⋯ "More actions" (Video settings, Director's script, AI tools and checks, All video tools, Direct again, Keyboard shortcuts), and Export, the only filled button. New: Ctrl+Alt+F Focus (hides the side panes; again brings back the ones that were open). `Popover` takes a button label; `MenuLabel` heads a menu group. The Shell flips the theme on `vt-theme-toggle`. No window drag region: the desktop window keeps its native frame.
- **Tests:** e2e editor 23/23, workbench 20/20, context 5/5 (updated to the new bar); plan, plan_undo and qa_frames updated (they need the "reference" project, not on this scratch server; transform too). Unit 30/30, tsc, build, raw colours 212/212, contrast 66/66. a11y: the editor has no serious problems in either theme; the only serious one is the Look page's banner caught mid fade-in.
- **Shots:** `docs/dev/shots/w8-topbar-*.png`, `w8-editor-*.png`, `w8-appmenu-*.png`, `w8-more-*.png` (e2e/w8-topbar-shots.mjs).
- Next: W8.3 (the Library pane: Scenes · Script · Media · Elements · Sounds), then W8.4, W8.5, W8.6.

## 2026-12-04 (W8.3: the Library pane)

- `client/studio/src/workbench/LibraryPane.tsx`: a header with a search field (filters Scenes by number, words or kind; Media by name; Elements, whose own field then hides) and a ＋ menu (Add media, Add element); one row of tabs **Scenes · Script · Media · Elements · Sounds**, remembered per video (`vt.library.tab.<id>`); the existing panels inside.
- Scenes are compact rows: a 36×64 picture (64×36 for wide videos), "1 · 0:00–0:08", the first words, one kind chip ("card +1", "talking"); the selected row is tinted with an accent edge. The class names stay (`.scene-card`), so the suites that use them still work.
- Script has **Lines** and **Captions** (the old Captions tab). Media is a grid of tiles (a clip's length bottom-right; click puts it at the playhead) with the media bin button and the scene's picture tools under it. Direction left the library: a collapsible **Direction** section under the scene inspector (open or closed is remembered).
- New token `--scrim` (the dark chip over a picture). The URL `?tab=words` opens Script → Captions.
- Found and fixed: `e2e/layers_media.mjs` had failed since the assistant got its own "attach a file" input (two file inputs on the page); it now uses the media bin's own.
- Tests: e2e editor 28/28 (new library checks: the tabs, search by number, clearing it, the tab remembered after a reload), layers_media 11/11, scroll 8/8, workbench 20/20; unit 30/30; tsc; build; raw colours 212/212; contrast 66/66; axe contrast on the editor clean in both themes. quality.mjs updated (needs the "reference" project).
- Next: W8.4 (the Inspector pane by selection, with collapsible sections and "Ask the assistant about this").

## 2026-12-04 (merge for 0.6.2 requested; W8.4: the Inspector pane)

- **Merge:** at the owner's request, pull request #6 (workbench → main, 22 commits since 0.6.1) was opened; it is merged once CI's Python tests pass, and the release workflow then publishes 0.6.2.
- **Reinstall queued:** `E:\UltimateVideoTool\builds\reinstall-release.ps1 -Pr 6` runs detached (log `E:\UltimateVideoTool\builds\reinstall-pr6.log`). It waits for the merge and its release run, downloads the Windows client and server installers, checks them against SHA256SUMS, waits until the installed server has no pipeline or export job running, closes both apps, installs with `/S /currentuser` over E:\UVT-Client and E:\UVT-Server (data kept), and starts both again.
- **W8.4:** `workbench/InspectorPane.tsx` names the selection in its header (Video settings, Scene, Clip, Caption, Voice) with "Ask the assistant about this" and close. `workbench/Section.tsx`: collapsible sections with a chevron, open or closed remembered per section. The scene inspector's tabs became sections (On screen with ＋ Add, Direction, Characters, Timing, Look) plus Pictures; its Ask AI tab is the header button (the queued-request form for one scene stays in the AI tools sheet: "Redo this scene"). Video settings: a one-line hint, then the video's settings, **Captions** (the caption look, moved out of the Library) and **Music and sounds**. The element tabs' text is one size smaller so the five fit.
- Tests: e2e editor 28/28, agent-toast 10/10, workbench 20/20, context 5/5 (one earlier run failed "the panel shows the topic" and passed again; it works on the shared c2-mix, not a copy); quality and stick updated (they need other projects). Unit 30/30, tsc, build, raw colours 212/212, contrast 66/66, axe contrast on the editor clean in both themes.
- Next: W8.5 (the Viewer: transport bar, no big scrubber, a 2 px progress line), then W8.6.

## 2026-12-04 (an uncluttered editor, at the owner's word; W8.5)

The owner: "I think UI is becoming cluttered.. we want apple design principles in UI." (memory: ui-apple-uncluttered). One pass on the editor, before and after in `docs/dev/shots/declutter-{before,after}-editor-{light,dark}.png`:
- **The picture first:** the assistant opens by itself only on windows 1680 px or wider; on a laptop it opens when asked (top bar, Ctrl+Alt+B, Ctrl+L) and then stays as the person left it (`vt.editor.assistant`, saved only after a real change).
- **One row less:** the Classic / New timeline switch moved into ☰ ("Classic timeline", a check item).
- **One transport (W8.5):** the viewer's bar is time · ⏮ ▶ ⏭ · ⋯ (speed, mute) · full screen, with a 2 px progress line under the picture; the seek slider and the timeline's second play button and timecode are gone from view.
- **One name per thing:** the inspector's header says "Scene 1 · 0:00–0:08 · 8.9 s" and the scene inspector no longer repeats it (no "edited" chip); the assistant pane lost its "Assistant" label and the Director chat its "Director" heading and description (who directs is one line in the empty chat).
- **Nothing that cannot be used:** the timeline hides the microphone (off in our editor), the speed box (until a clip with a speed is selected), the frame rate and the shape picker (our videos are 30 fps; the shape is in Video settings). Character counters show only near the limit.
- Tests: e2e editor 28/28, workbench 21/21 (a new check: at 1440 px the assistant starts closed), occ_timeline 44/44 (reads the hidden timecode's text); unit 30/30; tsc; build; raw colours 212/212; contrast 66/66; axe contrast clean in both themes.
- Pull request #6: CI's Python job failed only on the docs facts table (W8.4 landed after the last refresh); refreshed in this commit. It is merged when CI is green; the queued reinstall (E:\UltimateVideoTool\builds\reinstall-release.ps1, one copy running) waits for that.
- Next: W8.6 (compose Review.tsx from the panes with a small selection store, under 250 lines).

## 2026-12-04 (W8.6 done: the editor page is panes; PR #6 merged, 0.6.2 reinstall queued)

- **W8.6.** `client/studio/src/pages/Review.tsx` went from 891 to 234 lines. New in `src/workbench`: `panes.ts` (which panes show, Focus, small-window rules, the pane keys, the remembered assistant), `TimelinePane.tsx` (new/Classic timeline, saving its edits, Listen for sounds, the director shield, the glow on changed scenes), `ViewerPane.tsx` (preview, shot editor, layer sound and pictures), `LibraryContent.tsx`, `InspectorContent.tsx` (incl. "an agent just changed this"), `EditorDialogs.tsx` (one `useDialogs()` store for every dialog, scene pictures included). Earlier part: `selection.ts`, `EditorNotices`, `VoiceSelection`, `AssistantPane`, `editorKeys.ts`, `pointing.ts`. No feature or look changed: screenshots at 1440×900 and 1280×720, light and dark, match the declutter ones.
- **Checked:** tsc, build, unit 30/30, raw colours 212, contrast 66; e2e editor 28, workbench 21, occ_timeline 44, agent-toast 10, context 5 (one flaky failure, then 5/5 twice), ask-drag 16, occ_ask_range 9, layers_media 11, scroll 8, assistant-agent 31, occ_director_chat 22, stick 9 (on e2e-stick). Not runnable here: quality, plan, plan_undo, qa_frames, transform (need the "reference" project).
- **Merge and reinstall.** PR #6 merged as 8505e31; release run 47359374621 builds 0.6.2. `E:\UltimateVideoTool\builds\reinstall-release.ps1` had three PowerShell 5 bugs, now fixed: `$pr` overwrote the `[int]$Pr` parameter (names ignore case), jq strings lost their quotes (now ConvertFrom-Json), and a JSON array went down the pipe as one object (now in parentheses). The checksum lookup is anchored so the .blockmap line no longer matches. It waits for the release, then installs over the copies on E:. A fourth: taskkill's stderr stopped it under ErrorActionPreference Stop, now Continue for the closing step. **0.6.2 is installed** on this PC (client and server 0.6.2.0, server answers on 8790, both running), 21:28. Log: `reinstall-pr6.log`.
- **Next:** the timeline's default height on short windows (ISSUES), then W9.

## 2026-12-04 (the picture first on short windows; 0.6.2 checked)

- 0.6.2 is installed and the server on 8790 answered at 23:21 (log `E:/UltimateVideoTool/builds/reinstall-pr6.log` ends "client started; done").
- **Timeline height follows the window** until the person drags a divider: 35% of the height, 160–300 px (`defaultTimelineHeight`, src/workbench/dock.ts; Workbench.tsx applies it while no layout is saved). 1280×720: timeline 238 px, picture ~350 px (was ~290); 1440×900 and taller keep 300. Shot: docs/dev/shots/w8-6-1280-editor-light.png.
- **Reset panel sizes** (Edit menu) reset the old pre-workbench sizes, which nothing reads; it now resets the workbench (event `vt-workbench-reset`), and the timeline follows the window again. Review.tsx no longer uses `useSize`.
- Checked: tsc, build, unit 31/31 (new: timeline height), e2e workbench 23/23 (new: reset, 1280×720 heights), editor 28/28, occ_timeline 44/44.
- Next: W9 (Electron 44 in both desktop apps).

## 2026-12-04 (W9.2: Electron 34 to 44 reviewed)

- Read Electron's breaking-changes document for 34–44 and searched our desktop code for every item: docs/dev/electron-34-44-review.md.
- One real change: in 44 `clipboard.writeText` returns a promise; the server manager's "Copy address" and "Copy key" now await it (a failed copy shows an error instead of success). Checked on 44.10.2 that it returns a promise and the text reads back.
- Windows are sandboxed with context isolation; preloads use only contextBridge/ipcRenderer; Node mode in the installed 0.6.2 client gives Node 24.22.2.
- Checked: client desktop tests and server desktop tests pass. The clipboard fix reaches the installed app with the next release.
- W9 is done (W9.3 Linux skipped by the owner). Next: W10 (the Assistant pane).

## 2026-12-04 (W10.1 finished, uncluttered)

- The scheduled prompt still lists O1–O8, W15.3 and W15.6. They stay superseded: the owner chose one editor with HyperFrames' parts inside (E1–E5, 2026-12-02), stopped matrix runs (2026-11-24), and PR #6 replaced PR #3 and was merged at the owner's word (0.6.2). Work goes on in PLAN-WORKBENCH.
- **W10.1.** The Claude Code chat's rare controls fold into one ⋯ "Conversation options" menu: New conversation (only once there is one), Earlier conversations (the history, up to 8), Model for the next conversation, Open in VS Code. "Continue <latest>" stays in the empty chat as the one shortcut. No agent chip: the tabs already choose who you talk to. Outside the desktop app the tabs are gone and the pane says "Director" (Claude Code cannot run there; it used to show a tab that only said so).
- e2e: new helper `showDirector(page)` in common.mjs; `openAssistant` waits for the pane, not the tabs.
- Checked: tsc, build, raw colours 212; e2e assistant-agent 35/35 (new: no clutter up front, ⋯ lists history, model reaches the agent), ask-drag 16, occ_ask_range 9, occ_director_chat 22, workbench 23, editor 28, agent-toast 10, context 5.
- Next: W10.2 (what is left: the visual check in both themes), then W11.

## 2026-12-05 (W10.2 finished)

- The Claude Code chat's turn folding moved out of AgentChat.tsx into `src/assistant/turns.ts` (`applyEvent`, `workedLabel`, `fmtTook`), tested by `tests/agent-turns.test.mjs` (added to `npm run test:workbench`, now 33).
- The person's message bubble is neutral (`--bg-field`, 85% wide) instead of the accent tint, in both themes, like the Director chat's. Shots: docs/dev/shots/w10-2-assistant-{light,dark}.png.
- Seen in those shots and written in ISSUES: a drawn shot whose title crosses its picture (a prompt matter, not editor code).
- Checked: tsc, unit 33/33, contrast 66, e2e assistant-agent 35/35.
- Next: W11 (one timeline, quieter).


## 2026-12-05 (W11.2: the Classic timeline is removed)

- Gone: the Classic/New switch, `src/review/Timeline.tsx`, `LayerLanes.tsx`, `pointerDrag.ts`, their CSS (~120 rules; raw colours 212 → 186, baseline lowered), `e2e/timeline2.mjs`, `timeline3.mjs` and the `e2e:timeline*` scripts. `useEditorKeys` keeps only Ctrl+Enter (export) and Escape (clear the selection, then the video settings); every other timeline key is the new timeline's own (Ctrl+K opens the palette). The keyboard sheet lists the new timeline's keys.
- Parity gaps closed on the way: "Add text" in the Library's ＋ menu and "Add text at the playhead" in the Edit menu; selecting a piece of the narration opens its exact times in the Inspector, selecting an action opens its card (`onSelectItem` in OccTimeline); Ctrl+V of a clip goes to the next free spot (the timeline used to refuse it silently: it never lets clips overlap); **Ctrl+Z pressed while an edit is still saving now takes it back** (before, it undid only the screen and the save brought it back); "Listen for sounds" says what it found.
- Suites moved to the new timeline: layers 20/20, layers_media 11/11, sounds 5/5, stick 9/9, undo-while-saving 3/3; also editor 23, occ_timeline 40, occ_timeline_save 6, workbench 23, scroll 8, ask-drag 16, assistant-agent 35; unit 33; tsc; build; contrast 66.
- Scratch data: the e2e-sounds sample had been listened to by an older run; its `sounds_events.json` moved to `E:/UltimateVideoTool/scratch/sounds_events.e2e-sounds.bak`.
- Next: the owner asked to move slowly to Rust because of memory use: measure first, then a plan (docs/plans/PLAN-RUST.MD).

## 2026-12-05 (PLAN-RUST R0: memory measured; idle server 420 → 67 MB)

- The owner asked to move slowly to Rust because of memory. Measured first (docs/plans/PLAN-RUST.MD has the table): the idle server's 420 MB was numpy's maths library reserving buffers for 12 cores; `vt/__init__.py` now sets `OPENBLAS_NUM_THREADS=1` unless set → 67 MB (test: tests/test_memory_defaults.py). After real work the server grows to ~1.9 GB because jobs run on a thread inside it and the models stay loaded (R1: a worker process that exits). The Electron server manager is ~190 MB for one status page (R2: first Rust step, Tauri 2). The editor page's renderer is ~390 MB in the dev build; a Rust shell does not shrink that (R5).
- Checked: tests/test_memory_defaults.py, test_layers, test_speakers, test_designer (all pass).
- Next: R1.

## 2026-12-05 (PLAN-RUST R1a: the models are let go when the server is idle)

- `server/vt/idle.py` + the job worker: after 3 idle minutes the cached models (sound listener, picture embedder, MMS/Kokoro voices) are dropped and torch's cache freed; a model loads again from disk when a job needs it. Measured in one process: both models loaded 1837 MB → 743 MB after letting go. Only loaded modules are touched (releasing never imports torch).
- The picture embedder model (multilingual-e5) was downloaded once into the dev cache by the measurement (88 s).
- Idle is counted for the whole server (`idle.job_started/job_ended/release_if_idle`): the server can run more than one job worker, and one worker's idle spell must not drop a model another worker is using.
- Checked: tests/test_idle.py (5), the job, restart, cancellation and director suites.

## 2026-12-05 (PLAN-RUST R2.1: the server manager in Rust)

- `server/desktop-rs/` (Tauri 2, Rust 1.100 on this PC): starts the Python server (repository Python for now), waits for it, restarts it after a crash (at most 3 times in 10 minutes) or when the server asks (exit 75), stops the whole process tree; the same page as the Electron manager via `tauri-bridge.js` (`serverManager.state/act/onProgress`); tray menu; start at sign-in under the same Run name; a second start shows the first one's window. Inline styles needed `dangerousDisableAssetCspModification: ["style-src"]` (Tauri's nonce turns 'unsafe-inline' off).
- Measured on this PC: window open ~180 MB (our process 5 MB, the rest WebView2 — about what Electron uses); **window closed 6 MB** against Electron's ~184 MB. The server answered on 8792 in 9-11 s; the installed server on 8790 was not touched (scratch home E:/UltimateVideoTool/scratch/rs-home).
- Checked: `cargo test` 4/4; release build; the page shows the running server, addresses, key, switches (shot docs/dev/shots/r2-1-rust-server-manager.png); closing the window keeps the server; a second start reopens the window.
- Also fixed: `VoiceSelection.tsx` had `${r.project.data?.id}` inside an API path, which the endpoint scanner (tests/test_api.py) could not read.
- Next: R2.2 (the first-run setup in Rust).

## 2026-12-05 (PLAN-RUST R2.2: the first-run setup in Rust)

- `server/desktop-rs/src/bootstrap.rs`: the Rust side of `server/desktop/bootstrap.js` with the same folders and the same `.installed.json` stamp, so the Electron and the Rust manager share one setup (the source hash matches the JavaScript one on the real `server/` folder: test `the_hash_matches_the_electron_managers` with `UVT_JS_HASH`).
- First try failed at the first download: the HTTP client was built without TLS (the owner saw "no TLS backend is configured" in the window). Fixed (`ureq` feature `tls`); a failed start is now written to the log too, not only shown.
- Tested from an empty scratch home (E:/UltimateVideoTool/scratch/rs-fresh, port 8793, CPU only): uv, Python 3.11, the locked packages, Node 22, the renderer, fonts and icons in about 2 minutes, then the server answered; its idle memory 108 MB. A second start skipped the setup and was ready in 10 s. `cargo test` 8/8.
- Next: R2.3 updates (the Electron edition reads server.yml from the releases; Tauri's updater needs its own signed manifest), R2.4 installers.

## 2026-12-05 (PLAN-RUST R2.3 + R2.4: updates and installers for the Rust server manager)

- Installers: `scripts/stage_rust_server.py` stages what the Electron server installer carries (the program without caches, ffmpeg/ffprobe); `cargo tauri build --config tauri.installer.json --bundles nsis` (the bundle settings live in their own file so a plain `cargo build`/`cargo test` does not need the staged files). Tauri CLI 2.13 installed with cargo (per-user). ffmpeg-static's binary was missing in this checkout; `node install.js` in its folder fetched it.
- Tested on this PC: the 74.8 MB installer installed quietly into E:/UltimateVideoTool/scratch/rs-install, set itself up from its own files on a fresh scratch home (bundled ffmpeg/ffprobe copied in) and the server answered after 140 s; the uninstaller removed it; the Electron client and server installs and their entries were untouched (Tauri's uninstall key is its product name, Electron's a GUID).
- Updates: `src/updates.rs` reads `server-rs-<platform>.json` from the latest release (`scripts/rust_update_manifest.py` writes it; test), downloads a newer stable version, checks its SHA-512, and on "Restart to update" runs the installer with `/S /UPDATE /R` and quits. Off from source, on scratch homes and with VT_NO_UPDATES=1. Rust tests 10/10.
- Release: a `server-rs` job builds the Windows and Linux installers and publishes them as "Rust preview" next to the Electron server; CI builds and tests the Rust manager on Windows and Linux. The Linux build is unproven until CI runs (Windows-only testing here).
- `set_version.py` now writes the Rust manager's version too (test); its files say 0.6.0 like the rest of the repository.

## 2026-12-05 (PLAN-RUST R5, first pass: the editor page's memory)

- Measured the production build with c2-mix open: renderer 241-258 MB against 76-79 MB for the home page; the preview frame ~70 MB, loaded code ~70 MB, the timeline ~5 MB; JS heap 28-43 MB.
- Scene thumbnails are now 640 px JPEGs (quality 85) instead of full-size PNGs: ~18 KB each on c2-mix; old files are cleaned up and the format is part of the cache key (`vt/thumbs.py`, test tests/test_thumbs_size.py).
- The composition page imports three.js only when a scene is 3D (`vt/compose/composer.py`, test tests/test_three_only_for_3d.py).
- Next: the code weight (load less of the editor up front).

## 2026-12-05 (R1a checked with the full suite; CI on workbench)

- The first R1a version (each job worker let go of the models on its own idle spell) crashed the full Python suite (Windows access violation); without it the suite passed (2083). With the whole-server idle count it passes: 2088 passed, 15 skipped, 35 min. Noted in ISSUES (closed).
- CI started by hand on `workbench` (no pull request open since 0.6.2 merged): the Rust server manager builds and passes its tests on Windows and Linux. Two failures fixed: `tests/timeline-editing.test.mjs` still imported `pointerDrag.ts`, removed with the Classic timeline in W11.2 (its four tests went with it; `npm run test:timeline` 56/56), and docs/STATUS.md's facts table (rewritten by check_docs --fix-facts).

## 2026-12-05 (W15.1 ticked: screenshots retaken)

- W11.2 was already done (3a4aed2). Next open step taken: W15.1. Its five layout points were fixed earlier or went with the Classic timeline; the twelve screenshots were retaken on the current editor (e2e/screens.mjs against the scratch server, c6-shot) and read: one top bar, one timeline toolbar row at 1280x720, the assistant beside the inspector. README screenshots `docs/assets/screens/editor.png`, `editor-dark.png`, `assistant.png` replaced.

## 2026-12-05 (W15.5 ticked: docs)

- README: the downloads table names the Rust preview server; the Claude Code section still matches the app (Codex is not built in). THIRD-PARTY.md: HyperFrames Studio (the editor's handles, Design and animation parts), Tauri 2 and the Rust crates of the server manager, and FFmpeg corrected: the server installers carry the ffmpeg-static/ffprobe-static builds (GPL-3.0-or-later), it said "not bundled".
- The scheduled prompt (O1-O8, W15.3 matrix, W15.6 PR) is from 2026-11-24 and stale: O5-O8 were replaced by the owner's one-editor decision, matrix runs were stopped, the 0.6.x pull requests are merged.
- Next: W6.3 raw colours (ratchet), W7.3 palette entries, W13 refs; PLAN-RUST R3 only after measuring (the client without a window is its 87 MB helper, which stays Node).

## 2026-12-05 (W6.3: fewer raw colours in the chrome)

- 186 -> 163 raw colours (`scripts/dev/raw-colors-baseline.json` lowered): white text on the accent is `var(--on-accent)` (dark text in the dark theme, as the design system pairs them), `var(--x, fallback)` forms dropped where the token is defined in both themes, the retention bar in Export uses --warn/--err, Settings rows use --border, script review's issue edge --warn.
- Checked: tsc, `e2e/a11y.mjs` with axe-core (installed into E:/UltimateVideoTool/scratch/axe): no serious or critical violations in either theme (only "page has no h1", minor).
- What remains is mostly the video's own look in the UI (thumbnail overlays, previews on black, the job log's dark terminal, the brand mark): left as raw colours on purpose.

## 2026-12-05 (W7.3 ticked: the pane actions in the command palette)

- `workbench/panes.ts` has one `runPane(action)` for the keys and the palette; `editorKeys.ts` lists Show/Hide the library (Ctrl+Shift+B), inspector (Ctrl+Alt+I), timeline (Ctrl+J), assistant (Ctrl+Alt+B), "Focus on the picture" (Ctrl+Alt+F) and "Type to the assistant" (Ctrl+L), titles following what is shown now.
- Checked: tsc; e2e/workbench.mjs 25/25 (two new: the palette hides the timeline and shows its key, then shows it again).

## 2026-12-05 (W13.1 and W13.2 ticked: one list of reference kinds)

- `client/studio/src/assistant/refs.ts`: REF_KINDS, VideoRef, Box, isRef. AgentChat's `AgentRef` and attach's `MediaRef` use it (was a loose `kind: string`). New `tests/assistant-refs.test.mjs` (in `npm run test:workbench`, 36/36): the Studio's, the desktop app's (acp-validate.js) and the server's (assistant_refs.py) kinds are the same list, and each kind passes the desktop check.
- W13.2 was already complete in practice (one text from the desktop JS and the server Python, byte-identical on the shared fixture); ticked with that note.

## 2026-12-05 (W4.3: forced failures tested; plan statuses brought up to date)

- tests/test_notices.py 8/8: a failing sound listener and a failing speaker-picture step leave a plain-words notice (and sounds_events.json / aroll.error.json) without stopping the video; an online voice that cannot be reached is tried three times, then says so and points at the offline voice.
- PLAN-WORKBENCH: W15.6 ticked (the owner merged #3 on 2026-12-02), W3.7 and W15.3 marked withdrawn (no scripted video runs, the owner's rule of 2026-11-24).
- Left in PLAN-WORKBENCH: W4.3's tests for the other modules, W6.3's remaining raw colours (mostly the video's own look), W15.2's nightly browser job, and the deferred route split.
- Found by a forced-failure test: with the `wordfreq` list missing, `director/stock.suggest` returned nothing from the transcript (the word list's import failed the whole block). Now the transcript's words are still used, longest first. tests/test_notices.py 9/9.
- script/service.py had three `except Exception: pass` with no log (the plan's craft notes, the repair report twice): each now logs a warning with the traceback; the plan is still never lost for a report. directors.py: test that a director request to a computer whose connection died returns "could not be sent (ConnectionResetError)" and leaves nothing waiting. tests/test_notices.py 10/10; the suites touching the script service 178 passed.
- W4.3 ticked: composer's `_as_line` swallowed a broken picture dictionary without a word; it now warns once per server (not per sticker) and the sticker still becomes an underlined word (test). Compose and craft suites pass. tests/test_notices.py 11/11.

## 2026-12-05 (W7.3 regression fixed)

- Rehearsing a nightly browser job showed e2e/assistant-agent.mjs failing on Ctrl+L for the Director. A/B with the old panes.ts and Review.tsx: the cause was W7.3's palette titles depending on the open panes (the command list rebuilt on each pane change). Titles are now fixed ("Show or hide the library"...). assistant-agent 35/35, workbench 25/25. Noted in ISSUES.

## 2026-12-05 (accessibility on a fresh install)

- A fresh data folder (as on a new install or a CI runner) shows the "Finish setting up <computer>" banner; axe found its grey small text under 4.5:1 on the tinted banner in light theme on 11 pages. `.banner .muted` now uses the text colour.
- HyperFrames' canvas layer (inside our preview) and our assistant pane body had an aria-label without a role: role="group" is set on HyperFrames' labelled divs by a small observer in HfCanvas.tsx; the pane body is role="region".
- e2e/a11y.mjs waits for finite animations to end before axe runs (a banner fading in was measured mid-fade).
- Checked: a11y on the fresh setup and on the scratch server: no serious or critical violations; tsc.

## 2026-12-05 (pointing survives a chat that is still loading)

- On a fresh setup Ctrl+L made no Director pill: the reference went out as a one-off window event 250 ms later, and the Director's chat (lazy) was still "Opening the chat…". `src/assistant/pending.ts` (point / listen) keeps what was pointed at until the Director chat or Claude Code chat takes it on mount or on the ring. Review.tsx, DirectorChat.tsx and AgentChat.tsx use it.
- e2e/assistant-agent.mjs made independent of the project: it blurs instead of clicking a fixed spot (that spot was a scene card in c2-mix, empty list space in a 3-scene sample), and the time link is 0:12 (the sample is 17.6 s).
- Checked: assistant-agent 35/35 on the fresh reference sample and on c2-mix; ask-drag 16/16; occ_ask_range 9/9; tsc.

## 2026-12-05 (W15.2 ticked: the nightly browser job)

- `.github/workflows/nightly.yml` job `browser`: builds the reference sample in a fresh data folder, starts `vt server` (8795) and the editor (vite, 5177), and runs e2e:workbench, e2e:assistant (new script name), e2e:a11y (axe-core installed on the runner) and e2e:contrast; logs uploaded. The tell-the-owner issue now waits for it too. A manual run can pick one job (`only=browser`), which leaves the issue alone.
- First run on GitHub (run 47481972370): workbench 25/25, assistant 35/35, a11y clean, contrast 14/14. Rehearsed on this PC first from an empty data folder; that rehearsal found the three fixes committed earlier today.

## 2026-12-05 (PLAN-RUST R3 measured: on hold)

- Ran the Electron client from source (scratch home E:/UltimateVideoTool/scratch/r3-home, the scratch server, c2-mix open, fresh production build) and measured each process: GPU 236 MB, page 217, main 122, helper 83, utilities ~155 (working set). The GPU process peaks ~520 MB after a page change and settles near 255 MB.
- The helper idle: plain Node 26 MB private, Electron's Node mode 24 MB private; the difference in working set is shared Chromium code.
- So a Tauri client would save only the main process (~110 MB, window open); R3 is on hold in PLAN-RUST.MD with the numbers. The GPU process and the page are the bigger targets (R5).
- The scratch server on 8791 had stopped (likely caught by the tree kill of the rehearsal servers); restarted with its usual folders.

## 2026-12-05 (PLAN-RUST R5: the GPU process; the home page's pictures)

- Measured Chrome's GPU process (real Chrome, three runs each): blank 113 MB, Settings ~104, home 328-401, editor (c2-mix) 414-421. Blocking parts: in the editor the audio/video cost ~200 MB (one 1080x1920 shot video in the preview), the preview frame ~80 MB, pictures ~0, blur/will-change ~0. On the home page the pictures cost ~180 MB: covers (exports/cover.jpg, 1080x1920) and thumbnails made before today's change (full-size PNGs), shown 200 px wide.
- `vt/thumbs.card(project, picture)`: a 640 px JPEG copy in thumbs/cards/ when the picture is bigger, made once and again only when the picture changes; the home page's `cover_url` and `thumb` use it (app.py `_card_url`). Home page GPU process now 172-181 MB; its pictures decode to ~11 MB instead of ~89.
- Checked: tests/test_thumbs_size.py (card: shrinks, keeps small ones, made once, remade for a new cover, a missing file is passed through), tests/test_api.py; 32 passed.
- The preview's videos: every video in the composition was created with preload=auto, so each held a hardware decoder even far from the playhead. `renderer/runtime/vt-media.js` now parks a video more than 3 s from the playhead in the Studio (its src removed, loaded again on approach; `syncVideos` already runs on every seek and frame, and returns at once in the renderer). Checked in Chrome: parked at load, at 10 s loaded showing 1.1 s into the clip (scene starts 8.9 s), parked again at 25 s. Editor GPU process 414-421 -> 338-377 MB on c2-mix (one clip). test:timeline 56/56, e2e/layers_media 11/11.

## 2026-12-05 (PLAN-STYLES written: every kind of video, one director, one gallery)

- The owner asked for every video style from the awesome video skills lists, "to the T", in a beautiful Higgsfield-like gallery, with the director able to do all of them. Researched awesome-claude-video-skills (611 repos, ten kinds), lemo-opuscar (99 styles), video-shotcraft (shot cards with tuned number ranges), huashu-art-motion (35 art styles) and Higgsfield's presets; measured what we have.
- Found: our 66 film styles are only a palette, a typeface and a four-line prompt; "Style" and "Look" are two overlapping lists; the 124 shotcraft cards are already mapped to our runtime (`compose/motion.py`), which is where the move kit starts.
- Plan: `docs/plans/PLAN-STYLES.MD` S0–S9 (one style format with our own bible, moves, rules and a real preview loop; the director reads the whole style, picks Automatic with a reason, Restyle; New video gallery with one loop playing at a time; Moves in the inspector).
- Licence found: lemo-opuscar's STYLE.md files are CC BY-NC 4.0 (code MIT); our credits said MIT. Corrected in styles/CREDITS.md, THIRD-PARTY.md, vt/styles.py and the import script; noted in ISSUES as the owner's decision (commercial licence, or our own bibles, which S2 writes anyway).
- Paused: the app.py split into `vt/server/core.py` (nothing edited yet); it resumes after this.

## 2026-12-05 (the server's app.py split into modules; PLAN-STYLES S0)

- The owner asked for modular, clean, efficient code. `server/vt/server/app.py` was 3,569 lines with 171 routes in one file, and the routers it already had imported their shared helpers back from it lazily (an import cycle).
- Step 1: `vt/server/core.py` holds what every route shares: the realtime hub, the job queue, who is writing a project (W14), opening/saving/composing a project, the home page summary. app.py re-exports it; the routers import from core; the settings file path has one home (`core.SETTINGS_PATH`). Tests that patched those names on app now patch core (conftest's settings isolation included: patching a name app no longer has would have been swallowed by its try/except).
- Step 2: five sections with no ties to the rest moved into routers, each included where the section was so the route order is the same (checked: the 311 routes listed before and after are identical): `ai_routes` (16 routes), `transcript_routes` (8), `requests_routes` (7), `theme_routes` (14), `music_routes` (5). Unused imports removed. app.py is now 2,584 lines.
- PLAN-STYLES S0: `docs/dev/STYLE-INVENTORY.md` from `scripts/dev/style_inventory.py`: no style's signature moves are rendered, 50 of 66 draw emoji pictures, 30 bibles lack their essence, the 124 shotcraft cards are 62 runtime recipes. The 66 style files' `source` now says CC BY-NC 4.0.
- Checked: full Python suite 2095 passed, 15 skipped (after step 2; two tests imported the word editing from app and now import it from transcript_routes); route list identical.
- Step 3: `media_view` (a media item as the editor shows it) moved to core. Seven more routers, each at its old place: `media_routes` (media bin, 7), `stock_routes` (4), `llm_routes` (the local AI and MCP status routes that sat under the stock heading, 4), `voice_track_routes` (10), `layers_routes` (3), `thumbs_routes` (2), and what sat under the "context" heading split by topic: `context_routes` (4), `voices_routes` (4), `sounds_routes` (5), `export_routes` (export, publishing kit, exports list, retention, open folder; 6). app.py imports the few names the rest of it still uses (`TimeBody`, `_audio_lock`, `_LAYER_LOCKS`) from them; direction_routes imports the two locks from their own modules. app.py is 1,736 lines with 72 routes of its own (was 171). Route list identical (311).
- Found and fixed on the way: app.py defined `RestoreBody` twice (the automatic editor's "put back" and the voice track's restore); the first route only got the right body because routes are registered top to bottom. Now `DecisionsRestoreBody` and `AudioRestoreBody`.
- Checked: full Python suite 2093 passed, 2 failed (two tests read the exports list from app); they now read it from export_routes and pass, with test_api, test_autopilot, test_shots, test_free_editor_timing (106 passed). Route list identical (311).
- Next: the rest of app.py (projects, scenes, the free media catalogue, scene types, meta and static) the same way; then PLAN-STYLES S1.
- Step 4 (PLAN-WORKBENCH W4.2 ticked): the pipeline job and the autopilot (render, watch back, revise once, publishing kit) moved out of the routes into `vt/server/autopilot.py`; callers use `autopilot.start_pipeline(...)` so a test replaces it in one place. The rest became routers: `meta_routes`, `settings_routes`, `reshow_routes`, `new_project_routes`, `decisions_routes`, `projects_routes`, `jobs_routes`, `catalog_routes`, `scenes_routes`, `overdub_routes`. No router imports app.py any more (the last lazy `from .app import` are gone), so app.py imports them all at the top and includes them from two ordered lists. app.py: 236 lines (was 3,569). Route list identical (311).
- Tests now import each name from the module that owns it; `conftest.use_jobs(monkeypatch, manager)` swaps the job queue in every server module that holds it (each router binds `jobs` from core when it is imported, so patching one module was no longer enough).

- Checked: full Python suite 2094 passed, 1 failed: `test_api_lists_directors` looked for /api/directors in `app.routes`, where FastAPI lists an included router as one entry. `app.all_routes()` now walks into routers; the test, `scripts/count_facts.py` and `scripts/audit_capabilities.py` (which had been missing every route inside a router, the older ones too) use it. That test, test_route_table and test_api: 42 passed. STATUS facts: 287 API routes, unchanged.
- After the commit: scratch server restarted; the moved routes answer (health, settings, directors, projects, scenes, decisions, jobs, exports; an unknown /api path is still a 404); e2e workbench 25/25; assistant-agent 35/35 three times out of four (the first run, right after the restart, stopped with an uncaught error whose text was not kept; see ISSUES).

## 2026-12-05 (PLAN-STYLES S1: one style format, one list)

- The eight video kinds are now style folders in the format of PLAN-STYLES section 5: `server/design/styles/<kind>/style.json` (name, group, summary, made for, how it is made, kind, theme, needs, formats, ready), with the words the editor already used. Cartoon 1 / Cartoon 2 are named "Cartoon" / "Storybook" there (one name per thing); the New page is unchanged until S6.
- `vt/styles.py`: `catalog()` lists every style as a gallery tile, the kinds first, then the 66 film styles by group (their categories fall into 8 gallery groups), each film style with its theme's four colours and `ready: false` until its moves exist (S2). `get()` reads both formats and refuses paths; `brief()` works for both; `preview_file()` finds a style's poster or loop.
- `GET /api/styles` is the gallery (no client used the old list; the MCP module style.list still lists the film bibles); `GET /api/styles/<slug>/preview/<poster.webp|loop.mp4>` serves previews. The golden route table gained that one route.
- Checked: tests/test_styles_catalog.py (4: order and fields, the kinds match the editor's VideoStyle list, both formats and path safety, a preview listed and served); route table; designer, director, story kit, motion, packaging, modules, MCP scope, CLI modules, test_api (369 passed).
- Next: S2, the move kit and our own bibles for the first eight film styles.

## 2026-12-05 (PLAN-STYLES S2, first style: Chalkboard made for real)
- Chalkboard is the first film style with its own look and moves, in our own words: `server/design/styles/chalkboard/` (style.json, bible.md,
  moves.json, rules.json). The adapted `chalkboard.json` and its index entry are gone; `styles.index()` adds folder styles, so the count is still 66.
  The gallery tile is ready (made as Motion graphics with the chalk theme).
- Runtime: a theme `look` ("chalk") puts `look-chalk` on the root and adds two SVG filters (strokes that wobble and skip like chalk; pictures whose
  light parts become chalk and dark parts let the board through). New `vt-looks.css`; background kind `chalkboard` (slate, faint mottling, dust,
  dark edges). Moves: Chalk writing (letter by letter), Chalk circle (a hand-drawn loop), Eraser wipe (the board wiped to the next scene).
- `motion.apply(..., style=)`: the composer passes the theme's style moves; the style's lists replace the general pools, an empty list means none
  (no opening, camera or rhythm moves on a board). A move the director or person names still wins. A style theme with a look keeps its own captions.
- `import_lemo_styles.py` skips styles rebuilt as folders and no longer rewrites CREDITS.md (it used to write "MIT").
- Checked: before/after frames of an 8-scene explainer (E:/UltimateVideoTool/scratch/styles-out/before, after, mid): flat green and colour
  pictures before; chalk handwriting, chalk drawings, slate, letter-by-letter writing and wipes after. 160 style, motion, composer, caption and
  route tests pass; tests/test_style_chalkboard.py (5) new.
- Next: the other seven first styles (Caption News, Data Storytelling, Glass Product, Living Screencast, Kino Montage, Ink Wash, Cel Anime 80s), then S3.

## 2026-12-05 (PLAN-STYLES S2, second style: Caption News)
- `server/design/styles/caption-news/` in our own words (style.json, bible.md, moves.json, rules.json); the adapted file and index entry are gone.
  Made as Footage and graphics (needs footage), group News & documentary.
- The theme's colours were a muddy brown and pink read wrongly from the source; now black ground, white, news yellow #FFD400, alert red,
  Barlow Condensed 800, sharp corners, no shadows, keyword captions. Look `news` in vt-looks.css: capitals, white headlines (yellow only for the
  point), cards with a yellow left bar, the spoken key word on a yellow block.
- Moves: Slam in (`chunk-slam`), Yellow highlight (`highlight-sweep`), Slide in with speed lines (`streak-slide`). Automatic transitions are hard
  beat cuts and the streak slide; the white flash came up twice on the test video, so it is left to the director by name.
- Checked by eye (styles-out/before, after, mid-news). tests/test_style_chalkboard.py renamed tests/test_styles_made.py (6 tests); style, motion,
  composer and caption tests pass.
- Next: Data Storytelling, Glass Product, Living Screencast, Kino Montage, Ink Wash, Cel Anime 80s.


## 2026-12-06 (style films, round 1: judged like an editor)
- `scripts/lab/style_films.py`: one 60 s narration (phone battery habits: hook, myth, numbers with a source, a turn, three habits, a verdict) made in
  every ready style through the real pipeline on this PC (Kokoro, FLUX.2 Klein + Wan in ComfyUI, Claude through the real helper as director),
  both formats at delivery quality, with contact sheets and hook strips. Out: E:/UltimateVideoTool/scratch/style-films/round-01.
- A PC director is listed as ready only where the server offers MCP tools (a 127.0.0.1 test server needs VT_LOCAL_MCP=1).
- Fixes from watching: a hand-placed opening element is in place on the first frame; frame facts report a small, scattered scene in 9:16 and a
  scene that shows only its caption for 1.5 s or more; planner rules teach framing for a phone; captions keep number phrases on one line; the
  chalkboard wipe is the eraser; Caption News puts photos behind most beats instead of black.
- Judged so far: Explainer (Claude: facts right, small in portrait, labels collide on the bar chart), Chalkboard (the look works, the editing does
  not: empty board for long spells), Caption News (strong captions, no pictures, small text at the top of a black frame). See ISSUES 2026-12-06.
- Next: the rest of the batch (infographic, stick, emoji, cartoon, story, reel, mixed), then restart the scratch server with the fixes and make round 2.
- Round 1 finished (10 films). Claude's limit ran out after Stick; Emoji, Cartoon, Story, Reel and Mixed were made by the local AI. More fixes:
  16:9 lays out what the director placed for 9:16 (the overlaps in Infographic), the mosaic cut reveals the new shot instead of blank tiles, bar
  values fit their bars, stick boards get written on (taught), "small and empty" is not said beside a character, and story / reel are accepted by
  name when a project is made. Round 2 (round-02, Claude directing, server restarted with every fix): Story, Reel, Cartoon, Emoji, Mixed, then
  Caption News, Stick and Chalkboard again to compare.
- PLAN-STYLES S2, fifth style: Kino Montage made for real (own folder, theme `style-kino-montage`, look `kino` with an ink-on-paper print
  filter for pictures). Judged on the battery film re-themed, both formats. Two runtime faults found that hit every style: the arrival layout
  read an entrance's start scale as the element's size (a title stuck at 2.8x), and a style's own transition left the old scene under the new one
  on see-through grounds. Both fixed, with tests.
- PLAN-STYLES S2, sixth style: Ink Wash made for real (made as a Reel; look `ink`, moves Brush writing and Ink bloom, italic Cormorant).
  Judged on a reel copy re-themed: inline-SVG figures, emoji, bars and ring kept their colours until the look covered them. Round 2: Reel
  failed on theme "auto" (fixed in f1d3749, needs a server restart); Cartoon running.
- PLAN-STYLES S2, seventh style: Cel Anime 80s made for real (made as a Reel; look `vhs`). Judged on two battery films re-themed (Story and
  Caption News copies): type, cards and tape read as the style; the subtitle outline was too heavy and is thinner. Its picture filter is
  judged in the real film (no reel with painted stills exists yet).
- PLAN-STYLES S2, eighth style: Living Screencast made for real (look `screen`: the kept recording as an app window on a wallpaper, frosted
  caption pill below it). Test input made honestly: a 63 s browser walk through the Wikipedia lithium-ion article recorded with Chrome's
  screencast frames, with the battery narration (E:/UltimateVideoTool/scratch/screencast). Landscape reads like a product screencast; the
  caption sat on the screen's text until the window was sized to leave it its own band. Portrait is too small (open issue). S2's eight
  styles are all made; the last four still need their own films from the batch (after round 2, with the server restarted).
- Round 2 stopped after Cartoon (Story and Cartoon made with Claude; Reel failed on theme "auto", fixed). Server restarted with every fix of
  the day. Round 3 (round-03, Claude): Reel, Data Storytelling, Glass Product, Kino Montage, Ink Wash, Cel Anime 80s, then Emoji, Mixed,
  Caption News, Stick, Chalkboard. Fades between card scenes on a see-through ground now dip instead of double-exposing; the director is
  taught one narrator, one character (the server must be restarted again for that).
- Round 3 judged (Reel by Claude; the rest by the local AI after Claude's limit). Fixes: wide films keep the heads (scene focus unset by
  default, picture focus from the cut-out model's outline with headroom, the camera zoom grows from the subject), Cel Anime 80s pictures no
  longer show a TV set (the playing clause is not sent to the picture model; prompts follow the project's shape), Data Storytelling's emphasis
  word is visible again, Glass Product's wipe is a frosted pane. Next: round 4 with Claude for the styles the local AI made.
- Round 4 started (round-04, Claude Sonnet directing): Data Storytelling done, far better content than the local AI's (300-500 against
  600-1000 cycles, hot car against cool desk, keep it at 20-80 %). Its review revision was lost: the director wrote fields beside the element
  number, not under `set`, and the review dropped them silently. Fixed (both forms read, partial refusals, empty changes reported).
- Round 4: Glass Product and Kino Montage made with Claude and judged (see ISSUES). The empty-opening fact names the scene's first word.
  Full suite: all pass except the YouTube network test (YouTube asked for a sign-in).
- Ink Wash (round 4, Claude) judged: the best so far; its wide film now shows the painting as a 4:3 sheet instead of a narrow strip.
- Cel Anime 80s (round 4, Claude) judged: the style works; the wide crop ignores small glowing shapes now.
- Emoji (round 4, Claude) judged: 16:9 clear, 9:16 has overlaps the dropped revision should have fixed; remake after the batch with a restarted server.
- Round 4 stopped after Mixed (Claude's limit again at 15:20; Caption News, Stick, Chalkboard fell to the local AI). Round 5 (Emoji, Caption News, Stick, Chalkboard) is set for 20:47 with a restarted server carrying every fix.
- Owner, 2026-12-06: stop fixing faults by hand round after round; the tool should be the perfect agent harness for the AI, local or Claude.
  Round 5 was cancelled. Research (Anthropic's agent and tool-writing guides; render-then-critique agents such as Kubrick, Cutscene Agent and
  Thinking on Shots; gemma 4 tool calling in Ollama) went into docs/plans/PLAN-SELF-FIX.MD. Built F2-F4: `vt/director_tools.py` (six tools,
  each answering done or refused-with-what-to-do) and the loop in `vt/director_review.py` (open scenes only, history and refusals in each
  prompt, finished checked against the measurements, keep, look, redraw budget 2 per video, limit pauses). One JSON answer per look, so
  Claude, Codex and the local AI run the same loop. Tests: tests/test_director_tools.py and the loop tests in test_director_authority.py.
- First real run of the loop, gemma4:e2b on a copy of Caption News (8 scenes): 48 calls, 201 s, 2 changes, no scene finished before the
  last look. It redrew pictures with the words it used to describe them, repeated changes, set values already set, never said finished.
  Harness bug found: a scene the cut shows in parts shared one state, so it was asked about three times a look.
- Owner: re-evaluate, research other agentic video tools, finish the old idea, one comprehensive plan, then implement. Research (VIVID,
  WeVisCut, Code2Video, DataReel, EditDuet, ViMax, OpenMontage, Kinocut) and the re-evaluation are in docs/plans/PLAN-AGENTIC.MD, which
  supersedes PLAN-SELF-FIX's steps and finishes PLAN-DIRECTOR-MODULES' agent level. Phase B built: faults first (no faults = finished),
  every change names its fault, typed answers (done, refused, no change, repeat), two looks without progress hand the scene to the person,
  a redraw must describe a new picture, a 3 by 3 grid of where things are and free cells (set takes "cell"), state per part of a scene.
- Guided mode measured on the same copy: gemma4:e2b 24 calls, 114 s, no harmful change (was 48 calls, 201 s); e4b 24 calls, 216 s. Neither
  fixed anything: both left out `fixes`, e4b counted faults from 1, and four of the faults left were about the caption, which no tool could
  touch (two were a caption fading between phrases, a false fact). Fixed in the harness: `fixes` is required in the schema (a local model
  writes it under constrained decoding), faults are counted from 1, a caption tool moves a scene's captions, a caption's fade is not
  reported. Phase C: `scene.act` and `scene.look` are modules, so Claude Code and Codex reach the same tools over MCP (`module_call`), with
  the repeat memory and redraw budget kept in director_tools.json.
- Phase D: a director on the person's computer checks the cut with its own loop (a review task over scene.look and scene.act through MCP,
  like VIVID's coding agents); if that fails without a limit, the same director looks one frame at a time; a limit pauses. Third local run:
  e2b fixed half of what was measured (2 faults left of 4, no harm); e4b acted 20 times, often rightly, and showed four more harness faults,
  now answered by the tools: captions moved under the phone's buttons (refused below 0.84 in portrait), one field set three times in a look
  (refused), removals renumbering the rest mid-look (removals run last), redraws asked of scenes without a picture (the refusal names the
  icons and emoji to change instead). `video.contact_sheet` shows the whole cut on one sheet.
- Perception, from the contact sheet of Caption News: two "empty yellow cards" were words painted the colour of the block behind them. The
  highlight-sweep move turned its wrapper black while the word inside kept the accent; it now gives the word `--accent-on`. The measurement
  looked only at parents for the background and missed the block (a sibling); it now checks boxes inside the element too and says "the words
  cannot be seen". e4b's fourth run (16 changes, 371 s) made a card run 28 % off the frame: the next look now names the new problems its last
  change made, and an `undo` tool puts the scene back.
- Phase F (the person's view): the Quality check has a folded "The director fixed N things" list (the fault it named, or what the tool
  answered in agent mode) and says when the director stopped at its usage limit. Claude's limit had reset by 14:00 UTC: round 5 started
  with Caption News directed by Claude through the helper, its review in agent mode.
- Round 5, Caption News directed by Claude Sonnet, review in agent mode. First try: every scene.look was refused (the tools were missing
  from a project session's scope) and Claude gave up; fixed. Second try (7 min): Claude looked, made 8 changes and kept 4 facts with reasons.
  It removed the duplicate "Charging limit" label (s11) and rebuilt s9's icon whose label was clipped ("Hea…"). Left for an editor: "HABITS"
  twice in s1 (title and caption), a doubled tick in s9's card. Two harness faults: (1) its keep of s2 said "element 1 (quote) text…" and
  the fact said "element 1 (quote)'s text…", so the fact stayed in the person's list: kept facts now match without punctuation and with
  small wording differences, never across elements. (2) The fact "the words cannot be seen" was about the quote's decorative mark (yellow on
  the yellow sweep block), not the words; Claude saw readable words and kept it. The fact now quotes the text it means, and the sweep fades
  the quote mark and clears the quote's accent border (a real render bug: both poked out of the block as stray yellow tabs).
- Phase H: with the setting `director_trace` (or VT_DIRECTOR_TRACE=1) every guided look (brief, prompt, frame copy, answer, tool answers)
  and every agent-mode scene.look / scene.act call is appended to the project's director_trace.jsonl; scripts/lab/export_traces.py turns
  them into chat examples (looks whose actions were all accepted) and agent sequences. Off by default.
- Phase E, first part (unit-tested, real run not finished): Claude Code on the server's computer reviews in agent mode too
  (`server_review`): the review task, one stdio MCP connection held to the project (`VT_MCP_PROJECT`, `scope.enter`), no built-in tool,
  allowed tools `module_call`, `preview_frames`, `frame_facts`. First real try answered in 15 s without one look: the allowed name was
  `module_call_tool`, but the tool is registered as `module_call`, so every call was blocked. Fixed, and a review now counts only if the
  director looked at least once (`scene.look` records it); otherwise it is an error and the guided loop takes over with the same director.
  Phase G bench script: scripts/lab/director_bench.py (same starting cut per director; faults before/after, looks, answers by kind, time,
  contact sheets). Both real runs (bench and the fixed server review) stopped with the session on 2026-12-07 and E:\UltimateVideoTool is
  no longer on this PC (E: is another volume since 2026-12-12), so neither could be finished.

## 2026-12-13 (uninstall that leaves nothing; the environment moved to C:)

- The owner cleaned E: by hand (E:\UltimateVideoTool, E:\UVT-Client, E:\UVT-Server) and asked for an uninstall that cleans up
  everything. Survey: the uninstallers removed the program, the login entry and, on "remove everything", %APPDATA%\<app>; left were the
  folders chosen in setup (models, engines), ComfyUI and Ollama we installed into them, Ollama's keys in %USERPROFILE%\.ollama (it ignores
  HOME on Windows), the renderer's browser cache %USERPROFILE%\.cache\hyperframes, the `video-tool` MCP entries in Claude Code, Codex and
  Claude Desktop (this session's Claude Code still failed to start `video-tool` from the deleted venv), login tasks from `vt engine
  service`, update caches, temporary folders, the old %LOCALAPPDATA%\VideoTool, and the dev installer's folder and shortcuts.
- Built (docs/plans/PLAN-UNINSTALL.MD U1–U4): `vt/footprint.py` records each of these where it is made and `vt uninstall [--all] [--yes]`
  removes them (never a drive, the home folder or a code checkout; a folder the person had keeps their files). The server's uninstaller
  runs it with its own Python and removes the rest of its folder; the client's runs `--vt-uninstall` (client/desktop/uninstall.js) before
  electron-builder deletes the program. One question in the server's uninstaller: keep my videos or not; everything else goes either way.
  `dev-install -Action Uninstall [-All]` does the same for a development install.
- The development environment is rebuilt at %LOCALAPPDATA%\UltimateVideoToolDev (owner: use C:, not E:): uv in tools\uv, the venv in
  env\workbench (cu124, with test tools), built mostly from uv's existing cache; the network ran at about 40 KB/s.
- The owner's Bangla travel script (Kunming immigration, then Xi'an) became the first real video of the new environment, Claude on this
  PC directing (`claude-server`, review in agent mode). It stopped at sentence 1: both Bangladeshi Bangla online voices (Pradeep,
  Nabanita) returned no audio, the Indian Bangla ones (Bashkar, Tanishaa) worked. Fixed in vt/tts.py: when an online voice fails on its
  first sentence, another voice of the same language and gender (`_replace_dead_voice`) takes every sentence of it, so one narrator stays
  one voice, and the voice report says which (`substituted`).
- Kunming run 2 (bn-IN-BashkarNeural, Claude on this PC): Claude's review in agent mode looked at s1–s28 of 44, changed scenes and kept
  facts, then its 30 minutes ran out; the fallback started over at s1, and on the rerun the review went to the local AI (not installed),
  so every look failed. Fixed: the agent's time grows with the scenes (2 minutes a scene, at least 30); after it stops part way only the
  scenes it did not reach are looked at; the review is done by whoever planned the video (meta.director), never by the first AI a slow
  sign-in check leaves; the local AI is listed as ready only if it answers, is installed, or downloads itself; a look's moment no longer
  overwrites the time of its trace line.

## 2026-12-14 — one app and a first run that explains itself (docs/plans/PLAN-SETUP.MD)

- Owner: like VoiceStudio's setup; then: merge server and client into one installer, "the setup UI is so pretty".
- The editor app is now the one app: first launch asks what this computer does (everything, editor only, engine for others), with a designed
  setup window; the engine code (server/desktop) is shared and carried inside the package.
- The install now shows named steps, download amount, disk/network checks, Stop, and a failure with its fix. UV_HTTP_TIMEOUT=600 (a slow
  line ended the install on a numpy timeout). Output lines split across chunks are joined again (found in a real install run).
- Verified: fresh profile → choose → editor opens (dev, engine from the repo); a real install into a scratch folder through checks, Python
  and the start of the package downloads, then Stop (no process left); the unpacked package holds editor, engine and program. Not verified:
  the built installer installing and uninstalling on this PC.

## 2026-12-16 — the AI programs in the setup window (PLAN-SETUP S7)

- After the engine is installed, the setup window goes on to the AI programs (`server/desktop/setup-ai.js`) instead of opening the editor with a
  second wizard. One button installs what fits, then each program is checked.
- `app-setup.js`: `local()` opens the editor directly when the AI setup is done or was already offered. The window reaches the engine through the
  app, only for `/api/setup`, `/api/jobs` and `/api/engines`.
- `server-control.request` sends a body with PUT and takes a timeout.
- Not run: the owner asked for no testing. Only the script syntax was checked. To check first: a fresh profile, *Not now*, a later launch.

## 2026-12-16 — a push is a release, and one folder for everything

- The owner now installs and tests every version themselves. `release.yml` publishes on a push to `workbench` as well as `main`; `[skip release]`
  in the commit message skips it. The app built on GitHub would have missed its fonts, icons, texture and sounds (they were made only for the
  server edition): now made for both.
- One folder on Windows (PLAN-SETUP S8): the program in the folder chosen in the installer, everything else in its `Library`
  (`client/desktop/place.js`). A new install keeps every download there (`ownFolders` in bootstrap.js; our own Ollama's keys too).
- `build/installer.nsh`: an update moves the program aside and back if a file is in use, and never touches `Library`.
- Setup fetches the engine's own models too (`BasicsInstaller`): speech recognition, offline voices, voice cloning, cut-out, lettering check, E5.
- The updater's real cache folder (`video-tool-desktop-updater`) is now cleaned by the uninstall.
- Verified with the built installer in a temporary folder, silently: install; update keeps a video and a model and removes an old program file;
  update with a file in use puts the program back; silent uninstall removes the program and keeps `Library`. Setup and uninstall tests pass.
  **Not run:** the installer's pages, the uninstaller's question about the videos, a first start of the installed app, the model downloads.
- The owner asked not to load this PC: heavy local steps run at idle priority on two cores; builds and the full tests run on GitHub.

## 2026-12-16 — the style gallery, the director's choice of style, and saying one line again

- Release run 49783526614 (d0a5a43) failed on one stale check: `test_product_split` still listed the app's packages from before the one-app
  installer. Nothing was published. The check now says what is true: the app carries the engine's packages, the server edition never the editor.
- Styles: every director gets the whole style guide; with the look on automatic the director chooses the style and says why; a plan that leaves its
  style is reported to the director (PLAN-STYLES S3, S4).
- One gallery (`StyleChoices.tsx`) for New video, Direct again and the editor's "Change style…". `POST /run` takes `theme`. The looks that are
  not finished as styles are no longer offered on New video; they stay on the Look page.
- Gallery previews: `demo.json` per style, rendered by the workflow "Style previews" on GitHub; to ship, its artifact is committed to `preview/`.
- Voice: a laugh or a sigh gets its own time between the words; one sentence can be said again in the video's own voice with a delivery and a
  sound. Checked with made sound only.
- Checked: the new tests, the voice, scene-direction and style tests, the Direct again browser check (four sizes/themes), types. **Not run:** a
  real AI choosing a style, a real directed voice, the gallery inside the installed app.

## 2026-12-16 — eight more styles, and the gallery's films in the program

- New finished styles: Blueprint, Swiss Motion, Whiteboard, Dark Keynote, Art Deco, Terminal, Risograph, Watercolour. 24 of 74 are ready (8 kinds,
  16 film styles); the other 50 are descriptions only and are not offered.
- The previews of all 24 were rendered on GitHub and looked at as frames. Faults found and fixed: Caption News' key word was black on yellow inside
  yellow; Watercolour's filter destroyed the picture; words over a picture were white on pale paper in Ink Wash, Risograph and Watercolour, because the
  ink was chosen for the original photograph. Those three looks now keep their own ink (`own` in vt-media.js). Checked with a new still of each.
- Release run 49787540117 (584cc24) failed on one check: the saved address list lacked `GET /voice/own`. Added. Nothing was published by that run.
- `docs/plans/README.md` is the current table of every plan and what is left of it.
- **Not run:** a whole video in any of the eight new styles, and the choice of style by a real AI.

## 2026-12-17 — pictures to follow, the director's fixes in Details, and why 0.6.3 did not come out

- Release run 49791938924 (78ba62f) passed every test and built every installer, then published nothing: the Rust preview failed ("Unable to find your
  web assets"; its `ui` folder is made by build.rs, and the newer Tauri CLI checks for it first). The folder is now made first, and the preview can no
  longer hold a release back: only the app, the engine package and its install check can.
- A new picture can follow up to three pictures of the media bin (pictures panel, "Pictures to follow"; `references` in POST .../pictures). FLUX.2
  Klein only, through ComfyUI's ReferenceLatent (`with_references` in comfy/workflows.py); other models say they cannot. Checked: the graph, the
  API and the panel (`e2e/scene_refs.mjs`). **Not run:** a real picture from a reference; no picture engine runs here.
- The guided loop's fixes are in the call log with the fault and the answer (PLAN-AGENTIC C).
- Moving previews of Ink Wash, Risograph and Watercolour after their fix are in the program.

## 2026-12-17 — the second group of eight styles

- Circuit Board, Halftone Dossier, Hologram HUD, Transit Map, News Package, Game Show, Spy Titles, Silkscreen Poster: guide, moves, rules, theme,
  look and demo each. Silkscreen prints a picture in five flat inks, Dossier in black dots; both keep their own ink over pictures.
- The renderer passes a theme's second colour to the looks (`--bg2`); without it two backgrounds were dropped without a word.
- Two stills of each were looked at in 16:9. **Not looked at:** 9:16, and a whole video in any of them.

## 2026-12-17 — the third group of eight styles

- Woodcut Print, Copperplate Engraving, Stained Glass, Ukiyo-e, Silent Film, Newsreel, Red Paper-cut, Pictogram Motion: guide, moves, rules, theme,
  look and demo each. Woodcut prints a picture in black and paper with cut lines; Engraving in brown-black tones with hatching; Ukiyo-e in five flat
  inks under a blue sky; Stained Glass in jewel panes behind a lead lattice. Engraving and Ukiyo-e keep their own ink over pictures.
- The looks are still pictures: the renderer captures by time, so there is no flicker or moving grain in Silent Film and Newsreel.
- Stills looked at in 16:9; fixed before committing: the Stained Glass windows covered the title, Pictogram's discs were drawn as bars, Engraving's
  picture was too pale and its caption unreadable, Woodcut printed too little black. **Not looked at:** 9:16, and a whole video in any of them.

## 2026-12-17 — the fourth group of eight styles

- One-line Drawing, Crayon Picture Book, Shadow Puppetry, Rubber Hose Cartoon, Mid-century Cartoon, Urban Sketch, Paper-cut Lightbox, Impasto Oil
  Painting: guide, moves, rules, theme, look and demo each. Each repaints pictures in its own way (vt.js): One-line and Urban Sketch draw a picture's
  edges as a pen line (Urban Sketch over a pale wash), Mid-century prints flat inks with the line a little off the colour, Crayon adds paper grain and
  a crayon outline, Shadow Puppetry and Paper-cut Lightbox reduce it to dyed leather or cut card against warm light, Rubber Hose to a black, grey and
  white cel, Impasto to planes of paint with light raking across them.
- Telestrator, Countdown and Briefing Board were left hidden: they are built on real match footage, a live event and real photographs, which a
  drawn preview would only fake.
- Stills looked at in 16:9; fixed: Rubber Hose turned the picture's grain into static and its outline ate the letters, Mid-century's room lines and
  Paper-cut Lightbox's hills sat over the words, One-line's lines were too faint, Crayon's grain buried the picture. **Not looked at:** 9:16, and a
  whole video in any of them.

## 2026-12-17 — the fifth group of eight styles

- Isometric Infographic, Isometric Picture Book, Memphis Diorama, Sci-Fi Sitcom Toon, Tilt-Shift Miniature, Printed Long Take, Liminal Found Footage
  (`backrooms`), Satellite Briefing. New picture treatments: Memphis flat inks with an ink line, Sci-Fi cartoon colour with a thick outline, Printed
  Long Take a scratchboard line screen (noise stripes added to the tone, then cut to black or paper), Tilt-Shift a blur that grows towards the top and
  the foot (an `feImage` gradient used as a mask; CSS `backdrop-filter` did not render in the preview).
- Tilt-Shift, Satellite Briefing and Found Footage keep their own ink over pictures: their words sit on their own signs and bands, and the ink chosen
  for the photograph made them white on white.
- Tilt-Shift, Found Footage and Satellite Briefing are meant for real footage; their previews use a drawn stand-in, as News Package does.
- The 18 styles left all need 3D, filmed or real material (teardowns, LiDAR, microscopy, a match, a launch), or a pixel font the renderer lacks.
- `docs/plans/PLAN-CREATOR-KIT.MD` (written by another session today) went in with this commit; nothing in it is built yet.

## 2026-12-17 — the new styles in the upright frame

- Two stills of each of the 26 styles made today were looked at in 9:16. Fixed: Stained Glass's side windows cut into the words (they are two short
  lancets above the words now), Rubber Hose's title over a pale picture had no band, the isometric styles' corner blocks sat on the caption,
  Sci-Fi's portal ran into the title. The other 22 held up. The square frame uses the same rules and was not looked at separately.

## 2026-12-17 — creator kit CK2: the retention playbook

- The owner's playbook (`Atanu Roy - Social/Manager/PLAYBOOK.md`) is now four director's notes every director reads (`house_rules.py`): hook in 5 s
  with no greeting and no logo, promise + proof + open loop by 30 s, re-hooks near 3:00 and 6:00, never announce the end.
- Checks: `craft.check` flags a greeting in the first 5 s (`hook.no_greeting`, English and Bangla) and Bangla end lines ("ভিডিও এখানেই শেষ") under
  `ending.no_fluff`; Bangla vowel signs are not word characters, so those phrases have their own pattern without `\b`. `retention.scorecard` lists
  a re-hook moment when nothing big (a third of the screen at once) happens within 40 s of 3:00 or 6:00 in a long video; the score is unchanged.
- **Not run:** a real Bangla talking head through the checks. Title and thumbnail before the script is a note only.

## 2026-12-17 — every colour of every style can be changed

- The owner asked that every style's colours be customisable. 191 colours were fixed inside `vt-looks.css`; each is now a theme colour. A colour
  that equals the theme's background, second background or card uses it; the rest become the look's own colours `var(--x1, #default)` …,
  given by the theme's `color.extra`. Text, accent and border colours are not used for them: over a picture `--ink` flips to white or black
  (`.ink-light`/`.ink-dark`) and `--accent` changes per scene, and a first try that used them turned Rubber Hose's dark title band white.
  One frame of each of the 48 looks was rendered before and after and compared pixel by pixel.
  Mask gradients and black/white shade and shine stay as they are. One-Line's line and Memphis's confetti were pictures inside the CSS; they are
  drawn in the page now (`LOOK_ART` in vt.js) with theme colours.
- The inks 20 looks print pictures in (`PIC` in vt.js) are the theme's `color.inks`. Stained Glass, Crayon, Sci-Fi and Impasto posterise the
  picture's own colours, so they have no inks. `vt/look_colours.py` reads both defaults from the renderer files and fills them into every theme.
- Themes page: four colours first (Background, Text, Accent, Accent 2), the rest under **More colours**, with round wells for the style's own
  details and picture colours (it showed 15 rows before). Editor → Video panel: the same wells for this video only (`ProjectMeta.colours`, laid
  over the theme in `Project.theme`, cleared when the style changes). Before, a video in a film style had no colour control at all.
- Checked in the running app (scratch data folder, `client/studio/e2e/_look_audit.mjs` takes the screenshots): Themes shows the four colours and
  the fold; the editor's Video panel shows Woodcut Print's four wells, and setting Background to blue was saved as this video's colour and the
  preview turned blue. Apple-style pass: the Video panel said what to do twice; the second sentence is gone. Not changed: the scene thumbnails on
  the left keep the old colours until they are redrawn; Themes still shows a hex field beside each well (useful for brand colours, kept).

## 2026-12-17 — channels and their brand kits (creator kit CK1)

- A channel is who a video is for: handles, language, shapes, series, posting group, reminders, a never-list, notes for the director and a
  brand kit (`vt/channels.py`). Stored in `DATA/channels/<id>/channel.json` with its logo, face photo, pieces and thumbnails. The four channels in
  `server/design/channels/` are written once as starters (deleting one does not bring it back).
- The brand kit is a Look: saving a channel rebuilds `channel-<id>` (and `channel-<id>-<series>` for a series with its own accent) from a base
  theme plus the kit's colours, fonts, caption style and sound. These generated themes are ignored by git (`/server/design/themes/channel-*/`).
- A new video with `options.channel` takes the channel's Look and, when the language was left automatic, its language (`channels.apply` in
  `Project.create`). A film style picked for this video stays. The director reads the channel line on its state card, the plan task carries
  `channel`, and the planner rules say never to show or name anything on its never-list.
- `vt/brand.py` writes HyperFrames pages (GSAP timeline) for five pieces: sting (full frame, place it after the hook at 0:10–0:20), name title,
  chapter card, episode card and end screen, the overlays as see-through WebM. Thumbnails: three 1280×720 variants (boxed word, coloured word
  on its own line, gradient with a dark badge) keep every word; notes say when there are more than five words or no highlighted word.
- Studio: a **Channels** page (list on the left; Look, Videos, Series, Posting, a folded For the director, and Make in this look with previews),
  a **For channel** / **Series** choice on the New video summary, and Share preselects the channel's posting group and lists its reminders after
  sending. Routes in `vt/server/channel_routes.py`; files are served only from inside the channel's folder.
- Checked: `tests/test_channels.py` (10), route table, api, options, director agent, planner tests; tsc and the Studio build; pieces and
  thumbnails rendered in a scratch data folder (Bangla shapes correctly, all words kept); the Channels page screenshotted light and dark.
  **Not run:** a face photo cut-out on a thumbnail, the owner's real logo, posting to a real group.

## 2026-12-17 — captions that follow the script that was read; cuts decided by the audio (creator kit CK3)

- A recording can come with the script the person read (New video: **Add the script you read**, next to Add your subtitles; `vt new --script`;
  MCP `create_project(read_script=)`). It is kept as `read_script.txt`. Speech recognition still runs, because fillers and retakes come from it.
- In the words stage, the script is forced-aligned to the cut audio (retakes are gone by then) with Meta's MMS aligner
  (`vt/stages/script_align.py`: uroman romanises each word, the model runs in 20 s windows with 1 s of context each side, `forced_align` +
  `merge_tokens` give each word its span). Times are mapped back to the recording (`to_source`) and replace the recognised words, so the
  captions are the script's words. Digits and symbols take the gap between their neighbours. The result is cached by script and cut audio. On
  any failure the recognised words stay and a notice says so. A script or subtitle file is shown as written (no Bangla/English term policy).
- Decision: keep torchaudio's aligner, not `ctc-forced-aligner`. torchaudio is pinned below 2.8 and `forced_align` is removed only in 2.9.
  The model is pinned in `vt/models.py` as `mms-fa` (1,262,047,414 bytes; its server gives no hash). Setup fetches it with the other basics.
  Its licence is CC-BY-NC 4.0, the same terms as the lemo docs the owner accepted.
- C5: the cuts already come from the audio (energy over an adaptive threshold between noise floor and speech). The one place the recogniser
  could cut speech was the lead-in trim before the first recognised word. It now starts at the audio's first kept sound when that is earlier.
- Checked: `tests/test_script_align.py` (11), using a hand-made emission in place of the model; models, setup, retakes, words, MCP, CLI,
  pipeline, golden render and channel tests; tsc. **Not run:** the real MMS model on a real Bangla talking head (1.26 GB, not downloaded on
  this PC); the 138/139-word result in the plan is from the earlier trial.

## 2026-12-22: the effects library (PLAN-EFFECTS.MD)

- Built: 45 text looks, 25 ways in, 19 loops, 16 ways out, 38 cuts, 57 motion graphics, 30 picture effects, 19 ready-made moments, and an Effects tab in the
  Library with moving tiles. One click applies to the selection when it fits, else adds at the playhead; the editor then plays that stretch once.
- Layers: new clip type `graphic`; `look`, `enter`, `loop`, `exit`, `exit_dur`, `style.color2`, `style.font`. Copies pasted on the timeline now keep their look and motion
  (before, a pasted text lost its style).
- Found by eye on the contact sheets and fixed: shadows of looks overridden by a more specific rule; strokes that never drew; particles on a line because the old
  random function is not random between neighbours; star and heart cuts that stayed shut; blur that mirrored the picture's edges when scaled down; letter outlines
  with spikes (now rings of shadows); graphics whose default place was under the captions.
- Also fixed: the "Listen for sounds" button took a third of the timeline's height.
- Decision: 16 typefaces (about 2 MB) are now copied into every composition, so a look can be put on without reloading the preview.

## 2026-12-22: story series and route maps (creator kit CK4)

- Map data: Natural Earth v5.1.2 (public domain), packed by `scripts/build_maps.py` into `server/design/maps` (357 KB): 1:50m country outlines and 7,342 towns, most with
  a Bangla name, plus 13 Bangladeshi places it lacks. Bangla spellings that differ (কুনমিং, গানঝৌ, চীন) are in `routemap.SPOKEN`.
- Python works out the picture (view, clipping, pins, where each name sits, the short way round the world); `vt-map.js` only draws and moves it. An unknown place is
  named, never guessed; the element refuses it with the reason, so a director can repair it. The traveller is a plain dot, because a plane would claim a flight.
- Media items have `taken`, `place`, `lat`, `lon`, read from EXIF or the clip's tags. Phone photos are now turned upright on the way in (before, a sideways photo
  stayed sideways). A series' bin is a small Project in the channel's folder, so all media tools work on it; its pictures arrive in a new video with source
  `series`, and the rule planner uses only those the words name.
- Fixed on the way: the editor drew its own copy of the layers without the server's map, so the map was an empty sea; the short replay after adding an effect never
  stopped, because it held an old handle of the player.
- Checked: test_story_series, effects, layers, channels, schema, director, api, script, scene_direction, golden sheets in three shapes (the `b` sheets grew by the map);
  the photos window and the editor in the running app; `e2e/effects.mjs`. **Not run:** the full suite, an export with a map, a real episode, video location tags on a real clip.

## 2026-12-22: 3D titles in any script, and the app's own sounds (creator kit CK5)

- 3D titles: `vt-title3d.js`. The browser writes the words on a canvas, so conjuncts and vowel signs are right by construction; marching squares gives the outline,
  smoothed but with real corners kept; each letter (each word where letters join) becomes a solid with a rounded edge. Light is a painted room, so metals have something
  to reflect. three.js is loaded only when a video has such a title; the open editor fetches it when one is put on. Everything is worked out from the time alone.
- About 0.1 to 0.3 s a frame without a graphics card. If 3D drawing is not possible at all, the words are drawn flat in the same colour.
- Sounds: 69 made from code (`scripts/build_sfx_seed.py`, from the owner's `sfx_make.py`), in the same shape as a library built from a folder. `Library()` uses the
  person's own clips first and the app's for every role they lack. Before this, an install without a library played four sounds for everything.
- A build-up now ends on its moment however long the picked clip is (before, a 4 s riser was still rising after the reveal).
- An audio layer may name a library sound by `sound`; the editor and the directors use the same way in (`layers.bring_sounds`).
- Fixed on the way: undo pressed while the last layer change was still being saved did nothing; it now waits for the save.
- Checked: sfx, layers, effects, three, route table, registry, tool specs, MCP sizes, composer, packaging, golden sheets (9:16), tsc, build, `e2e/sound_library.mjs`;
  an export of the reference video with two 3D titles and a sound, looked at frame by frame. **Not run:** the full suite; listening (sounds were measured, not heard).

## 2026-12-22: results of posted videos (creator kit CK6), and why releases had stopped

- `vt/analytics.py`: the YouTube Analytics API gives 100 points of the retention curve; the channel's last ten videos of similar length give the usual band (middle half and
  median). A drop is a loss above the usual at that place, so an opening that always falls the same way is not reported. Other videos' numbers are kept for three days.
- The timeline is saved when a video is posted; if it was edited since and the length differs, the page says it cannot show what was on screen instead of guessing.
- An element shown for more than about a third of a video is never named as something that lost viewers there.
- The note: worded by the director's AI from measured moments, plain wording without AI, edited and added by the person. Tried once with Claude Sonnet: a usable note in 6 s,
  and a screenshot of our own page read correctly in 9 s.
- **Releases had failed since 2026-12-17** (0.6.9 is the last): `check_raw_colors.mjs` was over its limit after the Channels page, and CK3's opening rule kept a long noisy
  intro (test_audio_edit). Fixed: colours use the tokens; an opening the recogniser missed is kept only if its loudness moves like speech (`audio.sounds_spoken`, 12 dB).
- Checked: test_results, social, channels, modules, route table, script_align, audio_edit, packaging; tsc, build, `e2e/results.mjs`; the page in light, dark and narrow.
  **Not run:** a real YouTube account; the full suite here (GitHub runs it).

## 2026-12-22: what each account takes (creator kit, section 6)

- A rule per account in its own table (`takes`), so old databases need no change. The exported file is measured (shape, length); language and channel come from the project.
- One wrong account refuses the whole post, before anything is queued, so a post never goes out half.
- Checked: test_account_rules, social, route table, tsc, `e2e/account_rules.mjs`; the three screens looked at. **Not run:** a real account.

## 2026-12-22: slides with a voice-over (creator kit, section 7)

- `vt/deck.py` makes one picture per slide (pypdfium2 for PDF; PowerPoint itself, read-only with macros off, or LibreOffice for a deck) and `deck.json` with the words of each.
- When the script says where each slide starts, the plan is made without AI and says so (planner "manual"). When it does not, the slides are ordinary pictures for the director.
- Slides were cut at the sides in tall videos (the picture frame is 4:3 and fills). A picture from a deck now gives the frame its own shape (`whole`, only sent when true).
- `uv.lock`: only pypdfium2 was added, by hand. A plain `uv lock` also rewrites the torch and nvidia packages; `uv lock --check` passes.
- Checked: test_deck, media tags, route table, runtime syntax, packaging, MCP, script_align, composer, golden sheets, tsc, build, `e2e/slides_new.mjs`; a real PowerPoint
  file; a 17 s tall video exported and looked at. **Not run:** the LibreOffice way, a real recording with a real deck, the full suite here (GitHub runs it).

## 2026-12-22: a short clip from the lines marked [R] (creator kit, C11)

- `vt/shorts/marked.py` works on the edited recording, so a line read twice is taken from the good take; for the picture each piece is mapped back to the original file.
- The picture is cut in one pass on one clock (`select` + `setpts`), so rounding to whole frames cannot add up against the sound.
- The list on the page and the numbers it sends back come from one function (`candidates`), marked lines first.
- **Fixed on the way:** clips made on this page had 16 kHz sound (dull on export); now 48 kHz. Making a clip only ever said "Cutting the selected video", even while the
  AI planned or was being set up for minutes; it now says what it is doing.
- Dev note: a server on scratch data with no `settings.json` downloads Ollama (~1.5 GB) at the first planning. Give it `{"llm_auto_download": false}`.
- Checked: test_shorts, route table, tsc, `e2e/marked_short.mjs` in the running app with Claude Sonnet as director. **Not run:** a real talking-head recording.

## 2026-12-22: your own effects, and a talk turned into a script (PLAN-EFFECTS, creator kit C11)

- Saved effects live in `DATA/effects.json` (`vt/effects.py`: `mine`, `save_mine`, `remove_mine`), at most 100. They show first in Ready-made under Yours; the directors see them as `library.yours`.
- `vt/script/from_talk.py` rewrites a talk. The AI names the sentences for a short clip in a separate field and code puts the `[R]` marks on them word for word: asked to write the marks itself, it left them out. Numbers the talk does not have are listed for the person to check.
- A script read from the prompter while recording is now sent as the exact words for the captions, with a button for when something else was said.
- The title in a Bangla run dropped a condition ("more than inspectors", true only at normal speed); the brief now asks for a title that is true read alone.
- Checked: test_from_talk, test_effects, route table, modules, tsc, build, raw colours, contrast; in the running app `own_effects`, `slides_new`, `new_flow`, and `talk` with Claude Sonnet; the Bangla rewrite from the command line.
  **Not run:** a real recording read from the prompter, a saved effect in an exported film, the full suite here (GitHub runs it).

## 2026-12-22: screen recordings that can be read in a tall video, exports framed like the editor, placed elements get room

- `vt/follow.py`: where the picture changes is measured twice a second; one search over the whole recording picks whole screen or a view twice the size. It opens on the whole screen, and a corner that always moves (a webcam) hardly counts. Stored as `follow` on the recording; `followAction` in `vt-media.js` plays it; option `follow_action`.
- **Fixed, older:** the fast export (`vt/render/fast.py`) cropped every plain recording stretch to its middle. A protected screen recording lost its sides, a wide talk in a tall video ignored the speaker's face, burned-in subtitles stayed in. `framing()` now makes the editor's choices in ffmpeg. A style that draws its own frame round the recording (Living Screencast and others) goes to the full renderer, which is slower for long recordings.
- `clearPlaced` in `vt.js`: only on a real collision, never in a scene the person edited, and never moves what was placed.
- Existing screen recordings get the closer view after their picture is prepared again (the `aroll` stage).
- Checked: new tests (follow, framing by colour, placed elements on the real page; the last fail without the fix), render goldens, director authority, aroll; a made-up 17 s screen recording exported fast and in full (the same picture) and in Living Screencast, looked at.
  The inspector switch works in the running app (`e2e/follow.mjs`). **Not run:** a real screen recording, a real talking head through the fast export.

## 2026-12-22: favourites in Effects

- A star on every tile of the library; starred ones come first in their part. Kept on this computer (`vt.effects.favourites`), not on the server. Checked with `e2e/favourites.mjs`.

## 2026-12-22: moves chosen from moving pictures in the inspectors (PLAN-STYLES S7)

- `workbench/MovePicker.tsx`: a field that opens the moves as moving tiles with a search. Used for a layer (comes in, all along, goes out), an element (comes in), a scene (transition style, camera movement). The tile itself moved out of the Effects tab into `FxTile.tsx`; `X.fxDemo` also draws `cameras`.
- `vt/visual_motion.py` `KIT` gives the 72 moves of `vt-motion.js` plain names and groups ("Ui strip away outro" is now "Everything flies off"); ids are unchanged. A new move needs its line there: a test says so.
- **Fixed, older:** the spotlight opening drew a dark box with hard edges in the middle of the picture; the chalk and pencil circles were not stretched round what they mark, and on an added layer had no styling of their own unless the look file was loaded. Their style is now in `vt-fx.css`.
- Checked: names, effects, styles, render goldens, tsc, build, raw colours, contrast; `e2e/moves.mjs` in the running app; two frames of the composed reference video looked at. **Not run:** an exported film, the full suite here (GitHub runs it).

## 2026-12-22: Codex in the Assistant pane (PLAN-WORKBENCH W12)

- A **Codex** tab beside Director and Claude Code, shown when Codex is on the computer. The person's own program and sign-in; `codex-acp` 2.7.0 (2 MB) is bundled, the Codex program is not. `appCodex()` finds the one the ChatGPT app brings, which also makes Codex usable as a director on this computer for the first time.
- `client/desktop/acp-codex.js` holds what is different from Claude Code. What Codex may do is a settings file in the video's work folder, written at each start: our tools run without asking; no shell, none of the person's other Codex tools, plugins or hooks; read-only, so a file change asks. It is a file because Codex applies session options in random order: a tool that was switched off came back in one run of two. The server's key is not in the file.
- Codex starts with the model in the person's settings even if the account cannot use it, and then only answers with an error (so on this PC). The app switches to the first usable one; the menu lists the account's models after the first conversation.
- Our tools' server is named `video-tool-app` there: the person's Codex may already have a `video-tool` for another server, and the two would be merged.
- Each agent's chat now stays as it was while another tab is shown.
- **Fixed, older:** an assistant was never told why one of our tools refused (ISSUES).
- Checked: `test-acp-agents.js` (Codex's recorded messages, a command that calls itself one of our tools still asks), `test_mcp_reasons` (fails without the fix), the other MCP tests, `e2e/assistant-agent.mjs` (40 checks), and `e2e/desktop-agent.mjs` in the real app with the real Codex and the real Claude Code (7 checks each); a scene title changed by Codex; a conversation reopened. `desktop-agent.mjs` itself was out of date (the assistant starts closed) and is repaired.
  **Not run:** the packaged app (this build is the first with the adapter inside), Codex's own usage limit and a signed-out Codex, the full suite here (GitHub runs it).

## 2026-12-22: words behind a person, the order of a short clip, Codex's errors

- **Behind the person** (`vt/person_front.py`): a switch in a layer's Position tab, `behind: true` for assistants. The person of the scene's picture or video is cut out (IS-Net) and drawn once more in front: room, words, person, then the scene's own elements. A video's cut-out is a transparent WebM in the project's `media/front/`, made in the background for the seconds that need it and used again when the layer moves a little. An export waits for it. Without a graphics card every third frame is looked at.
- `X.backdrop` moves the picture and its cut-out together (crop, camera moves, shots); the shade under captions then lies over both. A layer over several scenes is drawn in each.
- **Fixed, older: a layer over a plain talking head was missing from the exported film.** The fast export read the layers in a shape the composer never wrote, and its test used that shape too (`runs`, `_prune` in `vt/render/fast.py`).
- **The marked lines in another order:** `[R1]`, `[R2]` in the script; lines without a number follow as spoken. Sound, words, picture and the page's preview keep that order.
- **Codex:** a refused model or service error now arrives as an error with Try again (`CAPABILITIES`, `turnFailure` in `acp-codex.js`).
- Checked: new tests (among them the drawn page measured in its pixels, for a video and for a picture), a real face with the real model looked at, `e2e/behind.mjs` and `e2e/marked_short.mjs` in the running editor (the second as far as the clip being played; the clip itself was made), `e2e/desktop-agent.mjs` 7/7 with the real Codex. **Not run:** a real talking head, a whole exported film with words behind somebody.

## 2026-12-22: the last eighteen film styles

- All 74 styles are ready. New: Archive Light Table, Brick Toy, Briefing Board, City Symphony, Launch Countdown, Physical Data, Desk Flythrough, Lantern-lit Pixel World, Point Cloud Survey, Low-poly Island, Party Microgames, Microscope, Pop-up Book, Pixel Adventure, Product Teardown, Telestrator, Visual Investigation, Projected City Model.
- A look may now have several drawn pieces (`LOOK_ART` in vt.js: corners, floor, full) and scenes made from numbers (`SCENE_ART`: terrain points, island, rooftops, paper hills, bricks, cells, parts, city blocks). Their colours are the look's own colours, so Themes can change them.
- Pictures: `vt-brick`, `vt-pixel`, `vt-hd2d` filters draw them in squares; Point Cloud uses a mask of dots.
- A new face, Jersey 10 (OFL), for the two pixel styles; Pixelify Sans was tried first, its bold letters were poorly formed.
- Checked: every style looked at in 16:9 and 9:16 (two frames each), the style, look-colour, preview and director tests. **Not run:** a whole video in any of them; the films for the gallery are rendered on GitHub.

## 2026-12-22: Claude plans as an agent on the server too

- `vt/direction/server_agent.py`: `run_claude` (one session: one tool connection held to this project, no files, no other tool) now serves both planning and the review of the cut. `stage_plan` uses it when the director is Claude on this computer; if no valid plan comes back, the same Claude answers once, as before.
- `VT_DIRECTOR_AGENT=0` switches it off; a session's own tools run with it off, so a session never starts another.
- Checked: one real session with Claude Sonnet on the sample (6 turns, 51 s, 5 scenes; it corrected its first script after the check), and the director tests. **Not run:** a long script, and the whole way to a film.

## 2026-12-23: five new kinds of video (PLAN-STYLES S9)

- New parts any director or person can place: **Formula** (plain notation, up to five lines; a piece that stays travels down to the next line), **Graph** (1-3 functions, a dot with its coordinates, slope or area) and **clicks** on a Device: a pointer goes through screenshots, the view comes closer, and a click may open the next picture. `runtime/vt-lesson.js/.css`, `vt/mathtext.py` (checks the notation and says what is wrong).
- New styles, our own: Worked Proof, Kinetic Type, Product Demo, Lyric Video, Map Story. Product Demo and Lyric Video need the person's screenshots or song, so a director never picks them alone.
- Lyric Video: the recording is the song; scene changes move to its beat (`beatsync.apply(cuts=True)`, up to 0.3 s), the singer's picture stays in time.
- Checked: every new style in 16:9 and 9:16 (two frames each); the page and the Python check give the same values for twelve functions; tests in `test_lesson.py`, `test_styles_made.py`. **Not run:** a whole film in any of them, and a real song.

- 2026-12-23: the moving previews of the last 23 styles are in the gallery (rendered on GitHub, two frames of each looked at). Release 0.6.19 passed the full tests.

## 2026-12-23: the setup window, and what the plans still hold

- Setup window redesigned (PLAN-SETUP S9): a wall of style films beside the choices, one film at a time during an install, one step and one bar, details on request.
- Fixed: the last step named the writing AI's model under "Voices and listening"; text contrast in light and dark.
- `e2e/setup_window.mjs`: 15 states from pretend data, 274 checks (was 216 of 256 before the redesign); in CI. Looked at in a real Electron window too: pictures load, films play and follow each other.
- Rust checked: R0, R1a, R2 built (the preview ships with every release). Open: R2's switch, R1b. R3 on hold.
- Every open box in the plans read against the code; plans/README now says what PLAN-PERFECT really leaves (it said "done except judging").
- **Not run:** a real install through the new window.

## 2026-12-23: AI models in a process of their own (PLAN-RUST R1b), and the docs

- `server/vt/heavy.py`: `@heavy.step` on the functions that load a model; in the server they run in a worker that ends after 3 idle minutes. Stop now also ends a model that is loading. Details and what it takes to add a step: the handoff and the module's own text.
- Measured with real models on this PC: after one job the server holds 85 MB (2,275 MB before) and nothing of the graphics card (1,111 MB before); same words, same times.
- The first real run hung: numpy's DLL looks at the standard input, which the worker's thread was reading. The stand-in steps loaded no library, so the tests had not seen it; now one does.
- Asking whether a voice or listening is available no longer loads torch into the server.
- Docs: `docs/TODO.md` is the one list of what is left (Cloud AI is under Later, by the owner's word); STATUS, docs/README, the handoff, TEST-PLAN section 9, OPEN-QUESTIONS, README.md and the web page rewritten for one app, 79 styles and today's numbers. The old roadmap and the handoff's November entries are in `docs/history/`.
- **Not run:** a whole film through the installed app with the worker, the cloned voice in it, Linux with a graphics card.

## 2026-12-23: smooth scrubbing in long videos (E14), and one check after every update

- Scrubbing: hidden scenes and captions are left out of the page's work in the editor's preview (`leaveOut` in `vt.js`, `.vt-away` in `vt.css`); exports are untouched. Numbers in PLAN-PERFECT E14. The page alone had looked fine; only a trace of the real editor showed the cost.
- The pixel dissolve no longer lays the page out thousands of times; same picture at 25 moments, forwards and backwards.
- `client/studio/e2e/perf_timeline.mjs` works on today's timeline again; new `preview_same.mjs <composition folder> [moments] [--broken]` proves the preview and the export look the same.
- After an update the engine looks at its programs and models once and the first page says what it found (PLAN-SETUP S10). An update now also brings newer renderer packages.
- Checked: 13 banner checks in light, dark and phone width; 30 setup and update tests; motion, effects and composer tests; all desktop tests.
- **Not run:** a real update of an installed app; timings without a graphics card.

## 2026-12-24: the server-only app is retired (PLAN-SETUP S6, PLAN-RUST R2)

- The one app takes over from it (`client/desktop/handover.js`); its last version says where to go; releases no longer build it or the Rust preview, which also makes them shorter.
- Old installs keep finding that last version: checked with electron-updater's own address code against a pretend newest release.
- **Not run:** a real move on a computer that has the old app.

## 2026-12-24: the app that could not start, updates that could not install, a new home page (Claude)

- **0.6.24 and 0.6.25 could not start** ("Unexpected token '='"): a half-replaced line in `client/desktop/app-setup.js`, and no test opened that file. Repaired; every program file of both desktop folders is now parsed by `test-packaging.js`, and the packed app runs `--selftest` (loads all of its files) before anything is published.
- **Updates close what they need to** (PLAN-SETUP S11): the installer closes every program that runs from the app's folder, under any name (`client/desktop/build/close-app.ps1`), names a program it cannot close, and puts the old version back if you cancel. The app asks before it updates while a video is being made, says on the next start when an update did not go in, and does not start in the middle of one.
- **Rehearsed** with a stand-in app on this computer (`scripts/test_installer_update.py`): before, the update hung for 2.5 minutes and failed, as on the owner's computer; now 16 s with everything still open. A file held by another program: refused, old version whole, next try installs. The workflow "Installer update rehearsal" repeats it.
- **The check of the writing AI** gave the model eight tokens while thinking was on, so Gemma answered nothing. It now asks the way real videos do and, if the chosen model fails, tries up to two other installed ones and names one that works.
- **New home page:** start right there (script, link, recording, file), then your videos with whole covers, then eight styles as films that start a video in that style. Filters only from nine videos. `client/studio/e2e/_home.mjs` 14/14, `dashboard.mjs` 10/10, `flow.mjs` passes.
- **From the test films** (Sonnet 5.6; lighthouse story 99, electric or petrol 75, Bangla explainer 92): letter size in a wide frame is measured on the short side; a heading alone on an empty frame is reported; the director can add an element with `scene.act`; "a third" counts as the number 1/3; a cut text says how long it may be.
- **Not run:** the update of the owner's own installation; the films made again with these fixes.
- **The maths film (34 of 100) found three more:** "one hundred and one" was read as 100 and 1 and "ten thousand one hundred" as 10,001, so right sums were called invented (now one number, `_long_number`); numbers inside a formula are no longer "corrected"; a formula's lines can come on their own words (`line_words`), so a proof fills one board instead of eight empty ones. Drawn and looked at; the film has not been made again yet.
- **The tea race film (69 of 100):** positions on a map were counted as invented figures; "eighteen sixty six" is now 1866; a route's stops can be reached on their own words (`stop_words`), so one voyage stays on one map instead of five. A number is never taken for the topic. Drawn and looked at; the film has not been made again yet.
- 0.6.26 is published; its packed app passed the new start check on Windows and Linux.
- **The writing AI's check with real models:** the old request gave Gemma 4 E2B eight tokens and got an empty answer with "Thinking Process: 1"; the new check passes for Gemma 4 E2B (22 s with loading), Gemma 3 1B and Qwen 3.5 4B (13 s each), and names a model that works when the chosen one is missing.
- **Round one, last film:** batteries 83 wide, 52 tall (headings alone on an empty frame). Round two of the four weak films runs with the fixes.
- **Round two, maths: 34 to 72** with 0.6.27's changes (lines of one step now build up on one board). Its last picture had words pressed against the framed answer; the picture check now reports things that touch (`measure-frame.mjs`; 2 findings in 36 pictures of four films, both real).
- **Round two, tea race: 69 to 83**, no empty stretches, one map per voyage.
- **Placed elements now take part in the change of scene.** Whatever a director places by hand sits on its own layer, and no transition reached that layer: the old map stood under the new "99" and then was gone in one frame. It now leaves the way its scene does (dissolve, push, whip), a new one waits until the old is on its way out, and the same thing in the same place on both sides holds still (`leaveWithScene`, `arriveWithScene`, `sameThing` in `vt.js`). Drawn for three kinds of change and looked at.
- An icon's code given as a word ("lucide:truck-electric") becomes the icon with its name as the word; a year on a card is no longer taken for an emoji's code.
- **Not counted:** the second electric-or-petrol (48) and battery films (61 wide, 36 tall). Claude's usage limit was reached and the local model directed them. `style_films.py` now says so when it happens.
- **Files that grow (F11):** a film takes 77 MB on average (11 films measured). Old versions were limited to 20 copies but not in size: now also 100 MB per kind, and the one just saved always stays. `desktop.log` and the engine's log now start again at 2 MB, with one older file kept. Exports are never removed.
- **A helper that dies comes back (F5):** the server already kept the job for 90 seconds and sent it again, but nobody started the helper while the app was open. The app now looks every 15 seconds (`watch`/`revive` in `helper-control.js`); one the person stopped stays stopped. Tested with a real kill in `test-helper-control.js`. And in the middle of a real film (electric or petrol, Sonnet 5.6): killed while it was looking at its frames, back after 17 s, the same job sent again; the old Claude had ended with the helper, so there were never two at once.
- **The editor's browser checks run on GitHub** (`editor-browser.yml`, four machines, about ten minutes) when the editor changes. First run of all 95: 53 pass; most of the others look for buttons that were moved or renamed since November, or need other sample data, and are listed in the workflow and the to-do list.
- **Round three, electric or petrol: 75 to 78** (Sonnet 5.6 all the way this time), empty stretches 5 to 1. It showed two blank frames at every plain cut, an old fault: an element that is simply there now starts with its scene (drawn and looked at).
- Three of them (sounds, plan, undo-while-saving) passed once and failed once on GitHub's slow machines: a failed suite now runs a second time and its row says so.
- **Round three, batteries: 83 to 95 wide, 52 to 60 tall** (Sonnet 5.6). The scene changes carry the placed elements along. Tall still loses on the empty lower third.
- **Not run:** the full test set on this computer (GitHub runs it before the release); the films again with the blank-frame fix.
- **0.6.28 is published**, full tests green, installed and started on clean Windows and Linux machines.
- **The crop that "did not show" was the check's own fault** (`transform.mjs` moved the picture, not the editor's playhead). The screenshot showed a real one: the sliders for crop, corners, stretch, tilt and blur had no track in the right panel, only a knob. A value is now two lines, with the slider over the whole width; "back to normal" shows only when there is something to take back.
- **Tall films, the small picture:** the measurement that says "make it bigger" was silent as soon as a wide heading was on screen. It now also looks at the picture alone and names the size (`measure-frame.mjs`); 5 of 12 frames of the tall battery film get it.
- **The editor in a phone-sized window:** the library, inspector and assistant lie over the lower 56% at full width (`SHEETS` in `Workbench.tsx`); as columns they were 170 px and their tabs ran into each other. `transform.mjs` is up to date again and runs on GitHub (old handles removed from it: `hf-canvas.mjs` covers the new ones); phone part 12/12, workbench 25/25 here.
- **Round four, batteries with the new measurement: tall 60 to 77, wide 95 to 86** (one film each, directed afresh; part of either change can be chance). Tall now loses mostly on scenes that wait for their second element.
- **The three browser suites that failed on GitHub were faults in the checks:** `plan` pressed any button with "later" in its name (a timeline button has it too); `undo-while-saving` dragged a scene that was below the window; `transform` looked for the crop beside the picture, but a selected picture carries it itself (`HfCanvas.tsx`).
- **Scenes that wait half built are told to the director** (`_waits` in `render/hyperframes.py`): a look is taken once everything has arrived, so nobody told it that a small car stood alone for 4.3 s. Measured on all films made so far: 5 waits in the tall battery film of round four (where its points were lost), none in the tea, story and Bangla films. Both ways of directing get it; it is a fact with ways out, not a rule. Round five tests it.
- The release of 6837ea7 was stopped by the raw-colour check (one fixed shadow colour in the phone panels): now the shared shadow.
- **0.6.29 published.** Browser suites on GitHub: 56 of 57; `transform` still finds no crop on a selected picture there (not repeated here, cause unknown). `HfCanvas.tsx` now puts a lost crop back while the element is selected, and a failing suite prints what it saw.
- **Round five, batteries: tall 77 to 68, wide 86 to 79.** The waits did get shorter in tall (points lost on empty stretches 14.8 to 5.4), but the scenes change less (picture 5.0 to 18.3). Its blank thirds of a second came from two entrances that hid their own light (`vt-motion.js`), fixed and looked at. The crop of a selected picture is now put back at once (a watcher, not every 250 ms): GitHub's print showed it does get wiped by a jump of the playhead.
- **Round five, electric or petrol: 78 to 80**, no empty stretch, no blank frame. But every scene is a heading and an icon: in 15 films no scene was ever drawn (`shots` 0 of 142), and title, icon, sticker, tag and keyword are about three quarters of all elements.
- **The brief was the reason, so the brief changed** (`script/prompt.py` PICTURES_FIRST and SHOT_LEAD, `craft.py`, `visuals/choices.py`): it called shots optional and a last resort, said "overlays only" for infographics, forbade new code in another rule, and gave icons for every spoken word. Now it asks first what the viewer sees happen. The model on this computer keeps the old words about shots. The first film of round six (73) was made without this: `compact` is the brief of every assistant that works through the tools, not only of small models. Made again.
- **The crop that "vanished" on GitHub was never lost:** HyperFrames shows the whole picture while its crop handles are up (`clip-path: none !important` in a style of its own). The check read the computed value; it reads the element's own now, and the code that put the crop back is gone again.
- **Round six, electric or petrol: 80 to 83, and 7 of 8 scenes are drawn by the director** (0 of 142 before). The first film of the round (73) tested nothing: the new brief was held back from every assistant that works through the tools.
- **What drawn scenes needed from the tool**, all found on that film: (1) the quality check could not see inside them and said "nothing is on screen until 27.9 s" (11 of 100); `shot-facts.mjs` now plays the page and reports its texts, the moments something changes and layout faults (texts over each other or across an edge, off the frame, too small, a small drawing in an empty frame): 81, with only real findings. `write_shot` answers with the same facts. (2) In another shape a drawing was cropped like a photo; it is now shown whole, or has its own version (`price--16x9`). (3) The styles framed, filtered and put white words on a drawing as if it were a photo (`has-shot` instead of `has-backdrop`). (4) The style's ground (grid, paper, rays) was missing behind drawn scenes: `--vt-stage` in `shots.py`.
- The brief for drawn scenes asks for a full frame, the thing itself in two or three tones, and small life while a sentence runs. Not seen in a film yet.
- **All 57 browser suites pass on GitHub**, `transform` included.
- **Round six, batteries:** the director drew all 12 scenes, but its 30 minutes ended while it was polishing, and the tool threw the finished film away and exported the automatic draft (33 tall, 48 wide). A whole video that was handed in is now kept when the session ends early, and a session that is still using its tools gets up to three times the time (`WORKING_LIMIT` in `directors.py`). The film was exported again from the drawn version.
- **"ConnectError: [WinError 10061]" on the Engines page (owner):** not two copies. After a restart nothing started our own ComfyUI until somebody pressed the button for it. Now the first step that needs a picture starts it and waits (`placement.wake`, used by `ComfyClient` and `registry.resolve`); until then the page says "Resting: starts by itself when a video needs it". A port that another program took is left to it and the next free one is used.
- **Uninstall, checked line by line:** it now stops our own Ollama and ComfyUI wherever they were installed before it removes them, removes paths longer than 260 characters and write-protected files, goes on after a file that is stuck and names it, and knows the temporary folders of drawn scenes and of assistants (`footprint.py`, `uninstall.js`, `installer.nsh`).
- **Export says it when drawn scenes were made for another shape**, with the words to give to the Assistant.
- **The uninstall, clicked through on a clean Windows** (`by_hand` in `scripts/test_installer_update.py`, GitHub only): it found that the uninstaller stopped before the Library with "could not be checked safely", because it looked for the old settings folder the app had just removed. All models would have stayed. And `python -m vt.cli uninstall` did not exist: the program was started above the line that defines it (`cli.py`), so folders outside the Library would have stayed too. Both fixed; both choices (keep the videos, remove everything) pass with an engine running and paths over 260 characters. On a real library of 22 GB with ComfyUI and Ollama running: only the projects were left, two minutes.
- **A first install crashed about once in three on GitHub** (System.dll, 0xC0000005): electron-builder's template reads past the end of an answer from Windows. `client/desktop/fix-installer.js` takes that step out after `npm install`; the rehearsal installs twelve times in a row.
- **The picture AI with the small set was seen as unable to draw** (`specs.py`): only the large files were looked for. A live test woke the sleeping ComfyUI in 31 s.
- **A tall drawing in a wide video:** the captions go under it.
- **Two browser suites were red on GitHub** (`a11y`, `transform`): the zoom slider had only a hover title, and scene pictures were deleted while the editor still showed them (`vt/thumbs.py`). Both fixed.
- **The renderer's own folders:** in an installed copy its cache, history and settings are inside the app's folder (`ownFolders` in `server/desktop/bootstrap.js`), so the uninstall takes them along. Only a copy run from source writes to `~/.cache/hyperframes`.

## 2026-12-25: an app window instead of a web page in a frame

- **The window:** no File / Edit / View / Help row and no system frame. One bar with the app's mark (its menu), back and forward, the page's name and Windows' own buttons; Windows 11's material behind the sidebar. Place and size are remembered, the taskbar shows the progress, texts have a real right-click menu, the mouse's back button works. Same frame for the setup window.
- **The sidebar:** Find anything (Ctrl+K on every page), New video, the places, the last twelve videos, and the computer with its load at the foot. Right-click on a video opens its menu.
- **Faster:** status numbers 520 to 11 ms, "which AI is ready" 3.8 to 0.8 s without Ollama, rebuilding after an edit 139 to 95 ms. `dashboard.mjs` had failed here because of the second one.
- **Rust:** measured; nothing of our own is slow enough to need it, the helper is the best next part (PLAN-RUST, "What to move next").
- Checked here: desktop tests, 15 checks in the real window, types, colours, contrast, the Python tests of the touched parts, seven browser suites. The rest runs on GitHub.

## 2026-12-25: swift

- **The window opens before its server** (every start after the first; `app-setup.js` atOnce, `engine.js` open, `transport.js` ready). A server that cannot start brings the setup window with the reason and Start (`e2e/swift-fails.mjs`; it found that a very fast failure left an empty editor open).
- Launch to videos 7 s to 1 s, pages 330 to 25 ms, opening a video 0.5 to 0.18 s. The table and the causes are in PLAN-RUST, "Swift". `e2e/swift.mjs` measures it in the real window and fails above generous limits; both need a screen, so they are run by hand.
- Theme list and catalogue are made once and again only when a file changed (`theme_routes.py`, `meta_routes.py`); a closed port on this computer costs 0.1 s (`llm.patience`).

## 2026-12-25: the helper in Rust

- **`client/helper-rs`** is the part that stays when the window is closed: 7 MB idle instead of 61 to 65, up in 0.1 s. PLAN-RUST R6 says what moved and what did not.
- The app starts it (`helper-control.js`, `program()`); when it does not start, `helper.js` is used and the app's log says so. A test gives it a broken program.
- An answer that was handed to a connection that broke before it left is held too (the JavaScript one loses it).
- Checked here on Windows: `test-helper-rs.js` (the whole list, a kill, a stop in the middle of a task, a refused and an unknown server), `test-helper-control.js` with both
  helpers, `test-helper.js`, one real question to Claude Sonnet and a cancelled one, a secure (https) address. Linux is checked on GitHub.
- Not run here: the packed app with it inside, an update from an older version, Codex doing a real task through it.
- Released as 0.6.33 with the swift start: all checks passed on GitHub, the Rust helper on Windows and Linux too, and the packed app ran it (`--selftest`).

## 2026-12-25: more efficient

- An edit of an 11-minute film 2.1 s to 0.43 s, a look at a frame 11-13 s to under 1 s (films with clips and drawn scenes included), its timeline without stutter. The table is in PLAN-RUST, "Quick edits and looks".
- The window in Rust was measured against Electron with the same page: no memory saved, dropped (R3).
- Frames of clips: compare at exact frame boundaries. ffmpeg's `-t` with a tiny value means "everything", which gave the last frame at 0 s; the moment is chosen with `select` now.
- Checked here: `test_quick_paths`, `test_person_front`, `test_shots`, `test_fast_render` and the suites around them, the Studio's timeline tests, frame by frame against HyperFrames.
  Not run here: the full Python suite and the browser suites (GitHub), Linux (GitHub), a film directed from start to finish with the new looks.

## 2026-12-25: app films, and drawn scenes without limits

- A film of the kind another agent built by hand was tried with this tool (an invented Bangla expense app, 14 s, 7 scenes, 60 fps). What was missing was built: the 3D stage
  (`renderer/stage/stage.js`, bundled into `runtime/vt-stage.js`), the person's pictures and recordings inside drawn scenes, the second of every word for the director, a cut
  named per scene, drawn scenes at the export's rate, a truer whip and glitch, and the App Film style (the 80th). PLAN-APP-FILM has the table.
- The finished film showed what its stills had hidden: no 3D, bare ground during cuts, old scenes fading in every export though not in the preview. All three came from the exporter
  or the ends of clips; each has a test, one of which renders a film.
- A bundle change: edit `stage.js`, run `node server/renderer/stage/build.mjs`; a test compares the two.
- Claude Sonnet then directed the same recording alone: a complete film, no scene touched by hand (PLAN-APP-FILM, Open).
- Not run here: the full Python and browser suites (GitHub).

## 2026-12-25: the director learns from one whole scene

- Told in a line each, `lift`, `tap` and `words` went unused. The brief now holds one worked scene in the video's own shape (`script/prompt.py`, `stage_example`); a test runs it through the
  layout check in all three shapes.
- The same narration and recording, Claude Sonnet, before and after: PLAN-APP-FILM, Open. The first upright try had two lines cut off: measured, but never told to the director at hand-in.
  `get_director_notes` (also in the answer of `submit_script`) now carries what was measured on the drawn scenes.
- Temporary folders have a name (`vt-tmp-`) and are cleared at a start.
- Not run here: the full Python and browser suites (GitHub).

## 2026-12-26: captions a scene can do without

- `captions` on a script scene, `caption.show` in the plan. The composer marks the lines `hidden`: the renderer and the quick export leave them out, subtitle files keep them.
- `craft._drawn` says when captions are off but the scene leaves out spoken words, and when a text of a 9:16 scene stands where the captions are.
- Checked here: the suites around it, the editor's type check, a wide film directed, corrected and exported. Not run here: the full Python and browser suites (GitHub); the new tick box was not clicked in the app.

## 2026-12-26: a film's drawn scenes, drawn again for another shape

- **Export page: "Draw them for 16:9"** (it only gave words to paste to the Assistant). `POST /api/projects/{id}/drawn-shapes` starts the job `shapes`: `vt/direction/shapes.py` asks the video's
  own director, Claude or Codex, on the server or on the person's computer; the local AI is not asked. Stop works for both. What was drawn stays when a session ends early.
- MCP tool `get_shape_task(project, shape)`: the rules of the new frame, and per scene its HTML, what is said, the person's edits, the id to write under. The Assistant can use it too.
- `write_shot` on such an id: the duration must be the original's, `made_from` is kept in shot.json (`shots.source_mark`), and `shots.without_shape` counts one whose original changed since.
- Tests: `tests/test_shapes.py`, `client/studio/e2e/export_shapes.mjs` (fakes the server; runs on GitHub with the others).
- Tried for real with Claude Sonnet: a new 9:16 app film (words, taps, a lift, no measured faults), then its seven scenes for 16:9 in 2 min 23 s. Not tried: wide to 9:16, Codex, and a director on the person's
  computer. The caption place told to the director on 9:16 was not put to the test: that film turned its captions off in every scene.

## 2026-12-28: two new cuts, and a review that sees inside drawn scenes

- **Cuts:** `fx-ripple` (Water ripple) and `fx-burn` (Burn away) in `runtime/vt-fx.js`, made of SVG filters (a displacement ring from a small canvas; noise cut at a moving height with ember rims).
  In the Effects tab, in the App Film style's moves, and named to the director. Test: both are drawn as an export draws them.
- **`lift` is measured:** the stage lists its lifted parts (`VTStage.lifts`), `shot-facts-page.mjs` counts the letter strokes under and just inside each edge and names the nearest clear place. Swept over two
  real app screens: every edge through words was found, none along borders, bars or icons.
- **The review:** `director_review.drawn_faults` brings the faults inside drawn scenes to `scene.look` and `video.verify`; Claude on the server may call `get_shot`, `write_shot` and `get_shot_frame` in a film
  with drawn scenes; the caption action takes `show`. `craft._drawn` says when captions only repeat the scene's own large words.
- Tried with Claude Sonnet: a new wide app film came out of its first review with words over a laptop and "No measured fault is left". Its second, with these changes, drew three scenes again in 197 s and
  left none. Then its eight scenes for 9:16 in 131 s, with nothing measured wrong by the checks of that moment (wide to upright had not been tried before).
- Not tried: Codex, and a director on the person's computer, with the new review; the new cuts were not clicked in the installed app.

## 2026-12-28: the editor's colours in one place, and the old browser suites at work again

- **Colours:** fixed ones in the editor's code 163 -> 4 (`scripts/dev/raw-colors-baseline.json`); 24 KB of style rules no page uses are gone. Every page was photographed before and after, light and dark, wide and
  phone: only the meant changes. Six files that draw or pick the video's own colours are named as exempt in `check_raw_colors.mjs`.
- **Browser suites:** of the 40 in the `OLD` line, 27 work again, 2 are retired, 11 need an AI or a real recording (`DATA`). New sample `samples/build_mixed.py`: a drawn scene, a bar chart, a picture, a finished file.
  The shot editor has an automatic check on GitHub for the first time. What the suites found is in ISSUES.
- **Drawn scenes:** the coloured box behind a word is measured against phones and laptops as its letters are.
- **The first full run on GitHub** (80 of 85) found two real faults, both in ISSUES: a picked part lost for good after a slow redraw (`e2e/hf-design.mjs` takes the part off the picture for five seconds and fails on
  the code before), and a list too faint to read on a computer without an NVIDIA card. `crawl` had too little time and `motion` met a missing tab icon.
- **The second run** (83 of 85) showed that two were not understood yet. `hf-design`: the panel starts over when HyperFrames' name for the element changes. `plan`: a cover took the keyboard while its test typed, and
  its last part waited behind a voice that `new_flow` had left running. `run_e2e.py` stops what a suite left running before the next one starts. Both faults are in ISSUES, each with a check that fails on the old code.

## 2026-12-29: fixed sizes in one place, and a lighter media library

- **Sizes:** 600 of the 645 `style={{...}}` in the editor's pages held fixed values. They are named classes now (`src/utilities.css`, 206 of them); what is left is worked out while the page runs.
  Odd sizes went to the nearest of the scale: gaps 3, 5 and 22 to 4, 6 and 24, corners 10 to 12, letters 14 and 18 to 15 and 20. `tests/fixed-sizes.test.mjs` fails when a page writes a fixed size again, or a name is
  unknown or unused. The old and the new build were compared element by element (236,000 in 323 states, wide and phone): no other difference. All 85 browser suites passed on GitHub.
- **Memory (PLAN-RUST R5):** no leak. What cost most was the library's tiles and the light on the home page; both in ISSUES with numbers. Tiles draw a small copy once (`Still`), two files at a time, only when in view.
- **How to measure it:** a fresh Chrome per reading, driven by bare DevTools commands without `Network.enable`, private memory of the page and of the graphics process. Playwright's recording and its element handles add
  memory that is not the app's.

## 2026-12-29: a film from a real app's recording

- Recorded this app itself (23 s, a computer screen, real clicks) and had Claude Sonnet direct a 17 s Bangla App Film from it, four times, fixing the tool in between, never the film.
- **Film 1:** words on time, strong colours, but the app stood on a laptop with letters 7 px high in four of eight scenes, cut off by the right edge. **Film 2** (lift works on a laptop, the check says "too small"): the laptop
  grew, still nothing was lifted, though the check asked for it in every round. The reason was in its talk log: it had never seen the recording. **Film 3** (`look_at_media`): it looked, and lifted a part in four of
  six scenes; two of the lifts were empty or ran off the frame, which nothing measured. **Film 4** (both measured): 14 minutes of directing and 80 s of review, four parts lifted
  large and readable, nothing measured left. Still to see in it: the first scene keeps its small captions (its own text leaves out one spoken word), and the headline's lift takes a strip of the page beside it.
- Lesson: when a director keeps leaving a fault, look at what it was given before telling it louder.
