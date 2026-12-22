"""Direction for the AI director: the lessons finished videos taught us, written once and read by every AI that directs a video.

These are not checks. The AI directs the video; it reads these lessons the way a director reads notes from the last cut (Claude or Codex over
MCP, the local AI, the Cartoon 2 scene designer all get `prompt(scope)`). Code never rejects a plan for them.

Adding a lesson: append a Rule with the incident in `why` (date, video) and the direction in `say`. Scopes: "plan" (every scene plan),
"story" (Cartoon 2 scenes), "cartoon" (Cartoon 1 scenes). Keep `say` short and concrete: it is a prompt.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Rule:
    id: str
    scopes: tuple[str, ...]
    say: str        # what the AI is told, one or two sentences
    why: str        # the incident that taught it


RULES: list[Rule] = [
    Rule("kind-people", ("plan", "story", "cartoon"),
         "Draw people kindly and with dignity, so any viewer is comfortable: never mock a body, skin colour, religion, job or accent; no stereotypes. "
         "Families, elders and children look warm and respectful; prefer calm or smiling faces unless the words are sad or frightening.",
         "Owner, 2026-11-05: 'Characters should be acceptable to other viewers'."),
    Rule("no-violence", ("plan", "story", "cartoon"),
         "Show only what the words say. No violence, blood or weapons on screen; a frightening moment is a dark background and a face.",
         "Story-engine house rule, kept for every cartoon."),
    Rule("show-it-once", ("plan", "cartoon", "story"),
         "Show each thing once in a scene: a number already on a card is not counted again beside it, a clock at ten needs no '10' next to it.",
         "2026-11-05 Cartoon 1 test: '250' appeared twice and '10' sat beside a clock at ten."),
    Rule("faces-stay-clear", ("plan", "cartoon", "story"),
         "Nothing covers a face. When characters fill the frame, give cards and stickers x and y where nobody stands (the sky, a wall, an empty side).",
         "2026-11-05 Cartoon 1 test: a big '$' sticker sat on the hero's face in five scenes."),
    Rule("cast-by-id", ("story",),
         "Refer to a character by its cast id (hero, mother ...) in `char`, never by its name.",
         "2026-11-05 Cartoon 2 test 3: the AI wrote 'Maya' as the char and the video fell back to the rule planner."),
    Rule("pronouns-decide-gender", ("story", "cartoon"),
         "A character's look follows the script: she/her is a woman or girl, he/him a man or boy; a named person keeps one look for the whole video.",
         "2026-11-05 Cartoon 2 test 3: Maya was drawn as a boy."),
    Rule("one-language", ("plan", "story", "cartoon"),
         "Everything on screen is in the narration's language and script: role names (Mom, not মা), labels and digits.",
         "2026-11-05 Cartoon 2 test 3: an English video called the mother 'মা'."),
    Rule("short-tags", ("story",),
         "A scene tag is one or two whole words (a place or a time), or none.",
         "2026-11-05 Cartoon 2: tags were cut mid-word ('Mother Hugs Daug')."),
    Rule("choices-win", ("plan", "story", "cartoon"),
         "What the user chose (voice, music, sounds, captions, style) is kept exactly; only what they left on Automatic is yours to decide.",
         "Owner, 2026-11-04: 'if i choose settings rather auto detect it should respect it'."),
    Rule("true-stories", ("plan", "story", "cartoon"),
         "When someone tells their own life, show only what they say happened. Their own photos and clips come first, each at the moment its caption, date or place belongs to; "
         "never pass off another picture as theirs. A drawn or generated moment is a reconstruction: label it (কল্পিত দৃশ্য / Reconstruction). A cost, scholarship, visa rule or app from "
         "years ago carries 'আমার সময়ে' / 'back then'. A journey between named places is a route_map; a new place or year gets a small card with the place and the year.",
         "Owner's story series, 2026-12-17 (PLAN-CREATOR-KIT C6): true events only."),
    # the owner's retention playbook (PLAN-CREATOR-KIT C3, 2026-12-17): how his own channels are scripted and edited
    Rule("hook-no-greeting", ("plan", "story", "cartoon"),
         "The first frame is the most interesting one (the result, a face mid-sentence), never a logo; the first 5 seconds show the result or say "
         "the stake, with no greeting, no name and no 'today we will see' (আজকে আমরা দেখব).",
         "Owner's retention playbook, 2026-12-17: viewers decide in the first seconds."),
    Rule("promise-proof-loop", ("plan", "story"),
         "By 30 seconds: promise what the viewer gets by the end, give one proof (a screen, a number) and open a loop that only the ending closes.",
         "Owner's retention playbook, 2026-12-17."),
    Rule("re-hooks", ("plan",),
         "In a video longer than four minutes, put a re-hook near 3:00 and again near 6:00: a surprise, a demo, a number or a chapter card. "
         "In minute one something new every 5-10 s, after that every 15-30 s.",
         "Owner's retention playbook, 2026-12-17: long talking-head videos lose people at those points."),
    Rule("never-signal-the-end", ("plan", "story", "cartoon"),
         "End right after the payoff. Never announce the end ('ভিডিও এখানেই শেষ', 'that's it for today'); a subscribe ask goes mid-video, "
         "after a moment of value.",
         "Owner's retention playbook, 2026-12-17."),
]


def rules_for(scope: str) -> list[Rule]:
    return [r for r in RULES if scope in r.scopes]


def prompt(scope: str = "plan", start: int = 1) -> str:
    """The notes for one kind of director, numbered, ready to append to its brief."""
    lines = [f"{n}. {r.say}" for n, r in enumerate(rules_for(scope), start)]
    return "DIRECTOR'S NOTES (lessons from earlier videos; use your judgement)\n" + "\n".join(lines)


def listing() -> list[dict]:
    """Every note for the Studio, the CLI and MCP (one list behind all three)."""
    return [{"id": r.id, "scopes": list(r.scopes), "say": r.say, "why": r.why} for r in RULES]
