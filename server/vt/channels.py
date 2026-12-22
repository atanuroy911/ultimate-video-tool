"""Channels: who a video is for (PLAN-CREATOR-KIT C1, C2).

A channel profile holds the platform handles, the language, the shapes for long videos and Shorts, its series, where its videos are posted,
the topics it stays away from, notes for the director, and its brand kit. The brand kit is a Look that belongs to the channel: the channel's
themes (`channel-<id>`, and `channel-<id>-<series>` where a series changes the accent) are rebuilt from the kit whenever it is saved, so the
look cannot drift between videos.

Stored per user in DATA/channels/<id>/channel.json, next to the channel's own files (logo, motion pieces, thumbnails). The four channels in
design/channels/ are written there once, as starters the person edits.
"""
from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from . import paths
from .util import read_json, write_json

SEED = paths.DESIGN / "channels"
HEX = r"^#[0-9A-Fa-f]{6}$"
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
FONT_ROLES = ("headline", "body", "caption", "numeral")


def root() -> Path:
    return paths.DATA / "channels"


class Series(BaseModel):
    id: str = Field(pattern=SLUG.pattern)
    name: str = Field(min_length=1, max_length=60)
    accent: str = Field(default="", description="the series' own accent; empty keeps the channel's")
    badge: str = Field(default="", max_length=40, description="the badge on its cards and thumbnails, e.g. CSE-এর পথে")

    @field_validator("accent")
    @classmethod
    def _hex(cls, v: str) -> str:
        if v and not re.match(HEX, v):
            raise ValueError("a colour is #RRGGBB")
        return v.upper()


class BrandKit(BaseModel):
    base: str = Field(default="paper", description="the theme the kit starts from: its look, shapes, motion and captions")
    colours: dict[str, str] = Field(default_factory=dict, description="theme colour name -> #RRGGBB")
    fonts: dict[str, list[str]] = Field(default_factory=dict, description="headline/body/caption/numeral -> [English font, Bangla font]")
    signal: str = "#F43F5E"           # calls to action, map pins, "new" badges
    highlight: str = ""               # the highlighted word on thumbnails (a series accent replaces it)
    logo: str = ""                    # a file in the channel's folder; empty: the monogram
    mark: str = Field(default="", max_length=3)    # monogram letters
    person: str = Field(default="", max_length=60)  # name on the lower third
    role: str = Field(default="", max_length=60)
    sfx: str = "pop"
    caption: str = ""                 # box/pill/underline/none; empty keeps the base theme's

    @field_validator("colours")
    @classmethod
    def _colours(cls, v: dict) -> dict:
        from .schema import ThemeColors

        names = set(ThemeColors.model_fields) - {"extra", "inks"}
        for k, c in v.items():
            if k not in names:
                raise ValueError(f"{k} is not a theme colour")
            if not re.match(HEX, c or ""):
                raise ValueError(f"{k}: a colour is #RRGGBB")
        return {k: c.upper() for k, c in v.items()}

    @field_validator("fonts")
    @classmethod
    def _fonts(cls, v: dict) -> dict:
        for k, stack in v.items():
            if k not in FONT_ROLES or not stack or not all(isinstance(f, str) and f for f in stack):
                raise ValueError(f"fonts: {k} needs a list of font names")
        return v


class Channel(BaseModel):
    id: str = Field(pattern=SLUG.pattern)
    name: str = Field(min_length=1, max_length=80)
    handles: dict[str, str] = Field(default_factory=dict)          # platform -> handle or page name
    language: Literal["bn", "en", "auto"] = "bn"
    long: Literal["16:9", "1:1", "9:16"] = "16:9"
    short: Literal["9:16", "1:1", "16:9"] = "9:16"
    series: list[Series] = Field(default_factory=list)
    post_group: str = Field(default="", max_length=80)               # the posting group (Share videos) its videos go to
    remind: list[str] = Field(default_factory=list)                  # things only the person can do after posting
    avoid: list[str] = Field(default_factory=list)                   # topics the channel never touches
    notes: list[str] = Field(default_factory=list)                   # what every director of this channel's videos reads
    brand: BrandKit = Field(default_factory=BrandKit)
    starter: bool = False                                            # one of the four written at first use; the person may change it

    def theme_name(self, series: str = "") -> str:
        s = next((x for x in self.series if x.id == series and x.accent), None)
        return f"channel-{self.id}-{s.id}"[:48] if s else f"channel-{self.id}"

    def folder(self) -> Path:
        return root() / self.id


# ---------------------------------------------------------------------------------------------------------------------------- the store
def _seed() -> None:
    """The starter channels, written once (a person who deleted them does not get them back)."""
    r = root()
    if (r / ".seeded").exists() or not SEED.is_dir():
        return
    r.mkdir(parents=True, exist_ok=True)
    for f in sorted(SEED.glob("*.json")):
        ch = Channel.model_validate(read_json(f))
        if not (r / ch.id / "channel.json").exists():
            write_json(r / ch.id / "channel.json", ch.model_dump())
    (r / ".seeded").write_text("1", encoding="utf-8")


BRING = 80            # pictures of a series that follow it into a new video


def bin_of(ch: Channel, series: str):
    """The photos and clips that belong to a series, kept as a small project of its own so every media tool works on it."""
    from .project import Project
    from .schema import ProjectMeta
    from .util import now_iso

    s = next((x for x in ch.series if x.id == series), None)
    if not s:
        return None
    p = Project(s.id, ch.folder() / "series")
    if not p.exists():
        p.dir.mkdir(parents=True, exist_ok=True)
        p.save_meta(ProjectMeta(id=s.id, title=s.name, created_at=now_iso()))
    return p


def bring_series_media(project) -> int:
    """A new video of a series starts with the series' pictures in its media, ready for the director. Returns how many came along."""
    import os

    o = project.meta().options
    ch = get(o.channel)
    b = bin_of(ch, o.series) if ch and (ch.folder() / "series" / (o.series or "-")).is_dir() else None
    items = b.meta().media[-BRING:] if b else []
    if not items:
        return 0
    meta = project.meta()
    have = {m.id for m in meta.media}
    for m in items:
        if m.id in have:
            continue
        for f in filter(None, (m.file, m.audio_file)):
            src, dst = b.dir / f, project.dir / f
            dst.parent.mkdir(parents=True, exist_ok=True)
            if src.is_file() and not dst.exists():
                try:
                    os.link(src, dst)                                     # one copy on the disk; removing it from either place leaves the other
                except OSError:
                    shutil.copyfile(src, dst)
        if (project.dir / m.file).is_file():
            meta.media.append(m.model_copy(update={"source": "series"}))
    project.save_meta(meta)
    return len(meta.media) - len(have)


def all_channels() -> list[Channel]:
    _seed()
    out = []
    for f in sorted(root().glob("*/channel.json")):
        try:
            out.append(Channel.model_validate(read_json(f)))
        except Exception:          # a hand-edited file that no longer reads: left alone, not listed
            continue
    return out


def get(cid: str) -> Optional[Channel]:
    if not cid or not SLUG.match(cid):
        return None
    _seed()
    f = root() / cid / "channel.json"
    return Channel.model_validate(read_json(f)) if f.exists() else None


def save(ch: Channel) -> Channel:
    write_json(ch.folder() / "channel.json", ch.model_dump())
    build_themes(ch)
    return ch


def delete(cid: str) -> bool:
    ch = get(cid)
    if not ch:
        return False
    shutil.rmtree(ch.folder(), ignore_errors=True)
    for t in paths.THEMES.glob(f"channel-{cid}*"):
        if t.name == f"channel-{cid}" or t.name.startswith(f"channel-{cid}-"):
            shutil.rmtree(t, ignore_errors=True)
    return True


# ---------------------------------------------------------------------------------------------------------------------------- brand -> themes
def theme_dict(ch: Channel, series: str = "") -> dict:
    """The channel's theme: the base theme with the kit's colours, fonts, captions and sound; a series changes only the accent."""
    from .project import load_theme

    try:
        t = load_theme(ch.brand.base).model_dump(exclude_none=True)
    except (FileNotFoundError, ValueError):
        t = load_theme("paper").model_dump(exclude_none=True)
    t["color"].update(ch.brand.colours)
    s = next((x for x in ch.series if x.id == series), None)
    if s and s.accent:
        t["color"]["accent"] = s.accent
        t["color"]["highlight_bg"] = s.accent
    for role, stack in ch.brand.fonts.items():
        t["font"][role] = list(stack)
    if ch.brand.caption and isinstance(t.get("caption"), dict):
        t["caption"]["style"] = ch.brand.caption
    t["sfx"] = ch.brand.sfx or t.get("sfx", "pop")
    t["name"] = ch.theme_name(series)
    t["label"] = ch.name + (f" · {s.name}" if s and s.accent else "")
    t["style"], t["palette"] = "", ""
    t["color"].pop("extra", None)
    t["color"].pop("inks", None)
    return t


def build_themes(ch: Channel) -> list[str]:
    from .schema import Theme

    names = []
    for series in [""] + [s.id for s in ch.series if s.accent]:
        t = Theme.model_validate(theme_dict(ch, series))
        write_json(paths.THEMES / t.name / "theme.json", t.model_dump(exclude_none=True))
        names.append(t.name)
    return names


def ensure_theme(ch: Channel, series: str = "") -> str:
    name = ch.theme_name(series)
    if not (paths.THEMES / name / "theme.json").exists():
        build_themes(ch)
    return name


# ---------------------------------------------------------------------------------------------------------------------------- a video for a channel
def apply(meta, *, chosen_theme: str = "", chosen_language: str = "") -> None:
    """A new video made for a channel takes the channel's look and language with no manual choice. A film style the person picked for this
    video stays (it is a choice of look for this one video); the brand still reaches the thumbnail, cards and posting."""
    ch = get(meta.options.channel)
    if not ch:
        meta.options.channel, meta.options.series = "", ""
        return
    if not any(s.id == meta.options.series for s in ch.series):
        meta.options.series = ""
    if not (chosen_theme or meta.theme).startswith("style-"):
        meta.theme = ensure_theme(ch, meta.options.series)
    if ch.language in ("bn", "en") and chosen_language in ("", "auto"):
        meta.language = ch.language


def director_brief(meta) -> dict:
    """What the director reads about the channel: who it is for, its series, what it never touches, its own notes."""
    ch = get(getattr(meta.options, "channel", ""))
    if not ch:
        return {}
    s = next((x for x in ch.series if x.id == meta.options.series), None)
    return {"name": ch.name, "series": s.name if s else "", "avoid": ch.avoid, "notes": ch.notes}


def brief_line(meta) -> str:
    b = director_brief(meta)
    if not b:
        return ""
    bits = [f"channel: {b['name']}" + (f" · series {b['series']}" if b["series"] else "")]
    if b["avoid"]:
        bits.append("never: " + ", ".join(b["avoid"]))
    if b["notes"]:
        bits.append("notes: " + " ".join(b["notes"]))
    return " · ".join(bits)
