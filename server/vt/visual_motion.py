"""One editable, absolute video-clock animation contract for all visual tracks."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from functools import lru_cache
import re


# The moves of vt-motion.js as a person reads them: what is seen, in the groups of the effects library where they fit. A new move needs a line here (tests/test_visual_motion.py).
KIT = {
    # entrances
    "Words": [("typewriter-moves", "Typewriter"), ("type-rhythm-sync", "Word by word"), ("flying-words", "Flying words"), ("lead-word-zoom-assemble", "First word big"),
              ("vertical-word-roll-blur-cycle", "Words roll up"), ("word-relay-geometry", "Words stand up"), ("type-assembly-moves", "Letters gather"),
              ("letterspace-materialize", "Letters close in"), ("blur-slide", "Words slide in"), ("gradient-word-sweep", "Colour sweep"), ("outline-word-fill", "Outline fills in"),
              ("countdown-arc-scatter", "Numbers count up")],
    "Drawn by hand": [("chalk-write", "Chalk writing"), ("chalk-circle", "Chalk circle"), ("pencil-write", "Pencil writing"), ("pencil-circle", "Pencil circle"),
                      ("brush-write", "Brush writing"), ("marker-underline-title", "Draw an underline"), ("highlight-sweep", "Highlighter"), ("draw-svg-trace", "Draw the outline")],
    "Strong": [("slam-entrance-moves", "Slam"), ("chunk-slam", "Quick slam"), ("impact-feedback", "Hit and shake"), ("pill-slot-cycle", "Drop from above")],
    "Cards": [("card-flip-reveal", "Flip a card"), ("deck-deal-flyin", "Dealt like a card"), ("paper-title-card", "Paper drop"), ("element-body-moves", "Springy pop"),
              ("cloner-depth-echo", "With shadows behind")],
    "Light and shape": [("spotlight-sweep-moves", "Light sweeps over"), ("glow-flyline-moves", "Glowing line"), ("neon-frame-orbit-drop", "Glowing drop"), ("radial-wave", "Ring spreads out"),
                        ("scan-bracket-sweep", "Corner brackets"), ("text-as-mask", "Open in a circle"), ("brace-expand", "Open sideways")],
    "Digital": [("glitch-cycle", "Glitch in"), ("riso-print-hits", "Misprinted colours")],
    # transitions
    "Wipes": [("wipe-transitions", "Wipe"), ("circle-match-iris", "Circle opens"), ("gradient-transition", "Colour sweep"), ("line-carry-transition", "Line opens"),
              ("eraser-wipe", "Eraser wipe"), ("ink-bloom", "Ink bloom"), ("mosaic-reframe", "Tile by tile"), ("tear-streak-transitions", "Slanted strips"), ("card-flock-tumble", "Falling cards")],
    "Move": [("page-turn-transitions", "Page turn"), ("bottom-push-stack-wipe", "Slide up over"), ("transition-travel", "Fast slide"), ("streak-slide", "Slide in with speed lines")],
    "Camera": [("shot-transitions", "Zoom and dissolve"), ("transition-hidden-cut", "Zoom into the next"), ("beat-cut-moves", "Cut with a small zoom")],
    "Light": [("white-flash-logo-simplify-cut", "White flash"), ("print-texture-transitions", "Printed dots")],
    # whole-scene moves
    "While it plays": [("tension-camera-moves", "Slow push in"), ("crash-zoom-punch", "Sudden zoom"), ("depth-layer-moves", "Layers drift"), ("neon-triple-marquee", "Words run behind"),
                       ("speed-ramp-freeze", "Flash in the middle")],
    "As it opens": [("crane-rise-reveal", "Rise into place"), ("steep-tilt-glide", "Tilt upright"), ("spotlight-hero-card", "Spotlight opens"), ("brand-ink-open", "Circle opens up"),
                    ("fracture", "Strips slide away"), ("orbit-ring-title-open", "Rings turn in"), ("rhythm-interrupt-moves", "Dark blink")],
    "As it ends": [("grain-dissolve", "Dissolve into dots"), ("ui-strip-away-outro", "Everything flies off"), ("logo-shrink-wordmark-lockup", "Shrink back")],
}


@lru_cache(maxsize=1)
def catalogue():
    from . import paths
    from .effects import catalogue as library          # the effects library adds its entrances and transitions, already named (design/effects.json)
    source=(paths.RUNTIME/'vt-motion.js').read_text(encoding='utf-8')
    named=[(i,n,g) for g,rows in KIT.items() for i,n in rows]
    names,groups={i:n for i,n,_ in named},{i:g for i,_,g in named}
    return {kind:[{'id':name,'name':names.get(name,name.replace('-',' ').removesuffix(' moves').capitalize()),'group':groups.get(name,'More')} for name in re.findall(rf'\b{letter}\["([a-z0-9-]+)"\]\s*=',source)]
                 + [{'id':x['id'],'name':x['name'],'group':x['group']} for x in library().get(kind,[])]
            for kind,letter in [('entrances','T'),('transitions','R'),('cameras','S')]}


def recipe(value, kind):
    if value not in ('auto','none') and value not in {r['id'] for r in catalogue()[kind]}:
        raise ValueError(f"Unknown {kind} recipe: {value}")
    return value


# GSAP's eases, as HyperFrames' animation section offers them (PLAN-ONE-EDITOR E4); the runtime hands the name to GSAP. Our five plain names stay the default.
GSAP_EASES = ("none",) + tuple(f"{family}.{kind}" for family in ("power1", "power2", "power3", "power4", "sine", "expo", "circ", "back", "elastic", "bounce")
                               for kind in ("in", "out", "inOut"))
Ease = Literal["linear", "smooth", "in", "out", "hold"]
GsapEase = Literal[GSAP_EASES]  # type: ignore[valid-type]


class MotionPoint(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    time: float = Field(ge=-36000, le=36000, description="Video time in seconds; negative points preserve motion when a trimmed clip moves to the beginning")
    x: float = Field(default=.5, ge=-.5, le=1.5, description="Horizontal centre as a fraction of video width")
    y: float = Field(default=.5, ge=-.5, le=1.5, description="Vertical centre as a fraction of video height")
    scale: float = Field(default=1, ge=.05, le=5, description="Size multiplier")
    rotation: float = Field(default=0, ge=-360, le=360, description="Rotation in degrees")
    opacity: float = Field(default=1, ge=0, le=1, description="Visibility from transparent to solid")
    stretch_x: float = Field(default=1, ge=.1, le=5, description="Stretch across, on top of size (1 is none)")
    stretch_y: float = Field(default=1, ge=.1, le=5, description="Stretch up and down, on top of size (1 is none)")
    skew_x: float = Field(default=0, ge=-60, le=60, description="Slant sideways, degrees")
    skew_y: float = Field(default=0, ge=-60, le=60, description="Slant up and down, degrees")
    tilt_x: float = Field(default=0, ge=-80, le=80, description="Tilt toward or away from the viewer, degrees")
    tilt_y: float = Field(default=0, ge=-80, le=80, description="Turn left or right in 3D, degrees")
    blur: float = Field(default=0, ge=0, le=60, description="Blur, in pixels of the frame")
    curve: float = Field(default=0, ge=0, le=3, description="How much the way to this point bends (0 straight; 1 a gentle arc, 3 a strong one), bowing to the left of the way travelled")
    ease: Ease | GsapEase = Field(default="smooth", description="How movement arrives at this point: linear, smooth, in, out, hold, or a GSAP ease such as back.out")


_POINTS = TypeAdapter(list[MotionPoint])                       # made once: making it took longer than all the rest of reading a plan


def validate_points(points):
    if points == []:
        return []
    values = _POINTS.validate_python(points)
    if len(values) > 100:
        raise ValueError("Use at most 100 motion points per visual")
    if any(b.time <= a.time for a,b in zip(values, values[1:])):
        raise ValueError("Motion points must have different times, in increasing order")
    return values
