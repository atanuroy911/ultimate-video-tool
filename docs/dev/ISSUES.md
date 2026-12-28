# Open issues (found while building, to fix later)

Newest first. Each line: what is wrong, where it was seen, how bad.

## 2026-12-29 (the first film from a real app's recording)

- **Fixed: the director could not see the recording it was filming.** It got captions (what happens, and when), never a picture, and was asked for the place of a part on the screen. `look_at_media` shows it any second with
  rulers from 0 to 1.
- **Fixed: only a phone's screen could be lifted.** `st.lift` threw for a laptop; its lid is tilted and stands above the thing's middle. A test compares the pixels of the part before and as it leaves.
- **Fixed: nothing said that an app was too small to read,** that a narrow strip of a phone or laptop was cut off by the frame, that a lifted part was empty (the recording had moved on), or that it ran off the frame.
- **Fixed: "1 sentences"** on New video, the script page, the plan and the export page.

## 2026-12-29 (the editor page's memory)

- **Fixed: the media library kept a player open for every clip and every photo at its full size,** to show tiles 120 px wide. With 20 clips and 10 photos the graphics memory went from 374 to 803 MB; now from 285 to
  444, with no player open. The same for the pickers of pictures, a series' photos, the plan's live board, and a finished video without a cover on the home page (`src/components/Still.tsx`, `e2e/stills.mjs`).
- **Fixed: the soft light on the home page cost 40 MB of graphics memory.** The browser blurred a whole picture; a 64 px copy is blurred once instead.
- **Not a fault: "the page grows by 5 MB every time a video is opened".** Seen only under Playwright, which records the network: Chrome then keeps every answer until the page is loaded anew. Driven without recording
  the page stays at about 147 MB after 24 openings. Elements held by `waitForSelector` look like a leak in the same way.

## 2026-12-28 (found by the old browser suites)

- **Fixed: on a slow computer the picked part was lost for good after a change.** If the picture was not back when the editor looked for the part, it never looked again: no handles, and "Click this part on the
  picture" in the Design panel. `HfCanvas` and `HfShotCanvas` look until it is there.
- **Fixed: picture models a computer cannot run were too faint to read** (2.3 to 3.7:1) in the list on `/manage`.
- **Fixed: Escape did not close a scene's menu.** The editor's own Escape let the scene go first; the redraw took the menu's listener away before its turn. Menus take Escape first now, and dialogs keep one listener.
- **Fixed: the Design panel jumped back to its Text section** after a change that draws the picture anew (Blend). HyperFrames names an element by its classes and place as well as its id, and a redraw alters those:
  its panel started over as for another element. Our id is the whole name now, and the panel stays as it was until the part is back. (An earlier fix, waiting four seconds, was not enough.)
- **Fixed: a "Planning the scenes" cover came up over the plan when a small change took longer than 0.4 s to save,** and took the keyboard from someone already typing the next one: the text was not saved.
- **Fixed: an unexpected answer to the "Updated" notice took the whole page down.** The notice shows nothing instead.
- **Fixed: white words on light pink in the plan's cards in the dark theme**, and a purple box on New video.

## 2026-12-28 (the director's look at its own film)

- **Fixed: a film was called clean while words lay over its laptop.** The last check of the director's review (`video.verify`) and its look at a scene (`scene.look`) measured the cut only,
  where a drawn scene is one flat video. Both name what is measured wrong inside drawn scenes now.
- **Fixed: Claude on the server could not redraw a scene during its review** (`get_shot`, `write_shot` and `get_shot_frame` were not among its tools), and was not told how.
- **Fixed: a fault the director kept on purpose still failed the last check** until its review was over.
- **Fixed: small captions repeated the large words of a drawn scene, on top of its phone.** It is measured, and a review can turn the captions of a drawn scene off (it could only move them).
- **Fixed: the coloured box behind a word (`st.words`, `box`) could lie over the top of a phone** while its letters stood clear. The box is measured as well.

## 2026-12-26 (scenes for another shape)

- **Fixed: a drawing for another shape went on saying the old words after its original was changed.** It carries a mark of the page it was made from; the Export page offers to draw it again.
- **Fixed: the check of a drawing for another shape used the ground of the video's own shape.**
- Fixed 2026-12-28: the piece that `lift` takes off a screen cut through a line of text beside it ("Today", half of it). The picture under each edge is measured, and the nearest clear place is named.
- Open: a drawing for another shape cannot be changed by hand in the editor; only the original can.

## 2026-12-26 (captions over drawn scenes)

- **Fixed: small captions stood on the phone of an app film and said the large words again.** The director was told they take the bottom fifth; on 9:16 they stand at 72 to 78 % of the height.
  It is told the true place for each shape now, and a scene that says every word itself may do without them (`captions: false`; "Captions in this scene" in the editor).
- Open: in wide app films the director still lifts nothing off the screen (in the upright one it did). It is taught, not forced.

## 2026-12-25 (app films)

- **Fixed: in every export a cut faded the old scene away under the new one** (whip, zoom, slide, glitch, and all others that move it), unlike the preview: the exporter queues animations, and
  our check of what a cut moves came too early.
- **Fixed: a video clip vanished at the first moment of a cut**; bare ground stood in its place. It plays on, or holds its last frame, until the cut is over.
- **Fixed: a look at a moment past a clip's last frame failed** in the quick browser.
- **Fixed: every export of a video with clips left their frames in the computer's Temp folder** (639 MB in one afternoon), and an uninstall did not remove them. They now lie in the
  render's own folder and go with it; an uninstall removes what older versions left.
- **Fixed: an upload that was cut off left an unnamed folder in Temp.** Every temporary folder is named `vt-tmp-` now; a start clears those older than two days, an uninstall all of them.
- **Fixed: a film of good drawn scenes was refused whole for single quotes in its HTML**, which cost the director five minutes.
- **Fixed: the notes on a handed-in script did not mention what was measured in its drawn scenes** (a line cut off at the edge stayed), and called moving scenes still.
- **Fixed: two lines of a tall face (Anek Bangla) well apart were called "drawn over each other"**: the check measures the letters now, not the font's box.
- **Fixed before release: on Linux the small browser had no 3D**, so a 3D scene could not be measured; found by the tests on GitHub.
- Open: a drawn scene is made for one shape; in another it is shown smaller until it is written again for it.
- Open: the stage's 3D was looked at on this computer's graphics card and in software drawing on Windows; Linux only through the tests on GitHub.

## 2026-12-25 (efficiency)

- **Fixed: every look at a frame took 11 to 13 seconds** (a director looks dozens of times), also with video clips and for drawn scenes; under a second now.
- **Fixed: an edit of an 11-minute film took over 2 seconds**, and its timeline stuttered while zooming.
- **Fixed: an engine ended from outside left its small browser's folder (1.8 MB) in Temp.** The next engine clears it.
- **Fixed before release: on Linux the small browser never started** (a plain `sh` cannot name a pipe above 9); GitHub's tests caught it.
- Open: a look at a 3D scene, an HDR clip or a clip with its own speed still takes the old way (11 to 13 s).
- Open: one look at the long film with the graphics card gave an error once and worked when repeated; cause unknown.

## 2026-12-25 (swift)

- **Fixed: the helper started Claude's and Codex's programs every 20 seconds, day and night**, only to see whether they are still signed in. Every 5 minutes now, and before a task.
- Open (building): a release fails at its last step (403, "not accessible by integration") when a push that changes `.github/workflows` lands while it is being built; seen once, the cause is the likely one, not proven. The waiting release then carries everything. Do not push workflow changes during a release.
- Open: an AppImage still uses the older helper, because the small one needs the app's files after the app is closed.
- **Fixed: every start took 7 seconds and more** before the editor was there (PLAN-RUST, "Swift").
- **Fixed: what the page remembered was lost at every start** ("Later" on the setup banner, the last video): it had a new address each time, and the old one's files stayed on the disk.
- **Fixed: "Loading…" for a third of a second at every page**, also when the page was already there.

## 2026-12-25 (the window)

- **Fixed: asking which AI is ready took 4 seconds** on Windows when no Ollama runs (every page load, the Assistant).
- **Fixed: the status numbers started `nvidia-smi` three times every 2 seconds.**
- **Fixed: a screen reader did not hear that a graphics card choice is waiting** in the new sidebar (never released).
- Open: `gpu_card.mjs` (in the OLD list): its "no banner" check needs a server whose setup is finished.

## 2026-12-24 (updates, the first start, films)

- **Fixed: scene pictures could be broken for a moment in an open editor.** The old ones were deleted while the page still pointed at them; they now stay until the set after that.
- **Fixed: the timeline's zoom slider had no name** for a screen reader.
- **Fixed: the uninstaller of 0.6.29 and before keeps all models and engines** ("Its folder was left in place because it could not be checked safely"). Update first, then uninstall.
- **Fixed: the installer sometimes crashed on a first install** without showing a window.
- **Fixed: with the small picture set the app thought it could not draw.**
- **Fixed: the picture AI stayed off after every restart of the app** and the Engines page showed "ConnectError: [WinError 10061]". It starts when a picture is needed.
- **Fixed: a finished film was thrown away when the director's time ran out** while it was still improving it; the automatic draft was exported instead.
- **Fixed: the uninstall could leave engines behind** that were installed in a folder of the person's own and still running, or whose paths were too long.
- **Fixed: a third of a second of empty frame before some elements** (entrances Glowing line and Corner brackets): their light was drawn inside the element that was still hidden. In every wide battery film.
- **Fixed: in a phone-sized window the inspector was 170 px wide** and its tab names lay over each other.
- **Fixed: the sliders of the Position tab were knobs without a track** in the right panel: too narrow a column.
- **Fixed: a helper that crashed while the app was open was not started again**, so after 90 seconds the video went to another AI.
- **Fixed: two blank frames at every plain cut** in films a director placed: an element that is simply there started with its word, 0.06 s after the scene.
- **Fixed: elements placed by hand ignored every change of scene**, in all films a director placed: they stayed solid and then vanished in one frame.
- **Fixed: an icon's code could stand on screen as words** (the small local model wrote one as a keyword).
- Open: films directed by the small local model (Gemma 4 E2B) score 36 to 61; it repeats the same refused change on every look.
- **Fixed: 0.6.24 and 0.6.25 could not start.** They cannot update themselves either: install the next version by hand over the old one; videos and models stay.
- **Fixed: "Failed to uninstall old application files".** A program under another name in the app's folder (the Claude part) kept files open; the installer only closed the app itself and tried again without saying so.
- **Fixed: the writing AI's check showed an empty answer** (Gemma spent its eight tokens on thinking).
- **Fixed: in a wide film the letters had to be far larger than needed**, so the director shrank its texts to a few words and lost the numbers.
- Open: a drawn figure has no lying pose of its own; drawn elements in a tall film are often small, with the bottom third empty (Bangla explainer).

## 2026-12-23 (long videos and updates)

- **Fixed: an update kept the old renderer packages.** The installer skipped them when the folder existed, even if the update brought newer versions (`packagesCurrent` in `server/desktop/bootstrap.js`).
- **Fixed: one pixel dissolve made a long film slow to open.** The animation library read each `path()` shape as units and laid the page out 5,600 times in a 4-minute film; the 11-minute one did not open within 40 s, now 3.5 s. A test keeps path shapes out of the timeline.
- **Fixed: every hidden scene and caption still cost time on every frame of the preview**, and a helper for off-screen markers, which we do not show, searched the whole page ten times a second (`leaveOut` in `vt.js`).
- Open, small: in an 11-minute film the timeline's zoom has 24% late frames, and an edit takes about 2 s to rebuild.

## 2026-12-23 (memory)

- **Fixed: the server kept 2.3 GB of memory and 1.1 GB of the graphics card after its first job, for as long as it ran** (`vt/heavy.py`). Seven of the model holders (script aligner, cut-out, lettering, cloned voice among them) had never been let go at all.
- **Fixed: Stop did nothing while a model was loading**; the job went on until the library came back.

## 2026-12-23 (new kinds of video)

- **Fixed: with Pop captions in a film style the word being spoken vanished.** Those styles have no highlight box, and its colour, "transparent", was used for the word. It now takes the first of the style's colours that can be read on the dark plate.
- Known limits: the lines of a formula arrive at an even pace while it is on screen, not on chosen words; the beat of a song is found as one steady tempo, so a song that speeds up drifts; the words of a song come from speech recognition, which is weaker on singing (paste the lyrics as the script that was read).

## 2026-12-22 (the last film styles)

- **Closed: the style descriptions adapted from CC BY-NC documents** (found 2026-12-05). All 66 are in our own words now; the adapted files are gone.
- Known limits: Point Cloud Survey turns light and dark around, so a picture taken at night comes out mostly bright; the scenes behind the words do not move by themselves.

## 2026-12-22 (words behind a person)

- **Fixed: words, pictures and graphics added over a plain talking-head stretch were missing from the exported film** when the fast export was used (most of the video is the speaker with nothing on it). Seen only in the film, not in the editor. Films exported before this need a new export.
- Open, small: the cut-out waits its turn behind other jobs, so it can take minutes while a clip or an export is being made.

## 2026-12-22 (Codex in the Assistant)

- **Fixed: an assistant was never told why a tool refused.** The tools library (mcp 2.3) replaces the words of every exception but its own with
  "Error executing tool x". Codex left out `at_word`, learned nothing and gave up; Claude had the same. `tool()` in `vt/mcp/server.py` passes the reason on.
- **Fixed 2026-12-22 (typed failures switched on):** a Codex refusal that arrives as plain text (a model the account lost, some service errors) showed as a reply, not as an error with **Try again**.

## 2026-12-13 (uninstall)

- **Fixed: Claude planned the video and the local AI was asked to review it.** 2026-12-13, Kunming rerun: Claude on this PC's sign-in
  check (30 s) failed under load, so the review went to the first AI left, the local one, listed as ready though Ollama was not installed;
  every look failed. The review now goes to whoever planned the video, and the local AI is ready only if it answers or can start.
- **Fixed: a review that ran out of time started over.** Claude reached 28 of 44 scenes in 30 minutes; the fallback began at s1 again.
- **Fixed: one dead online voice stopped the whole video.** 2026-12-13, Kunming script: bn-BD-PradeepNeural and bn-BD-NabanitaNeural
  returned no audio ("NoAudioReceived") while the internet and the Indian Bangla voices worked; the error blamed the connection. Now a
  voice that fails on its first sentence is replaced for the whole script by one of the same language and gender, and the report says so.
- **Fixed: uninstalling left Video Tool all over the computer.** Models and engines in folders chosen in setup, Ollama's keys in the home
  folder, the renderer's browser cache, the Video Tool tools in Claude Code / Codex / Claude Desktop (an assistant then fails to start
  them), login tasks, update caches and temporary folders all stayed. Now recorded where they are made and removed by `vt uninstall`,
  which both uninstallers run. Still to check on a real install (PLAN-UNINSTALL U5).

## 2026-12-06 (style films: Explainer, Chalkboard and Caption News judged)

- **Fixed: the director's kept fact stayed in the person's list because it was quoted loosely.** Round 5 (Claude, agent mode): "element 1
  (quote) text is…" did not match "element 1 (quote)'s text is…". Matching now ignores punctuation and small wording differences.
- **Fixed: "the words cannot be seen" when only a quote mark could not be.** The highlight sweep left the quote's decorative mark and its
  left border in the accent on the accent block (stray yellow tabs). The fact now quotes the text it means; the sweep fades the mark and
  clears the border.
- **Caption News round 5 (Claude, after its own review):** clean and readable; the director fixed s9 and s11 itself. Left: "HABITS" shown
  twice in s1 (title and caption at once), a doubled tick in s9's compare card. Taste calls for the director; to watch in the next films.
- **Fixed: words the colour of the block behind them (an "empty card"), and nothing measured it.** Caption News round 4, contact sheet:
  s5#3 and s8#2 looked like plain yellow boxes. They were keywords whose highlight sweep left the word yellow on its yellow block. The sweep
  now inks the word with `--accent-on`, and the measurement says "the words cannot be seen" when a box behind text matches it. Same film: a laundry-basket icon stands for "heat", s7's numbers read "1000 hundred".
- **Fixed: a scene shown in several parts was reviewed as one.** The loop keyed its state by scene, so the director of a two- or three-part
  scene was asked about it two or three times a look, each answer judged against another part's frame. State is per part now.
- **Local director (gemma4:e2b) did not converge.** In its first loop it never said finished, repeated actions and redrew pictures from what
  it saw. Guided mode (PLAN-AGENTIC phase B) now refuses those answers and closes a scene after two looks without progress; to be measured
  again, also with gemma4:e4b.
- **Changed: the director fixes its own cut in a loop (PLAN-SELF-FIX).** Faults the director could not fix came back to a person every
  round: it had one look, one revision and three moves, and never saw what its change did. Now each scene stays open until the director
  says finished and the measurements agree, up to four looks. It has six tools (set, remove, focus, redraw, look, keep), and each answers
  "done" or "refused, do this instead". A fact it keeps on purpose is not listed for the person. A usage limit pauses the loop. Not yet run
  on a real film (Claude's limit until it resets; gemma 4 next).
- **Fixed: the director's fixes were dropped without a word.** Round 4, Data Storytelling (Claude): the director saw "the compare card
  covers most of the big number" and moved both, writing the fields beside the element number instead of under `set`. The review read only
  `set`, so nothing changed and nothing was reported; the overlap stayed in both formats. Both ways are read now, a field the element does
  not have is refused alone (the move still happens), and a change that sets nothing is reported. Round 4's films were made before this fix.
- **Mixed round 4 (Claude):** good content in a cheerful sticker look. In 16:9 the "Battery University tests" title lands on the list
  before it; in 9:16 the "Most new phones have one" label is faded. Caption News, Stick and Chalkboard of round 4 were made by the local AI
  (Claude's limit again, 15:20): not judged; the batch was stopped and they are remade in round 5 with Emoji.
- **Emoji round 4 (Claude):** clear and friendly in 16:9 (one big emoji and one keyword per beat, real numbers). In 9:16 three faults:
  the "Battery" title runs off the right edge over the phone, the "old rule" label sits under the beaker, "Battery University's" is an empty
  frame. Made before the review fix (the director's revisions were dropped); to be remade with every fix to see what the revision repairs.
- **Cel Anime 80s round 4 (Claude):** no TV sets now; one heroine in a yellow jacket carries the film through neon rooms, a rain street,
  a lab. Fixed: a wide crop framed a small glowing figure above a burning phone (the subject outline joined both); only parts at least half
  the size of the largest count now. The heroine is drawn twice side by side in one picture (the picture model).
- **Ink Wash round 4 (Claude): the best film so far.** One monk carries every scene (path, desk, car, bed), the ink look holds, seals are
  quiet. Fixed: in 16:9 the tall painting was shown whole, a strip a seventh of the frame wide in empty paper; it is now a 4:3 sheet cut
  around its subject (the new head focus) and feathered into the paper, about four times the area.
- **Kino Montage round 4 (Claude):** a real poster language (red slabs, tilted labels, condensed capitals), but no photographs at all and
  three moments of bare paper (s8 opened on the caption alone for 3 s). The director was told and answered twice: once with a valid earlier
  word, once with `arrive`, a cartoon character's field, which a compare card refuses. The empty-opening fact now names the scene's first
  word ("set its at_word to w99, Stop").
- **Fixed 2026-12-22 (`clearPlaced` in vt.js: the automatic group moves into the room beside a placed element it collides with): a placed element and the automatic layout did not know about each other.** Same film, s7: the director placed the big number by
  hand on a frame where the icon had not arrived yet; the stack then centred the icon right under it. The guard reports it to the
  director ("element 0 covers 79% of element 1"), but the one revision was already used. Glass Product round 4 has the same in its last scene (a "no" icon on
  the "Same phone" title, both formats); otherwise it reads premium and calm (frosted cards, chrome type, the frosted wipe).
- **Fixed: wide films cut the heads off.** Pictures are made once in the project's shape (9:16) and cropped for 16:9. Every Reel scene
  stored its own crop focus as 0.5 (the default), which overrode the picture's, so the crop took the middle third: in 16:9 nearly every head
  was cut at the top. The picture's own focus was poor too for drawings (the face finder misses drawn faces; the detail estimate landed on
  the desk). Now: a scene's focus is unset unless someone sets it; a picture's focus comes from the cut-out model's outline of the subject
  (centred when it fits the crop, else its top, the head, about 38 % down the frame); the slow camera zoom grows from that point instead of
  the frame's middle. Checked on the Reel re-composed: every face in the wide film is whole. Photos with a face the face finder sees keep
  the face as focus. Faces are still blank (no eyes or mouth) in a few Reel pictures; that is the picture model.
- **Fixed: Cel Anime 80s painted an old TV in 13 of 16 pictures.** The style's summary says "played on an old television"; the picture
  prompt dropped clauses about how the film is played. Picture prompts also said "vertical composition" in wide projects: they follow the
  project's shape now.
- **Fixed: Data Storytelling captions lost the emphasis word** ("and ___ percent"): paper captions paint it in the highlight background
  colour, which the theme left transparent.
- **Glass Product: the director's wipe was a flat bright-blue slab** sweeping across; under the glass look it is a frosted pane now.
- **Round 3 judged.** Reel (Claude): one narrator held across every scene (the one-narrator teaching works), a calm pencil world. Ink Wash
  (local AI): a real ink painting look, seals and pale far mountains; the picture sits high with empty paper below in 9:16, captions small.
  Data Storytelling, Glass Product, Kino Montage, Chalkboard, Caption News, Stick, Emoji, Mixed (local AI: Claude's limit was reached after
  the Reel): the same thin plan in every style (a steps list, "600 lasts / 1000 hundred" cards, "Not care"), no pictures in Kino Montage.
  These are the local director's content, not the styles: remake with Claude (round 4) before judging the styles' craft.

- **Fixed: a Reel directed by Claude hung for good.** Every pipeline stage held a process-wide "cpu" lock; the plan stage held it while it
  waited for Claude, and every module Claude called to make that plan needed "cpu" too, so each waited until its call timed out (six calls,
  five minutes each, round 3). "cpu" is shared now; only devices (the graphics card, ComfyUI) are one at a time.

- **Cartoon, round 2 (Claude), judged.** Far better than round 1's static figure: the place changes with the story (room, office, garden,
  street), props and speech bubbles arrive on their words, the close is a cheering figure. Faults: one narrator was drawn as four different
  people in turn (taught now: one voice is one character, others appear beside them); in 9:16 "Far faster" and a fire sat on the man's face at
  42 s and the 0% card on the woman's head at 8 s (the review measures face cover, so the director let it pass; watch round 3); "Two things
  wear it out" in yellow on the sky is hard to read; the last bubble "Same phone!" overlaps the closing line.

- **Fixed 2026-12-22 (`vt/follow.py`: the view moves in to twice the size and follows the action; "Whole screen" in the inspector switches it off): a landscape screen recording in a portrait video was too small to read** (Living Screencast, 9:16: the whole 16:9 window is a strip
  across the middle). An editor would crop to where the action is and follow it (the cursor, the part of the screen that changes). Needs a
  follow-the-action crop for protected recordings; the protection keeps the whole screen today.
- **Minor: speech recognition doubled a word and dropped two** on the Kokoro battery narration ("how much it It matters", "A cell" missing),
  so the caption reads "it It matters." Only seen on a recording without a script.

- **Fixed: Reel by name failed with "theme 'auto' not found"** (round 2). Only the classic plan turned "auto" into a real theme; the reel
  plan does it too now. Round 2's Reel is to be made again once the batch server is restarted.
- **Fixed: a film style's picture words told the model about capitals, numbers and cuts** (Kino Montage), which it would paint as lettering.
- **Fixed (`prompt_for` in vt/reel/style.py): picture prompts always said "vertical composition"**, also for a 16:9 film (vt/reel/style.py). Check whether landscape reels crop badly.

- **Fixed: a title "settled" to 2.8x and ran off a landscape frame.** The no-empty-frame layout runs at 0 s, where an entrance shows its start
  (the Slam begins at 2.8x); it read that as the element's size, so when the second element arrived the first grew to 2.8x instead of its own
  size. Any style whose first element scales in was hit (Kino Montage check, battery film, 16:9 at 22 s). It now uses the resting size.
- **Fixed: on a paper or board ground the old scene stayed under the new one.** Scenes are see-through over the style's ground, and a style's
  own transition kept the old scene for at least 0.6 s: a Wipe showed both scenes at once ("Roughly double" on top of "HEAT"), a Beat cut was no
  cut. A wipe now takes the old scene off with the same edge; a cut-like recipe hides it at the cut.
- **Fixed: a plain fade between two scenes on paper double-exposed the cards** (Kino at 43.2 s: HEAT under the comparison). With no picture
  behind either scene, the old one now leaves in the first half of the fade (a dip, ~0.1 s of faint overlap).

- **Scenes opened on an empty frame for 2-3 s.** The director brings an element in on the word it is about; when that word comes late in the
  sentence (a number), the frame shows only the caption until then (Chalkboard 3.0 s at 33.6 s, Caption News 2.6 s at 27.6 s and 3.0 s at 33.6 s).
  The review looks at each scene once it is full, so it never saw this. Now a frame fact (a problem the revision acts on); the director decides the
  fix. Watch in the next round whether Claude acts on it.
- **Elements small and scattered in 9:16** (Explainer and Chalkboard retention 30-48 portrait vs 48-54 landscape; Caption News kept every element at
  scale 1.0 with the upper two thirds of the frame mostly black). Planner rules and a frame fact were added (105526d) but the batch server was started
  before them; the next round shows whether they work. High.
- **Caption News was 60 s of text on black.** Our own style text said "plain black where there are no photos", and this PC has no stock key. Reworded:
  a real-looking photo behind most beats (stock or made here), black only behind a fact card. Fixed; re-check in the next round.
- **The wipe on the chalkboard was a full-height slab of orange.** The general wipe is a sheet of accent colour; on the board it is now the eraser
  (board colour, dusty edge). Closed.
- **16:9 reused the director's 9:16 positions unseen.** The director places elements (x, y, scale) in the project's format and reviews only that
  one; in the Infographic film the same fractions in 16:9 put labels on each other in most scenes. Now another format lays such an element out
  itself; a person's own placement still holds everywhere. Closed (re-composed 16:9 has no overlaps).
- **A mosaic cut and a bar chart looked broken** (flat tiles over a striped ground for 0.6 s; "300-500600-1000" run together). Closed.
- **The review blanked two Story scenes** (round 2, Claude). Facts called a full-frame tint "95 % outside the frame, covers 100 % of the car";
  Claude removed that one item, but `apply_changes` ignored `item` on a removal and dropped the whole story element: 8 s of blank paper where
  Claude had drawn a street with a car and fire, and an office with a desk and cup. Fixed (805513a); the round-2 server still ran the old
  review code, so the Story film keeps the gap until it is remade. Closed.
- **Every count-up was lost in directed films.** Hand-placed elements never got their style move (fx), and a range counted only its first
  number. Fixed (01506b1). Closed.
- **Story and Reel sent by name were dropped.** `/api/projects/from-script` (and the upload and link routes) knew only the Video Script kinds;
  kind story or reel was ignored without a word, so both films were explainers. Story and Reel now set the look, an unknown kind is refused. Closed.
- **Claude's usage limit ran out mid-batch** (about 02:20): Emoji, Cartoon, Story, Reel and Mixed were directed by the local AI, and the app said
  so on each project (ai_notice). Good behaviour; it also showed the local AI's plans again: Story/Reel/Mixed near-identical ("600 lasts / 1000
  hundred", a fairy for "myth"), Cartoon one figure standing still for 60 s with no content. Local plan quality stays High (see 2026-12-05).
- **Sanity frames fought each other in character scenes.** "Covers the body" and "small and empty" pushed a stick film's facts to the top edge.
  "Small and empty" is no longer said of a frame with a character on it. Closed.
- **Stick: the same figure beside a blank sign for 60 s.** Claude gave the set a sign and never wrote on it (the sign shows words only
  through `write_board`); the facts sat at the very top of the portrait frame, some cut off, and "3 habits" lay over the 80 % ring. Taught in the
  stick vocabulary (7b8da09); the cut-off and overlap are already frame facts, so check whether the review acted on them. Medium.
- **"Myth" draws a fairy emoji** (Infographic and the local-AI Explainer alike): the picture search takes the word literally. Low; the director
  should pick a picture for the idea (a crossed-out rule), not the word.
- **Caption lines broke mid-phrase** ("three hundred | to five", "twenty | percent"). Number phrases are kept together; about 4 weak breaks of 7 remain
  ("a deep | drain is stress"). Low.

## 2026-12-05 (style films: one 60 s narration, real models on this PC)

- **Claude on the laptop was listed as ready on a server that could not give it tools.** A scratch server bound to 127.0.0.1 does not start
  its MCP tools, yet `/api/directors` listed Claude on the laptop as ready; the director session ended after one turn with no plan and the video
  quietly fell back to the local AI ("did not submit a valid plan"). Fixed: the row is ready only when the server offers the tools and says why
  otherwise (`serve.mcp_ready`, tests/test_director_choice.py). Test servers on 127.0.0.1 need `VT_LOCAL_MCP=1`. Closed.
- **The local AI's (gemma 4 e4b) explainer plan was weak** (scratch project 2026-12-05-battery-habits-explainer): number cards built from sentence
  fragments ("600 lasts / 1000 hundred"), a numbered list of fragments ("For lithium ion / Deep drain is stress / Not care"), bars labelled "· / full",
  emoji that miss ("myth" = an elf woman, "desk" = a book, "Same" = a boy in a cap), the same picture held 6.5-8.5 s, and in 9:16 the lower 60 %
  empty for up to 16 s; tiny caption pills. The frame check (gemma looking at frames) said "looks right" to all of it. High: this is what people
  without Claude get. Open; teach the local planner (cards only from whole facts with their unit) and the frame check (empty space, labels that are
  not words).
- **A glossary entry from an old test turned every "Your" into "Yourx"** in the scratch data (c2-data/glossary.json). Not a product bug; cleared.
  The glossary applies to every project on the server, so one wrong entry spoils every video: the glossary page should show recent entries
  prominently. Low.
- **No stock-footage key anywhere on this PC** (Pexels / Pixabay): the footage styles (Footage and graphics, Caption News) are tested with drawn
  pictures and generated clips instead. The owner may add a free Pexels key. Note.

## 2026-12-05 (W7.3 regression, fixed)

- **The palette's pane titles broke Ctrl+L for the Director.** W7.3 (dce4818) made the palette's titles follow which panes were open, so the editor's command list was rebuilt on every pane change; in a plain browser Ctrl+L then made no Director pill (e2e/assistant-agent.mjs 33/35). Found while rehearsing the nightly browser job. Fixed: fixed titles ("Show or hide the timeline"), no dependency on the panes; assistant-agent 35/35, workbench 25/25. Lesson: run e2e/assistant-agent.mjs after any change to the editor's keys or commands. Deeper cause found the same day: Ctrl+L's reference was a one-off event sent 250 ms later, lost when the lazily loaded chat was not mounted yet (first open, slow machine, a busier render). Fixed for good: `src/assistant/pending.ts` keeps it until the chat takes it; closed.

## 2026-12-05 (PLAN-RUST R1a)

- **Letting go of models per worker crashed the test run.** The first R1a version let each job worker drop the cached models after its own idle spell; the full Python suite ended in a Windows access violation (exit 139, inside a JSON write on the main thread). Without the change the suite passed (2083 passed). Fixed by counting idle for the whole server (`vt/idle.py`: models go only when no job runs anywhere and the last ended 3 minutes ago; letting go holds a lock that a starting job waits on). With the fix the full suite passed (2088 passed, no crash). Closed.

## 2026-12-05 (W11.2)

- **Scrubbing the playhead on the timeline is slower than the target.** e2e/perf_timeline.mjs on c2-mix: p95 33 ms per scrub step (target 25), 17 long tasks, the longest 76 ms. Zoom and scroll are within target. Medium. Closed 2026-12-23.
- **A test script once started a real Director job.** A trial script sent a chat message without stubbing `**/director/chat**`; it was cancelled and the sample put back. Any script that types into the Director chat must stub that route. Process note, closed.
- Not on the new timeline: dragging across the narration to pick a range (split at both ends instead) and dragging a narration edge back over a cut (double-click the cut mark instead). Low; the owner may want them back.

## 2026-12-05 (W10.2)

- **A drawn shot's title runs over its picture.** In the scratch project c6-shot, scene 2 (a shot Claude drew), the words "Always-on display" cross the battery's body (docs/dev/shots/w10-2-assistant-light.png). The editor shows the shot as it is; this is the shot's own layout. Per the "AI directs" rule the fix is teaching the shot-drawing prompt to keep text off the main drawing (and the frame check to flag overlapping text), not code that moves it. Open.

## 2026-12-04 (W8.6)

- **Short windows give the timeline too much.** At 1280×720 the timeline takes about 300 of 720 px and the picture is ~290 px tall (docs/dev/shots/w8-6-1280-editor-dark.png). Apple principle "the picture first": the default timeline height should follow the window height. **Fixed 2026-12-04:** until the person drags a divider, the timeline is 35% of the window height (160–300 px; `defaultTimelineHeight` in dock.ts), so 1280×720 gives it 238 px and the picture ~350 px; 900 px and taller windows keep 300. "Reset panel sizes" in the Edit menu now resets these panes (it reset sizes nothing used any more).
- **e2e/context.mjs "the panel shows the topic" fails now and then.** It works on the shared c2-mix project, so another suite's edit can be in its way; it passes on rerun (twice in a row on 2026-12-04). Give it its own copy of the project. Open.
- **e2e/stick.mjs needs a stick-figure project**: run it with `VT_PROJECT=e2e-stick` on the scratch server (c2-mix has no characters section, so it times out). Not a bug; written down so nobody chases it.

## 2026-12-03 (the Director and the person's timeline edits)
- **Two automatic looks give unreadable captions** (e2e/contrast.mjs on c2-mix: auto-026-10-31-lab-mixed-wide and auto-026-11-22-ui-upload-test,
  caption words 1.13:1 on their background). The automatic look maker should check caption text against its background (3:1 at least) before
  saving a look. Both looks are in the scratch data; whether the installed app's own automatic looks do this too is not known.
- **(fixed 2026-12-04 in W11.3: clips and chips on the --clip-* tokens with white words, locked lanes striped instead of faded; axe finds nothing on the editor in either theme) Timeline colours below 4.5:1** (axe on the editor, light theme): the narration track's chip (white on #b8650f, 4.28:1; its 9 px name 3.54:1)
  and the caption clips' text (#3d3d3d on #b88bcf, 3.94:1). For W11.3, which restyles the timeline to the --clip-* tokens.
- **(fixed 2026-12-04: deleting a project cancels its queued and running chores, so a queued thumbnail job never starts on a deleted project; ownCopy's cleanup may take its full 20 tries, 180 s, not 40 s. Five suites back to back left no copy) A test copy can outlive its suite:** after the suites ran back to back, one copy of c2-mix was still there (deleted by hand). Probably the
  delete was refused for 30 s while a job (thumbnails) ran for the copy. ownCopy's cleanup could cancel the copy's jobs first. Minor.
- **(fixed 2026-12-03: change events held while the person typed were delivered together, so the agent's step was recorded from a plan still reloading, and the Undo button could run before the step was recorded. The agent step now waits for a reload under way and records the plan the server sent; Undo waits for it; detail handlers run before the reload starts. agent-toast 6/6 runs) Flaky: the inspector's Undo after an agent change** (e2e/agent-toast.mjs "its Undo takes the change back", 2 of 4 runs: "4 -> 5" once,
  "4 -> 3" once). The editor records the plan on screen (planRef) as the step before an agent change; when the agent's change arrives before
  the editor has reloaded from the previous edit (here the Ctrl+Z just before), the recorded plan is not the one the agent changed. Fix idea:
  the change event carries the plan's revision, and an agent step is recorded only against the plan of the revision before it (or the server
  keeps the plan before each MCP write, which it already writes to scenes.prev.json, and the editor's Undo restores that).
- **(fixed 2026-12-03) A delete that could not finish hid the project:** project.json went early, so the project vanished while its folder stayed
  and deleting again said "not found". remove_folder now removes project.json last.
- **(fixed 2026-12-03) A deleted project's folder came back** holding only `thumbs/`: a thumbnail job still drawing when the project was deleted made
  it again (two left by test copies). It now notices the project is gone and leaves nothing.
- **(fixed 2026-12-03) A Director request undid the person's timeline edits.** The Director works from its last Video Script; scenes edited or
  removed on the timeline since were brought back as the script had them (seen with Claude on a copy of c2-mix: one tone asked for, all 7 scenes
  replaced, a removed scene back). Now the prompt shows the scenes changed since the script as they are on screen and says to keep them; the
  repair keeps each scene's own id (it numbered them all again, so every scene looked changed); a scene keeps a shot the video already has (the
  repair dropped it because the chat did not say which shots exist); the reply counts only what shows. Same request after: only that scene changed.
- **(fixed 2026-12-03: vt/script/keep.py carries every hand setting (start; an element's place, size, turn, see-through, transform, motion points, Design looks, times, entrance, `edited`) onto the same scene and element after a Director answer; with Claude only the asked-for tone changed, nothing else) Left:** an element's `edited` mark and a scene's exact `start` are not in the script format, so after a Director answer they are gone (the
  timings come back from the beats within 0.01 s; the composer then treats the scene as directed, not edited). A scene the person moved far from
  its sentences would lose that move.

## 2026-11-22 (C7)
- **First picture is slow with the card cold:** `make_picture` took 42 s the first time (model load), 12 to 14 s after. Fine, but the agent should be told to wait. (C7)
- **Kokoro warns "words count mismatch on 100% of the lines"** for a one-sentence test; word timing may be rough for agent speech. (C7, minor)
- **(fixed 2026-11-22: speak adds the line to the media bin as a sound, for a layer's audio track) Media bin holds pictures and clips only**, so `speak` saves a WAV under `agent_audio/` that no scene can use yet. Needs a place in the bin or a voice-over slot. (C7)
- **Fixed 2026-12-22: Codex** was not found although the ChatGPT app brings one (`%LOCALAPPDATA%\OpenAI\Codex\bin\<version>\codex.exe`).

## Carried over
- gemma4:e2b cannot write valid shots (they get dropped with a note); Claude can.
- Video quality: text clipped ("outdoo|"), a tiny icon, empty stretches, stick figures overlapping (PLAN-PERFECT).
- cuDNN crash that stops the server now and then (F1); the server manager does not restart a crashed server.
- The Claude Code tab has a model chooser (fake-agent test only; the real adapter has not been tried with each model); it has not been tried on a rebuilt installer (W12.6).
- Studio reloads after the agent turn ends, not live while it edits (W14).
- Clips (FramePack, Wan 2.2 5B) and the voices Chatterbox, Qwen3-TTS, OmniVoice and Bangla are not measured yet (C7).

## 2026-11-22 (C8)
- **"Open in VS Code" opens the agent folder only.** Claude Code inside VS Code has no Video Tool tools there, because giving it the server key means writing the key to a file. Needs the small VS Code extension (C8 rest) so the key stays in the app.
- **Chatterbox Turbo is far too slow here:** about 17 s of work for each second of speech (56 s for 3.2 s) on this laptop, on the card or the processor alike. A 1-minute video would take ~17 minutes. Look at whether the ONNX run really uses the card (probably the CPU build of onnxruntime), or use it only for short lines. (C7)
- **Qwen3-TTS, OmniVoice, Bangla voices** are not installed or measured; each needs a model download and an engine recipe that does not exist yet. (C7)
- **(2026-12-03: the decision is now server-control.afterExit with a test: the server's own restart, 3 crash restarts in 10 minutes then a stop that says so, a normal stop. Killing the live installed server to watch it was refused by the permission check; try it when the owner allows) Server restart after a crash (F1) is written but not tried live:** `server/desktop/main.js` now starts the server again after an unexpected nonzero exit (3 times in 10 minutes at most). It is only syntax-checked; it needs a test that kills the server on purpose on a rebuilt Server app.
- **(2026-12-03: every save's event says who: `person` for the person's saves, `director` for the director's jobs, as the watcher sends it; the editor shows the director's changes like an assistant's. Refetching only the changed scenes is not needed: the 137-scene talk reloads in about 200 ms, 600 KB. Undo of an agent change made while the editor was closed: done 2026-12-03, a notice with Undo and Keep (vt/agent_undo.py, e2e/away-change.mjs 8/8)) W14 is half done:** the change event names scenes and who (only when the MCP server acted in the last 4 s), the Studio toasts it. Done since: glow, waiting while the person edits, selection kept (6/6). Still missing: the event from every save, `by` for person and director, refetching only the changed scenes. Ctrl+Z now undoes an agent change (7/7), but only changes made while the editor is open.
- ~~Real Claude Code asking for a picture and speech~~ done 2026-11-22 (5/5) with a loopback test server (`VT_LOCAL_MCP=1`). Note: Claude reused a cached picture on the second run, by design (same prompt, same picture).
- **VS Code extension (`client/vscode/`) is written but never run inside VS Code** (only its helper functions are tested, `node client/vscode/test.js`). It is not packaged or published; to try it: open VS Code with `--extensionDevelopmentPath=client/vscode`. It cannot write shots, only preview them; live "edits in VS Code show in the app" (C8 check) is not built.
- **(2026-12-03: Shift-drag on the New timeline's ruler works too, and a clip's menu has "Ask the assistant about this" (scene, element or the clip's stretch); e2e/occ_ask_range.mjs 9/9. The Director gets the picture under a region too (tried with Claude). Drag-in: a scene row dragged into either message box, and the media bin's "Ask the assistant about this" (the bin is a dialog, so no drag from it); e2e/ask-drag.mjs 6/6. W13.3 done) Pointing (W13):** Ctrl+L, a scene's menu and Alt-drag on the picture work (2026-11-22). The picture under a region goes to Claude Code too. Shift-drag on the Classic ruler works too. Still missing: timeline clip menus, the same on the New timeline's ruler, drag-in, and the picture for the Director (it takes no pictures). (W13.3)
- **(fixed 2026-12-03: the 12 suites that edit a sample (`e2e/common.mjs` `ownCopy`) work on their own copy, deleted when the suite ends; VT_SHARED=1 for the old way; hf-canvas and undo-while-saving pass run together) Test projects are shared between suites:** the browser suites edit the same scratch project (c2-mix), so a suite run at the same time as another sees scenes merged or moved. Give each suite its own copy of the project.
- **(checked 2026-11-22: 4,000 text pairs of new auto themes are all 4.69:1 or better; a test guards it; old saved themes can still be bad) An old auto theme has unreadable text** (`auto-026-10-31-lab-mixed-wide`, 1.14:1 contrast), found by e2e contrast. Check that new auto themes can never be saved below 3:1. The contrast suite also takes too long over 90+ saved themes.
- **(explained 2026-12-03, on a quiet machine: the voice clip followed the pointer exactly, step by step, until it reached its shortest length (0.05 s); the sample's clip is about 100 px wide and the test dragged 128 px. The test drags no further than the clip can go: 13/13) timeline3 drag lag (28 to 56 px)** seen while the machine was busy; re-run on a quiet machine.
- **(correction 2026-11-22: the real cause on the scratch runs was `cublas64_12.dll` missing: the workbench Python environment has the processor-only torch, which does not ship CUDA 12 cuBLAS, so CTranslate2 falls back to the processor. The installed server has the CUDA build. free_card still helps when a card is busy. Next: measure on the installed server) Speech recognition ran on the processor** for the 16.5-minute talk (about 40 minutes and counting) while ComfyUI held 5 GB of the card. The pipeline should ask ComfyUI to free the card first (gen.free_memory exists), as the language model does.
- **Clips on a 6 GB card are possible but very slow:** Wan 2.2 TI2V 5B (Q4) made a 2 s 640x352 clip in 22.6 minutes (machine busy with speech recognition). Re-time on a quiet machine; try fewer steps (a 4-step distilled LoRA) before offering clips on small cards. FramePack not tried. (C7)
- **(fixed 2026-11-22) A-roll failed when the project is on another drive than the system temp folder** (WinError 17 moving C: temp to E:). Now built in a temp folder inside the project.
- **gemma4:e2b reads a long talk badly** (C10 outline): it skipped the lists when they were optional, took the seconds on each line for sentence numbers, and from run to run found 2 to 13 examples. Fixed what is ours (required lists first, no times on lines, a limit of 15 sentences per example with one retry). gemma4:e4b on the same talk: 17 good examples over the whole 14 minutes in 114 s. The outline should prefer e4b when it fits the card.

## 2026-11-22 (C10, the owner's 16.5-minute talk, local AI directing)
Result: all 17 examples the reader found got B-roll (10 pictures drawn on this laptop + designed graphics), 1 B-roll scene outside an example, opening and close on the speaker. Sheet: `docs/dev/spikes/html-shot/c10-owner-talk-sheet.png`. Problems seen:
- **(fixed 2026-11-22: aroll.keep_screen_clear, last step before saving; 94 scenes cleared on the owner's talk) A slide recording is treated as a talking head.** The talk is a screen recording of slides; the speaker scenes put stickers and words over the slides ("box" over the problem statement, "Robotics" over the logo). Detect a slide/screen recording (the `recording_edit` "screen" path already protects the picture) and never cover it.
- **Random keywords over pictures** from the local planner: "avoidance" over the beetle, "-star", "inside"; a bar chart labelled "4 / 10 version version". The local picture planner's word picks need teaching (PLAN-PERFECT).
- **(fixed 2026-12-03: every drawn picture is checked for lettering by a 4.7 MB text finder (PP-OCRv4 detector, Apache 2.0, on the processor, about 0.13 s); one with lettering its prompt did not ask for is drawn once more with another seed and the cleaner one kept. On the talk's 17 pictures it flagged the 3 with words and none of the 13 without; small axis numbers are missed) A generated picture has garbled lettering** ("RRRUSTIER") despite "no text" in the prompt; FLUX.2 Klein draws words anyway. Try a negative prompt or a checker that rejects pictures with text.
- **(explained 2026-12-03: those runs used the processor-only test environment; the installed server has the CUDA build of torch and uses the RTX 4050. Measured there: the sound tagger does 5 minutes of audio in 14.6 s, about 0.8 min for 16 min of audio, after a 28 s model load. Re-time speech recognition and planning on the installed server with a real recording when the owner asks) Slow on this laptop:** speech recognition 28 min (processor), sounds 16 min, planning about 11 min, 10 pictures about 6 min. The sounds step (16 min for 16 min of audio) needs a look.
- Claude directing this talk has not been tried yet (C10 check).
- **A 14-minute video takes about 2 hours to render on this laptop** (draft quality, 16:9: 25,500 frames captured in Chrome at about 3.5 frames a second). A long talk that is mostly the speaker's own picture should not capture every frame in the browser: render the A-roll stretches straight from the video with ffmpeg (captions burned) and only capture the B-roll scenes.
- **C10 with Claude directing (Claude Code on this PC, "claude-server"):** 137 scenes, 35 B-roll, none outside the examples, 16 of 17 examples covered, opening and close on the speaker; 38 minutes. Claude wrote no code-native shots for this talk. Frames not yet looked at: the snapshot timed out while the other render was capturing (Chrome busy).
- **Watched the finished local-AI video of the owner's talk** (`docs/dev/spikes/html-shot/c10-owner-talk-final.png`, one frame a minute): slides clear, captions readable. Two faults, fixed in code after the render (not yet re-rendered): a scene of one huge word on an empty background ("around"), and huge leftover words over drawn pictures ("photo", "inflation"). Render time is plan step C11.
- **C11 fast render:** the owner's 14-minute talk now renders in 15.6 minutes instead of 2 h 15 m (vt/render/fast.py; all designed stretches in one render). Left: (a) still above the 15-minute target: most of the time is 25 designed stretches each starting their own browsers; start the browsers once for all of them (one page playing every designed stretch back to back; video elements need one copy per stretch); (b) (fixed 2026-12-02: each scene's band is laid over its cut stretch, fading in at the scene's start; a panel band, which blurs, is drawn by the renderer) the soft dark band the full render puts under captions over the A-roll (scrim) is not drawn on the cut stretches; (c) (fixed 2026-12-03: one caption picture per change within a line, so words appearing one by one, the spoken word lit, and highlight pills show on the cut stretches; left: the 0.12 to 0.2 s motion of each change is a step, and a word-by-word style takes about one picture per word instead of one per line, so its caption pictures take longer to capture) the caption reveal animation is not on the cut stretches (each line appears whole).
- **A page's size slows every frame of a normal render too:** a 5.8 s stretch took 220 s from the full page and 25 s from a page holding only that stretch. The usual render of any long video would gain from drawing it in pruned chunks as well.
- **(fixed 2026-11-22) Speech recognition hung for ever when CUDA cuBLAS was missing:** CTranslate2 built the model on the card and then waited in its first encode (py-spy: `WhisperModel.encode`, 0% processor), so the processor fallback never ran. `stages/asr.py cuda_libraries_load()` now checks that cublas64_12.dll loads before choosing the card (the installed server's environment: still uses the card).
- **(fixed 2026-11-22) A video failed at "compose" with Permission denied on `.module_cache.json`:** the module workspace replaced files with no retry; Windows refuses while anything reads the file at that instant. It now retries like `write_json`.
- **(fixed 2026-12-03: `cost.seconds` is now the module's own run; the time spent making missing inputs or waiting for the card or AI lock is `cost.waited`, and the log row says "waited … first") craft.check showed 318 s in calls.jsonl for an 11-second test video**, but the check itself takes 0.5 s (profiled on the same kind of project): the logged time is time around it (probably the director's planning session). The call log's seconds should measure the module alone.
- **(labels told apart 2026-11-22: a short device id is added when two directors share a name) Settings lists "Claude on MSI-LAPTOP" twice** in the director order (rows 1 and 2, both Ready), probably the connected client and the same PC by another name. One computer should appear once.
- **Building the client installer on this PC** needs electron-builder's winCodeSign tools unpacked by hand (the archive holds macOS symlinks Windows will not create without Developer Mode): unpacked into `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0` without the darwin folder. The installer is still named 0.5.0 (version not bumped).
- **(fixed 2026-11-22: Claude Code's own tools named in plain words) A Claude Code step showed as "ToolSearch"** (Claude Code's own tool name) in the chat's step list; the step names should be plain words.
- **(card over the slides fixed 2026-11-22: on a slide recording a real graphic gets the theme background, also after the director's own revision; test) C10 with Claude directing, looked at** (`docs/dev/spikes/html-shot/c10-owner-talk-claude.png`): meaningful graphics (SLAM → A* → BASS, step pairs, flows), much better than the local AI's random keywords. Problems: a definition card ("Obstacle inflation") drawn over the slide recording with the slide showing through the text (a designed scene that keeps the A-roll behind it; on a screen recording the card needs a solid backdrop); flow and step labels cut with "…" ("Follow the reference tr…", "Available movement gr…") (2026-11-22: a director that can rewrite is now told once what the repair would cut, and rewrites it).
- **(closed 2026-12-02: the separate Studio was removed, PLAN-ONE-EDITOR E5) O2: the HyperFrames Studio opens only when the app and the processing server are on the same computer.** The server starts it bound to 127.0.0.1 (as it should), so a desktop app connected to another server cannot reach it. It also refuses to be shown inside our page (it sends `X-Frame-Options: SAMEORIGIN`), so it opens as its own window. Both go away in O5 (the Studio's code inside our app, talking to our server); until then a remote client needs the server to pass the Studio through.
- **(closed 2026-12-03: e2e/shot-editor.mjs passes 27/27 on scene s3 of its own copy of c2-mix) The c2-mix sample lost its first scene (the "hook" shot)** in an earlier test, and `e2e/shot-editor.mjs` was written for it. On scene s3 ("steps") three of its checks fail the same way with and without the O2 change (the move's scale, and the text checks when the picked element has no text of its own). Recreate the hook scene in the sample, or make the suite find an element with text and measure the canvas after it fits.
- **(closed 2026-12-02: the separate Studio was removed, PLAN-ONE-EDITOR E5) The Studio reports a font lint error on our shots** ("Hind Siliguri used without @font-face"): our fonts come from `fonts/fonts.css`, which its linter does not follow, and it fetches the font from Google Fonts for the preview. Renders are unaffected. Put the @font-face rules in the shot's page (or tell HyperFrames where our fonts are) so the Studio needs no network.
- **Note (works as wanted):** moving an element that is already animated in the Studio records the move as a keyframe of its animation (the element glides there), not a flat jump. Our own shot editor's "move" is a flat offset. O3/O4 should treat GSAP keyframes as the one way motion is stored.
- **(scenes done 2026-11-23: each scene has its window, frames identical) O3 bake: parts have no time window yet.** In the Studio every baked part is a clip from 0 to the end of the video (they are shown and hidden by their GSAP tweens). Set `data-start`/`data-duration` from the plan's times so the Studio's timeline is readable; frames must stay identical.
- **(fixed 2026-11-23: captions are their own baked composition) O4: an export without captions ignores Studio edits and says "the video changed".** The Studio's copy is baked from the composition with captions; a no-captions export composes a different page, so the fingerprint differs. Captions as their own composition (O3 b) lets one baked video serve both.
- **(captions fixed 2026-11-23) O4: in the Studio's Layers panel the captions come first (35 caption groups, words named "W")** and a scene's parts only show when the playhead is in that scene. Captions should be one composition of their own; caption words need no layer each.
- **(closed 2026-12-02: the separate Studio was removed, PLAN-ONE-EDITOR E5) O4: a long talk with Studio edits renders slowly** (the fast render is skipped, every frame is drawn). The fast render could cut the plain stretches and draw only the designed ones from the baked page.
- **The text fit depended on font loading speed (fixed 2026-11-23 in the runtime: fonts load before the build).** The same composition could end with a different text size (a keyword at `--s: 2.25` in one browser and `--s: 2.6` plus an inline font size in another). Renders made before this fix may differ slightly from new ones.
- **Mosaic transition (talk, scene s70 at 404.9 s): the original render keeps the value card hidden for about 4 s after the mosaic tiles are gone**, while the scene's design (and the baked page) shows it. Look at `mosaic-reframe` in vt-motion.js with the value card's countdown entrance. (2026-12-02: not reproduced in a small composition opened the way the renderer opens it: a value card with the countdown entrance, and with the default one, is visible 0.1 s after its moment, right after the mosaic. What differs in the talk is the fast render's stretches and the 25 designed scenes around it; look there with the talk itself.)
- **(fixed 2026-11-23: each stick scene is a composition that runs the stick engine; frames identical) Stick-figure videos cannot be baked yet:** their limbs are drawn by callbacks every frame (17 steps lost on the e2e-stick sample). The Studio must not offer them until a stick scene is baked as its own runtime-drawn sub-composition.
- **(fixed 2026-11-24: the exit fades with autoAlpha) `tests/test_handback.py::test_rendered_frame_after_the_exit_shows_the_picture` fails** (found 2026-11-23 in the full suite; it fails the same with the earlier runtime, so it predates the fonts-first change, perhaps since HyperFrames 0.9.81): the frame 0.4 s *before* the big number leaves shows only the picture (off-picture share 0.0, expected > 0.02). Either the number is not drawn on a picture backdrop in a snapshot, or it leaves too early.
- **(done 2026-11-24: ComfyUI runs on this PC; 4 real pictures and a real 3 s clip made from the panel) No ComfyUI on this PC (2026-11-23), so the scene pictures panel (G1) and "Make it move" (G2) were tested with a stand-in engine only.** Start a ComfyUI here (or set the picture engine address in Settings) and make 4 real pictures for a scene before calling G1 finished.
- **(fixed 2026-11-23) A Studio refresh failed with "No such file" while the editor saved:** the bake copied the composition folder while an
  atomic save's temporary file came and went. The bake skips temporary files and tries the copy again.
- **(fixed 2026-12-03: the two sweeps that moved `left` (spotlight-sweep-moves, glow-flyline-moves) move with xPercent; in Chrome they are at the same place at every moment as before, to 0.1 px; no other layout tweens are left) HyperFrames' linter flags a tween of `left` on the talk** (`gsap_non_transform_motion`: layout properties snap to whole pixels in frame-by-frame
  capture). It comes from one of our runtime's motions, not from the bake; moving that motion to `x` would make it smoother. Minor.
- **(closed 2026-12-02: the separate Studio was removed, PLAN-ONE-EDITOR E5) Once, a page error in the Studio through the gateway (2026-11-23)** on the first run right after the server started; three runs after it were clean. Watch for it (e2e/studio-gateway.mjs prints page errors).
- **(fixed 2026-11-24) e2e/scene-pictures.mjs replaced the scene's real picture history** with its sample and, when it stopped half way, never put it back (lost the history of the first real pictures; rebuilt by hand from the media bin). It now saves the history first and restores it on any exit. With a picture engine running it draws a real picture and starts and cancels a clip.
- **(said 2026-12-03: when the engine changes model kind the job says "Loading the picture model after a clip… 2 to 3 minutes" or the clip one, and the pictures panel shows the job's message under its bar; the wait itself is ComfyUI's) Changing between the clip model and the picture model on a 6 GB card takes minutes** (ComfyUI unloads one and loads the other). The panel shows "Making pictures…" meanwhile; the first picture after a clip can take 2 to 3 minutes.
- **(fixed 2026-11-24) A change made within 4 s of a HyperFrames refresh never reached HyperFrames:** the app dropped change events in that window (meant to skip the refresh's own echo), and two refreshes could run at once and share the bake folder. Now one refresh runs at a time on the server (a lock per Studio folder); in the app a change during a refresh asks for one more after it, and only the echo of a refresh that found nothing new is dropped (so it always ends).
- **(fixed 2026-11-24) A Claude Code step showed "ToolSearch" again:** the adapter now sends the tool name as the title, which was shown as is; a title that is one bare word is put in plain words ("Looking for the right tool"). The e2e check accepted "ToolSearch"; it now refuses such names.
- **(fixed 2026-11-24) A card over a picture that leaves after its sentence was hidden from the start in HyperFrames renders** (exports and snapshots; Chrome alone showed it): the exit was a fade then a separate set(visibility: hidden), and that set was in force before its time under HyperFrames. Now one autoAlpha fade (hidden at its end, shown again when the playhead goes back). A bare page with set(visibility: hidden) behaves in HyperFrames, so something in our runtime makes the difference (perhaps its own run through the timeline to measure layout); the same pattern is still used for layer motion clips (vt-layers.js), free visuals and word-timed holders (vt.js 708, 943-951). Check those in renders.
- **(fixed 2026-11-24) A video failed at its first step with "Permission denied" on .module_cache.json** (W15.3 matrix, explainer-watch, installed 0.6.0 server): Windows refused a read while another step replaced the file. Workspace JSON reads now wait and try again (`modules/workspace._read_json`), as the writes already did.
- **(fixed 2026-11-24) A viewer-test revision put parts on top of each other and was kept** (W15.3 matrix, cartoon-leaves 16:9: "Green fades" under a list and an orange; "Red is different" over a chip and an emoji): the revision was kept because its viewer score was better, and the overlaps were only listed afterwards. Now the layout is measured before and after (`director_review.layout_faults`); new overlaps go back to the director once with the exact parts; if the cut still has more than the first one, the first cut stays (revise.json says why).
- **Desktop e2e runs left their helper running (found and fixed 2026-11-23):** 17 orphaned `helper.js` processes from test runs; the tests now stop it (`closeDesktop`). `app.close()` could also hang after the window closed; it has a time limit now.
- **(fixed 2026-12-02) "These changes were not saved" showed after a save that worked** (about 1 run in 6 of e2e/hf-canvas.mjs): the banner compared the card's elements with the scene's as text, so a scene refresh that arrived mid-save (ignored while editing) or keys in another order looked like a lost save. It now shows only when the save was refused, and a save that worked takes what the server kept.
- **(fixed 2026-12-03) Deleting a project could stop halfway on Windows:** a thumbnail still open (the page loading it) made the delete fail after the project file was gone, so the project vanished from the list while its folder stayed. The delete now tries again for a few seconds and says "still open, try again" instead of leaving half a project (test).
- **(explained 2026-12-03: the clip's start snapped to a scene edge, the dashed guide at 277.4; the test now accepts an edge on the guide shown) e2e/layers.mjs: "while dragging, the clip follows the pointer" is 5 px off (277 vs 272)** on c2-mix (found 2026-12-02; the same without the E1 changes, so older). Minor: the drop lands right.
- **HyperFrames' canvas parts are about 4.5 MB** (`@hyperframes/studio` brings its source-editing tools with it). Loaded as their own chunk when the editor first shows a picture; worth asking upstream for a lighter entry point before E5.
- **(fixed 2026-12-02) The shot editor draws the shot very small once a part is selected** (175 px wide in a 1500×950 window, 2026-12-02): the settings open under the picture and take its height. HyperFrames' handles now reach past the picture's edge, but the picture should keep its size (settings beside it, or the pane taller).
- **(fixed 2026-12-02) A browser test that stopped half way left its changes in the sample** (e2e/hf-canvas.mjs: the card kept a position, size and times, and the next run started from them). It now puts the sample back on any exit, as hf-design does.
- **(fixed 2026-12-02) Two renders of one shot at once broke each other** ("Entry file not found ... shots/steps/render/<hash>.build/index.html" in the server log): a finished render clears the shot's other build folders, including one another request was still drawing from. Renders of a shot now wait for each other (a lock per shot; test).
- **(fixed 2026-12-02 for the edge tests) The editor's browser tests share one sample project and drift it when they stop half way** (2026-12-02: scene s4 had moved from 13.97 s to 11.19 s over several stopped runs of e2e/editor.mjs and timeline2.mjs, which move an edge and then undo). Put back by hand. Those two tests should restore the plan on any exit, as hf-canvas, hf-design and shot-editor now do; better, run them on a copy of the sample.
- **(fixed 2026-12-02 night) Ctrl+Z pressed while a slow change is still saving can be lost** (2026-12-02, e2e/editor.mjs "undo puts it back", only right after the shot tests): after a shot's edits change, the next plan change first draws that shot again (tens of seconds), the busy layer covers the editor, and an undo pressed then did not take the scene edge back. The test now waits for the result; the editor should queue an undo behind the save it belongs to, and a plan change should not wait for a shot to be drawn.
- **(fixed 2026-12-02, E5: removed with the separate Studio) e2e/shot-studio.mjs and the desktop HyperFrames tests still expect the separate HyperFrames window**, which E2 removed from the shot editor and the scene menu. They go with the rest of the separate-studio code in E5.
- **(fixed 2026-12-02 night: curved ways added) HyperFrames' animation section offers no motion paths for our elements** (2026-12-02, E4): our motion points move in straight lines between points; its arc control needs a curve our runtime does not draw. Add curved paths to motion points first if they are wanted.
- **The 66 film styles adapt lemo-opuscar's STYLE.md, which is CC BY-NC 4.0 (non-commercial), but our credits said MIT** (found 2026-12-05; lemo's LICENSE: code MIT, docs CC BY-NC 4.0, films and posters CC BY 4.0). Credits corrected (styles/CREDITS.md, THIRD-PARTY.md, vt/styles.py). Owner's decision if Video Tool is ever commercial: LemoLab's commercial licence, or our own bibles (PLAN-STYLES S2 writes them anyway).
- **e2e/assistant-agent.mjs stopped once with an uncaught Node error** (2026-12-05, the first run right after the scratch server restarted; only the Node version line was kept). The next three runs passed 35/35. If it happens again, keep the whole output: it may be the server still warming up (first composition) rather than the editor.
