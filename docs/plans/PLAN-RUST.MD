# Plan: a slow move to Rust, led by memory (2026-12-05)

The owner, 2026-12-05: "I think it's necessary to slowly transition to Rust. For one, the memory usage is too much."

This plan moves to Rust step by step, measuring before and after each step. Python stays where the AI work is (torch, Whisper,
transformers live there). Rust takes the parts where it wins: the desktop shells, and hot paths once they are measured.
Each step ships on its own, is tested on this PC (Windows), and must build for Linux too. Branch `workbench`.

## What uses the memory (measured 2026-12-05 on this PC, 12 cores)

| Part | Now | Why |
|---|---|---|
| Server (Python), idle, just started | **420 MB** | numpy's maths library (OpenBLAS) reserves ~30 MB of buffers per core when it loads. With one thread: **67 MB**. Fixed in R0. |
| Server after real work (the scratch server after today's tests) | **1.9 GB** | Jobs run on a thread *inside* the server (`server/vt/server/jobs.py`), so torch, Whisper, the sound listener and the picture embedder load into the server and stay. R1. |
| Server manager window (Electron, 4 processes) | ~190 MB | A whole Chromium plus Node for one status page. R2. |
| Client shell (Electron), window closed | 66 MB | Electron's main process. R3. |
| The editor page itself (Chromium, dev build, c2-mix open) | renderer 389 MB, JS heap 104 MB; + browser, GPU and utility processes ~80 MB | Our page: React, the timeline, the composition frame. A Rust shell keeps a Chromium-based web view on Windows (WebView2), so this part does not shrink by changing the shell. R5. |

So the biggest wins are not where a rewrite would go first: R0 and R1 are Python fixes (one done), R2 and R3 are Rust shells,
R5 is our own page.

## Steps

- [x] **R0 Measure; numpy's threads.** `server/vt/__init__.py` sets `OPENBLAS_NUM_THREADS=1` unless the person set it (our numpy
  work is element-wise or small lookups; torch and ctranslate2 keep their own threads). Idle server 420 → 67 MB. Test:
  `tests/test_memory_defaults.py`.
- [x] **R1a Let go of the models when idle** (2026-12-05). `server/vt/idle.py`: once no job has run anywhere in the server for 3 minutes (one count for all job workers, so one worker never drops a model another is using) the job worker drops
  the cached models (sound listener, picture embedder, MMS and Kokoro voices) and frees what torch holds; back-to-back jobs still
  find them warm. Measured: sound listener + embedder loaded 1837 MB → 743 MB after letting go (what stays is torch's own
  libraries, ~170 MB, and allocator leftovers). Whisper is not cached (each job loads and drops it). Tests: `tests/test_idle.py`.
- [x] **R1b AI models in a process of their own** (2026-12-23). `server/vt/heavy.py`: a function that loads a model is marked `@heavy.step`; in the
  server it runs in a worker (`python -m vt.heavy`) that keeps its models warm between jobs and ends after 3 minutes without work. Jobs themselves stay in
  the server (they are closures over its state); only the model steps moved: speech recognition, language detection, script alignment, the sound listener, word
  meanings, cut-outs, the lettering check, the Kokoro, MMS and cloned voices, and the questions about the card. Progress, log lines and errors come back to
  the job; Stop ends the worker at once, also while a model loads; a change of the allowed cards starts a new one; at most two run at a time; it ends when the
  server does. Measured on this PC with real models (Kokoro, Whisper small on the card, E5, the sound listener, the cut-out), one job, then idle:

  | | server at start | server afterwards | graphics card held afterwards |
  |---|---|---|---|
  | before | 84 MB | **2,275 MB** | 1,111 MB |
  | now | 83 MB | **85 MB** | 0 |

  The same words were heard and each step took the same time. Tests: `tests/test_heavy.py`. The first real run hung (numpy's DLL looks at the standard input the
  worker was reading); fixed and tested. Not run: a whole film through the installed app, the cloned voice, and Linux with a graphics card.
- [x] (**Decided 2026-12-24: both server-only programs are retired.** The one app serves other computers itself (PLAN-SETUP S6), so there is nothing left to switch. The Rust preview is no longer published; its code stays in `server/desktop-rs/` and is still built and tested, as the start of R3 if that is ever taken up. What it would have saved: about 180 MB on a computer that serves others with the window closed.) (2026-12-05: **R2.1 done**: `server/desktop-rs/` starts, watches and stops the Python server, the same page through a small
  bridge, tray menu, start at sign-in (same Run entry name), one instance, crash restarts. 3.7 MB program. Measured: window open
  ~180 MB (5 MB ours + WebView2, about the same as Electron); **window closed 6 MB** (Electron ~184 MB). Shot:
  docs/dev/shots/r2-1-rust-server-manager.png. **R2.2 done** the same day: the first-run setup in Rust
  (`src/bootstrap.rs`, same folders and stamp as bootstrap.js; the source hash is checked equal to the JavaScript one), tested from an
  empty folder: uv, Python 3.11, packages, Node, renderer in ~2 min, server ready; a second start skips it (ready in 10 s). **R2.3 and R2.4 built** the same night:
  updates (`src/updates.rs`: the release's `server-rs-<platform>.json` names the installer and its SHA-512; downloaded in the background,
  checked, installed quietly on "Restart to update" with Tauri's `/S /UPDATE /R`), and the installers (`scripts/stage_rust_server.py`
  stages the program and ffmpeg/ffprobe; `cargo tauri build --config tauri.installer.json`; a `server-rs` job in release.yml publishes
  them as "Rust preview" with their update files; a CI job builds and tests it on Windows and Linux). Tested here: the 74.8 MB
  Windows installer installs quietly into a scratch folder, sets itself up from its own files (bundled ffmpeg) and answers after
  140 s; its uninstaller removes it and leaves the Electron installs alone. Left: the first real release with it (the update path is
  proven only by tests until then), the Linux build (CI), and the switch) **R2 The server manager in Rust (Tauri 2).** First Rust code, small and self-contained: the status window, start/stop the
  server, copy the address, the graphics-card choice. Its page is plain HTML already (`server/vt/server/management.html`). Target
  under 40 MB. Windows installer (NSIS/MSI from `tauri build`) and a Linux AppImage/deb, built in CI. Keep the Electron one until
  the Rust one passes the same checks, then remove it.
- [ ] (2026-12-05, measured first; **on hold**: the Electron client from source, c2-mix open, production build: GPU process 236 MB, editor
  page 217 MB, main process 122 MB, the helper 83 MB, utilities ~155 MB (working sets; 813 MB in all, 563 MB private). The GPU process
  jumps to ~520 MB on a page change and settles at ~255 MB within a minute. The client quits when its window closes, so the only
  always-on part is the helper: under plain Node it is 26 MB private against 24 MB under Electron's Node mode (Electron looks bigger
  only by its shared Chromium libraries), so moving it saves almost nothing. WebView2 has its own GPU, page and utility processes, so
  Tauri would save the main process only, ~110 MB while the window is open, at the price of rewriting the window, transport, keys and
  the agent bridge and testing every suite in WebView2 and WebKitGTK. Not worth it now; the GPU process and the page (R5) are the
  bigger targets.) **R3 The client shell in Rust (Tauri 2).** The editor page stays as it is (React). What moves: the window, menus, updates,
  the server connection, and the agent bridge (`client/desktop/acp-agents.js`, `mcp-bridge.js`) — rewritten in Rust or run as a
  small Node helper started only while the Claude Code chat is open. Risk: Linux uses WebKitGTK, not Chromium; the timeline and the
  composition frame must be checked there (and on macOS WebKit). All client e2e suites must pass in the Tauri window on Windows
  before the switch. Expected saving: the Electron main and browser processes (~100 MB).
- [ ] **R4 Rust inside the server where measured.** Only for code that profiling shows is slow or memory-heavy (candidates: audio
  peaks and levels, building the composition data, piping frames to the encoder), as Python modules built with PyO3/maturin, one
  at a time, each with a before/after number and the same tests.
- [x] **R5 The editor page's own memory.** Measure the production build (not the dev build); find what holds memory (timeline
  thumbnails and waveforms, the composition frame, undo history) with a heap snapshot; cut what is not needed.
  (2026-12-05, first pass: production build, c2-mix open: renderer 241-258 MB against 76-79 MB for the home page; of the
  difference the preview frame is ~70 MB, loaded code ~70 MB, the timeline ~5 MB; JS heap 28-43 MB. Done: scene thumbnails are
  640 px JPEGs instead of full-size PNGs (~18 KB each, `vt/thumbs.py`, test `test_thumbs_size.py`); the composition loads three.js
  only when a scene is 3D (`vt/compose/composer.py`, test `test_three_only_for_3d.py`). Code weight: the biggest piece is the HyperFrames
  kit the preview's handles need (one 4.5 MB file: its own 1.7 MB module, dockview, a full icon set, three JavaScript parsers);
  marking those packages side-effect free only trims it to 3.9 MB, so it stays as it is until HyperFrames ships smaller entry points.)
  (2026-12-05, the GPU process, measured three times each in real Chrome: a blank page 113 MB; the home page 328-401 MB, of which
  the video cards' pictures ~180 MB (full 1080x1920 covers and older PNG thumbnails shown 200 px wide): now `vt/thumbs.card` gives
  each card a 640 px copy, home page **172-181 MB**. The editor 414-421 MB, of which its media ~200 MB (one 1080x1920 shot video in
  the preview, hardware-decoded) and the preview frame ~80 MB. In the Studio a video more than 3 s from the playhead now lets go of its
  source (vt-media.js `syncVideos`; the export, a top-level page, is untouched): editor 338-377 MB; the gain grows with the number of
  video clips in a video.)
  (2026-12-29, second pass, production build, a fresh Chrome per reading: the page 50 MB at home, about 145 in the editor, and still 147 after a video was opened and left 24 times: no leak. Graphics memory: home
  229 -> **200 MB** (its soft light), opening a library of 20 clips and 10 photos **+159 MB instead of +429** (`Still.tsx`). What remains in the editor is mostly loaded code, HyperFrames' kit first, see above.)

## Swift (measured 2026-12-25 in the real window, `client/studio/e2e/swift.mjs`)

The owner: "We need the app to feel swift." Every start waited for the engine before the editor's window opened, and most of that time was spent waiting, not working.

| From the click | Before | Now | What it was |
|---|---|---|---|
| The app with your videos on it | 7.0 to 7.6 s | **about 1 s** | the window waited for the server; now it opens first, shows the videos as they were the last time, and what the page asks waits in one line (`transport.js` ready, `native.ts` waitForServer) |
| The server answers | 6 s | **3 s** | 1.2 s copying unchanged themes (`paths.ensure_data`), 2 s for Windows to say that a free port is free (`cli._free_port`) |
| The app's look at its own files (installed copies only, comes on top) | 1.2 s | **one look at one file** | it read all 3,200 files at every start (`bootstrap.isReady`) |
| Another page | 330 ms | **25 ms** | React keeps "Loading…" for 300 ms even when the page is there; pages are fetched ahead (`main.tsx` screen) |
| Opening a video | 435 to 590 ms | **about 180 ms** | the same; its timeline 1.5 to 1.9 s, now about 0.3 s |

The page also keeps one address between starts (`page-ports.json`): before, each start had a new one, so nothing it remembered and no compiled code was ever used again,
and the old files stayed on the disk. None of this needed Rust.

## What to move next (measured 2026-12-25)

The owner asked for an app that feels native, "like Discord", and which further parts could be Rust. Discord itself is Electron with native modules: the feel
comes from the window, so that was done in the window (`client/desktop/window.js`, `client/studio/src/shell.css`). What the measurements say about Rust:

| What | Before | Now | How |
|---|---|---|---|
| The status numbers the page asks for every 2 s | ~520 ms (three starts of `nvidia-smi`) | **~11 ms** | NVIDIA's library asked directly (`server/vt/nvml.py`) |
| "Which AI is ready", when no Ollama runs on this computer | 3.8 s | **0.8 s** | Windows tries a closed port for 2 s; the call gets 0.35 s (`llm.patience`) |
| Building the video again after an edit | 139 ms | **~95 ms** | ~240 unchanged files are no longer read again (`composer._sync`) |
| Waveform | 16 ms | 16 ms | nothing to gain |

None of these needed Rust: our own Python was waiting for programs, ports and files, not calculating. The heavy work (Chrome, ffmpeg, torch) is native already.
So R4 has no candidate today. Memory of the desktop app, private: main process 82 to 88 MB, graphics 159 (home) to 228 (editor), page 51 to 159, helper 57.

In this order:

- [x] **R6 The helper in Rust** (2026-12-25, `client/helper-rs`). The one part that keeps running with the window closed: **7 MB in use while idle, 10 after a
  question, instead of 61 to 65** (both read from the helper itself, the same day on the same computer); it answers 0.1 s after it is started. What it replaces is
  the part that stays: the links to the servers, the queues, the held answers, the look at Claude and Codex, the log. How Claude and Codex are called stays in
  `director-runner.js` and `codex-runner.js`: `helper-task.js` runs them, is started for one task and gone after it. A signed-in Claude or Codex is looked at every
  5 minutes instead of every 20 seconds (each look starts that program, about 0.4 s of processor time for Claude).
  `helper.js` stays for macOS, the AppImage (its files are gone when the app closes) and a run from source, and takes over when the program does not start.
  `test-helper-rs.js` holds it to the list `test-helper.js` has; the release builds it and does not go out when the packed one does not run (`--selftest`).
- [x] **R3 The window: measured and dropped** (2026-12-25). The same page in a bare WebView2 window (what a Rust window uses on Windows) and in a bare
  Electron window, private memory of all their processes: home 248 against 232 MB, the editor with the 11-minute film 638 against 674 MB. The 110 MB named above
  counted the main process alone; WebView2 brings processes of its own that cost the same. Nothing to win, so it is not built.
- [x] **R4**: the 2 s an 11-minute film took to rebuild after an edit are gone, see "Quick edits and looks".

## Quick edits and looks (measured 2026-12-25)

An 11-minute film, 120 scenes, 1,200 words:

| What | Before | Now | How |
|---|---|---|---|
| One edit | 2.1 to 2.2 s | **about 0.43 s** | JSON is read and written by Rust code that was already installed (`util.json_text`, `json_value`: pydantic's), unchanged files are linked instead of copied, a sound is read once, the three shapes are written at the same time |
| One look at a frame, after the first | 11 to 13 s | **0.5 to 0.9 s** | `server/vt/render/frames.py`: one small browser stays ready for a minute, spoken to over a pipe. Before, every look started Node and a new browser |
| The same with video clips in the film | 10.7 s | **0.5 s** (one clip), 0.9 s (two) | the moment's own frame is read from the file by ffmpeg and put in the clip's place |
| A frame of a drawn scene | about 5 s | **0.2 s** | the same browser |
| What a drawn scene shows and when | 0.8 s | **0.1 s** | the same browser (`scripts/shot-facts-page.mjs`, shared with the Node script) |
| Timeline: late frames while zooming / playing | 14.7% / 4.5% | **1.8% / 1.3%** | only the captions on screen are drawn, and no ticks too narrow to see |

The pictures were compared with HyperFrames' own: with clips identical in most frames, otherwise a mean difference of 0.05 or less out of 255 (edges in the middle
of a movement); measurements identical. What this browser cannot do the same way still goes to HyperFrames: 3D, HDR clips, a clip with a speed of its own, a scene
that moves by more than its timeline, and anything that fails. Exports are drawn by HyperFrames as before.

## Not doing

- Rewriting the Python server in Rust: the AI work needs Python's libraries, and R0 + R1 bring the server down to ~70 MB anyway.
- Changing the editor's web UI to a native Rust UI: the editor (timeline, HyperFrames parts, inspector) is web code and stays.
