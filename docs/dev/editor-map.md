# The editor's controls and where they go (W8.1)

Made from the code on 2026-12-04 (`client/studio/src/pages/Review.tsx`, `Shell.tsx`, `review/Inspector.tsx`, `review/AIPanel.tsx`, `review/Preview.tsx`).
Every button, tab, toggle and menu entry of the editor page is listed here, with its new home in the W8 layout
(top bar, Library, Viewer, Inspector, Timeline, Assistant). W8.2–W8.6 move things according to this table; nothing is dropped
unless the row says "Removed" and why.

## Top bar (`header.ed-title`)

| Today | Where it goes |
|---|---|
| ☰ (opens the Shell's app navigation over the editor) | Top bar left: ☰ app menu: Your videos, New video, Look, Make short clips, Share videos, Server, Settings, dark mode, and the Edit submenu below |
| ← Your videos | Top bar left |
| Title field (rename on blur) | Top bar left: the title (click to rename; Enter saves, Esc cancels) |
| Edit ▾ → Undo, Redo | ☰ → Edit submenu (and the icons on the right) |
| Edit ▾ → Add pictures, video or sound… | Library header ＋ menu → Add media |
| Edit ▾ → Previous scene (J), Next scene (K) | ☰ → Edit submenu; keys stay |
| Edit ▾ → Merge with next scene, Delete this scene… | Inspector, scene header ⋯ menu; also ☰ → Edit |
| Edit ▾ → Direct this video again… | Top bar ⋯ (more) → Direct again…; also in the command palette |
| Edit ▾ → Make short clips… | ☰ app menu → Make short clips |
| Edit ▾ → Phone safe area | Viewer transport ⋯ menu (a check item) |
| Edit ▾ → Reset panel sizes | ☰ → View → Reset layout (Workbench `reset()`); palette "View: Reset Layout" |
| Edit ▾ → Find any command… (Ctrl+K) | ☰ → Find any command…; Ctrl+K and Ctrl+Shift+P stay |
| Edit ▾ → Keyboard shortcuts | Top bar ⋯ → Keyboard shortcuts |
| Undo / Redo icons | Top bar right |
| Script (goes to the script page) | Library → **Script** tab keeps the in-editor script; the full script page stays as a link at the top of that tab ("Open the director's script") |
| AI (opens the AI sheet, `AIPanel`) | Removed as a button. Its parts go: see "AI sheet" below |
| Export (primary) | Top bar right, **Export**, the only filled button |

## Second row (`ed-workspace-bar`)

| Today | Where it goes |
|---|---|
| Tools (library toggle) | Top bar right: Library toggle icon (Ctrl+B) |
| Details (inspector toggle) | Top bar right: Inspector toggle icon (Ctrl+Alt+I) |
| Assistant toggle | Top bar right: Assistant toggle icon (Ctrl+Alt+B) |
| Timeline toggle | Top bar right: Timeline toggle icon (Ctrl+J) |
| Focus / Show panels | Removed as a button; a "Focus" command (Ctrl+Alt+F) that hides Library, Inspector and Assistant and restores them on the second press |
| "Saving…" / "Preview updates as you edit" | "Saving…" / "Saved" note beside the title (`--text-faint`, fades after 2 s); the other words are removed |
| Video settings | Inspector when nothing is selected (Esc, or click the empty viewer); also Top bar ⋯ → Video settings |

## Banners under the bars

| Today | Where it goes |
|---|---|
| Plan replaced (Got it) | Stays, under the top bar, full width |
| Built-in rules directed this video (Settings) | Stays |
| Extras skipped (Got it) | Stays |
| An assistant changed it while closed (Undo / Keep) | Stays |
| Requests (queued AI requests) | Stays |
| ScenePictures (a scene's picture choices) | Stays a sheet |

## Library pane (`ed-left`, "Build your video")

| Today | Where it goes |
|---|---|
| Scenes | Library → **Scenes** |
| Direction | Inspector → a scene's **Direction** section (done in W8.3, a collapsible section under the scene inspector) |
| Elements (`ComponentLibrary`) | Library → **Elements** |
| Script (`HookCard` + `ScriptPanel`) | Library → **Script** |
| Captions (`CaptionLook` + `TranscriptPanel`) | Done in W8.3: Library → **Script** → **Captions** (look and words together until W8.4 moves the look). Planned: words → Library **Script** tab (word editing lives next to the lines); caption look → Video settings; one caption → Inspector (`CaptionInspector`) |
| Pictures (open media bin, `PictureTools` for the scene) | Library → **Media** (the bin inline as a grid; the scene's `PictureTools` → Inspector, scene, **Pictures** section) |
| Sound (`SoundPanel`) | Library → **Sounds** |
| Close (✕) | Pane header ✕ (Workbench) |

## Viewer pane (`ed-canvas`)

| Today | Where it goes |
|---|---|
| Edit shot (HTML scenes) | Stays on the picture, top right; also Inspector → scene header |
| Shot editor (replaces the picture while open) | Stays |
| Play / Pause | Transport centre (▶ 32 px), with ⏮ ⏭ (previous / next scene) |
| Seek slider | Removed: the timeline is the scrubber; a 2 px `--accent` progress line at the picture's bottom |
| Time / duration | Transport left, `--font-mono` |
| Speed (0.5×–2×), Mute | Transport right ⋯ menu |
| Scene strip under the picture (`showTimeline`) | Already off in the editor (`showTimeline={false}`); stays off |
| Alt-drag a region → Assistant | Stays |

## Inspector pane (`ed-right`)

| Today | Where it goes |
|---|---|
| Heading ("Selected scene", "Whole video", …) and ✕ | Pane header: the selection's name; ✕ from the Workbench |
| ← Back to selection | Removed (selecting something leaves Video settings) |
| Voice selection: start/end fields, Preview from start, Remove selected time, Make a separate sound clip, Clear selection | Inspector when a voice range is selected; unchanged |
| `LayerInspector` | Inspector when a layer clip is selected |
| `CaptionInspector` | Inspector when a caption word is selected |
| Whole video: status chip, `ModeSwitch`, AI conversations (`DirectorLogButton`), `VideoInspector` | Inspector with nothing selected → **Video settings** (AI conversations also in Top bar ⋯) |
| "Claude just changed this" (Undo / OK) | Stays at the top of the scene inspector |
| Scene: tab **On screen (n)** | Scene section **On screen** |
| Scene: tab **Characters** (stick videos) | Scene section **Characters** |
| Scene: tab **Scene** (time fields, split in half, Show as, Layout, Transition, camera, backdrop, caption height, highlight words, Advanced JSON) | Scene sections **Timing** (time fields, split) and **Look** (the rest; JSON stays under Advanced) |
| Scene: tab **Ask AI** (redesign with a hint, 1–3 options) | Inspector header icon "Ask the assistant about this" (pill into the Assistant); the queued-request form stays in the command palette ("AI: plan with Codex or Claude") |

## Timeline pane (`ed-timeline`)

| Today | Where it goes |
|---|---|
| Classic / New timeline switch | Removed in W11 (the New timeline only) |
| Listen for sounds | Timeline toolbar |
| Director shield ("Director is updating the video") | Stays |

## Assistant pane

| Today | Where it goes |
|---|---|
| Director / Claude Code tabs, ✕ | Stays (W10) |

## AI sheet (`AIPanel`, the top bar's "AI")

| Today | Where it goes |
|---|---|
| Who directed this video | Video settings (with `ModeSwitch`) |
| All video tools (`VideoTools`) | Top bar ⋯ → All video tools; palette |
| Make it better: Direct again…, reel plan, ask Codex or Claude | Top bar ⋯ → Direct again…; the rest in the palette and the Assistant |
| Redo this scene | Inspector header "Ask the assistant about this" |
| Check the transcript (polish, Accept/Reject) | Top bar ⋯ → Check the words |
| Check the frames, Check pictures, Check and fix | Top bar ⋯ → Quality check |
| Chat assistant (`ChatAssistant`) | The Assistant pane (Director tab); the old sheet stays reachable from the palette until W10 removes it |

## Pop-ups that stay as they are

Media bin (`MediaBin`), Video tools, Command palette, Direct again (`RedoModal`), Keyboard shortcuts, Delete scene, Re-cut with the new pace.

## Shell (`Shell.tsx`) on the editor page

On `/p/<id>` the Shell's bar is hidden and slides in as the app menu (☰). Its parts: brand → Your videos; New video; Your videos, Look,
Make short clips, Share videos, Server (with its dots), Settings; the Director pill (who directs; → Settings); Offline pill; dark mode;
"Back to editing". In W8.2 they become the ☰ menu's entries; the Director and Offline pills move into it as its first line.
