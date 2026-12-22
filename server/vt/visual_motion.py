"""One editable, absolute video-clock animation contract for all visual tracks."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from functools import lru_cache
import re


@lru_cache(maxsize=1)
def catalogue():
    from . import paths
    from .effects import catalogue as library          # the effects library adds its entrances and transitions, already named (design/effects.json)
    source=(paths.RUNTIME/'vt-motion.js').read_text(encoding='utf-8')
    names={'typewriter-moves':'Typewriter','type-rhythm-sync':'Word by word','marker-underline-title':'Draw an underline',
           'card-flip-reveal':'Flip a card','draw-svg-trace':'Draw the outline','paper-title-card':'Paper drop',
           'slam-entrance-moves':'Slam','flying-words':'Flying words','gradient-word-sweep':'Colour sweep',
           'chalk-write':'Chalk writing','chalk-circle':'Chalk circle','eraser-wipe':'Eraser wipe',
           'chunk-slam':'Slam in','highlight-sweep':'Yellow highlight','streak-slide':'Slide in with speed lines',
           'pencil-write':'Pencil writing','pencil-circle':'Pencil circle','brush-write':'Brush writing','ink-bloom':'Ink bloom'}
    return {kind:[{'id':name,'name':names.get(name,name.replace('-',' ').removesuffix(' moves').capitalize())} for name in re.findall(rf'\b{letter}\["([a-z0-9-]+)"\]\s*=',source)]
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


def validate_points(points):
    values = TypeAdapter(list[MotionPoint]).validate_python(points)
    if len(values) > 100:
        raise ValueError("Use at most 100 motion points per visual")
    if any(b.time <= a.time for a,b in zip(values, values[1:])):
        raise ValueError("Motion points must have different times, in increasing order")
    return values
