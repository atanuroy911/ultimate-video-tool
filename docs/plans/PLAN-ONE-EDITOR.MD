# Plan: one editor, ours, with HyperFrames' parts inside it

The owner, 2026-11-24: "using 2 different studio panels like this is not good ... why would a user need to know 2 studios to work ... you can reuse
individual components from HyperFrames with our own UI. Think better." Before that, the same morning: HyperFrames is for scenes made of HTML, not a
replacement for the whole editor (PLAN-OPENMOTION.MD section 6).

## 1. The idea

There is one editor: Video Tool's own (the workbench: scenes, canvas, inspector, timeline, assistant). What makes HyperFrames' editing good is moved
**into** it as parts, so a person never sees a second studio, a second window or a second set of buttons:

| HyperFrames part (`@hyperframes/studio`, Apache-2.0, published as source) | Where it goes in our editor |
|---|---|
| Canvas editing layer (`ConnectedDomEditOverlay`, `DomEditProvider`, `useDomEditSession`): select, move, resize, rotate, crop handles, snapping, guides (`GridOverlay`) | On our canvas, over the preview |
| Design panel (`PropertyPanel`, `ColorField`, `GradientField`): text, font, size, colour, fill, gradient, opacity, layout | In our inspector, for the selected part |
| Layers panel (`LayersPanel`) | In our inspector or the scene list: the selected scene's parts |
| Edit history (`useEditHistoryActions`, `usePersistentEditHistory`) | Only if it fits our undo; ours stays otherwise |
| Timeline, player | Not taken: our timeline (OpenChatCut-based, the owner's choice) and our preview stay |

## 2. What each kind of scene needs

- **A scene made of HTML (a code-native shot):** it is already HyperFrames source, so its parts plug in almost directly: the handles and the Design panel
  change the shot's elements; our shot format keeps edits in `overrides.json` (the code is not rewritten), so a small adapter turns their edits into
  our overrides. This replaces the separate HyperFrames window for shots.
- **Our other scenes (cards, numbers, pictures, stick, cartoon, story):** they are drawn by our runtime from the plan, not from HTML source. The same
  handles and Design panel work through an adapter that turns a move, resize, rotation, font or colour into our element's fields (position, scale,
  rotation, text style), saved with the plan as today. The person sees the same handles and the same panel on every kind of scene.

## 3. Steps (each built, checked on this laptop, committed to `workbench`)

| # | Step | Done when |
|---|---|---|
| E1 | **Prove it on one shot (spike).** Upgrade our editor to React 19 (the parts need it); add `@hyperframes/studio` at our HyperFrames version (0.9.81); put the canvas handles and the Design panel on a shot in our own shot editor. Measure what it adds to the app's size. | A shot part is moved, resized, rotated and recoloured with HyperFrames' handles and panel inside our editor, saved to the shot; every existing editor test still passes. If the parts cannot work without HyperFrames' own server and project files, stop and report before E2. |
| E2 | **Shots fully in our editor.** Their Layers list for the shot; their handles and Design panel; the separate HyperFrames window and tab removed. | No second window anywhere; a shot is edited start to finish in our editor. |
| E3 | **The same handles on every scene.** The adapter for our runtime scenes. | A card in an explainer, a number, a picture and a stick figure's label are moved, resized and restyled with the same handles and panel; exported videos show it. |
| E4 | **Animation.** If their keyframe, ease and motion-path editing is exported as parts, the same for element animation; otherwise ours stays. | Decided after E3 with what the package actually offers. |
| E5 | **Clean up.** Remove what only served the separate studio (the whole-video bake path for editing, the scene bar, the Video tab, the gateway) once nothing uses it. | No code path opens a second studio. |

**E1 status (2026-12-02, in progress):** HyperFrames' canvas handles (select, move, resize, rotate, crop, snap) work on our own preview for our runtime
scenes, saved through our Inspector with undo, and its crop edges into our element crop (`HfCanvas.tsx`, e2e/hf-canvas.mjs 14/14). They need no HyperFrames server or project files, so the
stop condition does not apply. Size: +4.5 MB in its own lazy chunk. The Design panel is the Design tab of an element card (its styles go to the element's fields or its checked `css` looks; e2e/hf-design.mjs 9/9). HyperFrames' handles and Design panel also work on shots, over a still copy where nothing runs (e2e/shot-editor.mjs 24/24). E1 is done. **E2 done 2026-12-02:** no HyperFrames tab or window; the scene menu opens our shot editor; a layers list for the shot (e2e/one-editor.mjs 10/10). **E3 done 2026-12-02:** the same handles and Design panel checked on a card, a number fitted beside a checklist, a sticker picture and a card over a stick-figure scene (e2e/hf-canvas.mjs 14/14 and hf-design.mjs 11/11 on each, `VT_EL` picks the element); the export draws what they set (tests/test_one_editor_every_scene.py: place, turn and design looks on the renderer's own page, and the exported frame changes). A drag now saves how far the element moved on the picture (it moved 2.6 times too far where our layout had drawn it smaller). **E4 done 2026-12-02:** HyperFrames does not export its keyframe, ease and motion-path editing as separate parts, but its Design panel carries its animation section, which reads GSAP tweens and hands every edit to callbacks: our element's motion points are given to it as one keyframed tween and each edit comes back as points (`hfMotion.ts`: one ease for all or per keyframe, length and start, a value where it ends, a keyframe added or removed, the motion removed, Add effect: Animate, Animate In, From → To, Set Instantly; its Layout fields once an element moves save a point at the playhead). Points now keep GSAP's eases by name from a checked list (power1–4, sine, expo, circ, back, elastic, bounce; in, out, inOut); the runtime already played our five with GSAP, so it plays these too, preview and export. Our Motion tab stays (presets, points list) and shows the same points. Motion paths: added after E5 (2026-12-02 night): a point's `curve` bends the way to it; HyperFrames' Arc motion switch and curviness slider set it (auto-rotate is not offered). e2e/hf-motion.mjs 10/10. **E5 done 2026-12-02:** HyperFrames' separate Studio is gone: the whole-video bake (vt/bake.py, vt-bake.js, vt/video_studio.py) and the export's use of a Studio copy, the shot Studio (vt/shot_studio.py), every `/studio` route, the gateway for other computers (vt/server/studio_gateway.py and its start in `vt server`), the five `studio_*` MCP tools, and in the editor StudioButton, the scene bar, the Video tab and its panes (StudioInsights) with their styles; their tests and seven browser suites went with them (e2e/retired/README.md). No code path opens a second studio: e2e/one-editor.mjs checks the routes answer 404. Studio copies left in project folders (`studio-<shape>/`) are no longer read; they stay on disk. The plan is done.

## 4. Rules and risks

- One editor, our look: their parts styled with our design tokens, not their theme. English UI.
- Apache-2.0: keep their licence and notice, say what we changed.
- Risks: the React 19 upgrade touches the whole editor (our tests must pass first); their parts may assume HyperFrames' own project server and files
  (E1 finds out before anything else is built on it); the package is large (E1 measures it).
- Testing: the editor's own browser tests on the editor's real pages; no batch video runs (the owner, 2026-11-24). Quality is judged on the owner's own
  recordings when the owner asks.
