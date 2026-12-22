# Creator kit: channels, brand, retention-first editing

Written 2026-12-17 for the agent that works on this repo. The owner does this work by hand today, with Claude, in a separate folder
(`C:\Users\Roy\Desktop\Atanu Roy - Social`). This plan moves that workflow into Video Tool. Nothing here is built yet.

**Read first (working reference code and decisions, all in that folder):**

| What | Where |
|---|---|
| Channels, goals, voice | `Manager/PROFILE.md`, `Manager/STRATEGY.md` |
| Retention rules used for every video | `Manager/PLAYBOOK.md` |
| Brand rules | `Manager/brand/BRAND.md` |
| Research with sources (MrBeast memo, benchmarks, Bangla competitors) | `Manager/research/RESEARCH-2026-12-17.md` |
| Talking-head editor (cut + finish passes, plan.json) | `Manager/tools/th_edit.py` |
| Brand renderer (logo, sting, lower third, chapter/journey cards, thumbnails, route map) | `Manager/tools/brand.py` |
| 3D titles in Blender with Bangla shaping | `Manager/tools/title3d.py` |
| Procedural sound effects (no licence needed) | `Manager/tools/sfx_make.py` |
| YouTube banner | `Manager/tools/banner_personal.py` |
| Portable paths, GPU/CPU fallback | `Manager/tools/env.py` |

Treat that code as a tested prototype, not as code to copy: Video Tool already has better versions of several parts (below).

## 1. What the owner needs

Four YouTube channels and three Facebook accounts, one person, a script recorded most days:

| Channel | Kind | Rhythm |
|---|---|---|
| Atanu Shuvam Roy (@atanuroy911) | Bangla talking head: tech, AI, CSE careers; series "CSE-এর পথে" (true stories, China and back) | 1–2 long + Shorts a week |
| Applied CS Academy (@appliedcsacademy) | Tutorials, screen + voice, building an education brand | 1 tutorial + 3 Shorts a week |
| Wealth Psychology Daily | Experimental, faceless Shorts, AI voice | 1–2 a week |
| সাম্প্রতিক সমস্যা | Experimental, faceless Bangla explainers | 1–2 a week |

Facebook: personal-channel videos go natively to the page "Atanu Roy" and are shared by hand from the profile "Atanu S. Roy" (the Graph API cannot post to
personal profiles). Applied CS Academy videos go to its own page.

The owner's main ask: "MrBeast-style retention on every video, whatever the topic."

## 2. Already in Video Tool (reuse, don't rebuild)

| Need | Existing module |
|---|---|
| Silences, fillers, retakes | `vt/retakes.py`, `vt/pausesplit.py`, `vt/audio_edit.py` |
| Bangla ASR | `vt/stages/asr.py` (bn-medium fine-tune) |
| Face-tracked A-roll, punch-ins | `vt/aroll.py`, `vt/people.py` |
| Background removal | `vt/cutout.py` (IS-Net) |
| SFX roles | `vt/sfxlib.py`, `scripts/build_sfx_library.py` |
| Retention scorecard on rendered frames | `vt/retention.py` |
| Lessons read by every director | `vt/house_rules.py` |
| Title, description, cover | `vt/ai/publish.py` |
| Shorts from long videos | `vt/shorts/`, PLAN-SHORTS |
| Posting | `vt/social/`, PLAN-SOCIAL |
| Looks and palettes | the Look page (10 looks × 18 palettes) |

## 3. What to add

### C1. Channel profiles
A channel profile = who the video is for. Stored per user, chosen on the New video page, remembered per project.
- Fields: name, platform handles, language (bn / en / Banglish), format defaults (16:9 long, 9:16 Shorts), series list, posting targets (which page(s) a video fans out
  to), brand kit (C2), playbook overrides (C3), topics to avoid (the owner: no party politics, no named politicians).
- Seed with the four channels above.
- Social fan-out reads the profile: personal channel → YouTube + Atanu Roy page; Academy → YouTube + Academy page. A "share from profile" reminder task for the
  personal Facebook profile, since it cannot be automated.

### C2. Brand kits
A brand kit is a Look that belongs to a channel and cannot drift between videos.
- Colours, fonts, logo, caption style, SFX family, sting, lower third, chapter card, end card, thumbnail template, series variants (a series changes only its
  accent colour and badge, e.g. amber for "CSE-এর পথে").
- Values for the personal channel: `Manager/brand/BRAND.md`.
- Motion pieces as HTML/CSS rendered frame by frame. The working technique (`brand.py anim()`): load the page with every animation paused, set
  `document.getAnimations().forEach(a => a.currentTime = t)` per frame, screenshot with transparency, encode ProRes 4444 for overlays. Deterministic and fast.
- Sting placement rule: never at second 0. After the hook (0:10–0:20) or not at all.
- Thumbnail template, separate from the current cover: face cut out (cutout.py) on the right with a white sticker outline, at most 5 Bangla words with one
  highlighted word, optional object picture, optional own photo as background (series). **Bangla needs line-height ≥ 1.3**; at 1.08 the vowel signs of one
  line hit the next. Make 3 variants per video for A/B (YouTube "Test & compare").
- Channel art: YouTube banner 2560×1440 with everything inside the 1546×423 safe area plus 64 px side padding (mobile crops hard); Facebook cover 1640×624.

### C3. Retention-first direction (the playbook as rules)
Put `Manager/PLAYBOOK.md` into `house_rules.py` as lessons, and add checks to `retention.py` where they can be measured:
1. **Title and thumbnail before the script.** The director proposes 3 title + thumbnail ideas first; the owner picks; the opening must show that promise.
2. **Hook in 0–5 s**: the result or the stake, no greeting, no "আজকে আমরা দেখব". Check: first sentence has no greeting words; first visual change within 2 s.
3. **Promise + proof + open loop by 30 s.**
4. **Re-hooks** around 3 min and 6 min (a surprise, demo, number, chapter card). Check: a visual "event" (chapter card, full-screen B-roll, zoom ≥ 1.25,
   SFX impact) exists in each window.
5. **Pattern change** every 5–10 s in minute one, every 15–30 s after (extend `dead_air` / `change_times`).
6. **Never signal the end**: no "ভিডিও এখানেই শেষ". End right after the payoff. Subscribe ask mid-video after a value moment.
7. **First frame is the most interesting frame**, never a logo.
Evidence and sources: the research file. The MrBeast memo's three metrics (CTR, AVD, AVP) and "compare with your own last 10 videos" drive C8.

### C4. Script-aware timing (exact Bangla captions)
The owner reads a script. When the script is given, captions must use the script's words, not ASR guesses (the Bangla ASR misspells and once emitted
U+09B5, a non-letter, for ব).
- Forced alignment of the script to the cut audio with Meta MMS (`torchaudio.pipelines.MMS_FA`) after romanising with `uroman`. Tested: 138/139 Bangla
  words placed on a 54 s clip; about 2.5 min the first time (model download, ~1.2 GB), seconds after that.
- Caveat: `torchaudio.functional.forced_align` is deprecated and removed in torchaudio 2.9. Pin 2.8, or move to the standalone `ctc-forced-aligner`
  package with the same MMS model. Decide before building.
- Align after cutting (retakes are then gone, so the script matches the audio).

### C5. Cutting by the audio, not by the transcript
Lesson from testing: building keep-ranges from ASR words dropped real speech the recogniser skipped (20 s of 60 s on Bangla audio with music).
Rule: the audio decides what is speech (loudness over noise floor + 10 dB, 10 ms frames); the transcript only marks retakes and fillers to remove. Check
`pausesplit.py` / `audio_edit.py` against this.

### C6. Story series from old material ("CSE-এর পথে")
The owner is in Bangladesh now; the stories happened in China. The video is a talking head recorded now, with old material as B-roll.
- Media bin per series: photos and own old videos, with date and place (read EXIF; ask when missing).
- Animated route map between places (`brand.py route`: Natural Earth countries, public domain, Mercator, arcs drawn with SVG stroke-dashoffset, pins pop
  with SFX). Bangla place labels.
- Episode card with series badge, place, year.
- Honesty rules for the director: true events only, reconstructions labelled; facts that may have changed (costs, scholarships, visa rules, apps) flagged
  "check before posting" and shown as "আমার সময়ে" when old.
- Missing moments can use the cartoon/storybook styles (the owner's Immigration Reel is the reference look).

### C7. 3D titles with Bangla
**Decided 2026-12-22: no Blender** (see CK5). It would be about 1 GB more to install and a minute per title for a look the bundled 3D engine gives live in the editor. The notes below stay as background.
Blender cannot shape Bangla text (conjuncts and vowel signs break). Working route (`title3d.py`): shape with HarfBuzz (`uharfbuzz`), draw the glyph outlines
with fontTools into one SVG path, import the SVG into Blender, extrude and bevel, animate the camera, render.
Blender 5 gotchas: the `FFMPEG` output format is gone from `image_settings`; render PNG frames and encode with our ffmpeg. Blender exits 0 even when its
Python fails; check that frames exist. Imported SVGs bring their own material; clear it before adding ours. Normalise size with `o.dimensions`, not SVG units.
Fits as a scene type ("3D title") and as a style element for C2.

### C8. Learning from real numbers
- Read YouTube Analytics (CTR, AVD, AVP, the audience-retention curve, "Intro" = % still watching at 30 s) through the YouTube Analytics API with the OAuth
  already used for posting (add the read-only analytics scope). Fallback: the owner drops a Studio screenshot; the vision model reads it.
- Compare each video with the channel's own last 10 of similar length (not with other channels).
- Drop points on the curve map back to the timeline: show what was on screen and said there. Repeated patterns become house rules for that channel profile.

### C9. Licence-free sound effects
`sfx_make.py` makes 29 sounds from code (whooshes, pops, ticks, dings, risers, impacts, glitch, keyboard, coin...). No licence, small, regenerable.
Use it to seed the SFX library roles when the user has no SFX folder. Note: kenney.nl (CC0) blocks scripted downloads; do not work around that.

### C10. Portable install
The owner's rule: the folder must work when moved to another PC. Video Tool already keeps everything in one folder on Windows; keep the new models
(MMS aligner, IS-Net, YuNet if used) and Blender (portable zip, ~1 GB) under the models/engines folders, never in user profile caches.

### C11. Talk or paper → social video (learned 2026-12-18)
The owner presents research (ICCIT 2026 paper). Workflow used in `Atanu Roy - Social/Long Form/2026-12-18 ICCIT Underwater-JEPA/`:
- Input: the deck + talk script. Rewrite for social, not for the room: no greeting; hook = the surprising result or the constraint
  ("trained on one laptop, no labels"); open a loop with the most counter-intuitive finding and pay it off near the end; keep one honest-limits beat.
- Two recordings, not one: a native-language long version (YouTube + Facebook, Reel lines tagged [R] inside it, plus 1–2 extra Reel-only lines)
  and a short English version for LinkedIn. The [R] tags let the editor build the Reel from the long take without a third recording.
- Replace the white academic slides with branded "boards": one animated card per idea, real paper figures/GIFs inside a white card, numbers
  animated as bars. Render per language from one dictionary (`boards.py`), plus a PDF of the last frames.
- Outputs per recording: 16:9 long, 9:16 Reel/Short, 4:5 LinkedIn with burned captions and an SRT (LinkedIn takes SRT uploads, 15 min max).
- Strip the cue lines (`[Board 05]`, `[R]`) to a plain `script.txt` for forced alignment. **Built 2026-12-22** with the slides (section 7).
- **Built 2026-12-22**: `vt/shorts/marked.py`. The lines marked `[R]` (the mark at the start of the line, or alone on the line above) are the first moment on Make short clips, without AI: found in the edited recording, joined in spoken order, sound and picture on one clock, as an editable 9:16 video. `tests/test_shorts.py`, `e2e/marked_short.mjs`.
- **Built 2026-12-22**: rewriting a talk (`vt/script/from_talk.py`, "Start from a talk" on New video, `vt from-talk`).
- **Built 2026-12-22**: another order than they were said, with `[R1]`, `[R2]`; lines without a number follow as spoken.

## 4. Gotchas found while building the prototype
- ffmpeg 9 renamed `-filter_complex_script` to `-/filter_complex <file>`.
- ffmpeg `crop` sets w/h once; a zoom that changes per cut needs one trim+crop+scale per stretch, then concat (or `zoompan`).
- OpenCV 5 dropped `CascadeClassifier`; use `cv2.FaceDetectorYN` (YuNet ONNX, 230 KB).
- faster-whisper 1.2.1 with an older PyAV fails in `decode_audio` (`metadata_errors`): decode with ffmpeg to 16 kHz PCM and pass the array.
- ctranslate2 on Windows needs `cublas64_12.dll`: the copy inside `torch/lib` works via `os.add_dll_directory`.
- Wikimedia Commons: 429 on originals; use standard thumbnail widths and a generic User-Agent. Some "own work" licences are false (agency photos).
- Playwright `set_content` cannot load local font files; write the HTML to a file and `goto` its file URI.

## 5. Phases
| Phase | Content | Done when |
|---|---|---|
| CK1 | Channel profiles (C1) + brand kits (C2) incl. thumbnail template and motion pieces | The four channels exist; a video made for each uses its kit with no manual choice. **Done 2026-12-17**: `vt/channels.py` (profiles in DATA/channels, four starters from `design/channels/`, a Look `channel-<id>[-<series>]` rebuilt on save); `Options.channel/series` set the look and language at creation (a film style chosen for the video stays); the director and the plan task read the channel's notes and its never-list; `vt/brand.py` draws the sting, name title, chapter and episode cards and end screen with HyperFrames (see-through WebM) and three thumbnail variants; Studio: Channels page, a channel choice on New video, Share preselects the channel's posting group and lists its reminders; `tests/test_channels.py`. Not run: a face photo cut-out, the owner's real logo |
| CK2 | Retention rules (C3) in house rules + new retention checks | A plan that greets in the first 5 s or signals the end is flagged with the reason. **Done 2026-12-17**: four playbook notes in `house_rules.py`; `hook.no_greeting` and Bangla end lines in `craft.check`; re-hook moments near 3:00 and 6:00 in `retention.scorecard` (reported, not scored); `tests/test_creator_playbook.py`. Title and thumbnail first (item 1) is still a note, not a step in the app |
| CK3 | Script alignment (C4) + audio-decided cuts (C5) | A Bangla talking head with its script gets captions identical to the script; no spoken word is cut. **Done 2026-12-17**: decided to keep torchaudio's `MMS_FA` + `forced_align` (torchaudio is pinned below 2.8, so nothing is removed under it) rather than add `ctc-forced-aligner`; `vt/stages/script_align.py` aligns the script to the cut audio in 20 s windows and maps it back to source time in the words stage; the model is pinned in `vt/models.py` (`mms-fa`, 1.26 GB, setup fetches it); New video has **Add the script you read**, the CLI `vt new --script`, MCP `create_project(read_script=)`. C5: cuts already come from the audio's energy; the lead-in trim no longer starts at the first recognised word. `tests/test_script_align.py`. Not run: the real model on a real Bangla recording (not downloaded here) |
| CK4 | Story series (C6) + route maps | One "CSE-এর পথে" episode from the owner's photos, with map and cards. **Built 2026-12-22**: `vt/routemap.py` finds places by name (English, Bangla, `Label \| place`, `Label \| lat, lon`) and works out the map, `vt-map.js` draws it, as the scene element `route_map` (any director) and as Route map, Episode card and Journey in the Effects tab; each series keeps its own photos and clips (Channels, Photos) with day and town read from the file, and a new video of the series starts with them; the director reads day and place and a note on true stories; the publishing text lists what to check before posting. `tests/test_story_series.py`. Not run: a real episode (the photos and the recording are the owner's) |
| CK5 | 3D titles (C7), SFX seed (C9) | A Bangla 3D title renders correctly on a clean machine. **Built 2026-12-22**, without Blender, HarfBuzz or any download: `renderer/runtime/vt-title3d.js` lets the browser write the words, traces their outline and builds solid letters with three.js, which the app already carries; eight finishes with their own move in Effects, Graphics, 3D titles. Exported here with শ্রেষ্ঠ মুহূর্ত and দ্বন্দ্ব. Sounds: `scripts/build_sfx_seed.py` makes 69 (1 MB, in `assets/sfx/seed`); they fill every role a person's own library lacks, are the Sounds list of the editor, and arrive with the effect they belong to. Not run: a second PC |
| CK6 | Analytics loop (C8) | After posting, the app shows the retention curve against the last 10 videos and proposes a house rule. **Built 2026-12-22**: `vt/analytics.py` and Share videos, Results. Numbers come from the YouTube Analytics API with the posting account (it needs `youtube.readonly` and `yt-analytics.readonly` too), from a YouTube Studio screenshot the AI reads and the person checks, or typed. The curve lies over the channel's last ten videos of half to twice the length; each drop shows what was said and on screen when it was posted and opens the editor there. What repeats becomes a note the AI words and the person adds to the channel (a note for the director, not a rule in code). Click rate only comes from a screenshot or by hand. `tests/test_results.py`, `e2e/results.mjs`. Not run: a real YouTube account |

Only the owner can: record, choose titles and thumbnails, connect the accounts, judge whether a finished video is good.

## 6. Learning (2026-12-18): publish routing per account
A creator's accounts each have one box, and the export step should know them. Real case: curated page + YouTube get only edited, useful pieces; the personal Facebook profile gets everything (shares, thoughts, memes) and syncs to Instagram; LinkedIn gets English professional cuts; a separate "school" channel gets full tutorials. Idea for the kit: a `routing.json` (account → allowed content types, language, aspect ratio) so every finished piece comes with a ready list "post this file here, with this text", and the tool refuses to put a piece in a box it doesn't belong to.

**Built 2026-12-22**: `vt/social/routing.py`. In Accounts each account says what it takes: which channels, shape, language, longest length (nothing said: everything). Posting names the accounts a video is not for, with the reason, and leaves them out of the first choice; the server refuses such a post unless the person presses "Publish anyway", which agents cannot. Only what can be measured is a rule; "school tutorials" is a channel, not a guess about content.

## 7. Learning (2026-12-19): deck + voice-over → video
Fast path for a talk recorded as audio only: one paragraph per slide in the script; whisper word times + difflib alignment of script words gives slide starts (first word − 0.25 s) and captions from the script text (no ASR typos). PowerPoint COM `CreateVideo` on a timed copy keeps GIF animation; remove transitions and set AdvanceTime per slide. PowerPoint adds ~16 ms per slide, so rescale the video (setpts) to the audio length. Pauses over 0.7 s shortened to ~0.45 s saved 24 s on 15 min.

**Built 2026-12-22**: `vt/deck.py`. A deck (PDF, or PowerPoint through PowerPoint or LibreOffice on this PC) is added on New video with the pictures, by `vt new --slides` or MCP `create_project(slides_path=)`. With a script that names the slides (`[Slide 3]`, `[Board 05]`) or has one paragraph per slide, or with notes on every slide, each slide comes in 0.25 s before its first word; otherwise the director places the slides by what is on them. Cue marks and `[R]` are never spoken or captioned. A slide is always seen whole, also in a tall video. `tests/test_deck.py`, `e2e/slides_new.mjs`. Still pictures only: movement inside a PowerPoint slide (GIFs, animations) is not kept. Not run: the LibreOffice way, a real recording with a real deck.
