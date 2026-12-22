"""Route maps (PLAN-CREATOR-KIT C6): places by name, English or Bangla, drawn as a map whose route travels from stop to stop.

The outlines and places are Natural Earth (public domain), kept in design/maps (scripts/build_maps.py). One drawing serves two uses: the scene element
`route_map`, which any director can place, and the full-screen graphic `route-map` of the Effects tab. Python works out the picture (what is in view,
where each pin and its name sits); renderer/runtime/vt-map.js draws and moves it. A name that is not found is left off and named, never guessed far off.
"""
from __future__ import annotations

import difflib
import gzip
import json
import math
import re
import unicodedata
from functools import lru_cache
from typing import Any, Optional

from . import paths

MAX_STOPS = 8
W = 1000.0                         # every map is drawn 1000 wide; the height follows the shape asked for
# how Bangla speakers write places whose Natural Earth name is spelled another way
SPOKEN = {"China": ("চীন", "চিন"), "United States": ("আমেরিকা", "যুক্তরাষ্ট্র"), "United Kingdom": ("যুক্তরাজ্য", "ব্রিটেন"), "Kunming": ("কুনমিং",), "Ganzhou": ("গানঝৌ", "গানজৌ", "গানচৌ"),
          "Guangzhou": ("গুয়াংজু", "গুয়াংঝৌ", "গুয়াংজৌ"), "Shenzhen": ("শেনজেন", "শেনঝেন"), "Nanchang": ("নানচাং",), "Wuhan": ("উহান",), "Chengdu": ("চেংদু",), "Beijing": ("বেইজিং", "বেজিং")}
_LATLON = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$")
_BN = re.compile(r"[\u0980-\u09ff]")


def _load(name: str) -> Any:
    return json.loads(gzip.decompress((paths.DESIGN / "maps" / name).read_bytes()))


def _key(s: str) -> str:
    """How a name is compared: no case, accents, marks or spaces. Bangla signs are letters here and stay."""
    s = unicodedata.normalize("NFD", s.casefold())
    if not _BN.search(s):
        s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[\s.'’`\-\u200c\u200d]+", "", unicodedata.normalize("NFC", s))


@lru_cache(maxsize=1)
def _places() -> tuple[list[dict], dict[str, list[int]]]:
    rows, index = [], {}
    for n, (name, bn, alts, country, lat, lon, pop) in enumerate(_load("places.json.gz")):
        rows.append({"name": name, "bn": bn, "country": country, "lat": lat, "lon": lon, "pop": pop})
        for k in {_key(x) for x in (name, bn, *alts) if x}:
            index.setdefault(k, []).append(n)
    for name, ways in SPOKEN.items():
        for k in {_key(w) for w in ways}:
            index[k] = list(index[_key(name)])
    return rows, index


@lru_cache(maxsize=1)
def _countries() -> list[dict]:
    d = _load("countries.json.gz")
    out = []
    for c in d["countries"]:
        rings = []
        for r in c["rings"]:
            x = y = 0
            pts = []
            for i in range(0, len(r), 2):
                x, y = x + r[i], y + r[i + 1]
                pts.append((x / d["scale"], y / d["scale"]))
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            rings.append((min(xs), min(ys), max(xs), max(ys), pts))
        out.append({"name": c["name"], "rings": rings})
    return out


def _lookup(text: str) -> Optional[dict]:
    rows, index = _places()
    city, _, country = (x.strip() for x in text.partition(","))
    hits = [rows[i] for i in index.get(_key(city), [])]
    if country:                                                             # "Hyderabad, Pakistan"
        want = {rows[i]["country"] for i in index.get(_key(country), []) if not rows[i]["pop"]}
        hits = [h for h in hits if h["country"] in want] if want else []
    if hits:
        return max(hits, key=lambda h: h["pop"] or 1e12)                    # a country's own name wins over a town called the same
    if _BN.search(city) and len(city) >= 5 and not country:                 # Bangla spells foreign names more than one way: কুনমিং, খুনমিং
        near = difflib.get_close_matches(_key(city), [k for k in index if _BN.search(k)], n=1, cutoff=0.8)
        if near:
            return {**max((rows[i] for i in index[near[0]]), key=lambda h: h["pop"] or 1e12), "near": True}
    return None


def find(line: str) -> Optional[dict]:
    """One stop from what was typed: "ঢাকা", "Hyderabad, Pakistan", "আমার ক্যাম্পাস | Kunming" (its own label), or "Label | 25.07, 102.68"."""
    label, bar, where = (x.strip() for x in line.partition("|"))
    where = where if bar and where else label
    at = _LATLON.match(where)
    if at:
        lat, lon = float(at[1]), float(at[2])
        return {"label": label if bar else "", "name": label, "country": "", "lat": lat, "lon": lon} if abs(lat) <= 85 and abs(lon) <= 180 else None
    hit = _lookup(where)
    if not hit:
        return None
    shown = label if bar else label.partition(",")[0].strip()
    return {"label": shown, "name": hit["name"], "country": hit["country"], "lat": hit["lat"], "lon": hit["lon"], **({"near": True} if hit.get("near") else {})}


def suggest(q: str, n: int = 8) -> list[dict]:
    """Places whose name begins with what is being typed, the biggest first."""
    k = _key(q.partition("|")[2] or q)
    if len(k) < 2:
        return []
    rows, index = _places()
    ids = {i for key, v in index.items() if key.startswith(k) for i in v}
    return [{"name": r["name"], "bn": r["bn"], "country": r["country"]} for r in sorted((rows[i] for i in ids), key=lambda r: -(r["pop"] or 1e12))[:n]]


def nearest(lat: float, lon: float, within_km: float = 60.0) -> Optional[dict]:
    """The town a photo was taken in or near, from its GPS position."""
    best, far = None, within_km
    c = math.cos(math.radians(lat))
    for r in _places()[0]:
        if not r["pop"] or abs(r["lat"] - lat) > 1:
            continue
        d = 111.2 * math.hypot(r["lat"] - lat, ((r["lon"] - lon + 180) % 360 - 180) * c)
        if d < far:
            best, far = r, d
    return best


# ---------------------------------------------------------------------------------------------------------------------------- the picture
def _merc(lat: float) -> float:
    return math.degrees(math.log(math.tan(math.pi / 4 + math.radians(max(-84.0, min(84.0, lat))) / 2)))


def _clip(pts: list, x0: float, y0: float, x1: float, y1: float) -> list:
    """The part of an outline inside the view (Sutherland-Hodgman), so a map carries only what it shows."""
    for axis, limit, keep_less in ((0, x0, False), (0, x1, True), (1, y0, False), (1, y1, True)):
        out = []
        for i, b in enumerate(pts):
            a = pts[i - 1]
            ia, ib = ((a[axis] <= limit) == keep_less or a[axis] == limit), ((b[axis] <= limit) == keep_less or b[axis] == limit)
            if ia != ib:
                t = (limit - a[axis]) / (b[axis] - a[axis])
                out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            if ib:
                out.append(b)
        pts = out
        if not pts:
            break
    return pts


def _inside(lon: float, lat: float, pts: list) -> bool:
    hit = False
    for i, (xb, yb) in enumerate(pts):
        xa, ya = pts[i - 1]
        if (ya > lat) != (yb > lat) and lon < (xb - xa) * (lat - ya) / (yb - ya) + xa:
            hit = not hit
    return hit


def _labels(stops: list[dict], fs: float, h: float) -> None:
    """Each name goes above its pin, or below, right or left when that would cover another name, another pin or leave the map."""
    taken = [(s["x"] - fs * .35, s["y"] - fs * .35, s["x"] + fs * .35, s["y"] + fs * .35) for s in stops]
    for i, s in enumerate(stops):
        w, best = len(re.sub(r"[\u0981-\u0983\u09bc\u09be-\u09cd\u09d7]", "", s["label"])) * fs * .62 + fs * .3, None
        for side, cx, cy in (("above", s["x"], s["y"] - fs * 1.05), ("below", s["x"], s["y"] + fs * 1.05), ("right", s["x"] + w / 2 + fs * .6, s["y"]), ("left", s["x"] - w / 2 - fs * .6, s["y"])):
            cx = min(max(cx, w / 2 + fs * .3), W - w / 2 - fs * .3) if side in ("above", "below") else cx      # near an edge the name slides in, the pin stays
            box = (cx - w / 2, cy - fs * .62, cx + w / 2, cy + fs * .62)
            over = sum(max(0, min(box[2], b[2]) - max(box[0], b[0])) * max(0, min(box[3], b[3]) - max(box[1], b[1])) for j, b in enumerate(taken) if j != i)
            out = max(0, fs * .3 - box[0]) + max(0, box[2] - W + fs * .3) + max(0, fs * .3 - box[1]) + max(0, box[3] - h + fs * .3)
            score = over + out * fs * 2 + (fs * fs if side in ("right", "left") else 0)              # above or below reads best
            if best is None or score < best[0] - 1:
                best = (score, side, cx, cy, box)
        s["side"], s["lx"], s["ly"] = best[1], round(best[2], 1), round(best[3], 1)
        taken.append(best[4])


@lru_cache(maxsize=64)
def _draw(lines: tuple[str, ...], ratio: float, low: float) -> str:
    h = round(W / ratio, 1)
    found = [(ln, find(ln)) for ln in lines]
    stops, missing = [dict(s) for _, s in found if s], [ln for ln, s in found if not s]
    if not stops:
        return json.dumps({"w": W, "h": h, "stops": [], "missing": missing})
    lons = [s["lon"] for s in stops]
    east = [x + 360 if x < 0 else x for x in lons]
    if max(east) - min(east) < max(lons) - min(lons):                       # the short way round is across the Pacific
        lons = east
        for s, x in zip(stops, east):
            s["lon"] = x
    ys = [_merc(s["lat"]) for s in stops]
    # the route takes the middle 60 % of the width and of the height left above the captions; a single place shows its surroundings
    span = max((max(lons) - min(lons)) / .6, (max(ys) - min(ys)) / (.6 * low) * ratio, 14.0)
    k, cx, cy = W / span, (min(lons) + max(lons)) / 2, (min(ys) + max(ys)) / 2
    px = lambda lon, y: ((lon - cx) * k + W / 2, h * low / 2 + h * .02 - (y - cy) * k)
    m = 30
    fine, small = (1.1, 1.5) if span < 60 else (2.4, 5.0)                     # a view of half the world needs no small islands
    land, hot = [], []
    named = {s["country"] for s in stops if s["country"]}
    free = [s for s in stops if not s["country"]]
    for c in _countries():
        if c["name"] == "Antarctica" and "Antarctica" not in named:         # on this projection it is a wall along the bottom edge
            continue
        here = c["name"] in named or any(_inside((s["lon"] + 180) % 360 - 180, s["lat"], r[4]) for s in free for r in c["rings"] if r[0] <= (s["lon"] + 180) % 360 - 180 <= r[2] and r[1] <= s["lat"] <= r[3])
        for x0, y0, x1, y1, pts in c["rings"]:
            for shift in (-360, 0, 360):
                ax, ay = px(x0 + shift, _merc(y1))
                bx, by = px(x1 + shift, _merc(y0))
                if bx < -m or ax > W + m or by < -m or ay > h + m or (bx - ax < small and by - ay < small):
                    continue
                pic = _clip([px(lon + shift, _merc(lat)) for lon, lat in pts], -m, -m, W + m, h + m)
                thin: list = []
                for p in pic:                                               # points closer than a pixel or so of a phone picture say nothing
                    if not thin or abs(p[0] - thin[-1][0]) + abs(p[1] - thin[-1][1]) > fine:
                        thin.append(p)
                if len(thin) > 2:
                    (hot if here else land).append("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in thin) + "Z")
    fs = round(min(W, h) * (.062 if ratio > 1.2 else .054), 1)
    for s in stops:
        s["x"], s["y"] = (round(v, 1) for v in px(s["lon"], _merc(s["lat"])))
    _labels(stops, fs, h * (low if low < 1 else 1))
    legs = []
    for a, b in zip(stops, stops[1:]):
        d = math.hypot(b["x"] - a["x"], b["y"] - a["y"])
        legs.append([a["x"], a["y"], round((a["x"] + b["x"]) / 2, 1), round((a["y"] + b["y"]) / 2 - d * .22, 1), b["x"], b["y"]])
    return json.dumps({"w": W, "h": h, "fs": fs, "land": "".join(land), "hot": "".join(hot), "legs": legs, "missing": missing,
                       "stops": [{q: s[q] for q in ("label", "x", "y", "lx", "ly")} for s in stops]}, ensure_ascii=False)


def draw(lines: list[str], ratio: float, low: float = 1.0) -> dict:
    """The map for these stops, `ratio` wide to high. `low`: how far down the picture the route may reach (captions sit below it)."""
    return json.loads(_draw(tuple(x.strip() for x in lines if x.strip())[:MAX_STOPS], round(ratio, 3), low))


def attach(els_or_clip: dict, frame_ratio: float) -> dict:
    """Give a `route_map` element or a `route-map` graphic its drawing, for the page."""
    if els_or_clip.get("type") == "route_map":
        return {**els_or_clip, "map": draw(els_or_clip["stops"], 1.9 if frame_ratio > 1.2 else 1.0)}
    if els_or_clip.get("preset") == "route-map":
        return {**els_or_clip, "map": draw(str(els_or_clip.get("text") or "").split("\n"), frame_ratio, .78 if frame_ratio < .8 else .86)}
    return els_or_clip
