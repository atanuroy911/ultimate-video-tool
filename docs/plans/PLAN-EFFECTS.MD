# The effects library: one click, like CapCut

Asked for by the owner on 2026-12-22: "all kinds of crazy texts transitions animations motion graphics built in like one click like capcut". Built the same day.

## What there is

The Library pane has an **Effects** tab with six parts. Every tile is a small moving picture drawn by the video's own code; it plays under the pointer.

| Part | What one click does |
|---|---|
| Ready-made | Puts a finished moment on the timeline: words, their motion and the effects under them |
| Text | Gives the selected text a look, or adds a text with it at the playhead |
| Motion | How the selected layer comes in, moves all along, or goes out; a selected scene element takes a way in |
| Cuts | The cut into the selected scene; "Use on every scene" and "Mix them" do the whole video in one undo step |
| Graphics | Name bars, arrows, subscribe, counters, confetti, frames: at the playhead |
| Picture | Changes the whole picture for the clip's time: shake, zoom to the beat, old film, black and white, glitch |

After a click the editor plays that stretch once and puts the playhead back. Words, colours, typeface, place, size and timing are changed in the Inspector.

**3D titles** (2026-12-22): eight solid-letter titles under Graphics, in any script, with colours of your own.

**Sounds** (2026-12-22): a graphic, picture effect or ready-made moment brings the sound that belongs to it (`sound` / `sounds` in the list) as an ordinary clip on a
sound track; "With its sound" turns that off. A named cut makes its own kind of sound in the export. The Sounds tab lists all 69 to hear and add.

## Rules it is built on

- **One list.** `server/design/effects.json` names everything (id, name, group, starting words, colours, size, length). `vt/effects.py` reads it for the
  editor, the layers and the directors. `tests/test_effects.py` fails when the list and the drawing code differ.
- **Drawn by the same code everywhere.** `renderer/runtime/vt-fx.js` (ways in, loops, ways out, cuts), `vt-graphics.js` (graphics, picture effects, tiles),
  `vt-fx.css` (looks). Tiles, preview and export run these files.
- **Any frame can be drawn alone.** Only tweens and sets on the paused timeline, never a callback, and every random choice comes from a seed.
- **On our own timeline.** A graphic or picture effect is a layer clip of type `graphic` with a `preset`; a text or picture clip carries `look`, `enter`,
  `loop`, `exit`. Clips move, trim, split, copy and undo like any other.
- **No fast flashing.** Repeated full-frame flashes stay at two a second.
- **The director may use it, and is told when not to.** `style.motion_kit` lists the library and says it is for the moment that earns it. The automatic
  choices of a style are unchanged.

## Adding one

Write it in `vt-fx.js` or `vt-graphics.js` (contracts at the top of `vt-fx.js`), or a `.lk-<id>` class in `vt-fx.css`; add its line to `effects.json`; look at it with
`node e2e/effects_sheet.mjs <folder with the runtime files> [kind]`. `node e2e/effects.mjs` clicks through the tab in a running editor.

**Your own** (2026-12-22): select a layer, Save to Effects, and it stands under Yours with what was shown at the same time. The star on a tile puts it under Favourites, first in its part.

## Not in it yet

- Nothing planned. (Text behind a person was built 2026-12-22: **Behind the person** in a layer's Position tab, `vt/person_front.py`.)
