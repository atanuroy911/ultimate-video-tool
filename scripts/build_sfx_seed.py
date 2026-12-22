"""Makes the sound effects that ship with the app, from code: no recordings, so no licence to follow.

    python scripts/build_sfx_seed.py [--only boom,coin]

Writes server/assets/sfx/seed/library.json and seed/lib/<role>/<id>.ogg (44.1 kHz). The same shape as a library built from a person's own folder
(scripts/build_sfx_library.py), so the mixer picks from either (vt/sfxlib.py). Ported from the owner's own sfx_make.py and widened to every role.
"""
from __future__ import annotations

import argparse
import json
import sys
import zlib
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))
OUT = ROOT / "server" / "assets" / "sfx" / "seed"
SR = 44100
rng = np.random.default_rng(7)                                            # reseeded for every sound, so one can be changed without changing the rest


def t(d):
    return np.arange(int(SR * d)) / SR


def noise(d):
    return rng.standard_normal(int(SR * d))


def env(n, a, r, curve=3.0):
    e, A, R = np.ones(n), int(a * SR), int(r * SR)
    if A:
        e[:A] = np.linspace(0, 1, A) ** 2
    if R:
        e[-R:] = np.minimum(e[-R:], np.linspace(1, 0, R) ** curve)
    return e


def sweep(x, f0, f1, q=2.0, step=256):
    """A band-pass whose centre glides from f0 to f1."""
    y, n, zi = np.zeros_like(x), len(x), None
    for i in range(0, n, step):
        f = f0 * (f1 / f0) ** (i / n)
        b, a = signal.butter(2, [max(20, f - f / q / 2) / (SR / 2), min(SR / 2 - 100, f + f / q / 2) / (SR / 2)], "band")
        zi = np.zeros(max(len(a), len(b)) - 1) if zi is None else zi
        y[i:i + step], zi = signal.lfilter(b, a, x[i:i + step], zi=zi)
    return y


def lp(x, f):
    return signal.sosfilt(signal.butter(4, f / (SR / 2), "low", output="sos"), x)


def hp(x, f):
    return signal.sosfilt(signal.butter(4, f / (SR / 2), "high", output="sos"), x)


def pan(x, a, b):
    p = np.linspace(a, b, len(x))
    return np.stack([x * np.sqrt((1 - p) / 2), x * np.sqrt((1 + p) / 2)], 1)


def wide(x, width=1.0):
    d = max(1, int(SR * 0.011 * width))
    return np.stack([x, np.concatenate([np.zeros(d), x])[:len(x)]], 1)


def tone(f, d, harm=(1,), decay=6.0):
    tt = t(d)
    return sum(np.sin(2 * np.pi * f * k * tt) / k ** 1.3 for k in harm) * np.exp(-decay * tt)


def glide(f):
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def put(length, parts):
    """Lay sounds [(start seconds, samples)] into one stretch."""
    x = np.zeros(int(SR * length))
    for at, s in parts:
        i = int(at * SR)
        x[i:i + len(s)] += s[:max(0, len(x) - i)]
    return x


def key(low=1400, loud=1.0):
    return lp(hp(noise(.03), low), 7500) * np.exp(-t(.03) * 200) * loud


def clap():
    return sum(np.r_[np.zeros(int(SR * k)), signal.sosfilt(signal.butter(2, [900 / (SR / 2), 2600 / (SR / 2)], "band", output="sos"), noise(.09)) * np.exp(-t(.09) * 60)][:int(SR * .09)] for k in (0, .008, .016))


# ------------------------------------------------------------------ the sounds
def whoosh(d, f0, f1, q=1.6, side=.7):
    def make():
        y = sweep(noise(d), f0, f1, q)
        return pan(y * np.sin(np.pi * np.linspace(0, 1, len(y))) ** 1.6, -side, side)
    return make


def swipe():
    n = noise(.22)
    return pan(hp(n, 2500) * np.exp(-t(.22) * 9) * env(len(n), .03, .05), .6, -.6)


def pop(f, d=.12):
    def make():
        tt = t(d)
        return glide(f * (1 + 1.8 * np.exp(-tt * 60))) * np.exp(-tt * 38) + .15 * hp(noise(d), 3000) * np.exp(-tt * 120)
    return make


def bubble(f):
    def make():
        tt = t(.16)
        return glide(f * (1 + 2.2 * tt / .16)) * np.sin(np.pi * tt / .16) ** .7 * np.exp(-tt * 9)
    return make


def click(f, k=260):
    return lambda: lp(hp(noise(.03), 1800), 8000) * np.exp(-t(.03) * k) + np.sin(2 * np.pi * f * t(.03)) * np.exp(-t(.03) * 300) * .5


def boom(d=2.0, f0=40, rise=120, decay=2.2, top=0.0):
    tt = t(d)
    x = glide(f0 + rise * np.exp(-tt * 18)) * np.exp(-tt * decay) + .5 * lp(noise(d), 400) * np.exp(-tt * 9)
    if top:
        x = x + top * lp(noise(d), 2500) * np.exp(-tt * 5) + top * .6 * hp(noise(d), 4000) * np.exp(-tt * 20)
    return x


def stomp():
    tt = t(.7)
    return glide(48 + 170 * np.exp(-tt * 40)) * np.exp(-tt * 6) + .7 * lp(noise(.7), 1200) * np.exp(-tt * 28)


def slam():
    tt = t(1.1)
    ring = sum(np.sin(2 * np.pi * f * tt) * np.exp(-tt * d) for f, d in ((183, 5), (311, 7), (547, 9), (829, 12))) * .22
    return wide(boom(1.1, 45, 200, 5) + ring + .6 * hp(noise(1.1), 1500) * np.exp(-tt * 34), .8)


def drop(d, f0, f1):
    def make():
        tt = t(d)
        return glide(f1 + (f0 - f1) * np.exp(-tt * 5 / d)) * np.exp(-tt * 2.6 / d) * env(len(tt), .004, .1)
    return make


def riser(d):
    def make():
        tt = t(d)
        return wide(sweep(noise(d), 200, 7000, 3.0) * (tt / d) ** 2.2 + signal.chirp(tt, 110, d, 880, method="logarithmic") * (tt / d) ** 3 * .35)
    return make


def riser_beat():
    x = np.zeros(int(SR * 2.4))
    at, gap = 0.0, .32
    while at < 2.3:
        tt = t(.07)
        x = x + put(2.4, [(at, np.sin(2 * np.pi * (300 + 500 * at) * tt) * np.exp(-tt * 40) * (.3 + at / 3))])
        at += gap
        gap = max(.045, gap * .86)
    return wide(x + .25 * sweep(noise(2.4), 300, 6000, 3) * (t(2.4) / 2.4) ** 2)


def reverse_cymbal():
    n = hp(noise(1.6), 3500) * np.exp(-t(1.6) * 3.2)
    return wide(n[::-1])


def downlifter():
    tt = t(1.5)
    return wide(sweep(noise(1.5), 6000, 150, 2.5) * np.exp(-tt * 1.8) + signal.chirp(tt, 600, 1.5, 60, method="logarithmic") * np.exp(-tt * 2) * .3)


def glitch(count, d):
    def make():
        x = np.zeros(int(SR * d))
        for _ in range(count):
            L = rng.uniform(.01, .05)
            g = signal.square(2 * np.pi * rng.choice([200, 440, 880, 1760, 3000]) * t(L)) * .6 + rng.standard_normal(int(SR * L)) * .4
            x = x + put(d, [(rng.uniform(0, max(.01, d - .06)), g)])
        return wide(hp(x, 150), .6)
    return make


def stutter():
    s = signal.square(2 * np.pi * 220 * t(.03)) * .5 + rng.standard_normal(int(SR * .03)) * .5
    return wide(hp(put(.5, [(i * .045, s * (.4 + .06 * i)) for i in range(10)]), 200), .5)


def tv_static():
    tt = t(.7)
    return wide(hp(noise(.7), 900) * (.6 + .4 * np.sign(np.sin(2 * np.pi * 23 * tt))) * env(len(tt), .005, .05), .8)


def data_beeps():
    return put(.9, [(k * .1, np.sin(2 * np.pi * rng.choice([1200, 1600, 2000, 2400]) * t(.06)) * env(int(SR * .06), .003, .01)) for k in range(8)])


def shutter(two=True):
    s = hp(noise(.08), 1200) * np.exp(-t(.08) * 90)
    return np.r_[s, np.zeros(int(SR * .05)), s * .7] if two else s


def shutter_burst():
    return put(.75, [(k * .14, shutter()) for k in range(4)])


def focus_beep():
    return put(.4, [(0, tone(2960, .07, (1,), 12)), (.13, tone(2960, .12, (1,), 12))])


def typing(count, lo, hi, d):
    def make():
        at, parts = .02, []
        for _ in range(count):
            parts.append((at, key(loud=rng.uniform(.5, 1))))
            at += rng.uniform(lo, hi)
            if at > d - .04:
                break
        return put(d, parts)
    return make


def typewriter():
    parts = [(k * .11 + rng.uniform(-.012, .012) + .02, key(900, rng.uniform(.7, 1)) + np.sin(2 * np.pi * 420 * t(.03)) * np.exp(-t(.03) * 160) * .5) for k in range(9)]
    return put(1.8, [*parts, (1.08, tone(2350, .7, (1, 2.7), 6) * .6)])


def printer():
    tt = t(1.2)
    return lp(signal.square(2 * np.pi * 95 * tt) * .4 + noise(1.2) * .5, 3200) * (np.sin(2 * np.pi * 9 * tt) > -.2) * env(len(tt), .02, .1)


def chord(freqs, gap, d, harm=(1, 2, 3), decay=4.0):
    return lambda: put(d, [(k * gap, tone(f, d - k * gap, harm, decay)) for k, f in enumerate(freqs)])


def sparkle():
    return wide(put(1.4, [(k * .055, tone(rng.choice([2093, 2349, 2637, 3136, 3520, 4186]), .5, (1, 2), 9) * (1 - k * .045)) for k in range(16)]), 1)


def fanfare():
    def brass(f, d):
        return lp(signal.sawtooth(2 * np.pi * f * t(d)) + .6 * signal.sawtooth(2 * np.pi * f * 1.004 * t(d)), 2600) * env(int(SR * d), .02, d * .5)
    return wide(put(1.7, [(0, brass(523, .14)), (.15, brass(523, .14)), (.3, brass(523, .14)), (.45, brass(784, 1.2)), (.45, brass(659, 1.2) * .8), (.45, brass(523, 1.2) * .8)]), .8)


def buzz():
    tt = t(.5)
    return signal.sawtooth(2 * np.pi * 110 * tt) * (1 + .3 * np.sin(2 * np.pi * 18 * tt)) * env(len(tt), .01, .12)


def wrong():
    def note(f, d, r):
        return signal.square(2 * np.pi * f * t(d)) * env(int(SR * d), .005, r)
    return lp(np.r_[note(220, .18, .03), note(165, .4, .25)], 1800)


def alarm():
    return lp(put(1.2, [(k * .3, signal.square(2 * np.pi * (880 if k % 2 else 660) * t(.28)) * env(int(SR * .28), .005, .02)) for k in range(4)]), 3500)


def sad_trombone():
    parts, at = [], 0.0
    for f, d in ((311, .32), (294, .32), (277, .32), (262, .95)):
        tt = t(d)
        vib = 1 + (.018 * np.sin(2 * np.pi * 6 * tt) if d > .5 else 0) - (.05 * tt / d if d > .5 else 0)
        parts.append((at, lp(signal.sawtooth(2 * np.pi * np.cumsum(f * vib * np.ones(len(tt))) / SR), 1500) * env(len(tt), .03, .1)))
        at += d + .02
    return put(2.05, parts)


def coin():
    return put(.6, [(0, tone(1975.5, .5, (1, 2.4, 4.1), 9)), (.07, tone(2637, .5, (1, 2.4), 9))])


def coins():
    return wide(put(1.3, [(rng.uniform(0, .8), tone(rng.uniform(1900, 3600), .4, (1, 2.4, 4.1), 14) * rng.uniform(.4, 1)) for _ in range(16)]), .8)


def till():
    return put(1.3, [(0, key(700)), (.05, key(900)), (.12, tone(2093, 1.1, (1, 2.76, 5.4), 4)), (.12, tone(2637, 1.1, (1, 2.76), 5) * .7), (.18, lp(noise(.18), 1500) * np.exp(-t(.18) * 16) * .5)])


def applause(d, people):
    def make():
        x = np.zeros((int(SR * d), 2))
        for _ in range(people):
            at, gap, side, loud = rng.uniform(0, .25), rng.uniform(.17, .27), rng.uniform(-.9, .9), rng.uniform(.2, 1)
            while at < d - .1:
                c = clap()
                i = int(at * SR)
                x[i:i + len(c)] += np.stack([c * np.sqrt((1 - side) / 2), c * np.sqrt((1 + side) / 2)], 1) * loud
                at += gap * rng.uniform(.9, 1.1)
        return x * env(len(x), .15, d * .45, 1.6)[:, None]
    return make


def boing():
    tt = t(.7)
    return glide(190 + 120 * np.sin(2 * np.pi * 13 * tt) * np.exp(-tt * 4) + 160 * tt) * np.exp(-tt * 4.5) + .3 * np.sin(2 * np.pi * 510 * tt) * np.exp(-tt * 9)


def scratch():
    tt = t(.7)
    return sweep(noise(.7), 3000, 400, 4) * (1 + np.sin(2 * np.pi * 7 * tt)) * env(len(tt), .01, .2)


def slide(f0, f1):
    def make():
        tt = t(.7)
        return glide(f0 * (f1 / f0) ** (tt / .7) * (1 + .012 * np.sin(2 * np.pi * 7 * tt))) * env(len(tt), .03, .08)
    return make


def heartbeat():
    b = lp(np.sin(2 * np.pi * 50 * t(.15)) * np.exp(-t(.15) * 25), 200)
    return put(2.0, [(at + k, b * v) for at in (0, 1) for k, v in ((0, 1), (.22, .7))])


def clock():
    return put(4.0, [(k * .5, np.sin(2 * np.pi * (2300 if k % 2 else 2900) * t(.03)) * np.exp(-t(.03) * 160) + .4 * key(2000)) for k in range(8)])


def drone():
    tt = t(5.0)
    x = sum(np.sin(2 * np.pi * f * tt + p) for f, p in ((55, 0), (55.7, 1), (82.6, 2), (110.4, .5))) + 1.2 * lp(noise(5.0), 300)
    return wide(x * (1 + .3 * np.sin(2 * np.pi * .4 * tt)) * env(len(tt), 1.2, 1.4, 1.5))


def wind():
    tt = t(5.0)
    return wide(sweep(noise(5.0), 350, 900, 1.6) * (1 + .5 * np.sin(2 * np.pi * .35 * tt + 1)) * env(len(tt), .8, 1.2, 1.5))


def rain():
    base = hp(lp(noise(5.0), 9000), 1200) * .35
    drops = put(5.0, [(rng.uniform(0, 4.9), np.sin(2 * np.pi * rng.uniform(1500, 5000) * t(.012)) * np.exp(-t(.012) * 400) * rng.uniform(.2, 1)) for _ in range(500)])
    return wide((base + drops) * env(int(SR * 5.0), .5, .9, 1.5))


def camera_beep():
    return tone(1000, .35, (1,), 1) * env(int(SR * .35), .005, .01)


# id: (role, name, group in the editor, peak dB, what makes it)
SOUNDS = {
    "whoosh-fast": ("whoosh", "Fast whoosh", "Whooshes", -2, whoosh(.35, 400, 5000)), "whoosh-medium": ("whoosh", "Whoosh", "Whooshes", -2, whoosh(.7, 250, 4000)),
    "whoosh-long": ("whoosh", "Long whoosh", "Whooshes", -2, whoosh(1.3, 150, 3000)), "whoosh-down": ("whoosh", "Whoosh down", "Whooshes", -2, whoosh(.6, 4000, 300)),
    "whoosh-deep": ("whoosh", "Deep whoosh", "Whooshes", -2, whoosh(.9, 90, 900, 1.2, .5)), "whoosh-airy": ("whoosh", "Airy whoosh", "Whooshes", -3, whoosh(.5, 1500, 8000, 1.2, .9)),
    "swipe": ("whoosh", "Swipe", "Whooshes", -4, swipe),
    "pop-low": ("pop", "Low pop", "Pops and clicks", -3, pop(520)), "pop-mid": ("pop", "Pop", "Pops and clicks", -3, pop(780)), "pop-high": ("pop", "High pop", "Pops and clicks", -3, pop(1100)),
    "bubble-low": ("pop", "Bubble", "Pops and clicks", -3, bubble(420)), "bubble-high": ("pop", "Small bubble", "Pops and clicks", -4, bubble(700)),
    "click": ("click", "Click", "Pops and clicks", -4, click(2400)), "click-soft": ("click", "Soft click", "Pops and clicks", -6, click(1500, 340)),
    "mouse-click": ("click", "Mouse click", "Pops and clicks", -5, lambda: put(.16, [(0, click(3100)()), (.09, click(2500, 400)() * .6)])),
    "tick": ("click", "Tick", "Pops and clicks", -8, lambda: np.sin(2 * np.pi * 3200 * t(.04)) * np.exp(-t(.04) * 180)),
    "ding": ("chime", "Ding", "Bells and rewards", -3, lambda: tone(1318.5, 1.6, (1, 2.76, 5.4), 3.2) + .4 * tone(2637, 1.6, (1,), 5)),
    "bell": ("chime", "Bell", "Bells and rewards", -3, lambda: tone(880, 2.2, (1, 2.0, 2.76, 5.4), 2.2)),
    "notification": ("chime", "Notification", "Bells and rewards", -5, chord((1567.98, 2093), .16, .7, (1, 2), 8)),
    "message": ("chime", "Message", "Bells and rewards", -5, chord((880, 1174.7), .09, .5, (1, 2), 11)),
    "sparkle": ("chime", "Sparkle", "Bells and rewards", -4, sparkle),
    "success": ("success", "Success", "Bells and rewards", -3, chord((1046.5, 1318.5, 1568, 2093), .09, 1.6)),
    "correct": ("success", "Right answer", "Bells and rewards", -4, chord((1318.5, 1760), .11, .9, (1, 2), 5)),
    "level-up": ("success", "Level up", "Bells and rewards", -4, chord((523, 659, 784, 1046.5, 1318.5), .07, 1.1, (1, 3), 6)), "fanfare": ("success", "Fanfare", "Bells and rewards", -3, fanfare),
    "applause": ("applause", "Applause", "Crowd and money", -3, applause(3.5, 45)), "applause-small": ("applause", "A few claps", "Crowd and money", -4, applause(2.2, 6)),
    "coin": ("money", "Coin", "Crowd and money", -5, coin), "coins": ("money", "Falling coins", "Crowd and money", -4, coins), "cash-register": ("money", "Cash register", "Crowd and money", -4, till),
    "buzzer": ("error", "Buzzer", "Wrong and warning", -6, buzz), "wrong": ("error", "Wrong answer", "Wrong and warning", -6, wrong), "alarm": ("error", "Alarm", "Wrong and warning", -7, alarm),
    "boom": ("impact", "Boom", "Hits and drops", -1, boom), "impact": ("impact", "Cinematic hit", "Hits and drops", -1, lambda: wide(boom(top=.35))), "stomp": ("impact", "Stomp", "Hits and drops", -1, stomp),
    "slam": ("impact", "Slam", "Hits and drops", -1, slam), "punch": ("impact", "Punch", "Hits and drops", -2, lambda: lp(noise(.3), 900) * np.exp(-t(.3) * 25) + glide(70 + 150 * np.exp(-t(.3) * 50)) * np.exp(-t(.3) * 14)),
    "bass-drop": ("subdrop", "Bass drop", "Hits and drops", -2, drop(1.6, 190, 32)), "bass-drop-short": ("subdrop", "Short bass drop", "Hits and drops", -2, drop(.6, 220, 45)),
    "downlifter": ("subdrop", "Fall away", "Hits and drops", -3, downlifter),
    "riser-short": ("riser", "Short riser", "Build-ups", -2, riser(1.4)), "riser": ("riser", "Riser", "Build-ups", -2, riser(2.0)), "riser-long": ("riser", "Long riser", "Build-ups", -2, riser(4.0)),
    "riser-beat": ("riser", "Quickening beat", "Build-ups", -3, riser_beat), "reverse-cymbal": ("riser", "Reverse cymbal", "Build-ups", -3, reverse_cymbal),
    "glitch": ("glitch", "Glitch", "Digital", -6, glitch(9, .6)), "glitch-short": ("glitch", "Short glitch", "Digital", -6, glitch(4, .25)), "stutter": ("glitch", "Stutter", "Digital", -6, stutter),
    "tv-static": ("glitch", "TV static", "Digital", -8, tv_static), "data-beeps": ("glitch", "Data beeps", "Digital", -8, data_beeps), "censor-beep": ("funny", "Censor beep", "Digital", -8, camera_beep),
    "shutter": ("camera", "Camera", "Camera and typing", -4, shutter), "shutter-burst": ("camera", "Camera burst", "Camera and typing", -4, shutter_burst), "focus": ("camera", "Focus beep", "Camera and typing", -8, focus_beep),
    "typing": ("typing", "Typing", "Camera and typing", -6, typing(14, .05, .13, 1.2)), "typing-fast": ("typing", "Fast typing", "Camera and typing", -6, typing(30, .03, .07, 1.3)),
    "typewriter": ("typing", "Typewriter", "Camera and typing", -5, typewriter), "printer": ("typing", "Printer", "Camera and typing", -8, printer),
    "boing": ("funny", "Boing", "Funny", -4, boing), "record-scratch": ("funny", "Record scratch", "Funny", -3, scratch), "sad-trombone": ("funny", "Sad trombone", "Funny", -5, sad_trombone),
    "slide-up": ("funny", "Slide whistle up", "Funny", -6, slide(500, 1500)), "slide-down": ("funny", "Slide whistle down", "Funny", -6, slide(1500, 450)),
    "heartbeat": ("tension", "Heartbeat", "Mood", -3, heartbeat), "clock": ("tension", "Ticking clock", "Mood", -7, clock), "drone": ("tension", "Dark drone", "Mood", -6, drone),
    "wind": ("nature", "Wind", "Mood", -8, wind), "rain": ("nature", "Rain", "Mood", -8, rain),
}


def make(sid: str) -> np.ndarray:
    global rng
    rng = np.random.default_rng(zlib.crc32(sid.encode()))
    _, _, _, peak, f = SOUNDS[sid]
    x = np.asarray(f(), dtype=np.float64)
    x = x[:, None] if x.ndim == 1 else x
    x = x - x.mean(axis=0)
    x = x / (np.abs(x).max() + 1e-9) * 10 ** (peak / 20)
    fade = min(len(x), 220)
    x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    return np.pad(x, ((0, max(0, int(SR * .15) - len(x))), (0, 0)))      # the timeline's smallest clip is 0.1 s: a click carries a little silence


def main() -> None:
    from vt.sfxlib import ROLES

    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="ids to make again, with commas; the rest stay as they are")
    only = {s for s in ap.parse_args().only.split(",") if s}
    clips = []
    for sid, (role, name, group, peak, _) in SOUNDS.items():
        assert role in ROLES, role
        rel = f"{role}/{sid}.ogg"
        out = OUT / "lib" / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        x = make(sid)
        if not only or sid in only:
            sf.write(str(out), x.astype("float32"), SR, format="OGG", subtype="VORBIS")
        m = x.mean(axis=1)
        spec = np.abs(np.fft.rfft(m))
        clips.append({"id": sid, "role": role, "file": rel, "duration": round(len(x) / SR, 3), "peak_db": peak,
                      "centroid": round(float((spec * np.fft.rfftfreq(len(m), 1 / SR)).sum() / (spec.sum() + 1e-9))), "source": "made by scripts/build_sfx_seed.py", "name": name, "group": group})
    (OUT / "library.json").write_text(json.dumps({"clips": clips}, indent=0) + "\n", encoding="utf-8")
    size = sum(f.stat().st_size for f in (OUT / "lib").rglob("*.ogg"))
    print(f"{len(clips)} sounds, {size / 1024:.0f} KB -> {OUT}")


if __name__ == "__main__":
    main()
