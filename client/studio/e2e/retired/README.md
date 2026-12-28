# Retired browser suites

`timeline.mjs`, `flows.mjs` and `phase2.mjs` drove widgets of the old editor (`.tl-aclip`, `Hero`, "Kind of video") that no longer exist. Their checks are covered by `timeline2`, `timeline3`, `editor_simple`, `editor` and `quality`. Kept for reference; they are not run. Retired 2026-10-28.

`link.mjs` and `busy.mjs` (2026-10-28) drove the single-page New form and a "Test the AI" button that no longer exist; `new_flow.mjs` covers the New page as it is now, and the Engines page has its own suite (`engines.mjs`). The New-page parts of `design.mjs` and `edge.mjs` moved to `new_flow.mjs`.

`editor_simple.mjs` (2026-11-07) drove the "everyday editor" with a tool rail and three tracks (`data-testid=simple-editor`), which was replaced by the one editor at `/p/<id>`; `editor.mjs` covers that editor now.

`shot-studio.mjs`, `video-studio.mjs`, `studio-parts.mjs`, `studio-stick.mjs`, `studio-gateway.mjs`, `desktop-studio.mjs` and `desktop-studio-agent.mjs` drove HyperFrames' own Studio in a second window or pane (a shot, or the whole video baked into HTML), its scene bar and its gateway for other computers. PLAN-ONE-EDITOR E5 (2026-12-02) removed that Studio: HyperFrames' handles, Design panel and animation section now work inside our own editor (`hf-canvas`, `hf-design`, `hf-motion`, `shot-editor`, `one-editor`). Deleted, not kept here; they are in the git history before that date.

`drag_smooth.mjs` and `editor_cleanup.mjs` (2026-12-28): the first dragged our own move handle, which HyperFrames' handles replaced (`hf-canvas` drags with those); the second built the old Inspector and timeline from hand-made data that the components no longer take (`editor`, `hf-design` and `occ_timeline` use the real editor).
