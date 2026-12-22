# PLAN-STYLES — every kind of video, one director, one beautiful gallery

Written 2026-12-05 after the owner asked: "skills like awesome video skills from GitHub have skills for many kinds of video. I want a
beautiful UI (like Higgsfield) where all the different video styles are there to the T, and the director can do all of them."

Branch `workbench`. Steps are S0–S9; tick them here as they are done, with the commit.

## 1. Where we stand today (measured, not guessed)

| What | Today |
|---|---|
| Video kinds ("Style" on New video) | 8: Pictures (explainer), Infographic, Stick figures, Cartoon, Story, Emoji, Mixed, Reel. Each has its own planner and renderer parts. |
| Film styles ("Look" on New video) | 66 adapted from lemo-opuscar (`server/design/styles/*.json`, 11 groups). Each one is **only a palette, a typeface and a prompt** (`vt/styles.py brief()` sends 4 lines per section). The renderer cannot draw their signature moves (a loupe on a light table, CRT phosphor, a woodcut being cut). |
| Workflows | 4 recipes (`server/vt/recipes/*.json`): classic, image-story, impact-explainer, impact-talkinghead. |
| Motion kit | `vt/compose/motion.py` maps all 124 video-shotcraft cards (vendored in `third_party/video-shotcraft`, Apache-2.0) to recipes in `renderer/runtime/vt-motion.js`; `tests/test_motion.py` checks none is missing. This is the start of the move library in section 5. |
| Craft rules | `vt/craft.py`: retention rules from the owner's reels, i-hate-editing, animated-explainer-skills; some are measured by `craft.check`. |
| Earlier research | `docs/research/video-skills-2026-11-03/` (13 READMEs), WORKLOG 2026-11-01. |

So the person meets two lists that overlap ("Style" and "Look"), and choosing "Woodcut" today mostly changes colours. That is the gap
between what we have and "to the T".

## 2. What the outside world has (2026-12-05)

- **awesome-claude-video-skills** (zhuyansen): 611 repos in ten kinds: frameworks, promo & demos, explainers, editing, shorts & social,
  avatars, stories & animation, motion graphics, scripts & learning, music videos.
- **lemo-opuscar** (LemoLab): 99 film styles in 15 groups. Each is a long style bible (essence, frame, editing grammar, captions, graphics,
  grade, sound, native moves, material, engine, pitfalls, variation space) plus a whole film engine written in code. It takes 30–60 min a film.
- **video-shotcraft**: 124 "shot recipe cards" in 10 groups (opening, camera, transitions, typography, UI entrance, interaction, data,
  light, rhythm, outro). A card has an intent, the core of the move, **a table of tuned numbers with safe ranges**, known pitfalls and a
  reference implementation. The agent picks cards along an energy curve and may not weaken a tuned number. Apache-2.0, built on Remotion.
- **huashu-art-motion**: 35 art-history styles (cave painting to Ghibli), each a code-drawn canvas scene with its palette. MIT (with
  exceptions for strokes, fonts and characters).
- **Higgsfield**: the UI lesson. Presets are pictures, not words. Shorts Studio has 44 looks, Cinema Studio sets genre, era, palette and
  lens for the whole project, and camera moves are presets of their own. Upload, pick, generate, and no prompt is needed.

## 3. Licence: a decision for the owner (found 2026-12-05)

lemo-opuscar's `LICENSE` says the **code is MIT**, but **the style documents (each STYLE.md and DEMO.md) are CC BY-NC 4.0, which means
non-commercial use only**. Its demo films and posters are CC BY 4.0. Our 66 style files were adapted from STYLE.md, but our credits said "MIT".
The credits are now corrected (CREDITS.md, THIRD-PARTY.md, `vt/styles.py`). If Video Tool will ever be sold or used commercially, the
choices are:

1. ask LemoLab for their commercial licence (the LICENSE says one exists), or
2. **write our own style bibles** in our own words, from what each style looks like and from our own kit (recommended either way: S2 makes
   the bibles describe *our* components, so they need rewriting anyway), and keep only the style names and ideas, which no licence covers.

Until the owner decides, nothing is removed. The plan below writes our own bibles as part of S2, so the risk goes away as the work is done.

## 4. The idea in one paragraph

A **style** becomes one complete thing that the person picks from a gallery of moving previews: how it looks, how it moves, how it is
cut, how it sounds, and how its words are written. The video kinds and the film looks merge into one list. Each style is built from **our
own reusable, editable moves** (a shot-card library like shotcraft's: tuned numbers with safe ranges), so what the director makes is
something the person can still change frame by frame (decision 9, human in the loop). The director reads the whole style, not four lines
of it, chooses a style when the person leaves it on Automatic and says why, and can restyle a finished video while keeping the words.
Where a style needs a move the kit does not have yet, the director may write it as an HTML shot (PLAN-CODE-NATIVE-EDITOR), and the
good ones are later turned into kit moves.

Why moves and not a film engine for each style (lemo's way): their engines make one beautiful, fixed film in about an hour. Ours must be
fast, the same in preview and export, editable afterwards, and in Bangla as well as English. A shared move library gives all of that,
and every new style makes the next one cheaper.

## 5. What a style is (the format)

`server/design/styles/<slug>/`

| File | What it holds |
|---|---|
| `style.json` | id, name, group, "made for" (uses), formats (9:16, 16:9, 1:1), what it needs (`voice`, `footage`, `pictures engine`, `screen recording`), the kind (the old video kind it builds on, e.g. `stick`, `infographic`), the recipe, the palette variants (what "Look" was) |
| `bible.md` | the full style in our own words: what it is and isn't, frame and layout, cutting grammar, captions, colour, type, motion, camera, sound, signature moves, pitfalls, room to vary |
| `moves.json` | which kit moves this style uses, with the style's own numbers inside each move's safe range, and **where** each move belongs (opening, peak, data, outro) |
| `rules.json` | measurable rules for `craft.check` (cut grid, caption cadence, shot lengths, contrast, signature move at the peak) |
| `theme/` | today's `design/themes/style-<slug>` (palette, fonts, textures) |
| `demo/` | a 20–40 s demo script (our own words) the preview is rendered from |
| `preview/` | `poster.webp` (640 px) and `loop.mp4` (480p, 4–6 s, no sound, ~300 KB), made by **our renderer** so the gallery shows what we really make |

The kit grows out of what `vt/compose/motion.py` already maps (the 124 shotcraft cards). Signature moves that a style needs and the kit
lacks (a loupe, CRT phosphor, a woodcut cut, an ink bleed) are added as new moves. The kit lives in
`server/design/moves/<group>/<move>.json` with its runtime code in `server/renderer/runtime/`, one file per move:
intent, the parameters with tuned default and safe range, known pitfalls, which element kinds it applies to, and its runtime name. The
director and the editor's inspector both read the same files, so a move the director used shows up in the inspector with the same sliders.

## 6. The UI (Apple-style, uncluttered; English only)

**New video**: one screen.
1. At the top is one box for the recording, script or topic ("What is your video about?"), as now.
2. Below it is the gallery: the first tile is **Let the director choose**. Then come the style tiles, each a poster that plays its loop
   while hovered or focused (only one plays at a time and the rest are posters, so the GPU stays quiet; reduced-motion shows posters only).
   Each tile has a name and a one-line "made for". Above the tiles is one row of group chips: All · Explainers · Stories · News & documentary
   · Product · Data · Hand-made · Retro & games · Shorts. There is a search field, and no other filters.
3. Clicking a tile opens a sheet with a larger loop, two sentences, the formats, what it needs ("Needs a pictures engine": greyed with a
   one-click way to set one up), the palette variants as swatches, and **Use this style**.
4. Then comes the **Make video** button. Voice, music, pace and captions stay under "Adjust" (folded, as now).

"Style" and "Look" become one choice. Palette variants live inside the style. The old 8 kinds become styles in the same gallery
("Stick figures", "Emoji", "Cartoon story"…), so nothing the person knows disappears.

**Every colour of every style can be changed** (2026-12-17). Nothing a look draws has a fixed colour: what `vt-looks.css` paints in its own
colours is `var(--x1, #default)` … (the theme's `color.extra`), and the inks a look prints pictures in are the theme's `color.inks`
(`vt/look_colours.py` reads both defaults from the renderer files). The Themes page shows the four main colours and folds the rest under
**More colours**; the editor's Video panel has the same wells for one video only (`ProjectMeta.colours`, cleared when the style changes).

**Editor**:
- **Restyle…** (in the video inspector and the command palette): pick another style from the same gallery. The director re-plans the
  pictures and keeps the words, the voice and the person's locked edits.
- **Moves** (in the element inspector): the kit's moves for the selected element as small looping previews, with sliders limited to the
  safe range (Higgsfield's camera presets, done our way).

## 7. The director

- It gets the full `bible.md`, the style's `moves.json` and the kit catalogue (names, what each is for, parameters and ranges, pitfalls),
  not the four-line brief. The craft rules and the style's `rules.json` go with them.
- **Automatic** means the director picks the style from the words and the purpose and writes one sentence why, which is shown in the
  inspector. No code scoring overrides it (AI directs, no static rules).
- It may only use kit moves, plus HTML shots where the code-native editor allows them. It never writes application code per video.
- `craft.check` reports style-rule breaks to the director in its one revision (first cut, one revision, then the person).
- All of this is visible in the UI's prompt view, as today.

## 8. Steps

- [x] **S0 Inventory.** (done 2026-12-05: [STYLE-INVENTORY.md](../dev/STYLE-INVENTORY.md), `scripts/dev/style_inventory.py`; no signature move is rendered, 50 of 66 draw emoji pictures, 30 bibles lack their essence) For each of the 66 styles and 8 kinds, list what renders today, which moves it needs, and which exist. Output:
  `docs/dev/STYLE-INVENTORY.md`. Pick the first 8 styles by use (proposed: Caption News, Data Storytelling, Chalkboard, Glass Product,
  Living Screencast, Kino Montage, Ink Wash, Cel Anime 80s, plus the 8 existing kinds).
- [x] **S1 Format.** (done 2026-12-05: the eight kinds are folders `design/styles/<kind>/style.json`; `styles.catalog()` lists 74 tiles, kinds first, film styles `ready: false`, in 8 groups; `GET /api/styles` is the gallery and `/api/styles/<slug>/preview/<poster.webp|loop.mp4>` serves previews; tests/test_styles_catalog.py) `vt/styles.py` reads the folder format, and the old JSON is still read. The 8 kinds and 66 looks are listed through it.
  `/api/styles` returns tiles (id, name, group, uses, needs, poster, loop). Tests.
- [ ] **S2 Kit and our own bibles for the first 8.** (8 of 8 done by 2026-12-06: **Chalkboard** is `design/styles/chalkboard/` with style.json,
  bible.md, moves.json and rules.json in our own words; the adapted chalkboard.json is gone. Runtime: `theme.look` ("chalk") adds
  `look-chalk` and two SVG filters (rough chalk strokes; pictures turn into chalk drawings), `renderer/runtime/vt-looks.css`, background kind
  `chalkboard`, moves `chalk-write`, `chalk-circle`, `eraser-wipe`. `motion.apply(style=styles.moves(theme))` keeps to a style's moves;
  a named move still wins. Before/after frames judged by eye; tests/test_style_chalkboard.py. A style's moves live in its folder, not in a
  separate `design/moves/`. **Caption News** the same way: look `news` (black ground, white condensed capitals, the key word on a yellow
  block, sharp cards), moves `chunk-slam`, `highlight-sweep`, `streak-slide`; the white flash is left to the director (once, at the turn).
  Tests: tests/test_styles_made.py. **Data Storytelling** (2026-12-06, id `dataviz`, made as Infographics): look `chart` (cream paper with a
  dot grid, ink text and outlines, blue pencil for ordinary values and red for the one that matters, Fraunces titles, Plex Mono numbers,
  Caveat notes, paper captions), moves Pencil writing, Pencil circle, count-up, Draw an underline, Line carry between charts. Judged on the
  Claude-directed battery film re-themed. **Glass Product** (2026-12-06, made as Motion graphics): look `glass` (dark studio, frosted glass
  cards with a bright top edge, white-to-silver headlines, light large numbers, one cool blue), moves Light sweep, Letter-spacing reveal,
  count-up, Shot change between shots, Spotlight opening. **Kino Montage** (2026-12-06, made as Mixed): look `kino` (paper, ink and one
  red; every picture printed in ink on paper by an SVG filter; titles in condensed capitals on a tilted red band, the winner of a comparison on
  red, tags on ink), moves Slam, Print hits, count-up, Chunk slam, Typewriter, Beat cut and Wipe. **Ink Wash** (2026-12-06, made as a
  Reel: one painting per stretch of speech, painted from the style's own words): look `ink` (rice paper; pictures, drawn figures and emoji
  painted in ink by an SVG filter; italic serif inscriptions with no box; pale washes instead of cards; one small vermilion seal), new moves
  Brush writing and Ink bloom; italic Cormorant Garamond bundled. **Cel Anime 80s** (2026-12-06, made as a Reel): look `vhs`
  (night indigo; scanlines and a dark edge over the whole frame; pictures with a red fringe and hot colour; heavy italic chrome titles with a
  neon glow; dark glass cards with neon edges, the winner gold; cream-yellow outlined subtitles, no box), moves Light sweep, impact, count-up,
  Slide in with speed lines, flash. **Living Screencast** (2026-12-06): the screen recording kept whole (vt/screen_recording.py) and
  framed by look `screen` as an app window with a title bar and soft shadow on a calm wallpaper, captions in a frosted pill in their own band
  below the window; its pixel mascot is not part of this version. Tested on a real 63 s browser walk through the Wikipedia article on
  lithium-ion batteries with the battery narration. Portrait is still too small to read (see ISSUES).)
  Move library with the moves these styles need, in the runtime. Each has
  tuned numbers with ranges and a stand-in test (renders, stays in range, is the same in preview and export). Each of the 8 styles gets
  its `bible.md`, `moves.json` and `rules.json` written in our own words.
- [x] **S3 Director.** (mechanics built 2026-12-16: the whole guide, moves and rules in every director's task; Automatic is the director's own choice with a reason, `style.choose`; not yet judged on a real film) Full bible plus kit in the director's tasks. The director picks Automatic with a reason, and Restyle goes through the
  director. Tests with Claude Sonnet, then gemma (stand-in tests prove mechanics only).
- [x] **S4 Rules.** (2026-12-16: `craft.style_problems`: moves, units and words that leave the style) `rules.json` checked by `craft.check`, and breaks sent to the revision.
- [x] **S5 Previews.** (2026-12-16, all ready styles viewed as frames: `demo.json` per ready style, `scripts/style_previews.py`, pictures drawn by `scripts/style_pictures.py`; rendered on GitHub by the workflow "Style previews") A release-time script renders each style's demo to poster and loop with our renderer. They ship with the client and
  are not made on the user's computer. The owner looks at them, which is the quality judgement.
- [x] **S6 Gallery UI.** (2026-12-16: `StyleChoices.tsx`, one choice for style and look, groups, search, one moving tile at a time; a line under the gallery describes the chosen style instead of a sheet) New video gallery, sheet, chips, search, one loop at a time. Style and Look merged. e2e plus a11y plus contrast.
- [x] **S7 Restyle and Moves in the editor.** (Restyle 2026-12-16: "Change style…" in the video settings opens the same gallery; the director's own choice and its reason are shown there. Moves, 2026-12-22: the inspectors choose entrances, loops, exits, transitions and camera moves from small moving pictures, `workbench/MovePicker.tsx`; a move has no strength slider) e2e.
- [x] **S8 The rest of the 66, eight at a time** (2026-12-16: first group: Blueprint, Swiss Motion, Whiteboard, Dark Keynote, Art Deco, Terminal, Risograph, Watercolour; 2026-12-17: second group: Circuit Board, Halftone Dossier, Hologram HUD, Transit Map, News Package, Game Show, Spy Titles, Silkscreen Poster; third group: Woodcut Print, Copperplate Engraving, Stained Glass, Ukiyo-e, Silent Film, Newsreel, Red Paper-cut, Pictogram Motion; fourth group: One-line Drawing, Crayon Picture Book, Shadow Puppetry, Rubber Hose, Mid-century Cartoon, Urban Sketch, Paper-cut Lightbox, Impasto; fifth group: Isometric Infographic, Isometric Picture Book, Memphis Diorama, Sci-Fi Sitcom Toon, Tilt-Shift Miniature, Printed Long Take, Liminal Found Footage, Satellite Briefing; 2026-12-22: the last eighteen: Archive Light Table, Brick Toy, Briefing Board, City Symphony, Launch Countdown, Physical Data, Desk Flythrough, Lantern-lit Pixel World, Point Cloud Survey, Low-poly Island, Party Microgames, Microscope, Pop-up Book, Pixel Adventure, Product Teardown, Telestrator, Visual Investigation, Projected City Model; all 66 ready. What would be a 3D world elsewhere is a drawn scene or object behind the words here, `SCENE_ART` in vt.js, and pictures become studs, pixels or measured points)**,** each batch finishing S2, S4 and S5 for its styles. Styles whose moves cannot be done well yet
  stay hidden, not half-shown.
- [x] **S9 Kinds we lack** (2026-12-23: Worked Proof, Kinetic Type, Product Demo, Lyric Video, Map Story, all our own; new parts: `formula`, `graph` and `clicks` on a device; scene changes on the beat of a song) (from the awesome list): product UI demo (screen recording zoom and cursor), kinetic-type promo, math and diagram
  lessons (Manim-like, in our runtime), music video (beat sync exists), map stories. Techniques only, with credit, in our own code.

## 9. Not doing

- No AI avatars (needs cloud models we do not run).
- No per-video generated application code.
- No Remotion: our renderer stays the one engine, and shotcraft's numbers are a reference.
- No copying of lemo's STYLE.md text into new files (section 3).
- No style shown in the gallery before its preview is real.
