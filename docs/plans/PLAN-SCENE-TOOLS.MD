# Plan: scene-level HyperFrames editing and a scene generation panel

Owner, 2026-11-23: "for image/video generation using some models, we should have a panel where we can generate multiple images for a scene (not
initially done by the director, but we can through prompts and manual edits). Think of Higgsfield." And: "the Studio button is vague; we have
HyperFrames inside our own Studio, so if we are editing via HyperFrames for a particular scene there should be more granular and intuitive controls."
Reference picture: a three-column generation page (result player with versions; a grid of generated frames, each with "Redraw"; a setup column with
reference images, style and quality presets Low / Normal / High / Ultra / Ultra Max, a progress list and one "Send" button).

## Part S: HyperFrames per scene (granular, named for what it does)

| # | Step | Done when |
|---|---|---|
| S1 | **Name it.** The header button says "Edit in HyperFrames"; inside the Studio a **scene bar** sits above it: ◀ Scene 3 of 7 ▶, the scene's words, and buttons *Pictures for this scene*, *Redo with the Director*, *Back to the editor*. ◀ ▶ move the Studio's playhead to that scene. | Moving scene by scene in the bar moves the Studio; each button does its one thing. |
| S2 | **Open a scene, not the video.** Every scene card's menu and the scene inspector get *Edit this scene in HyperFrames*: the Studio opens at that scene's start with the scene's clip selected. | From scene 4's menu the Studio opens on scene 4. |
| S3 | **The scene's parts in our words.** The scene bar lists the scene's parts (title, card, picture...) by their readable ids; clicking one selects it in the Studio (through its Layers panel). | Clicking "Term" in the bar selects S4 Defn Term in the Studio. |
| S4 | **One scene as its own composition** (HyperFrames' own advice, `nested_structure_needs_subcomposition`): bake each scene to `scenes/<id>.html` mounted by the root, so the Studio can open one scene alone. | The Studio's Compositions panel lists one entry per scene; frames stay identical. |

## Part G: a generation panel for a scene (Higgsfield-like)

| # | Step | Done when |
|---|---|---|
| G1 | **Generate pictures for a scene.** A panel with three columns: the scene playing (left), the candidates grid (middle: each picture with *Use*, *Redraw*, *Variations*), the setup (right: prompt prefilled from the scene's words and the Director's note, reference pictures from the media bin, quality Draft / Normal / High / Ultra, how many 1-8, the picture model). *Generate* makes the pictures one after another (a job with progress per picture); each lands in the scene's candidates and in the media bin. *Use* puts the picture behind the scene (the same as the Director's picture backdrop). | Four pictures for scene 3 from a prompt; one used; the scene shows it; the others stay as candidates. |
| G2 | **Clip from a picture.** A candidate's *Make it move* turns it into a short clip (the Wan 2.2 / LTX image-to-video workflows already there), shown in the grid as a clip; *Use* works the same. | A 3 s clip from a candidate plays behind the scene. |
| G3 | **Prompt help.** *Write prompts for me*: the Director (or Claude Code) proposes N different prompts for the scene from its words and the video's look; the person edits them before generating. | Four distinct prompts appear and can be edited. |
| G4 | **History per scene.** Every run is kept (prompt, seed, model, quality, time taken); *Redraw* reuses all of it with a new seed; candidates can be deleted. | Reopening the panel shows earlier runs; Redraw keeps the prompt. |

Rules: the pictures come from the picture engine the person chose (ComfyUI on this computer or their own server address); nothing goes to a cloud
service unless the person adds one in Settings. When no engine answers, the panel says so in one sentence and links to Settings. English UI.
Order: S1, S2, G1, G4, S3, G2, G3, S4.

## Progress

- **S1 done (2026-11-23):** the header button says **Edit in HyperFrames** ("HyperFrames open" while it is). Above the Studio a scene bar: ◀ Scene n of N ▶
  (the Studio's playhead moves to the scene: its address hash `t=` is set without reloading it), the scene's words, *Pictures for this scene*, *Redo with
  the Director* (opens the Director on that scene), *Back to the editor*. Screen: docs/dev/spikes/html-shot/s1-scene-bar.png.
- **S2 done:** every scene card's menu has *Edit this scene in HyperFrames* (the Studio opens on that scene) and *Pictures for this scene*.
- **G1 done (and G4's history):** `vt/scene_gen.py`, routes in `server/gen_routes.py` (list, generate as a job, use, forget), panel
  `review/ScenePictures.tsx` (three columns: chosen picture with *Use for this scene*; every picture made for the scene with *Use*, *Redraw*, *Forget*;
  the setup: prompt from the scene's words or the last run, model from the picture sets, how many 1-8, *Generate n*, progress). Runs are kept in
  `gen/<scene>.json`. With no picture engine the panel says so in one sentence. Tests: tests/test_scene_gen.py (3, stand-in engine),
  e2e/scene-pictures.mjs 7/7. Screen: docs/dev/spikes/html-shot/g1-scene-pictures.png. Not tried with real pictures: no ComfyUI on this PC (ISSUES).
- **S3 done:** the scene bar has a second row, *Select:* and the scene's parts by name ("Term", "Eq", "Meaning" for `s4-defn-term`...; layout boxes left out),
  from `GET /api/projects/{pid}/studio/parts?scene=`. Picking one adds `selFile`/`selId` to the Studio's address hash, which the Studio reads as its
  selection (found in its source: the hash keeps `t`, `tab`, `selFile`, `selId`), without reloading; picking it again clears it. Tests:
  e2e/studio-parts.mjs 5/5 (the Studio's own `--selection` answers the part), desktop-studio.mjs (the chips and the address).
- **G2 done:** each picture has *Make it move* (a 3 or 5 s clip that starts on it; the clip model from the list or "Any that runs"); clips show in the grid
  next to their picture and play large on the left; *Use* shows a clip behind the scene. `scene_gen.animate`, `POST .../pictures/{media}/move` (a job).
  Tests: test_scene_gen 4/4, scene-pictures 9/9. Screens: s3-scene-parts.png, g2-make-it-move.png. Real clips not tried (no ComfyUI here).
- **G3 done:** *Write N prompts for me* under the prompt: the AI chosen in Settings writes N different prompts from what is said in the scene and
  around it, with the drawable-prompt rules (self-contained place, people and scale; only visible things; close-up for rare poses; no writing).
  Each is an editable card (*Use*, *Draw one*, remove); *Draw all N* makes one picture from each in one run, and each picture keeps its own prompt
  for *Redraw*. `scene_gen.write_prompts`, `POST .../pictures/prompts`. Real test: Sonnet wrote 4 distinct prompts for c2-mix s4 in 7 s. Tests:
  test_scene_gen 6/6, scene-pictures 12/12. Screen: g3-written-prompts.png.
- Left: reference pictures in the setup (not built), S4, and real pictures/clips once a picture engine runs here.
- **S4 done:** each scene is its own composition, `scenes/<id>.html` (a scene with several pages gets one file per page: s2, s2-2), mounted by a host
  in the root page at the scene's window; its animation is timed from the scene's start, and its window starts at its earliest step, so nothing
  is moved or cut. A scene stays in the root page when it holds a timed clip (HyperFrames' rule) or shares a step with another scene (a transition
  that moves two scenes). The captions moved to `compositions/captions.html` and the baselines into `.baked/`, so the copy has one page at the top
  (HyperFrames' `multiple_root_compositions` error is gone; lint: 0 errors on the sample). Older Studio copies are carried over (their edits find
  their new page). Frames: the 3-scene test identical; the owner's 14-minute talk bakes to 64 scene pages, nothing lost, 16 of 17 moments identical
  (the one difference predates S4). HyperFrames' Compositions panel lists one entry per scene; picking a part in the scene bar selects it inside
  its scene's page. Tests: test_bake 5, test_video_studio 9, e2e video-studio 9/9, studio-parts 6/6, desktop-studio 16/16. Screen:
  docs/dev/spikes/html-shot/s4-compositions.png.
- Also fixed on the way: a bake could fail when the editor saved the composition while it was being copied (a temporary file vanished); the
  bake skips temporary files and tries again.
- Reference pictures (2026-12-17): "Pictures to follow" in the setup, up to three from the media bin, FLUX.2 Klein only; not yet seen on a real engine.
- Left of this plan: real pictures and clips once a picture engine runs on this computer.
- **Real pictures and clips (2026-11-24):** ComfyUI runs on this PC (the installed server's copy, E:\UltimateVideoTool\ServerData\data\engines\comfyui).
  Four pictures for c2-mix scene s4 with FLUX.2 Klein 4B (small): 40 s for the first (the model loads), 12 s each after; all usable. Make it move:
  the 14B clip workflow does not fit this card, so a 5B one was added (`wan22_5b_i2v`, GGUF, the picture as the first frame); a 3 s vertical clip
  in 242 s on the 6 GB card, and it moves (screens: g1-real.png, g2-real.png, g2-real-panel.png). Failed attempts can be cleared (the bin icon on a
  "Not made" card). e2e/scene-pictures.mjs with the engine running: 12/12 (a real picture drawn, a clip started and cancelled).
