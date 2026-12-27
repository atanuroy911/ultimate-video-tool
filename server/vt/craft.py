"""Craft rules for short explainer videos, and a check of a project against the ones that can be measured.

The rules come from three places, each named on its rule: the owner's eight high-retention reels (docs/research/REELS-ANALYSIS.md), the
i-hate-editing studio skill (github.com/ranahaani/i-hate-editing: HARD-RULES.md and rules/*.md, measured on real reels), and the
retention-pass method of animated-explainer-skills (github.com/BusyBee3333/animated-explainer-skills), plus the short-form skills listed in
github.com/zhuyansen/awesome-claude-video-skills. Retention is the measure every rule serves.

    rules(area)       the rules Claude (or any director) follows while planning: vt craft rules, MCP module craft.rules
    check(project)    which measurable rules a planned video breaks, with times and a fix each: vt craft check, module craft.check
    fix_hook(...)     the one fix done without asking: the first frame shows what the video is about
"""
from __future__ import annotations

import logging

import re
from typing import Any, Optional

from .util import read_json

# area, id, rule, why, measured (a check below) or not (a rule for the director's judgement), source
RULES: list[dict[str, Any]] = [
    {"area":"motion","id":"motion.editable_points","measured":False,"source":"HyperFrames deterministic timeline techniques; original editor integration",
     "rule":"Use style.motion_kit to discover implemented motion. Apply named entrance, transition_effect and camera_move choices or ordered keyframes through timeline.edit_scene and timeline.layers. Keyframes use video-clock seconds and remain editable. Reuse components for the scenes built from elements; a scene that needs its own picture is drawn as a shot. Inspect the start, midpoint and end of every important move.",
     "why":"The Director and the person must control exactly the same animation that preview and export render."},
    {"area": "motion", "id": "motion.reusable_story", "measured": False,
     "source": "mromidev/claude-animated-shorts (technique study; original local implementation)",
     "rule": "Build animated stories using the editable cartoon component: reuse named characters across scenes, choose classic/ink/paper, one of ten sets, day/sunset/night and still/push/pull/pan. Use labels for sign/chalk/paint/neon text and artifacts for existing generated image props with exact x/y/width/height. Generate missing images with the configured image engine, then use their media IDs. A cartoon needs no code of its own.",
     "why": "Consistent reusable characters and environments keep every part editable and make repeatable videos without code generation."},
    # the script: how the words are written (owner's reference script, 2026-11-01: "the entire script should be easy")
    {"area": "script", "id": "script.title_first", "measured": True, "source": "owner's reference script, 2026-11-01",
     "rule": "The video opens by saying its title out loud, as a question or a promise ('Why do billionaires pay less tax than you?').",
     "why": "The first spoken line is the hook and the title at once: the viewer knows in two seconds what they will get."},
    {"area": "script", "id": "script.easy", "measured": True, "source": "owner, 2026-11-01: 'easy as fuck'",
     "rule": "Easy words in short sentences: about 12 words a sentence on average, none over 20, everyday words; every term is said in "
             "plain words the moment it appears ('the price the tax counts from resets', not 'a step-up in basis').",
     "why": "A viewer who has to decode a sentence scrolls; a short video has no time to re-read."},
    {"area": "script", "id": "script.questions", "measured": True, "source": "owner's reference script, 2026-11-01",
     "rule": "A question chain: each part ends on the question the viewer is now asking ('But then how does he buy a mansion?') and the next "
             "part answers it; at least one question every 40 s.",
     "why": "An open question is the reason to keep watching; answering it opens the next one."},
    {"area": "script", "id": "script.characters", "measured": False, "source": "owner's reference script, 2026-11-01",
     "rule": "Ideas happen to people: one everyday person the viewer is (Jack, a salary) and one contrast (Mr. Rich, shares), with names, "
             "so every idea becomes something that happens to them. Give them a look once (plan cast) so every picture shows the same two.",
     "why": "People remember stories about people; an abstract rule is forgotten."},
    {"area": "script", "id": "script.toy_numbers", "measured": False, "source": "owner's reference script, 2026-11-01",
     "rule": "Show the mechanism with a toy example in round numbers (one share, 100 dollars, then 200), then the real facts, which are only "
             "the ones given or sourced; never invent a figure.",
     "why": "Round numbers can be followed by ear; the real figures then land as proof."},
    {"area": "script", "id": "script.takeaway", "measured": False, "source": "owner's reference script, 2026-11-01",
     "rule": "Each part ends on one short takeaway line; that line is the one put on screen as a full-frame card (it leaves after its line), "
             "and the video ends on the biggest question, not a summary.",
     "why": "The takeaway is what gets screenshotted and remembered; a closing question invites comments and the next video."},
    {"area": "pictures", "id": "shot.layout", "measured": True, "source": "film test, 2026-12-24",
     "rule": "A scene you draw yourself fills the frame above the captions; its texts stand clear of each other and of the edges of shapes, inside the frame, 34 px or larger.",
     "why": "A label across the top edge of a bar could not be read, and a small drawing in an empty frame looks unfinished."},
    # the hook: the first three seconds decide whether the rest is seen
    {"area": "hook", "id": "hook.frame0", "measured": True, "source": "reels; faceless-shorts make-short; retention-pass",
     "rule": "Frame 0 is fully composed and already shows the subject: something meaningful lands by 0.5 s. No fade from black, no logo, no intro.",
     "why": "Viewers decide in about 1.7 s; frame 0 is also the default thumbnail."},
    {"area": "hook", "id": "hook.no_greeting", "measured": True, "source": "owner's retention playbook, 2026-12-17 (PLAN-CREATOR-KIT C3)",
     "rule": "The first 5 seconds show the result or say the stake. No greeting, no name, no 'today we will see' (আজকে আমরা দেখব, স্বাগতম, আসসালামু আলাইকুম).",
     "why": "Viewers decide in the first seconds; a greeting spends them on nothing."},
    {"area": "hook", "id": "hook.topic", "measured": True, "source": "i-hate-editing rules/hooks.md; lab round 1",
     "rule": "The first picture is the topic itself (sleep for a sleep video), not a filler like a thinking face.",
     "why": "The visual, the spoken words and the text must make the same promise; conflicting cues cause an immediate skip."},
    {"area": "hook", "id": "hook.headline", "measured": False, "source": "i-hate-editing rules/hooks.md",
     "rule": "A hook headline of 3 to 5 words (6 at most), stacked, one claim word in the accent colour, arriving with motion within 0.3 s; "
             "it states a promise or a curiosity, not a description. It must make sense with the sound off.",
     "why": "Most viewers watch muted; 'About sleep' describes, 'Sleep is not lost time' promises."},
    {"area": "hook", "id": "hook.type", "measured": False, "source": "i-hate-editing rules/hooks.md",
     "rule": "Pick the hook type first: problem then solution, contrarian ('Everyone says X, but Y'), mistake, numbered list (3 to 7, deliver "
             "exactly N), time-based, or a question that challenges what the viewer thinks. Never 'This changed everything'.",
     "why": "Vague hooks promise nothing specific."},
    {"area": "hook", "id": "hook.loop", "measured": False, "source": "animated-explainer-skills retention-pass",
     "rule": "The hook opens a question that the peak (the second-to-last beat) answers, with the same picture language; the peak names it.",
     "why": "A hook whose loop never closes is the biggest structural leak in explainers."},
    # say it = show it
    {"area": "sync", "id": "sync.numbers_true", "measured": True, "source": "owner rule: never invent facts; lab round 1",
     "rule": "Every number on screen is a number that was said. Never show a figure the voice did not say.",
     "why": "A wrong figure costs trust for the whole video (round 1 showed 4% for 'eighty four percent')."},
    {"area": "sync", "id": "sync.numbers_shown", "measured": True, "source": "retention-pass VO-sync; i-hate-editing rules/proof.md",
     "rule": "Every number that is said is shown within 1.5 s of being said.",
     "why": "When the narrator names something and nothing on screen reacts, retention drops quietly."},
    {"area": "sync", "id": "sync.names_shown", "measured": True, "source": "retention-pass VO-sync; i-hate-editing rules/proof.md",
     "rule": "Every named thing (a company, a person, a place, a product) gets its own picture or label within 1.5 s of its first mention.",
     "why": "Say it = show it."},
    {"area": "sync", "id": "sync.literal", "measured": False, "source": "i-hate-editing rules/hooks.md, rules/scenes.md",
     "rule": "Every picture is the literal object in the line ('country' gets a map), never a metaphor; a picture whose meaning is unsure is "
             "replaced by the spoken word in big type.",
     "why": "A wrong-sense picture (a movie camera for 'screen') reads as an error."},
    {"area": "sync", "id": "picture.place", "measured": True, "source": "owner review of The Last Lamp, 2026-11-01",
     "rule": "Each picture is painted alone, by a model that never reads the other shots: every shot stands on its own. Give recurring places a "
             "description once (plan.edit set_place) and each moment its place (set_moment_place). Every drawn shot says where it happens (inside the lantern room, on the stairs, on the shore) and, when a person is beside something "
             "big, how big it is next to them ('the lens, taller than she is'; 'the lighthouse far behind her').",
     "why": "'She polishes the glass of the lighthouse lamp' with no place drew a girl wiping a lighthouse the size of a toy: absurd scale reads as an error."},
    {"area": "sync", "id": "picture.drawable", "measured": True, "source": "model bench on The Last Lamp (Z-Image, FLUX.2 Klein), 2026-11-01",
     "rule": "Write what any picture model can draw: only what is visible, never what is absent ('the glass room at the top is pitch black', not 'the "
             "lamp is not lit'); things as photographs usually show them, and for a rare pose or state a close-up of the detail that tells it ('her hand "
             "turns a bicycle pedal fast, the wheel a blur above it'); one subject, one action, plain concrete words, no metaphors.",
     "why": "Every model tried painted a lit lamp for 'unlit' and an upright bicycle for 'upside down'; a close-up of the telling detail is drawn right by all of them."},
    # pacing
    {"area": "pacing", "id": "pacing.change", "measured": True, "source": "reels (a picture every 2.3 s); i-hate-editing rules/motion.md",
     "rule": "Something new appears at least every 3 s, inside a scene as well as between scenes; about one picture per 7 spoken words.",
     "why": "A frame that holds still for more than about 3 s loses attention."},
    {"area": "pacing", "id": "pacing.one_at_a_time", "measured": True, "source": "i-hate-editing rules/motion.md",
     "rule": "Never reveal two independent things at the same moment: one thing, a short pause (at least 0.35 s), then the next.",
     "why": "The eye cannot track both, so it tracks neither."},
    {"area": "pacing", "id": "pacing.cartoon_one_picture", "measured": False, "source": "owner, 2026-11-08",
     "rule": "In a cartoon (stick figures over a drawn place) one picture is on screen at a time: the next picture takes over and the last one "
             "leaves (the composer cuts to a new shot for each). A picture shares the frame only with what arrives with it (a sticker and its "
             "label) or when you give the earlier one an `until_word` past the next one's arrival because the two must be compared.",
     "why": "Pictures that piled up over the drawing hid the story: a clock was drawn over a shop sign (owner, 2026-11-08)."},
    {"area": "pacing", "id": "pacing.dwell", "measured": True, "source": "i-hate-editing rules/motion.md",
     "rule": "Everything placed on screen stays at least 1.5 s and at most 3 s as the main thing, except the final card. Text and cards over a "
             "picture leave after their sentence and a full-frame card in a video with pictures hands the frame back to a picture (the composer "
             "does both); give an element `until_word` to choose its exit word yourself.",
     "why": "Under 1.5 s is a flicker nobody reads; over 3 s is a hold. A card that never left hid the pictures for the rest of the scene (owner, 2026-11-01)."},
    {"area": "pacing", "id": "pacing.variety", "measured": True, "source": "i-hate-editing rules/motion.md",
     "rule": "Vary the form: never the same scene layout more than 3 times in a row (statement, list, full-frame number, picture, chart...).",
     "why": "Repeating one layout reads as a template even when the words differ."},
    {"area": "pacing", "id": "pacing.interrupts", "measured": False, "source": "retention-pass round 3",
     "rule": "Put one pattern interrupt near 30 % and near 60 % of the runtime: a mood flip, a full-frame number, a direction change.",
     "why": "These are the predicted drop points of a retention curve."},
    {"area": "pacing", "id": "pacing.breath", "measured": False, "source": "lemo-opuscar DIRECTOR.md §7",
     "rule": "Vary the pace: alternate fast and slow, one clear acceleration or slow-down, and one held breath before the turn or the peak.",
     "why": "A film at one even speed has failed."},
    {"area": "pacing", "id": "pacing.read_time", "measured": True, "source": "lemo-opuscar DIRECTOR.md §7",
     "rule": "Text that is meant to be read stays at least (letters / 15 + 1.5) s after it finishes arriving (English); a title card at least 4 s "
             "unless the voice reads it; fast comes from fewer words per screen, never from cutting before people finish reading.",
     "why": "Text cut before it is read is noise."},
    {"area": "facts", "id": "look.legible", "measured": False, "source": "lemo-opuscar DIRECTOR.md §10; design-auditor contrast",
     "rule": "At key moments the subject fills at least a third of the frame height, away from the edges; never a colour on the same colour; "
             "text contrast 4.5:1 or more; captions never cover the subject.",
     "why": "The failures seen most: subject too small, too dark, red on red, subtitles over the subject."},
    {"area": "motion", "id": "style.native_move", "measured": False, "source": "lemo-opuscar DIRECTOR.md §3",
     "rule": "With a film style, use one of its native moves (a fold that becomes a transition, ink that blooms into the next scene) at the peak, "
             "and keep every scene in the style's look; the style's demo film shows grammar, never something to copy.",
     "why": "One move only this medium can do is what people remember."},
    # captions
    {"area": "captions", "id": "captions.chunks", "measured": True, "source": "i-hate-editing rules/captions.md",
     "rule": "Two or three words a caption line, four at most; break at punctuation or a pause of 0.35 s; never end a line on 'the', 'your', 'and'; "
             "no lone word; never split a number from its noun.",
     "why": "Most viewers are muted: the captions are the delivery."},
    {"area": "captions", "id": "captions.timing", "measured": False, "source": "i-hate-editing rules/captions.md",
     "rule": "A caption line appears just after its first word is heard, never before. One emphasis word per line at most, larger and in the accent.",
     "why": "Early captions read as broken sync; when everything is emphasised nothing is."},
    {"area": "captions", "id": "captions.safe", "measured": True, "source": "faceless-shorts brand.md; i-hate-editing rules/framing.md",
     "rule": "On 9:16 keep captions centred near 78 % of the height; nothing important in the bottom 340 px or the right 160 px (platform buttons).",
     "why": "The platform's own interface covers those areas."},
    # motion
    {"area": "motion", "id": "motion.large", "measured": False, "source": "i-hate-editing rules/motion.md",
     "rule": "Err large: a held zoom on a key word 1.18 to 1.20, held 1.3 to 1.6 s; a slow drift on a still 1.00 to 1.05. Never linear easing.",
     "why": "A move the viewer is not sure happened is worse than no move."},
    {"area": "motion", "id": "motion.land_on_word", "measured": False, "source": "i-hate-editing rules/motion.md",
     "rule": "A move lands (finishes) on the word it illustrates; start it early enough.",
     "why": "Landing late feels accidental."},
    # ending
    {"area": "ending", "id": "ending.no_fluff", "measured": True, "source": "faceless-shorts make-short; retention-pass",
     "rule": "End on the payoff. No 'comment below', 'like and subscribe', 'finally', 'that's it', 'ভিডিও এখানেই শেষ' and nothing that announces the end early; "
             "a subscribe ask belongs mid-video, after a moment of value.",
     "why": "Wrap-up signals make viewers leave before the end; a clean end lets the video loop."},
    {"area": "ending", "id": "ending.loop", "measured": False, "source": "faceless-shorts make-short",
     "rule": "Where it fits, the last frame resolves back into the first so the short replays seamlessly.",
     "why": "Rewatches count as retention."},
    # sound
    {"area": "sound", "id": "sound.bed", "measured": False, "source": "i-hate-editing rules/hooks.md, rules/sound.md",
     "rule": "A quiet continuous bed under the voice; at most one or two stings in the first 4 s, each on a picture change; master near -14 LUFS.",
     "why": "Stings on every word turn into noise."},
    # facts
    {"area": "facts", "id": "facts.never_fabricate", "measured": False, "source": "owner rule; i-hate-editing rules/proof.md",
     "rule": "Never invent a fact, a figure, a quote or a screenshot. A real page, number or product beats any designed card; "
             "a designed card never imitates a screenshot of something real.",
     "why": "A fabricated receipt costs more trust than a missing one."},
]

AREAS = ("hook", "sync", "pictures", "pacing", "captions", "motion", "ending", "sound", "facts")
FLUFF = re.compile(r"\b(comment below|like and subscribe|subscribe for more|smash (that|the) like|let me know in the comments|that'?s it for today|"
                   r"thanks for watching|see you next time|in conclusion|finally)\b", re.I)
# Bangla has vowel signs that are not word characters, so \b cannot frame these: they are matched as plain phrases
FLUFF_BN = re.compile(r"এখানেই শেষ|এই পর্যন্তই|আজকের মতো এই|আজকের মত এই|আজ এই পর্যন্ত|দেখা হবে পরের|পরের ভিডিওতে দেখা|দেখার জন্য ধন্যবাদ|ধন্যবাদ সবাইকে|সাবস্ক্রাইব করে (?:রাখুন|ফেলুন)|লাইক দিন")
GREET = re.compile(r"\b(hi|hello|hey (?:guys|everyone|friends)|welcome (?:back )?to|what'?s up|today we(?:'ll| will| are going to)|in (?:this|today'?s) video)\b", re.I)
GREET_BN = re.compile(r"আসসালামু|সালাম|নমস্কার|হ্যালো|স্বাগতম|কেমন আছেন|আজকে আমরা|আজ আমরা|আজকের ভিডিওতে|এই ভিডিওতে আমরা|বন্ধুরা")
HOOK_S = 5.0                                      # the playbook's hook window


def greeting(text: str) -> Optional[str]:
    """The greeting in an opening line, or None (rule hook.no_greeting)."""
    m = GREET.search(text or "") or GREET_BN.search(text or "")
    return m.group(0) if m else None


def end_signal(text: str) -> Optional[str]:
    """A line that announces the end, in English or Bangla, or None (rule ending.no_fluff)."""
    m = FLUFF.search(text or "") or FLUFF_BN.search(text or "")
    return m.group(0) if m else None


def rules(area: str = "") -> list[dict[str, Any]]:
    return [r for r in RULES if not area or r["area"] == area]


def brief() -> str:
    """The rules as one text for a director's prompt."""
    out = []
    for a in AREAS:
        out.append(a.upper() + ":")
        out += [f"- {r['rule']}" for r in rules(a)]
    return "\n".join(out)


# ----------------------------------------------------------------------------- reading a plan
HIDDEN = {"type", "at_word", "id", "world", "framing", "lighting", "camera", "emoji", "name", "style", "color", "src", "media", "props", "set", "pose", "expression", "who", "icon", "shape"}
SHOWN_NUMBERS = {"value", "values", "number", "percent", "amount", "price", "n", "target", "count"}     # numeric fields that are drawn as figures
CODE = re.compile(r"^[0-9a-f]{4,6}(-[0-9a-f]{4,6})*$")                                                   # an emoji code, not text


def _strings(obj: Any, key: str = "") -> list[str]:
    """The text an element shows (layout numbers such as x or scale, emoji codes and props are not shown text)."""
    if isinstance(obj, str):
        return [] if CODE.match(obj) and not obj.isdigit() else [obj]                    # "1866" on a card is a year, not an emoji
    if isinstance(obj, dict):
        return [s for k, v in obj.items() if k not in HIDDEN for s in _strings(v, k)]
    if isinstance(obj, list):
        return [s for v in obj for s in _strings(v, key)]
    if isinstance(obj, (int, float)) and not isinstance(obj, bool) and key in SHOWN_NUMBERS:
        return [f"{obj:g}"]
    return []


def _numbers_in(texts: list[str]) -> set[float]:
    out = set()
    for t in texts:
        for m in re.finditer(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)", t.translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789"))):
            try:
                out.add(float(m.group(1).replace(",", "")))
            except ValueError:
                pass
    return out


def _shown(sf, words: dict) -> list[dict]:
    """Every element as {t, scene, type, texts, numbers}, in time order."""
    out = []
    for sc in sf.scenes:
        for e in sc.elements:
            w = words.get(getattr(e, "at_word", None))
            if w is None:
                continue
            d = e.model_dump()
            if d.get("type") == "route_map":
                d["stops"] = [s.split("|")[0].strip() for s in d["stops"]]               # the name is on screen; its latitude and longitude are not
            field = {"formula": "lines", "route_map": "stops"}.get(d.get("type", ""))
            timed = d.pop(TIMED[field], None) if field else None
            if timed:                                                                    # each line or stop is on screen from its own word
                for i, wid in enumerate(timed):
                    if i < len(d[field]) and wid in words and (i or words[wid].start - w.start > 0.35):
                        out.append({"t": words[wid].start, "scene": sc.id, "type": d["type"], "texts": [d[field][i]], "numbers": _numbers_in([d[field][i]]), "part": True})
                d[field] = d[field][:1] + d[field][len(timed):]
            texts = _strings(d)
            out.append({"t": w.start, "scene": sc.id, "type": d.get("type", ""), "texts": texts, "numbers": _numbers_in(texts)})
    return sorted(out, key=lambda x: x["t"])


def _plain(word: str) -> str:
    """A word as it is compared: without its marks and in one case."""
    return re.sub(r"[\s.,!?;:\"'“”‘’…।॥()\[\]-]+", "", word).lower()


def _drawn(project, sf, words: dict, beats) -> tuple[list[dict], list[float], list[dict]]:
    """What the scenes the director drew itself show: (their texts as _shown entries, the moments something changes in them, the faults measured on the page).
    Without them a film of seven drawn scenes scored 11 of 100 and was told that nothing was on screen for 28 s (film test 2026-12-24)."""
    from . import shots as SH

    ids = [sc.shot for sc in sf.scenes if sc.shot]
    if not ids:
        return [], [], []
    known = SH.facts_of(project, ids)
    by_beat = {b.id: b.word_ids for b in beats.beats}
    shown, moments, faults = [], [], []
    for sc in sf.scenes:
        got = known.get(sc.shot or "")
        said = [words[w].start for b in sc.beats for w in by_beat.get(b, []) if w in words]
        if not got or (sc.start is None and not said):
            continue
        t0 = sc.start if sc.start is not None else min(said)
        things = [i.replace("-", " ").replace("_", " ") for i in got.get("shapes", [])]           # "ev-car", "battery": what the shapes are
        shown.append({"t": t0, "scene": sc.id, "type": "shot", "texts": things, "numbers": set(), "part": True})
        shown += [{"t": t0 + x["at"], "scene": sc.id, "type": "shot", "texts": [x["text"]], "numbers": _numbers_in([x["text"]]), "part": True} for x in got.get("texts", [])]
        moments += [t0 + c for c in got.get("changes", [])]
        faults += [{"t": t0 + f["t"], "scene": sc.id, "shot": sc.shot, "says": f["says"], "in": f["t"]} for f in got.get("faults", [])]
        texts = got.get("texts", [])
        has = {_plain(x) for t in texts for x in t["text"].split()}
        heard = [x for b in sc.beats for w in by_beat.get(b, []) if w in words and (x := _plain(words[w].text))]
        missing = [x for x in heard if x not in has]
        if sc.caption.show and len(heard) > 1 and not missing:    # the upright app film (2026-12-28): "one tap" large above the phone, and small on its keys
            faults.append({"t": t0, "scene": sc.id, "shot": sc.shot, "in": 0.0, "says": "its own texts already say every spoken word large, so the small captions only say it again over the picture: "
                           "turn its captions off (captions: false in the script; in a review the caption action with show: false)"})
        if not sc.caption.show:                                   # nothing is written for someone who watches without sound but what the scene itself shows
            if len(missing) > 0.4 * max(1, len(heard)):
                faults.append({"t": t0, "scene": sc.id, "shot": sc.shot, "in": 0.0, "says": f"its captions are off, but its own texts leave out {len(missing)} of the {len(heard)} spoken words ({' '.join(missing[:6])}): "
                               "bring those words in as they are said, or put the captions back (captions: true)"})
        elif project.meta().aspect == "9:16" and sc.caption.y is None:
            faults += [{"t": t0 + x["t"], "scene": sc.id, "shot": sc.shot, "in": x["t"], "says": x["says"]} for x in SH.under_captions(texts)]
    return shown, moments, faults


def _figures(sf, words: dict, beats) -> tuple[list[tuple[float, float, set[str]]], list[float]]:
    """A cartoon's figures are on screen too: [(start, end, names of the cast)] per stick scene, and the moments their actions start
    (a walk, a point, a look is something new on screen). Without them a cartoon was told its heroine was never shown (2026-11-08)."""
    from .visuals import terms as T

    by_beat = {b.id: b.word_ids for b in beats.beats}
    spans, acts = [], []
    for sc in sf.scenes:
        st = sc.stick if isinstance(sc.stick, dict) else (sc.stick.model_dump() if sc.stick is not None else None)
        if not st:
            continue
        ws = [words[w].start for b in sc.beats for w in by_beat.get(b, []) if w in words]
        if ws:
            spans.append((min(ws), max(ws), {T.norm(c.get("name") or c.get("id") or "") for c in st.get("cast") or []}))
        acts += [words[a["at_word"]].start for a in st.get("actions") or [] if a.get("at_word") in words]
    return spans, acts


def _spoken_numbers(tr, beats, language: str) -> list[dict]:
    from .director import roles as RL

    out = []
    for f in RL.analyse(tr, beats, language):
        for n in f.numbers + [{"disp": d, "word": w, "val": None} for d, w in f.years]:
            v = n.get("val")
            if v is None:
                try:
                    v = float(re.sub(r"[^\d.]", "", str(n["disp"]).translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789"))))
                except ValueError:
                    continue
            out.append({"t": n["word"].start, "val": float(v), "disp": n["disp"], "kind": n.get("kind", "year")})
    return out


WORKING = {"formula", "graph", "route_map"}    # a step of a working or a position on a map may hold numbers nobody reads out; changing one would make it wrong
TIMED = {"lines": "line_words", "stops": "stop_words"}
PARTS = ((re.compile(r"\b(half|halve[sd]?)\b|অর্ধেক|আধা", re.I), 1, 2), (re.compile(r"\bthirds?\b|তৃতীয়াংশ|তৃতীয়াংশ|তিন ভাগের", re.I), 1, 3), (re.compile(r"\bthree[- ]quarters\b", re.I), 3, 4),
         (re.compile(r"\bquarters?\b|চতুর্থাংশ|চার ভাগের", re.I), 1, 4), (re.compile(r"\bfifths?\b|পঞ্চমাংশ|পাঁচ ভাগের", re.I), 1, 5), (re.compile(r"\btenths?\b|দশমাংশ|দশ ভাগের", re.I), 1, 10),
         (re.compile(r"\btwo[- ]thirds\b", re.I), 2, 3), (re.compile(r"\b(twice|doubl\w*)\b|দ্বিগুণ", re.I), 2, 1), (re.compile(r"\b(thrice|tripl\w*)\b|তিনগুণ|তিন গুণ", re.I), 3, 1))


def _spoken_parts(text: str) -> set[float]:
    """The figures behind parts said in words: "a third" may be shown as 1/3, 33 % or 0.33 (a chart of "a third of petrol" was called invented, film test 2026-12-24)."""
    out: set[float] = set()
    for pattern, a, b in PARTS:
        if pattern.search(text):
            share = a / b
            out |= {float(a), float(b), round(share, 2), round(share, 1), float(int(share * 100)), float(round(share * 100)), round(share * 100, 1), round(share * 100, 2), 100.0}
    return out


def _forms(v: float) -> set[float]:
    """A number can be shown scaled: 47 billion as 47, 47,000,000,000 or 47.0; 84 % as 84 or 0.84."""
    s = {v, round(v, 2)}
    for k in (1e3, 1e5, 1e6, 1e7, 1e9, 1e12, 100):                       # thousand, lakh, million, crore, billion, trillion, percent
        s |= {round(v / k, 2), round(v * k, 2)}
    return s


# ----------------------------------------------------------------------------- the check
PLACE = re.compile(r"\b(next to|in|inside|on|at|outside|under|beneath|beside|behind|near|across|through|along|atop|by|from|into|onto|over|against|down|up)\s+"
                   r"(?:the|a|an|her|his|their|its|this|that)?\s*(?:\w+\s+){0,2}?(\w+)", re.I)
BODY = {"face", "faces", "hand", "hands", "cheek", "cheeks", "head", "eyes", "eye", "shoulder", "shoulders", "lap", "arm", "arms", "back", "chest",
        "fingers", "palm", "palms", "lips", "hair", "knees", "feet", "foot", "side"}
BIG = re.compile(r"\b(lighthouse|tower|ship|boat|building|mountain|cliff|lens|bridge|castle|tree|statue|wave|train|church)s?\b", re.I)
PERSON = re.compile(r"\b(girl|boy|man|woman|child|kid|grandfather|grandmother|person|she|he|mira|people)\b", re.I)
SCALE = re.compile(r"\b(taller|shorter|bigger|smaller|larger|as (?:big|tall|large) as|dwarf\w*|towering|tower(?:s)? over|in the distance|far (?:away|behind|off)|"
                   r"distant|tiny|close-up|close up|wide shot|from below|from above|at the top|at the foot)\b", re.I)
# "the lighthouse lamp", "the lighthouse gallery": the big word only names which lamp; the thing in the picture is the lamp
PART_OF = re.compile(r"\s+(lamp|gallery|door|stairs|staircase|rocks|tower|keeper|room|window|light|beam|wall|floor|key|lens)\b", re.I)
# the person is in it or on it ("inside the lighthouse", "on one small fishing boat", "the stairs of the lighthouse"): the place is the size
WITHIN = r"\b(?:in|inside|on|onto|aboard|atop|from|of|into|within|against)\s+(?:\w+\s+){0,4}?"


def _big_beside(draw: str) -> Optional[str]:
    """The big thing a person stands beside (not in, not on, not a part of), or None."""
    for m in BIG.finditer(draw):
        small = re.search(r"\b(small|little|tiny|toy|distant|faraway)\s+(?:\w+\s+){0,2}$", draw[:m.start()], re.I)      # already sized
        if small or PART_OF.match(draw, m.end()) or re.search(WITHIN + re.escape(m.group(0)) + r"\b", draw, re.I):
            continue
        return m.group(0)
    return None


SENT_END = re.compile(r"(?<=[.!?।])\s+")
LONG_WORD = 10                                    # letters: an English word this long is rarely an everyday word


def script_problems(text: str, title: str = "", seconds: float = 0.0, language: str = "en") -> list[dict]:
    """The measurable script rules on the spoken text (rules script.title_first, script.easy, script.questions)."""
    out: list[dict] = []
    sents = [x.strip() for x in SENT_END.split(re.sub(r"\s+", " ", text or "").strip()) if x.strip()]
    if not sents:
        return out
    words_in = lambda x: re.findall(r"[\w'$%]+", x)                           # noqa: E731
    tw = [w.lower() for w in words_in(title) if len(w) > 3]
    first = {w.lower() for w in words_in(sents[0])}
    if tw and sum(w in first for w in tw) < 0.6 * len(tw):
        out.append({"rule": "script.title_first", "says": f"The first line ('{sents[0][:60]}') is not the title said out loud.",
                    "fix": f"Open with the title as a question or a promise: '{title}'."})
    lens = [len(words_in(x)) for x in sents]
    avg = sum(lens) / len(lens)
    if avg > 14:
        out.append({"rule": "script.easy", "says": f"Sentences average {avg:.0f} words.", "fix": "Split them: about 12 words a sentence."})
    for x, n in zip(sents, lens):
        if n > 20:
            out.append({"rule": "script.easy", "says": f"A {n}-word sentence: '{x[:70]}...'", "fix": "Make it two or three short sentences."})
    if language == "en":
        ws = [w for w in words_in(text) if w.isalpha()]
        hard = sorted({w for w in ws if len(w) >= LONG_WORD})
        if ws and len([w for w in ws if len(w) >= LONG_WORD]) / len(ws) > 0.04:
            out.append({"rule": "script.easy", "says": f"Many long words ({', '.join(hard[:6])}).", "fix": "Say them in everyday words."})
    if seconds > 45:
        q = sum(x.endswith("?") for x in sents)
        if q < seconds / 40:
            out.append({"rule": "script.questions", "says": f"{q} question(s) in {seconds:.0f} s.",
                        "fix": "End each part on the question the viewer now has; the next part answers it."})
    return out


ABSENT = re.compile(r"\b(not|no|never|without|unlit|nobody|nothing|empty of|missing|isn't|aren't|doesn't|don't|won't)\b", re.I)
SIMILE = re.compile(r"\b(like (?:a|an|the|moths|ghosts|stars)\b|as if|as though)", re.I)


WRITING = re.compile(r"\b(newspapers?|front page|headlines?|calendars?|signs?|signboards?|posters?|banners?|screens?|monitors?|labels?|menus?|"
                     r"documents?|forms?|letters?|receipts?|invoices?|charts?|graphs?|counters?|scoreboards?|price tags?)\b", re.I)
OUT_OF_SIGHT = re.compile(r"\b(closed|folded|from the side|far away|in the distance|blank|turned away|face down|blurred)\b", re.I)


def drawable_problems(draws: list[tuple[str, str]]) -> list[dict]:
    """Shot texts a picture model will misread: a negation (it paints the opposite) or a simile (it paints the comparison) (rule picture.drawable)."""
    out = []
    for sid, draw in draws:
        m = ABSENT.search(draw or "")
        if m:
            out.append({"shot": sid, "says": f"Shot {sid} says '{m.group(0)}': picture models drop it and paint the opposite.",
                        "fix": "Say what is visible instead ('pitch black', 'an empty table')."})
        m = WRITING.search(draw or "")
        if m and not OUT_OF_SIGHT.search(draw or ""):
            out.append({"shot": sid, "says": f"Shot {sid} shows a {m.group(0)}: models scribble garbled letters on anything that carries writing.",
                        "fix": "Choose another object, or show it closed, from the side or far away."})
        m = SIMILE.search(draw or "")
        if m:
            out.append({"shot": sid, "says": f"Shot {sid} has a comparison ('{m.group(0)}...'): the model paints the thing it is compared to.",
                        "fix": "Say plainly what is in the picture."})
    return out


def place_problems(draws: list[tuple[str, str]]) -> list[dict]:
    """Shot directions with no place, or a person beside something big with no size between them (rule picture.place)."""
    out = []
    for sid, draw in draws:
        if not draw:
            continue
        places = [m.group(2).lower() for m in PLACE.finditer(draw) if m.group(2).lower() not in BODY]
        big = _big_beside(draw)
        if not places:
            out.append({"shot": sid, "says": f"Shot {sid} does not say where it happens.", "fix": "Name the place: inside which room, on what, outside where."})
        elif big and PERSON.search(draw) and not SCALE.search(draw):
            out.append({"shot": sid, "says": f"Shot {sid} puts a person beside a {big} without saying how big it is next to them.",
                        "fix": "Say the size: 'taller than she is', 'far behind her', 'a close-up of ...'."})
    return out


def _style_of(sf) -> Optional[dict[str, Any]]:
    from . import styles

    return styles.rules(sf.theme) if (sf.theme or "").startswith("style-") else None


def style_problems(sf, words: dict, beat_end: dict, beat_start: dict) -> list[dict]:
    """Where a plan leaves its film style: a move the style never uses, more words on screen than it allows, a number without its unit.
    Only what the plan itself says is measured; colour and surface belong to the look and cannot be broken here."""
    from . import styles

    r = _style_of(sf)
    if not r:
        return []
    names, name = styles._move_names(), (styles.get(sf.theme) or {}).get("name", "this style")
    no_in, no_tx, most = set(r.get("no_entrances", [])), set(r.get("no_transitions", [])), r.get("max_words_on_screen")
    out: list[dict] = []
    for i, sc in enumerate(sf.scenes):
        s0 = min([beat_start[b] for b in sc.beats if b in beat_start], default=0.0)
        s1 = max([beat_end[b] for b in sc.beats if b in beat_end], default=s0)
        if i and sc.transition_effect in no_tx:
            out.append({"rule": "style.moves", "t0": s0, "t1": s0 + 1, "severity": "major", "says": f"Scene {sc.id}: {name} never changes scene with {names.get(sc.transition_effect, sc.transition_effect)}.",
                        "fix": "Leave transition_effect on auto, or name one of the style's own."})
        for e in sc.elements:
            w = words.get(getattr(e, "at_word", None))
            t0 = e.start if getattr(e, "start", None) is not None else (w.start if w else s0)
            if getattr(e, "entrance", "auto") in no_in:
                out.append({"rule": "style.moves", "t0": t0, "t1": t0 + 1, "severity": "major", "says": f"Scene {sc.id}: {name} never brings anything in with {names.get(e.entrance, e.entrance)}.",
                            "fix": "Leave the entrance on auto, or name one of the style's own."})
            if r.get("every_number_has_a_unit") and getattr(e, "type", "") == "big_number" and not e.unit and not e.label and re.fullmatch(r"[\d.,\u09e6-\u09ef]+", e.value.strip()):
                out.append({"rule": "style.unit", "t0": t0, "t1": t0 + 1, "says": f"Scene {sc.id}: {e.value} has no unit or label.", "fix": "Say what it counts: a unit beside it or a label under it."})
        if most:
            count = sum(len(str(getattr(e, k)).split()) for e in sc.elements for k in ("text", "title", "label", "quote") if isinstance(getattr(e, k, None), str))
            if count > int(most) * 2:                              # a scene may build two ideas one after the other; more is a crowded board
                out.append({"rule": "style.words", "t0": s0, "t1": s1, "says": f"Scene {sc.id} puts {count} words on screen; {name} keeps about {most} at a time.", "fix": "Keep the words to remember; the voice says the rest."})
    return out


def check(project) -> dict[str, Any]:
    """The measurable rules this planned video breaks: {"score", "violations": [...], "passed": [...], "skipped": [...]}."""
    from . import context as CX
    from .compose.composer import FUNCTION_WORDS, build_caption_chunks, _is_numberish
    from .visuals import terms as T

    sf = project.scenes()
    tr, beats = project.transcript(), project.beats()
    if sf is None or not sf.scenes:
        return {"score": None, "violations": [], "passed": [], "skipped": ["no plan yet"]}
    meta = project.meta()
    words = {w.id: w for w in tr.kept()}
    kept = tr.kept()
    shown = _shown(sf, words)
    figures, acted = _figures(sf, words, beats)
    drawn, moments, shot_faults = _drawn(project, sf, words, beats)
    shown = sorted(shown + drawn, key=lambda x: x["t"])
    acted = acted + moments
    v: list[dict] = []
    passed: list[str] = []

    def bad(rule: str, t0: float, t1: float, says: str, fix: str, severity: str = "major") -> None:
        v.append({"rule": rule, "t0": round(t0, 2), "t1": round(t1, 2), "severity": severity, "says": says, "fix": fix})

    start = kept[0].start if kept else 0.0
    end = kept[-1].end if kept else 0.0
    # hook.frame0 ---------------------------------------------------------------------------------------------------------------------
    first = shown[0]["t"] - start if shown else 99.0
    s0 = sf.scenes[0]
    if s0.stick or s0.backdrop is not None or any(e.start is None for e in s0.elements):
        first = 0.0          # the composer shows the opening picture from the first frame (vt/compose/composer.py), and a drawn place or a picture behind is already there
    if first > 0.6:
        bad("hook.frame0", 0.0, first, f"Nothing is on screen until {first:.1f} s.", "Anchor the first picture on the first spoken word.", "critical")
    else:
        passed.append("hook.frame0")
    # shot.layout: what was measured on the scenes the director drew
    for f in shot_faults:
        bad("shot.layout", f["t"], f["t"] + 1.0, f"Scene {f['scene']}, shot '{f['shot']}' at {f['in']:.1f} s: {f['says']}.", "Write the shot again (write_shot) with that put right; keep the rest.")
    if drawn and not shot_faults:
        passed.append("shot.layout")
    # hook.no_greeting ----------------------------------------------------------------------------------------------------------------
    said = greeting(" ".join(w.text for w in kept if w.start < start + HOOK_S))
    if said:
        bad("hook.no_greeting", start, start + HOOK_S, f"The opening greets ('{said}') instead of showing the result or the stake.",
            "Start on the result or the stake; the greeting can go, or come after the hook.")
    elif kept:
        passed.append("hook.no_greeting")
    # hook.topic ----------------------------------------------------------------------------------------------------------------------
    opening = [w.text for w in kept[:14]]
    topic = T.topic_terms((w.text for w in kept), opening, 2)
    ctx = CX.load(project)
    names = [e.name for e in (ctx.entities if ctx else [])]
    keys = {T._stem(T.norm(x)) for x in topic + names}
    early = [s for s in shown if s["t"] - start <= 1.2]
    about = any(T._stem(T.norm(w)) in keys for s in early for t in s["texts"] for w in t.split())
    if not about and sf.scenes[0].shot:
        # a drawing says what it is by the names of its shapes: "phone" while the voice says "your phone battery" is the subject, whatever the most frequent words are
        first_words = {T._stem(T.norm(w)) for w in opening if len(T.norm(w)) >= 4 and T.norm(w) not in FUNCTION_WORDS}
        about = any(T._stem(T.norm(w)) in first_words for s in early if s["type"] == "shot" for t in s["texts"] for w in t.split())
    if topic and not about:
        bad("hook.topic", 0.0, 1.2, f"The first picture is not about the topic ({', '.join(topic)}).",
            f"Open on '{topic[0]}': its picture, or the word in big type, from the first frame.", "critical")
    else:
        passed.append("hook.topic")
    # sync.numbers_true / sync.numbers_shown -------------------------------------------------------------------------------------------
    spoken = _spoken_numbers(tr, beats, meta.language)
    said = (set().union(*[_forms(n["val"]) for n in spoken]) if spoken else set()) | _spoken_parts(" ".join(w.text for w in tr.kept()))
    for s in shown:
        for x in s["numbers"] if s["type"] not in WORKING else ():
            if x not in said and round(x, 2) not in said and x not in (0.0, 1.0):
                bad("sync.numbers_true", s["t"], s["t"] + 1.5, f"Scene {s['scene']} shows {x:g}, which was never said.",
                    "Show only the figures the voice says; fix the element or the transcript.", "critical")
    if not any(x["rule"] == "sync.numbers_true" for x in v):
        passed.append("sync.numbers_true")
    for n in spoken:
        near = [s for s in shown if abs(s["t"] - n["t"]) <= 1.5 and (_forms(n["val"]) & s["numbers"])]
        if not near:
            bad("sync.numbers_shown", n["t"], n["t"] + 1.5, f"'{n['disp']}' is said at {n['t']:.1f} s but not shown.",
                "Add a number card (value, big number or chart) on that word.",
                "major" if n["kind"] in ("percent", "money") or n["val"] >= 100 else "minor")     # "ten years ago" in a story need not be a card
    if spoken and not any(x["rule"] == "sync.numbers_shown" for x in v):
        passed.append("sync.numbers_shown")
    # sync.names_shown -----------------------------------------------------------------------------------------------------------------
    for e in (ctx.entities if ctx else []):
        t0 = words[e.mentions[0]].start if e.mentions and e.mentions[0] in words else None
        if t0 is None:
            continue
        key = T.norm(e.name)
        if any(a - 1.5 <= t0 <= b + 1.5 and key in names for a, b, names in figures):
            continue                                   # a cartoon figure of that name is on screen
        if not any(abs(s["t"] - t0) <= 1.5 and any(key in T.norm(t) for t in s["texts"]) for s in shown):
            bad("sync.names_shown", t0, t0 + 1.5, f"'{e.name}' is named at {t0:.1f} s but nothing on screen names it.",
                "Show its logo, picture or name on that word.")
    if not any(x["rule"] == "sync.names_shown" for x in v):
        passed.append("sync.names_shown")
    # pacing.change ---------------------------------------------------------------------------------------------------------------------
    times = sorted({start} | {s["t"] for s in shown} | set(acted) | {end})
    for a, b in zip(times, times[1:]):
        if b - a > 3.0:
            bad("pacing.change", a, b, f"Nothing new for {b - a:.1f} s.", "Add the next picture, a number or the key word in type inside this stretch.")
    if not any(x["rule"] == "pacing.change" for x in v):
        passed.append("pacing.change")
    # pacing.one_at_a_time ----------------------------------------------------------------------------------------------------------------
    for a, b in zip(shown, shown[1:]):
        if 0 <= b["t"] - a["t"] < 0.35 and a["scene"] == b["scene"] and not (a.get("part") or b.get("part")):      # the stops of one route may follow quickly
            bad("pacing.one_at_a_time", a["t"], b["t"], f"Two things arrive together at {a['t']:.1f} s.", "Move the second to the next word.", "minor")
    if not any(x["rule"] == "pacing.one_at_a_time" for x in v):
        passed.append("pacing.one_at_a_time")
    # pacing.variety --------------------------------------------------------------------------------------------------------------------
    run, prev = 0, None
    for sc in sf.scenes:
        form = f"shot {sc.shot}" if sc.shot else sc.layout                 # each drawn scene is a form of its own
        run = run + 1 if form == prev else 1
        prev = form
        if run == 4:
            bad("pacing.variety", 0.0, 0.0, f"Four '{sc.layout}' scenes in a row (up to {sc.id}).", "Change the form of one: a list, a big number, a full-frame picture.", "minor")
    if not any(x["rule"] == "pacing.variety" for x in v):
        passed.append("pacing.variety")
    # pacing.dwell / pacing.read_time ---------------------------------------------------------------------------------------------------------
    kept_words = sorted(words.values(), key=lambda w: w.start)
    beat_end = {b.id: b.end for b in beats.beats}
    for i, sc in enumerate(sf.scenes):
        last_scene = i == len(sf.scenes) - 1
        scene_end = max([beat_end[b] for b in sc.beats if b in beat_end], default=0.0)
        for e in sc.elements:
            w = words.get(getattr(e, "at_word", None))
            if w is None or getattr(e, "type", "") == "cartoon":
                continue
            t0 = e.start if e.start is not None else w.start
            u = words.get(getattr(e, "until_word", None) or "")
            t1 = e.end if e.end is not None else (u.end if u else scene_end)
            if t1 <= t0:
                continue
            if t1 - t0 < 1.5 and not last_scene:
                bad("pacing.dwell", t0, t1, f"Scene {sc.id}: a {getattr(e, 'type', 'element')} is on screen for only {t1 - t0:.1f} s.", "Keep it at least 1.5 s, or drop it.", "minor")
            d = e.model_dump()
            text = " ".join(str(d[k]) for k in ("text", "label", "title", "caption", "quote") if isinstance(d.get(k), str) and d[k])
            letters = sum(c.isalnum() for c in text)
            need = letters / 15 + 1.5
            said = {T.norm(x.text) for x in kept_words if t0 - 1 <= x.start <= t1 + 1}
            on_screen = [T.norm(x) for x in text.split()]
            if letters and t1 - t0 < need and not all(x in said for x in on_screen):
                bad("pacing.read_time", t0, t1, f"Scene {sc.id}: '{text[:40]}' needs {need:.1f} s to read and gets {t1 - t0:.1f} s, and the voice does not say it.", "Use fewer words or keep it longer.", "minor")
    for rule in ("pacing.dwell", "pacing.read_time"):
        if not any(x["rule"] == rule for x in v):
            passed.append(rule)
    # captions.safe -------------------------------------------------------------------------------------------------------------------------
    if meta.aspect == "9:16":
        for sc in sf.scenes:
            at = next((words[i].start for b in beats.beats if b.id in sc.beats for i in b.word_ids if i in words), 0.0)
            if sc.caption.y is not None and sc.caption.y > 1 - 340 / 1920:
                bad("captions.safe", at, at + 1, f"Scene {sc.id}: its captions sit in the bottom 340 px, under the platform's buttons.", "Move them up.")
            for e in sc.elements:
                x, y = getattr(e, "x", None), getattr(e, "y", None)
                if getattr(e, "type", "") != "cartoon" and ((x is not None and x > 1 - 160 / 1080) or (y is not None and y > 1 - 340 / 1920)):
                    bad("captions.safe", at, at + 1, f"Scene {sc.id}: a {getattr(e, 'type', 'element')} is centred under the platform's buttons.", "Move it away from the bottom 340 px and the right 160 px.", "minor")
        if not any(x["rule"] == "captions.safe" for x in v):
            passed.append("captions.safe")
    else:
        passed.append("captions.safe")
    # captions.chunks ---------------------------------------------------------------------------------------------------------------------
    for c in build_caption_chunks(kept, 4, 28, set()):
        ws = [w["text"] for w in c["words"]]
        last = ws[-1].strip(" ,.;:!?\"'").lower()
        if len(ws) > 4 or (len(ws) > 1 and last in FUNCTION_WORDS and not ws[-1].rstrip().endswith((",", ".", "!", "?"))):
            bad("captions.chunks", c["start"], c["end"], f"Caption line '{' '.join(ws)}' breaks the phrase.", "Re-split the line (the composer does it).", "minor")
    if not any(x["rule"] == "captions.chunks" for x in v):
        passed.append("captions.chunks")
    # picture.place: the approved shot list, when the video is drawn from one ------------------------------------------------------------
    plan_doc = read_json(project.dir / "plan_doc.json", None)
    if plan_doc:
        places = (plan_doc.get("idea") or {}).get("places") or {}
        shots = [(m.get("id", ""), " ".join(x for x in (m.get("draw", ""), places.get(m.get("place", ""), "")) if x))
                 for m in plan_doc.get("moments", []) if m.get("medium", "made") == "made"]
        for x in place_problems(shots):
            bad("picture.place", 0.0, 0.0, x["says"], x["fix"])
        if shots and not any(x["rule"] == "picture.place" for x in v):
            passed.append("picture.place")
        own = [(m.get("id", ""), m.get("draw", "")) for m in plan_doc.get("moments", []) if m.get("medium", "made") == "made"]
        for x in drawable_problems(own):
            bad("picture.drawable", 0.0, 0.0, x["says"], x["fix"], "minor")
        if own and not any(x["rule"] == "picture.drawable" for x in v):
            passed.append("picture.drawable")
    # script.*: how the words are written -----------------------------------------------------------------------------------------------------
    sp = script_problems(" ".join(b.text for b in beats.beats), getattr(meta, "title", ""), end - start, meta.language)
    for x in sp:
        bad(x["rule"], 0.0, 0.0, x["says"], x["fix"], "minor")
    for rid in ("script.title_first", "script.easy", "script.questions"):
        if not any(x["rule"] == rid for x in sp):
            passed.append(rid)
    # style.*: what the chosen film style must keep (design/styles/<slug>/rules.json) ----------------------------------------------------------
    for x in style_problems(sf, words, beat_end, {b.id: b.start for b in beats.beats}):
        bad(x["rule"], x["t0"], x["t1"], x["says"], x["fix"], x.get("severity", "minor"))
    if _style_of(sf) and not any(x["rule"].startswith("style.") for x in v):
        passed.append("style.rules")
    # ending.no_fluff -------------------------------------------------------------------------------------------------------------------
    tail = " ".join(w.text for w in kept[int(len(kept) * 0.8):])
    said = end_signal(tail)
    if said:
        bad("ending.no_fluff", end - 3, end, f"The ending says '{said}'.", "End on the payoff line instead; ask for the subscription mid-video, after a moment of value.")
    else:
        passed.append("ending.no_fluff")
    weight = {"critical": 20, "major": 8, "minor": 3}
    score = max(0, 100 - sum(weight[x["severity"]] for x in v))
    _ = _is_numberish
    return {"score": score, "violations": sorted(v, key=lambda x: (["critical", "major", "minor"].index(x["severity"]), x["t0"])),
            "passed": passed, "skipped": [r["id"] for r in RULES if not r["measured"]]}


# ----------------------------------------------------------------------------- automatic fixes
def fix_numbers(sf, tr, beats, language: str) -> list[str]:
    """Never show a figure nobody said (owner rule; facts.never_fabricate). Every number an element shows that was not spoken is replaced by
    the spoken number nearest in time (within 3 s, same kind: a percent for a percent); with none near, the element loses that figure
    (a card keeps its label) or, if the figure was all it showed, is removed. Returns what changed."""
    from .schema import Scene

    words = {w.id: w for w in tr.kept()}
    spoken = _spoken_numbers(tr, beats, language)
    said = (set().union(*[_forms(n["val"]) for n in spoken]) if spoken else set()) | _spoken_parts(" ".join(w.text for w in tr.kept()))
    changed: list[str] = []

    def fmt(v: float) -> str:
        return f"{v:g}" if v < 1e5 else f"{v:,.0f}"

    for sc in sf.scenes:
        keep = []
        for e in sc.elements:
            w = words.get(getattr(e, "at_word", None))
            d = e.model_dump()
            shown = _numbers_in(_strings(d))
            wrong = [x for x in shown if x not in said and round(x, 2) not in said and x not in (0.0, 1.0)]
            if not wrong or w is None or d.get("type") in WORKING:
                keep.append(e)
                continue
            near = sorted((n for n in spoken if abs(n["t"] - w.start) <= 3.0), key=lambda n: abs(n["t"] - w.start))

            def swap(obj, key=""):
                if isinstance(obj, str):
                    def rep(m):
                        x = float(m.group(1).replace(",", ""))
                        if x in said or x in (0.0, 1.0):
                            return m.group(0)
                        pct = obj[m.end():m.end() + 1] == "%"
                        cand = [n for n in near if (n["disp"].endswith("%")) == pct] or near
                        return fmt(cand[0]["val"]) if cand else ""
                    return re.sub(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)", rep, obj)
                if isinstance(obj, dict):
                    return {k: (v if k in HIDDEN else swap(v, k)) for k, v in obj.items()}
                if isinstance(obj, list):
                    return [swap(v, key) for v in obj]
                if isinstance(obj, (int, float)) and not isinstance(obj, bool) and key in SHOWN_NUMBERS and obj not in said and obj not in (0, 1):
                    return near[0]["val"] if near else None
                return obj
            new = swap(d)
            try:
                fixed = type(e).model_validate({k: v for k, v in new.items() if v is not None})
            except Exception:                                                           # noqa: BLE001
                fixed = None
            if fixed is not None and _numbers_in(_strings(fixed.model_dump())) and not [
                    x for x in _numbers_in(_strings(fixed.model_dump())) if x not in said and x not in (0.0, 1.0)]:
                keep.append(fixed)
                changed.append(f"{sc.id}: {sorted(wrong)} -> said figures")
            else:
                changed.append(f"{sc.id}: removed a {d.get('type')} showing unsaid {sorted(wrong)}")
        sc.elements = keep
        if not sc.elements:                                                             # a scene needs something on screen: the spoken key word
            first = next((words[i] for b in sc.beats for bb in beats.beats if bb.id == b for i in bb.word_ids if i in words), None)
            if first is not None:
                from .schema import Keyword

                sc.elements = [Keyword(at_word=first.id, text=first.text.strip(" ,.;:!?।")[:24], style="underline")]
    _ = Scene
    return changed


# ----------------------------------------------------------------------------- the hook fix
def fix_hook(sf, tr, project=None) -> Optional[str]:
    """When the first picture is not about the topic, open on the topic in big type, anchored on the first spoken word (a named thing said in
    the opening, else the strongest topic word). Returns what was added, or None."""
    from .schema import Keyword
    from .visuals import terms as T

    kept = tr.kept()
    if not kept or not sf.scenes:
        return None
    words = {w.id: w for w in kept}
    topic = T.topic_terms((w.text for w in kept), [w.text for w in kept[:14]], 1)
    try:                                                          # a named thing said in the opening ("power bank") beats a single word ("smallest")
        from . import context as CX

        ctx = CX.load(project) if project is not None else None
        opening_ids = {w.id for w in kept[:14]}
        named = [e.name for e in (ctx.entities if ctx else []) if set(e.mentions) & opening_ids]
        if named:
            topic = [named[0]]
    except Exception as _e:  # noqa: BLE001 — the topic of the opening could not be named
        logging.getLogger(__name__).warning("the topic of the opening could not be named: %s", _e, exc_info=True)
        pass
    if not topic:
        return None
    key = T._stem(T.norm(topic[0]))
    sc = sf.scenes[0]
    early = [e for e in sc.elements if getattr(e, "at_word", None) in words and words[e.at_word].start - kept[0].start <= 1.2]
    if any(key in {T._stem(T.norm(w)) for t in _strings(e.model_dump()) for w in t.split()} for e in early):
        return None
    if sc.stick or sc.backdrop is not None or len(sc.elements) >= 4:
        return None
    if any(getattr(e, "type", "") not in ("sticker", "keyword", "icon", "title", "tag") for e in sc.elements):
        return None          # a cartoon, chart or card is the opening picture; a typed word added to it would sit above it for the whole scene
    label = topic[0][:24]
    el = Keyword(at_word=kept[0].id, text=label, style="underline")   # the topic in big type: a dictionary picture can take the wrong sense ("yield" -> a road sign)
    sc.elements.insert(0, el)
    return f"{el.type} '{label}'"
