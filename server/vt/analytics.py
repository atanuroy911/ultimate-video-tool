"""Results: how a posted video held its viewers, and what the channel can learn from it (PLAN-CREATOR-KIT C8).

* The numbers come from the YouTube Analytics API with the account already used for posting, from a YouTube Studio screenshot a vision model reads
  (the person checks what it read), or typed.
* A video is only compared with the same channel's own videos of a similar length: the last ten before it.
* Each place where viewers left faster than usual is mapped back to what was on screen and said there (`moments`, kept as they were when posted).
* What happened in two or more videos can become a note for the channel's director. The AI words it, the person decides; it is a note, never a rule in code.

Kept with the project: results.json (the numbers) and posted.json (the timeline as posted). The channel's other videos are cached in DATA/social/numbers.json.
"""
from __future__ import annotations

import json
import re
import statistics
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Optional

import httpx

from . import paths
from .util import now_iso, read_json, write_json

REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports"
DATA_API = "https://www.googleapis.com/youtube/v3"
SCOPES = ("https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly")
PEERS = 10
MIN_PEERS = 3                    # fewer than this is not "usual"
FRESH = timedelta(days=3)        # the other videos' numbers are asked for again after this
LIVELY = {"story", "cartoon", "device"}     # these move by themselves for as long as they are shown
STILL = 5.0                      # seconds without anything new on screen
VIDEO_ID = re.compile(r"(?:v=|youtu\.be/|/shorts/|/video/|/live/|/embed/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])")


class ResultsError(Exception):
    """A reason in plain words, shown to the person as it is."""


def video_id(text: str) -> str:
    text = (text or "").strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", text):
        return text
    m = VIDEO_ID.search(text)
    return m.group(1) if m else ""


# ---------------------------------------------------------------------------------------------------------------------------- YouTube
def _call(c: httpx.Client, url: str, token: str, **params) -> dict:
    r = c.get(url, params=params, headers={"Authorization": f"Bearer {token}"})
    if r.status_code < 400:
        return r.json()
    try:
        err = r.json().get("error") or {}
    except ValueError:
        err = {}
    err = err if isinstance(err, dict) else {}
    details = json.dumps(err)
    if r.status_code == 401:
        raise ResultsError("YouTube no longer accepts this account's saved access. Add the account again in Accounts.")
    if r.status_code == 403 and re.search(r"accessNotConfigured|SERVICE_DISABLED", details):
        raise ResultsError("The YouTube Analytics API is switched off in the Google project this account uses. Turn on both the YouTube Data API and the "
                           "YouTube Analytics API there, then try again.")
    if r.status_code == 403 and re.search(r"quota|rateLimit", details, re.I):
        raise ResultsError("YouTube's daily limit for this account's app is used up. Try again tomorrow.")
    if r.status_code == 403:
        raise ResultsError("This account may post, but not read its numbers. Add it again in Accounts with a token that also has the "
                           "youtube.readonly and yt-analytics.readonly permissions.")
    raise ResultsError(f"YouTube answered: {err.get('message') or 'error ' + str(r.status_code)}")


def _seconds(iso: str) -> float:
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    d, h, mi, s = (int(x or 0) for x in m.groups()) if m else (0, 0, 0, 0)
    return float(d * 86400 + h * 3600 + mi * 60 + s)


def _details(c: httpx.Client, token: str, ids: list[str]) -> list[dict]:
    if not ids:
        return []
    got = _call(c, f"{DATA_API}/videos", token, part="snippet,contentDetails", id=",".join(ids[:50]), maxResults=50).get("items", [])
    return [{"id": v["id"], "title": v["snippet"].get("title", ""), "published": v["snippet"].get("publishedAt", ""),
             "duration": _seconds(v["contentDetails"].get("duration", ""))} for v in got]


def _uploads(c: httpx.Client, token: str, limit: int = 150) -> list[str]:
    ch = _call(c, f"{DATA_API}/channels", token, part="contentDetails", mine="true").get("items", [])
    if not ch:
        return []
    playlist, ids, page = ch[0]["contentDetails"]["relatedPlaylists"]["uploads"], [], ""
    while len(ids) < limit:
        got = _call(c, f"{DATA_API}/playlistItems", token, part="contentDetails", playlistId=playlist, maxResults=50, **({"pageToken": page} if page else {}))
        ids += [i["contentDetails"]["videoId"] for i in got.get("items", [])]
        page = got.get("nextPageToken", "")
        if not page:
            break
    return ids


def _numbers(c: httpx.Client, token: str, v: dict) -> dict:
    """One video's totals and its retention curve ([share of the video, share watching])."""
    base = {"ids": "channel==MINE", "startDate": (v["published"] or "2005-01-01")[:10], "endDate": date.today().isoformat(), "filters": f"video=={v['id']}"}
    out = dict(v)
    row = (_call(c, REPORTS, token, metrics="views,averageViewDuration,averageViewPercentage", **base).get("rows") or [None])[0]
    if row:
        out.update(views=int(row[0]), avg_seconds=float(row[1]), avg_percent=round(float(row[2]), 1))
    rows = _call(c, REPORTS, token, metrics="audienceWatchRatio", dimensions="elapsedVideoTimeRatio", **base).get("rows") or []
    out["curve"] = [[round(float(a), 3), round(float(b), 4)] for a, b in sorted(rows)]
    return out


def _cached(c: httpx.Client, token: str, v: dict) -> dict:
    f = paths.DATA / "social" / "numbers.json"
    store = read_json(f, {}) or {}
    hit = store.get(v["id"])
    now = datetime.now(timezone.utc)
    if hit and now - datetime.fromisoformat(hit["at"]) < FRESH:
        return hit["numbers"]
    got = _numbers(c, token, v)
    store[v["id"]] = {"at": now.isoformat(), "numbers": got}
    write_json(f, dict(sorted(store.items(), key=lambda kv: kv[1]["at"])[-300:]))
    return got


def similar(duration: float, other: float) -> bool:
    return duration > 0 and 0.5 <= other / duration <= 2


def fetch(credentials: dict, vid: str, transport: Optional[httpx.BaseTransport] = None) -> dict:
    """This video's numbers and those of the channel's last ten similar videos before it."""
    from .social.core import _youtube_token

    try:
        with httpx.Client(timeout=30, transport=transport) as c:
            token = _youtube_token(credentials, c)
            mine = _details(c, token, [vid])
            if not mine:
                raise ResultsError("YouTube does not know this video. Check the link; it may have been removed.")
            me = mine[0]
            ids = _uploads(c, token)
            if vid not in ids and ids:
                raise ResultsError("This video belongs to another channel. Choose the account it was posted with.")
            near = []
            older = [i for i in (ids[ids.index(vid) + 1:] if vid in ids else [])]
            for at in range(0, len(older), 50):
                near += [v for v in _details(c, token, older[at:at + 50]) if similar(me["duration"], v["duration"])]
                if len(near) >= PEERS:
                    break
            got = _numbers(c, token, me)
            if not got["curve"] and "views" not in got:
                raise ResultsError("YouTube has no numbers for this video yet. They usually take a day or two after posting.")
            peers = [_cached(c, token, v) for v in near[:PEERS]]
    except httpx.HTTPStatusError:
        raise ResultsError("YouTube no longer accepts this account's saved access. Add the account again in Accounts.")
    except httpx.HTTPError:
        raise ResultsError("YouTube did not answer. Check the internet connection and try again.")
    return {**got, "peers": [p for p in peers if p.get("curve") or p.get("avg_percent")]}


# ---------------------------------------------------------------------------------------------------------------------------- the curve
def at(curve: list, x: float) -> Optional[float]:
    """The share still watching at x (0-1), read between the points."""
    if not curve:
        return None
    if x <= curve[0][0]:
        return curve[0][1]
    for (x0, y0), (x1, y1) in zip(curve, curve[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / ((x1 - x0) or 1)
    return curve[-1][1]


def early_second(duration: float) -> float:
    """Where "stayed past the opening" is measured: 30 s as YouTube does, 3 s in a video of a minute or less."""
    return 30.0 if duration > 60 else min(3.0, duration / 2)


def usual(peers: list[dict], duration: float) -> dict:
    """The channel's own usual numbers, once there are enough videos to call it usual."""
    out: dict = {"videos": len(peers)}
    if len(peers) < MIN_PEERS:
        return out
    pct = [p["avg_percent"] for p in peers if p.get("avg_percent") is not None]
    if len(pct) >= MIN_PEERS:
        out["avg_percent"] = round(statistics.median(pct), 1)
    early = [e for p in peers if (e := p.get("early")) is not None or
             (e := _pct(at(p.get("curve") or [], early_second(p.get("duration") or duration) / (p.get("duration") or duration)))) is not None]
    if len(early) >= MIN_PEERS:
        out["early"] = round(statistics.median(early), 1)
    curves = [p["curve"] for p in peers if p.get("curve")]
    if len(curves) >= MIN_PEERS:
        band = []
        for i in range(1, 101):
            ys = sorted(at(c, i / 100) for c in curves)
            lo, mid, hi = statistics.quantiles(ys, n=4, method="inclusive")
            band.append([i / 100, round(lo, 4), round(mid, 4), round(hi, 4)])
        out["band"] = band
    return out


def _pct(v: Optional[float]) -> Optional[float]:
    return None if v is None else round(v * 100, 1)


def drops(curve: list, duration: float, band: Optional[list] = None, most: int = 5) -> list[dict]:
    """Where viewers left faster than usual: than this channel's usual curve when it is known, else than the rest of this video."""
    if len(curve) < 8 or duration <= 0:
        return []
    ys = [at(curve, i / 100) for i in range(1, 101)]
    loss = [ys[i] - ys[i + 1] for i in range(99)]
    if band and len(band) == 100:
        expect = [max(0.0, band[i][2] - band[i + 1][2]) for i in range(99)]
    else:
        expect = [max(0.0, statistics.median(loss))] * 99
    over = [a - b for a, b in zip(loss, expect)]
    found, i = [], 0
    while i < 99:
        if over[i] <= 0.004:
            i += 1
            continue
        j = i
        while j + 1 < 99 and (over[j + 1] > 0.004 or (j + 2 < 99 and over[j + 2] > 0.004)):
            j += 1
        extra = sum(over[i:j + 1])
        if extra >= 0.02:
            found.append({"start": round((i + 1) / 100 * duration, 2), "end": round((j + 2) / 100 * duration, 2),
                          "lost": round((ys[i] - ys[j + 1]) * 100, 1), "extra": round(extra * 100, 1)})
        i = j + 1
    return sorted(sorted(found, key=lambda d: -d["extra"])[:most], key=lambda d: d["start"])


# ---------------------------------------------------------------------------------------------------------------------------- what was there
def _text(el: dict) -> str:
    for k in ("text", "label", "title", "name", "query"):
        if isinstance(el.get(k), str) and el[k].strip():
            return el[k].strip()[:80]
    return ""


def moments(project) -> dict:
    """The timeline as a viewer meets it: what appears when, and the words, in output seconds."""
    from .compose import FORMATS

    d = read_json(project.comp_dir / FORMATS[project.meta().aspect]["tag"] / "data.json", {}) or {}
    shown = []
    for s in d.get("scenes", []):
        shown.append({"at": s["start"], "end": s["end"], "scene": s.get("src") or s["id"], "type": "scene", "text": ""})
        for e in s.get("elements", []):
            shown.append({"at": max(s["start"], e.get("at") or 0), "end": s["end"], "scene": s.get("src") or s["id"], "type": e.get("type", ""), "text": _text(e)})
    for c in d.get("layers", []):
        shown.append({"at": c["start"], "end": c["end"], "scene": "", "type": c.get("type", ""), "text": _text(c)})
    media = d.get("media") or {}
    clips = {k for k, v in media.items() if v.get("kind") == "video"}
    moving = [[s["start"], s["end"]] for s in d.get("scenes", []) if (s.get("backdrop") or {}).get("media") in clips
              or any(e.get("type") in LIVELY or e.get("media") in clips for e in s.get("elements", []))]
    moving += [[c["start"], c["end"]] for c in d.get("layers", []) if c.get("type") == "video" or c.get("media") in clips]
    words = [[round(w["start"], 2), w["text"]] for c in d.get("captions", []) for w in c.get("words", [])]
    return {"duration": d.get("duration", 0), "shown": sorted(shown, key=lambda x: x["at"]), "words": words, "moving": moving}


def remember(project) -> None:
    """Called when a video is posted: later edits must not change what the viewers saw."""
    m = moments(project)
    if m["shown"] or m["words"]:
        write_json(project.dir / "posted.json", m)


def _explain(d: dict, m: dict, duration: float) -> dict:
    """A drop with what was said and shown there, and what kind of moment it was."""
    from . import craft

    # people leave because of what they just met: look a little before the fall, too
    t0, t1 = max(0.0, d["start"] - 2), d["end"]
    said = " ".join(w for t, w in m["words"] if t0 <= t <= t1)[:220]
    on = [s for s in m["shown"] if s["type"] != "scene" and s["at"] <= t1 and s["end"] > d["start"]]
    changes = [s["at"] for s in m["shown"] if s["at"] <= d["start"] + 0.1]
    still = d["start"] - max(changes) if changes and not any(a <= d["start"] <= b for a, b in m.get("moving", [])) else 0.0
    tags = []
    if d["start"] < early_second(duration):
        tags.append("opening")
        if craft.GREET.search(said) or craft.GREET_BN.search(said):
            tags.append("greeting")
    elif craft.FLUFF.search(said) or craft.FLUFF_BN.search(said):
        tags.append("goodbye")
    if still >= STILL:
        tags.append("still")
    # something shown for most of the video says nothing about one moment of it
    tags += [f"on:{k}" for k in dict.fromkeys(s["type"] for s in on) if sum(s["end"] - s["at"] for s in m["shown"] if s["type"] == k) <= duration * 0.35][:3]
    scene = next((s["scene"] for s in reversed(m["shown"]) if s["scene"] and s["at"] <= d["start"] + 0.1), "")
    return {**d, "said": said, "shown": list(dict.fromkeys(s["text"] or s["type"].replace("_", " ") for s in on))[:4], "scene": scene, "still": round(max(0.0, still), 1),
            "tags": tags}


# ---------------------------------------------------------------------------------------------------------------------------- one video's results
def path(project):
    return project.dir / "results.json"


def load(project) -> Optional[dict]:
    return read_json(path(project), None)


def _others(project) -> list[tuple]:
    """The results of the same channel's other videos (the same account's, when the videos have no channel), newest first."""
    from .project import Project

    mine, channel = load(project) or {}, project.meta().options.channel
    out = []
    for f in paths.PROJECTS.glob("*/results.json"):
        if f.parent.name == project.dir.name:
            continue
        r = read_json(f, None)
        p = Project(f.parent.name)
        if not r or not p.exists():
            continue
        same = p.meta().options.channel == channel if channel else bool(mine.get("account_id")) and r.get("account_id") == mine["account_id"]
        if same:
            out.append((p, r))
    return sorted(out, key=lambda x: x[1].get("published") or x[1]["fetched_at"], reverse=True)


def save(project, numbers: dict, *, source: str, account_id: str = "") -> dict:
    """Work out the comparison and the drops, and keep them with the project."""
    old = load(project) or {}
    m = read_json(project.dir / "posted.json", None) or moments(project)
    duration = float(numbers.get("duration") or m["duration"] or 0)
    r = {k: numbers.get(k) for k in ("id", "title", "published", "views", "avg_seconds", "avg_percent", "ctr")}
    curve = sorted([[float(x), float(y)] for x, y in numbers.get("curve") or []])
    r.update(duration=duration, curve=curve, source=source, account_id=account_id, fetched_at=now_iso(), note=old.get("note"))
    if r["avg_percent"] is None and r["avg_seconds"] and duration:
        r["avg_percent"] = round(r["avg_seconds"] / duration * 100, 1)
    if r["avg_seconds"] is None and r["avg_percent"] and duration:
        r["avg_seconds"] = round(r["avg_percent"] * duration / 100, 1)
    r["early_at"] = early_second(duration)
    r["early"] = numbers.get("early") if numbers.get("early") is not None else _pct(at(curve, r["early_at"] / duration)) if duration else None
    peers = numbers.get("peers")
    if not peers:                                                         # no YouTube account: the videos of this channel whose results are known here
        write_json(path(project), r)                                      # so the same account is found
        peers = [o for _, o in _others(project) if similar(duration, o.get("duration") or 0)][:PEERS]
    r["usual"] = usual(peers, duration)
    # a changed timeline that no longer matches the posted length cannot say what was on screen
    r["matches"] = bool(m["duration"]) and abs(m["duration"] - duration) <= max(1.5, duration * 0.03)
    found = drops(curve, duration, r["usual"].get("band"))
    r["drops"] = [_explain(d, m, duration) if r["matches"] else {**d, "said": "", "shown": [], "scene": "", "still": 0, "tags": ["opening"] if d["start"] < r["early_at"] else []}
                  for d in found]
    write_json(path(project), r)
    return r


# ---------------------------------------------------------------------------------------------------------------------------- what repeats, and the note
PLAIN = {
    "opening": ("viewers leave in the opening", "Open on the strongest moment or the question itself: viewers of this channel leave quickly when the start does not show at once what the video is about."),
    "greeting": ("viewers leave during the greeting", "Start with the point, not a greeting: viewers of this channel leave while the video says hello."),
    "goodbye": ("viewers leave when the ending is announced", "Do not announce the ending: end on the last useful point, because viewers of this channel leave as soon as they hear the video is over."),
    "still": ("viewers leave when the picture stays the same", "Give the eye something new before a picture has stood still for five seconds: viewers of this channel leave during long still pictures."),
}


def _plain(tag: str) -> tuple[str, str]:
    if tag in PLAIN:
        return PLAIN[tag]
    kind = tag.split(":", 1)[1].replace("_", " ")
    return (f"viewers leave while a {kind} is on screen", f"Keep each {kind} short and tied to the sentence being said: viewers of this channel have left while one was on screen.")


def repeated(project) -> list[dict]:
    """The kinds of moment that lost viewers in this video and in at least one other of the last ten."""
    mine = load(project)
    if not mine:
        return []
    others = _others(project)[:PEERS - 1]
    known = [mine] + [r for _, r in others]
    count: Counter = Counter()
    for r in known:
        count.update({t for d in r.get("drops", []) for t in d["tags"]})
    here = {t for d in mine.get("drops", []) for t in d["tags"]}
    out = [{"tag": tag, "videos": n, "of": len(known), "text": _plain(tag)[0]} for tag, n in count.most_common() if tag in here and n >= 2]
    return sorted(out, key=lambda x: (x["tag"].startswith("on:"), -x["videos"]))[:3]


NOTE_SCHEMA = {"type": "object", "properties": {"note": {"type": "string", "minLength": 20, "maxLength": 260}}, "required": ["note"]}
NOTE_PROMPT = """You help a video channel learn from its own numbers. Below are the moments where viewers left faster than usual, in {n} of its videos.

{facts}

{known}Write ONE note for the director who plans this channel's next videos.
- It says what to do, in words a director can act on when choosing pictures, words and pacing; plain English, at most two sentences.
- It rests only on what the moments above have in common. Do not name causes the facts do not show. Give the instruction itself; no sentence about how sure it is.
- It is about any coming video, not about this one: no times, no titles.
Answer as JSON: {{"note": "..."}}"""


def suggest(project, provider=None) -> dict:
    """A note for the channel's director, worded by the AI from the measured moments; the plain wording when no AI answers."""
    from . import channels
    from .ai import AIUnavailable, complete_json

    mine = load(project)
    if not mine or not mine.get("drops"):
        raise ResultsError("There is no moment to learn from in these results.")
    pattern = repeated(project)
    group = [(project, mine)] + ([x for x in _others(project)[:PEERS - 1] if {t for d in x[1].get("drops", []) for t in d["tags"]} & {p["tag"] for p in pattern}] if pattern else [])
    worst = max(mine["drops"], key=lambda d: d["extra"])
    tag = pattern[0]["tag"] if pattern else next(iter(worst["tags"]), "")
    ch = channels.get(project.meta().options.channel)
    facts = []
    for i, (_, r) in enumerate(group, 1):
        for d in r["drops"]:
            facts.append(f"- video {i} ({r['duration']:.0f} s long), {d['start']:.0f}-{d['end']:.0f} s: lost {d['lost']:.0f}% of viewers ({d['extra']:.0f} more than usual). "
                         + (f"Said: “{d['said'][:160]}”. " if d["said"] else "") + (f"On screen: {', '.join(d['shown'])}. " if d["shown"] else "")
                         + (f"Nothing new had appeared for {d['still']:.0f} s. " if d["still"] >= STILL else ""))
    by = "ai"
    try:
        text = complete_json(NOTE_PROMPT.format(n=len(group), facts="\n".join(facts[:24]), known="The director already knows: " + " ".join(ch.notes) + "\n\n" if ch and ch.notes else ""),
                             NOTE_SCHEMA, provider=provider, max_tokens=1200)["note"].strip()
    except AIUnavailable:
        if not tag:
            raise ResultsError("No AI is available to word a note, and these moments have nothing plain in common. Write your own note instead.")
        by, text = "plain", _plain(tag)[1]
    note = {"text": text, "by": by, "videos": pattern[0]["videos"] if pattern else 1, "state": "offered"}
    mine["note"] = note
    write_json(path(project), mine)
    return note


def settle(project, text: str = "", channel: str = "") -> dict:
    """The person's answer: with a text and a channel the note joins that channel's notes, else it is put away."""
    from . import channels

    mine = load(project)
    if not mine:
        raise ResultsError("There are no results for this video yet.")
    if text.strip():
        ch = channels.get(channel or project.meta().options.channel)
        if not ch:
            raise ResultsError("Choose the channel this note belongs to.")
        if text.strip() not in ch.notes:
            ch.notes.append(text.strip())
            channels.save(ch)
        mine["note"] = {**(mine.get("note") or {"videos": 1, "by": "person"}), "text": text.strip(), "state": "added", "channel": ch.id}
    else:
        mine["note"] = {**(mine.get("note") or {}), "state": "dismissed"}
    write_json(path(project), mine)
    return mine["note"]


# ---------------------------------------------------------------------------------------------------------------------------- a screenshot
_NUM = {"type": ["number", "null"]}
PICTURE_SCHEMA = {"type": "object", "properties": {
    "found": {"type": "boolean"}, "duration": _NUM, "views": _NUM, "avg_seconds": _NUM, "avg_percent": _NUM, "early": _NUM, "ctr": _NUM,
    "points": {"type": "array", "maxItems": 40, "items": {"type": "object", "properties": {"second": {"type": "number"}, "percent": {"type": "number"}},
                                                        "required": ["second", "percent"]}}}, "required": ["found", "points"]}
PICTURE_PROMPT = """This is a screenshot of YouTube Studio's analytics for one video. Read the numbers printed in it. Use null for anything that is not printed: never guess.
- found: true only if this really shows analytics of one video
- duration: the video's length in seconds (the last time on the retention graph's axis, or the length shown)
- views; avg_seconds: average view duration in seconds; avg_percent: average percentage viewed
- early: "still watching at around 0:30" in percent (0:03 for a Short); ctr: impressions click-through rate in percent
- points: if the audience-retention graph is visible, read this video's line (not the grey "typical" one) at 15 to 30 places from left to right, including each
  sudden fall: second on the bottom axis, percent on the side axis. Empty if there is no graph."""


def read_picture(data: bytes, provider=None) -> dict:
    import io

    from PIL import Image, UnidentifiedImageError

    from .ai import complete_json, vision_provider
    from .ai.vision import _png

    try:
        im = Image.open(io.BytesIO(data)).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise ResultsError("This file is not a picture that can be read. Use a PNG or JPEG screenshot.")
    got = complete_json(PICTURE_PROMPT, PICTURE_SCHEMA, [_png(im, 1600)], provider=provider or vision_provider(), max_tokens=3000)
    if not got["found"]:
        raise ResultsError("No video numbers were found in this picture. Use a screenshot of the video's Analytics page in YouTube Studio.")
    return {k: got.get(k) for k in ("duration", "views", "avg_seconds", "avg_percent", "early", "ctr")} | {
        "points": sorted(([max(0.0, p["second"]), max(0.0, p["percent"])] for p in got["points"]), key=lambda p: p[0])}


def from_points(points: list, duration: float) -> list:
    """Points read off a graph ([second, percent]) as a curve."""
    curve = {round(min(1.0, s / duration), 4): round(p / 100, 4) for s, p in points if s >= 0} if duration else {}
    return [[x, y] for x, y in sorted(curve.items())]
