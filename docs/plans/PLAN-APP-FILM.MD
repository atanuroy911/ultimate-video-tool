# App films, and drawn scenes without limits

Asked for by the owner on 2026-12-25: could this tool make a film like the app promo another agent built by hand (Bangla voice, a 3D phone playing the real app, big
flat colours, a cut on every phrase, 60 frames a second), and if not, what must change; "we want endless possibilities".

## The answer

About four fifths was there: word times, Bangla type, three.js, drawn scenes (`shots/<id>/index.html`), named cuts, music and sounds, 60 frames a second. Missing were:

| Missing | Now |
|---|---|
| Real 3D inside a drawn scene | **The stage** (`runtime/vt-stage.js`): phone, laptop, card, block, coins, or anything three.js can build; the timeline moves plain numbers |
| The person's own pictures and recordings inside a drawn scene | `media:<id>` and `media:<id>@2.5-9`, for a screen, a picture, a texture; a piece can run faster or slower so a tap lands on its word |
| A part of a screen big enough to read | `st.lift`: it comes off the phone, grows, and goes back |
| Words that arrive when they are said | the director is told the second of every word; `st.words` brings each at its own |
| Smooth scenes in a 60 fps export | a drawn scene is drawn at the export's own rate; the editor keeps its 30 fps one |
| A cut with a meaning | the script can name it for each scene (`transition_effect`), from all named cuts |
| A whip and a glitch that look real | blur in one direction with both scenes moving at one speed; torn bands with the colours apart |
| A ready style | **App Film**, the 80th style |

Endless is meant literally: `st.object`, `st.each`, `st.scene` and `THREE` let a scene hold any code that draws a moment from its second alone. The ready parts are shortcuts, not
a menu.

## Rules it is built on

- **A second gives one picture.** No clocks and no chance (`st.random(i)`), so a scene can be drawn in any order, by several workers.
- **3D things are elements.** Each has an invisible box where it stands: the layout check sees words that run over a phone, and the editor selects, moves, sizes, turns and hides it.
- **Only a strong director gets the stage's brief.** The model on this computer keeps the short one.
- **Pictures come from the media bin, not from a path or the network.** A name or a second that is not there is refused with the reason.

## Learned

- **Look at the finished film, never only at stills.** The stills were right while the first two exports had no 3D in them at all: the exporter gives a page a stand-in for its timeline,
  and a hook on the stand-in never runs. `stage.js` finds the real one through a tween; a test renders a film and looks at the phone in it.
- **A clip ended with its scene**, so during every whip, glitch or slide bare ground stood where the old scene had been. Clips now play on, or hold their last frame, until the cut is over
  (`holdVideos`). This was wrong for every video with clips, not only for drawn scenes.

## Sources

The other agent's method; HyperFrames' `motion-doctrine`, `cut-the-curve` and `seam-craft` (Apache-2.0: cut in the middle of a move, same direction and speed on both sides);
video-shotcraft's numbers (Apache-2.0, already in `third_party/`). No code was copied from them. three.js is MIT.

## Open

- [x] A whole App Film written by the director alone (2026-12-25, Claude Sonnet, 8.6 minutes for 14 s): seven drawn scenes, five in 3D, the recording cut to the words, a cut named for four of them.
  Good colours and clear pictures. Weaker than the hand-made one: it used no `lift`, no `tap` and no `st.words`, texts are smaller, phones stand close to the top edge
- [x] Teach it those three from an example scene (`design/stage-example/scene.html`, in the brief in the video's own shape). Claude Sonnet, same recording: the wide film uses taps and
  words on their seconds, larger texts; the upright one (8.5 minutes, its own look at the cut included) also lifts the total, and nothing measured is left to fix
- [x] No small captions over a scene that says its words itself (2026-12-26): the next wide film by Claude Sonnet, 8 minutes, turned them off in all seven scenes and showed every word; nothing
  measured was left to fix. It used no `lift`
- [x] A film from a real app's recording (2026-12-29): this app itself on a laptop, 17 s, Claude Sonnet, nothing done by hand. It took a look at the recording with rulers (`look_at_media`), lifting off a
  laptop, and four new measurements (too small to read, a strip cut off, a lifted part that is empty or off the frame); the fourth film had four readable parts and no fault left
- [ ] The owner's own app and recording, judged by the owner
- [x] The same film in 9:16, directed for that shape from the start
- [x] A finished film turned into another shape: one button on the Export page, the video's director draws each scene again for that frame (`vt/direction/shapes.py`).
  Tried with Claude Sonnet on a 9:16 film of seven scenes: all seven drawn for 16:9 in 2 min 23 s, no fault measured. Wide to 9:16 (2026-12-28): eight scenes in 2 min 11 s
- [x] Cuts that bend or burn both scenes (2026-12-28): Water ripple (`fx-ripple`) and Burn away (`fx-burn`), in the Effects tab and for the director. Drawn with the browser's own picture filters,
  as the whip and the glitch are, so the experimental feature the exporter's own ones need is not needed
- [x] The edges of a lifted part are measured on the picture (2026-12-28): through or against a line of text is a fault, with the nearest clear place
