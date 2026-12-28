# Handoff for Codex (and any other agent)

> **Current state (2026-12-23).** The notes below are what an agent needs to know about the newest parts; older entries are in
> [history](../history/CODEX-HANDOFF-2026-11.md).
> - **Looks at a frame** (2026-12-25): `snapshot()`, `probe()` and the measurements use the engine's own warm browser (`server/vt/render/frames.py`) and fall back to HyperFrames by
>   themselves. Code that runs inside a page lives in `renderer/scripts/*-page.mjs` or `measure-frame.mjs`, uses nothing from outside, and is shared by both ways.
>   Composition folders hold **hard links** to the program's files: never write into a file there in place, use `composer._put`.
> - **The review sees inside drawn scenes** (2026-12-28): `director_review.drawn_faults` feeds `scene.look` and `video.verify`; new measurements belong in `renderer/scripts/shot-facts-page.mjs` or `craft._drawn`.
> - **Drawn scenes for another shape** (2026-12-26): `vt/direction/shapes.py`, MCP `get_shape_task`, ids end in `--16x9`; a changed original makes them out of date (`shots.source_mark`).
> - **Drawn scenes with 3D** (2026-12-25, PLAN-APP-FILM): `server/renderer/stage/stage.js` is the source, `runtime/vt-stage.js` its bundle (`node server/renderer/stage/build.mjs`).
>   In an export `gsap.timeline()` returns a stand-in that queues tweens: call `tl.duration()` before asking GSAP what is on it, and never put a hook on `tl` itself.
>   **Check a change of the runtime in a rendered film**, not only in stills.
> - **The desktop window** (2026-12-25): `client/desktop/window.js` makes every window (no menu row; the menu opens from the app's mark), and remembers its place in `window.json`.
>   The page's frame is `Sidebar.tsx`, `TitleBar.tsx`, `FindBox.tsx`, `shell.css`; places are listed once in `places.ts`, the list of videos once in `projects.ts`. New windows go through `createWindowCare`.
> - **2026-12-16: a push to `workbench` publishes a release** (docs-only pushes do not; `[skip release]` skips). The owner installs and tests each one. Never load this PC: idle priority, two cores, big builds on GitHub.
> - **Updates** (2026-12-24): the NSIS installer is a 32-bit program, so it must call PowerShell through `$WINDIR\Sysnative` or it cannot see the
>   paths of 64-bit programs. Change `client/desktop/build/installer.nsh` or `close-app.ps1` only together with `scripts/test_installer_update.py`.
>   `client/desktop/updates.js` and `server/desktop/updates.js` are the same file. The home page hands over to New video through `startWith.ts`.
> - **AI models run in a process of their own** (2026-12-23): `vt/heavy.py`. In the server a function marked `@heavy.step` runs in a worker that ends
>   after three idle minutes. A new function that loads torch, ctranslate2, transformers or onnxruntime must be marked (and added to the list in
>   `tests/test_heavy.py`); its arguments must be picklable, callables come back as calls. Never import such a library in the server to ask whether it
>   is there: `heavy.installed("torch")`. `VT_HEAVY=0` switches it off.
> - **What is left of every plan: [docs/plans/README.md](../plans/README.md)** and [docs/TODO.md](../TODO.md). Styles: `server/design/styles/<slug>/` (PLAN-STYLES; all 80 ready, `index.json` is empty on purpose; previews rendered by the
> - **Formulas and graphs** (2026-12-23): the notation is read twice, by `runtime/vt-lesson.js` (draws) and `vt/mathtext.py` (checks); change both, `tests/test_lesson.py` compares them. A new element type is registered in schema, cues, planner/catalogue, element_library, showcase, composer and `GROW` in vt.js; `test_api`, `test_schema_planner` and `test_editor_components_boundaries` count them.
> - **Claude plans with tools on the server** (2026-12-22): `vt/direction/server_agent.py`, called by `stage_plan` for `claude-server`; falls back to one answer. Tests that must not start a real session set `VT_DIRECTOR_AGENT=0`.
> - **Words behind a person** (2026-12-22): `vt/person_front.py` adds `front` to a scene's backdrop when the cut-out is ready; `X.backdrop` draws it and moves it with the picture. A new camera move on a backdrop must act on `nodes`, not on `mn.node`.
> - **Own effects and talks** (2026-12-22): `vt/effects.py` keeps saved effects in `DATA/effects.json`; `vt/script/from_talk.py` rewrites a talk (the AI picks the clip sentences, code writes `[R]`).
> - **Framing lives twice** (2026-12-22): the recording is placed by `X.backdrop`/`followAction` in `vt-media.js` and, for the fast export, by `framing()` in `vt/render/fast.py`. Change both.
> - **Script the person read** (2026-12-17, CK3): `read_script.txt` in the project; `vt/stages/script_align.py` replaces the recognised words in the words stage only (cuts still use the recogniser for fillers/retakes). Do not raise torchaudio to 2.9: `forced_align` is gone there.
> - **Route maps and series photos** (2026-12-22): `vt/routemap.py` makes the drawing, `vt-map.js` plays it; the editor adds the server's `map` to its local layers in `Preview.tsx` (`layersFor`). SVG groups move by the `transform` attribute, pins by `svgOrigin`: GSAP shifts a group whose `svgOrigin` changes scale. Series photos are a Project at `DATA/channels/<id>/series/<series>`.
> - **Pushing while a release waits** (2026-12-22): a new push replaces the release run that is waiting, so a `[skip release]` push right after a releasing one means no release at all. A running one is safe.
> - **Slides** (2026-12-22): `vt/deck.py`; `deck.plan()` runs before the director in `stage_plan` and returns None when the script does not say where slides start. Media with source `slides` is shown whole. **Never run a plain `uv lock`**: it reshuffles torch/nvidia; add a package's entries by hand and run `uv lock --check`.
> - **Account rules** (2026-12-22): `vt/social/routing.py`, table `takes`; dispatch refuses a post that does not fit unless a person sent `anyway` (agents cannot).
> - **Results** (2026-12-22, CK6): `vt/analytics.py` keeps `results.json` (numbers) and `posted.json` (the timeline when it was posted) in the project; a channel's history is read from its projects, there is no second store. Release builds stop at `check_raw_colors.mjs`: run it before a releasing push.
> - **3D titles and sounds** (2026-12-22): `vt-title3d.js` traces words the browser wrote (never read font files for this); it needs `window.THREE`, loaded by `_uses_3d` or on demand. Sounds come from `sfxlib.Library()`: own clips first, then `assets/sfx/seed` (rebuild with `scripts/build_sfx_seed.py`; the ids are named in `effects.json`).
> - **Effects library** (2026-12-22): one list `server/design/effects.json`, read by `vt/effects.py`; drawn by `vt-fx.js`, `vt-graphics.js`, `vt-fx.css`. Tweens and sets only (a seek skips callbacks). The ten-point star and forty-point heart clip-path polygons did not move when GSAP tweened them (cause not found): use `--fxp` with `calc()` (`grow`). No backdrop blur: it mirrors the picture when the preview is scaled.
> - **Channels** (2026-12-17, CK1): `vt/channels.py` is the one place a channel lives; its Looks `channel-*` are generated on save, never edited by hand or committed. A video's channel is `options.channel`/`options.series`. Brand pieces and thumbnails: `vt/brand.py` (HyperFrames + GSAP from renderer/node_modules).
> - **No fixed colours in a look** (2026-12-17): new look CSS writes its own colours as `var(--xN, #default)` and picture inks go in `PIC` (vt.js); `vt/look_colours.py` reads them, `tests/test_look_colours.py` fails on a bare `#hex`. Use only `--bg`, `--bg2`, `--card` for decorations (ink and accent change at run time).
>   workflow "Style previews" and then committed). Voice delivery and saying one line again: PLAN-VOICE-DIRECTION, `overdub_routes.py`.
> - Branch `workbench`. The owner merged 0.6.0 into `main` themselves (release v0.6.0); every push to `main` publishes the next version, and the
>   installed apps update themselves from the releases (desktop/updates.js). Work on `workbench` only; never merge into `main` yourself.
> - Browser suites that edit a sample work on their own copy (`ownCopy` in client/studio/e2e/common.mjs, deleted at the end; VT_SHARED=1 for the
>   old way), so several can run at once. Drawn pictures are checked for made-up lettering (vt/lettering.py) and redrawn once.
>   Change events say who saved (`mcp:<client>`, `person`, `director`: `note_writer` / `as_director` in vt/server/core.py); e2e/agent-toast.mjs
>   makes its own change through e2e/mcp-change.py.
> - One editor, ours (docs/plans/PLAN-ONE-EDITOR.MD, E1–E5 done 2026-12-02): HyperFrames' handles, Design panel and animation section
>   (`@hyperframes/studio` parts) work inside our editor on every scene and on scenes made of HTML (shots); every edit lands in the plan or the shot's
>   overrides. HyperFrames' separate Studio (a second window, the whole video baked into HTML, its gateway, the `studio_*` MCP tools) is removed.
>   Scene tools and the pictures panel: docs/plans/PLAN-SCENE-TOOLS.MD. The newest entries of docs/dev/WORKLOG.md (bottom) and docs/dev/ISSUES.md say what is done and open.
> - Traps: a shell started from VS Code carries `ELECTRON_RUN_AS_NODE`; any Electron app (the installed server window too) then fails with
>   "bad option"; start it with `env -u ELECTRON_RUN_AS_NODE`. Kill test servers by process name and `--port 8791`, never by a pattern that also matches
>   your own shell. Never touch the GPU server 192.168.123.47.

The owner works with Claude Code and Codex interchangeably. Read this file first, then the end of `WORKLOG.md` (newest at the bottom). When you stop,
update both: what you did, what you verified, what is left.

## The product in one paragraph

Ultimate Video Tool turns a typed script, a voice recording or a link into a finished video, and is a full editor for changing it. Retention is the
metric: every change should make people watch longer. `server/vt/` is the engine (FastAPI, pipeline, directors, MCP, `vt` commands), `server/renderer/`
draws the frames (HyperFrames, HTML and GSAP in Chrome), `client/studio/` is the editor (React), `client/desktop/` the app people install, which
carries the engine from `server/desktop/`. `server/desktop-rs/` is the server manager in Rust, retired with the server-only app on 2026-12-24 and no longer published.

## The owner's standing rules (do not break)

1. **The UI wraps everything.** Users never run commands after install. One function in `server/vt/`, behind an `/api` route, a `vt` command and, where
   useful, an MCP tool.
2. **Never install into global Python.** The environment is outside the repository (below); packages come through uv.
3. **Windows first, Linux too**, macOS later. Tests run on this Windows PC and on GitHub.
4. **Never invent facts** (numbers, quotes, people) in a video.
5. **Git:** branch `workbench` only, never `main`. Commit and push after each tested step. No Co-Authored-By or attribution lines.
6. **Connecting Claude or Codex is one click**, also when it runs on another computer than the server.
7. **Apple design principles**, uncluttered, one name for each thing ([GLOSSARY.md](../GLOSSARY.md)), interface in English only.
8. **Decide, don't ask**, unless it touches the owner's own systems, accounts or money.
9. **Teach the director, do not override it with fixed rules.** One director per video; it fixes its own cut in a loop
   ([PLAN-SELF-FIX](../plans/PLAN-SELF-FIX.MD), [PLAN-AGENTIC](../plans/PLAN-AGENTIC.MD)). A fault in a test film is fixed in the prompt, a tool or the
   renderer, never by patching that film.
10. **Nothing may be left behind.** Anything new that writes outside the data folder calls `vt.footprint.record` / `record_dir` first, with a test in
    `tests/test_uninstall.py` ([PLAN-UNINSTALL](../plans/PLAN-UNINSTALL.MD)).
11. **One app** ([PLAN-SETUP](../plans/PLAN-SETUP.MD)). A new file in `server/desktop` that the app needs goes into `client/desktop/copy-engine.js`, and into
    `server/desktop/package.json` when the server-only edition needs it too.
12. **This PC only, and lightly**: idle priority, two cores, one heavy step at a time, on C:. Write nothing to E:, never touch the GPU server
    192.168.123.47. Big builds and full test runs belong on GitHub.
13. **Cloud AI is for later** ([TODO.md](../TODO.md)). The owner's credits are not spent on tests; Claude Sonnet may be used.

## Environment

- Python: `%LOCALAPPDATA%\UltimateVideoToolDev\env\workbench\Scripts\python.exe -X utf8`, run from `server/`. Tests: `-m pytest ../tests/test_x.py`, in small groups.
- Editor: from `client/studio`, `node node_modules/typescript/bin/tsc --noEmit -p .`; from the root `node scripts/dev/check_raw_colors.mjs` and `check_contrast.mjs`.
- A page writes no fixed size in `style={{...}}`: use a name from `src/utilities.css` (`tests/fixed-sizes.test.mjs`). A picture or clip in a small tile is a `<Still>`, never an `<img>` or `<video>` of the whole file.
- The first-launch window, all states, without installing anything: `node client/studio/e2e/setup_window.mjs`.
- Last before a commit: `scripts/check_docs.py --fix-facts`. Many files have CRLF in the working copy: a script that edits them must keep that.

## Where things are

| Area | Files |
|---|---|
| Making a video | `server/vt/pipeline.py`, `server/vt/server/jobs.py` (the queue), `server/vt/heavy.py` (AI models in their own process) |
| Directors | `server/vt/direction/`, `server/vt/director_review.py`, `server/vt/director_tools.py`, `server/vt/ai/` |
| Drawing | `server/vt/compose/composer.py`, `server/renderer/runtime/vt*.js`, `server/vt/render/` |
| Styles, effects, looks | `server/design/styles/<slug>/`, `server/design/effects.json`, `server/vt/styles.py`, `server/vt/effects.py`, `server/vt/look_colours.py` |
| Voices and pictures | `server/vt/tts.py`, `server/vt/voices.py`, `server/vt/comfy/`, `server/vt/engines/` |
| The app and its setup | `client/desktop/app-setup.js`, `server/desktop/setup*.js`, `server/desktop/setup.html` |
| The helper that stays when the app is closed | `client/helper-rs/` (Rust, installed apps), `client/desktop/helper.js` (elsewhere; keep both the same), `helper-control.js` starts it, `helper-task.js` runs one task |
| Assistants (MCP, Claude Code, Codex) | `server/vt/mcp/`, `client/desktop/acp-*.js` |

## What the owner wants videos to be like

The model is `samples/scripts/billionaire-tax-easy.txt`: the title spoken first; two named characters; a chain of questions, each part ending on the
viewer's next one; toy round numbers, then real facts; one takeaway line per part as a full-frame card; **very easy words**. Every picture prompt stands
alone: the place with the size of things, the people with their looks, only what is visible (no "not", no similes, nothing that carries writing), and a
close-up for a rare pose.

## Done means

It works from the editor, the commands and MCP; the related tests pass; what it draws was looked at; the worklog says what was **not** run.

## Known traps

- Python written through a bash heredoc turned the regex `\b` into a backspace character: write such edits with a script file or the editor.
- Script voices' word times drift: `fit_script_words` (`server/vt/stages/align.py`) puts typed words back on the speech; never drop a typed word.
- "Mr." and the like must not end a sentence: `ABBREV` in `server/vt/stages/words.py`.
- FLUX.2 Klein draws a person twice now and then and garbles any lettering; `picture.drawable` flags it.
- A browser suite waits for what it expects, never a fixed time: GitHub's computers are several times slower. `DATA` in `editor-browser.yml` names the 11 that need an AI or a real recording.
- On Windows, a library that looks at its standard input while loading waits for ever if a thread is reading that pipe (see `_serve` in `vt/heavy.py`).
- What is open and what was fixed lately: [ISSUES.md](ISSUES.md).

**Placed elements and scene changes (2026-12-24).** A placed ("free") element has its own `.scene.vt-free-visual` layer on `#root`, outside `scenesLayer`. A new transition must work there too: `leaveWithScene` runs the same recipe on that layer with a stand-in for the new scene, or fades it; `arriveWithScene` lets a still one wait. Do not run the recipe with the layer as the new scene: its flash and cover sheets would be drawn once per element.
