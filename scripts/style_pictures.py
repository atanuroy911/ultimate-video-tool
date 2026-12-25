"""The sample pictures the gallery's demos stand on, drawn here with numpy and Pillow: nothing is downloaded and no real place or person is shown.
The style's own look (ink, tape, print...) is put on them by the renderer, as it is on a real video's pictures."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1600, 900


def _ramp(*stops: tuple[float, tuple[int, int, int]]) -> Image.Image:
    y = np.linspace(0, 1, H)
    at = [s for s, _ in stops]
    rows = np.stack([np.interp(y, at, [c[i] for _, c in stops]) for i in range(3)], axis=-1)
    return Image.fromarray(np.repeat(rows[:, None, :], W, axis=1).astype("uint8"))


def _ridge(rng, base: float, height: float, rough: float = 0.55) -> np.ndarray:
    """A mountain line: noise at several sizes added up."""
    x = np.linspace(0, 1, W)
    y, amp, n = np.zeros(W), 1.0, 3
    for _ in range(7):
        y += amp * np.interp(x, np.linspace(0, 1, n + 1), rng.random(n + 1))
        amp *= rough
        n *= 2
    y = (y - y.min()) / (y.max() - y.min())
    return H * (base - height * y)


def _under(im: Image.Image, line: np.ndarray, colour, fade: float = 0.0, to=None) -> Image.Image:
    """Fill below a line; `fade` lets it dissolve into `to` towards its foot, as mist does."""
    yy = np.arange(H)[:, None]
    inside = np.clip(yy - line[None, :], 0, 1)
    depth = np.clip((yy - line[None, :]) / (H * max(fade, 1e-6)), 0, 1) if fade else np.zeros((H, W))
    c = np.array(colour, float)
    far = np.array(to if to is not None else colour, float)
    layer = c + (far - c) * depth[..., None]
    a = np.asarray(im, float)
    return Image.fromarray((a * (1 - inside[..., None]) + layer * inside[..., None]).astype("uint8"))


def mountains(rng) -> Image.Image:
    """Ranges in mist with a small boat on still water: pale far away, dark near by."""
    paper = (243, 238, 226)
    im = _ramp((0, (236, 230, 217)), (0.5, paper), (1, (232, 226, 212)))
    for base, height, ink in ((0.62, 0.34, 196), (0.68, 0.30, 150), (0.76, 0.26, 92)):
        im = _under(im, _ridge(rng, base, height), (ink, ink - 2, ink - 6), 0.22, paper)
    im = im.filter(ImageFilter.GaussianBlur(1.6))
    d = ImageDraw.Draw(im)
    bx, by = 1130, 760
    d.polygon([(bx - 80, by), (bx + 90, by - 4), (bx + 60, by + 20), (bx - 55, by + 20)], fill=(34, 31, 28))
    d.line([(bx + 4, by), (bx + 4, by - 92)], fill=(40, 36, 32), width=4)
    d.polygon([(bx + 8, by - 90), (bx + 8, by - 14), (bx + 58, by - 16)], fill=(96, 92, 86))
    for i in range(7):
        x = bx - 150 + i * 46 + int(rng.integers(-14, 14))
        d.line([(x, by + 36 + i % 3 * 12), (x + 60, by + 36 + i % 3 * 12)], fill=(176, 170, 158), width=2)
    return im


def neon_city(rng) -> Image.Image:
    """A city at night from a rooftop: big moon, lit windows, pink and blue light near the ground."""
    im = _ramp((0, (16, 12, 52)), (0.55, (70, 32, 112)), (0.8, (190, 66, 138)), (1, (232, 130, 140)))
    glow = Image.new("RGB", (W, H))
    ImageDraw.Draw(glow).ellipse((960, 70, 1300, 410), fill=(250, 232, 190))
    soft = np.asarray(glow.filter(ImageFilter.GaussianBlur(60)), float) * 0.55
    im = Image.fromarray(np.clip(np.asarray(im, float) + soft, 0, 255).astype("uint8"))
    ImageDraw.Draw(im).ellipse((985, 95, 1275, 385), fill=(250, 236, 204))
    d = ImageDraw.Draw(im)
    for row, (top, shade) in enumerate(((0.42, (66, 40, 118)), (0.52, (40, 24, 86)), (0.64, (20, 13, 50)))):
        x = -30
        while x < W:
            w, y = int(rng.integers(80, 170)), int(H * (top + rng.random() * 0.2))
            d.rectangle((x, y, x + w, H), fill=shade)
            if row:
                for wy in range(y + 18, H, 34):
                    for wx in range(x + 14, x + w - 18, 30):
                        if rng.random() < 0.4:
                            d.rectangle((wx, wy, wx + 12, wy + 16), fill=[(255, 214, 110), (255, 92, 170), (96, 220, 255)][int(rng.choice(3, p=[.7, .18, .12]))])
            x += w + int(rng.integers(0, 14))
    d.rectangle((0, 830, W, H), fill=(12, 8, 30))
    d.rectangle((0, 822, W, 832), fill=(221, 49, 112))
    return im


def road_lights(rng) -> Image.Image:
    """A wet road at night, far out of focus: rows of lights, red one way and white the other."""
    a = np.asarray(_ramp((0, (10, 13, 24)), (0.5, (30, 36, 58)), (1, (12, 12, 18))), float)
    for _ in range(90):
        near = rng.random() ** 1.6
        side = 1 if rng.random() < 0.5 else -1
        x, y = 800 + side * (70 + near * 720) + rng.normal(0, 46), 430 + near * 300 + rng.normal(0, 14 + near * 40)
        r = int(9 + near * 58)
        c = np.array((255, 64, 46) if side > 0 else (255, 226, 178), float) * (0.35 + 0.5 * rng.random())
        x0, x1, y0, y1 = max(0, int(x) - r), min(W, int(x) + r), max(0, int(y) - r), min(H, int(y) + r)
        if x0 >= x1 or y0 >= y1:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1]
        a[y0:y1, x0:x1] += (np.clip(r - np.hypot(xx - x, yy - y), 0, 3) / 3)[..., None] * c * 0.42
    im = Image.fromarray(np.clip(a, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(3))
    return Image.fromarray(np.clip(np.asarray(im, float) + rng.normal(0, 5, (H, W, 1)), 0, 255).astype("uint8"))


def factory(rng) -> Image.Image:
    """Chimneys and cranes against a low sun, with smoke."""
    im = _ramp((0, (196, 188, 172)), (0.7, (240, 226, 196)), (1, (205, 190, 160)))
    d = ImageDraw.Draw(im)
    d.ellipse((1010, 300, 1330, 620), fill=(255, 246, 222))
    smoke = Image.new("L", (W, H))
    s = ImageDraw.Draw(smoke)
    for x, top in ((330, 250), (520, 190), (710, 290)):
        for i in range(26):
            r = 22 + i * 6
            cx, cy = x + i * 30 + rng.normal(0, 12), top - 10 - i * 8 + rng.normal(0, 10)
            s.ellipse((cx - r, cy - r, cx + r, cy + r), fill=int(max(0, 190 - i * 6)))
    im.paste((92, 86, 78), mask=smoke.filter(ImageFilter.GaussianBlur(16)))
    d = ImageDraw.Draw(im)
    dark = (38, 34, 30)
    for x, top in ((330, 250), (520, 190), (710, 290)):
        d.polygon([(x - 34, 800), (x - 22, top), (x + 22, top), (x + 34, 800)], fill=dark)
    for i in range(6):
        x = 820 + i * 130
        d.polygon([(x, 700), (x, 600), (x + 130, 660), (x + 130, 700)], fill=dark)
    d.rectangle((0, 690, W, H), fill=dark)
    d.line([(1420, 700), (1420, 230)], fill=dark, width=20)
    d.line([(1200, 260), (1580, 260)], fill=dark, width=14)
    d.line([(1420, 190), (1220, 260)], fill=dark, width=5)
    d.line([(1250, 260), (1250, 420)], fill=dark, width=4)
    return Image.fromarray(np.clip(np.asarray(im, float) + rng.normal(0, 9, (H, W, 1)), 0, 255).astype("uint8"))


def app_screen(rng) -> Image.Image:
    """A made-up notes program: a list on the left, a page with a small chart on the right."""
    im = Image.new("RGB", (W, H), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 360, H), fill=(243, 244, 247))
    for i in range(8):
        y = 40 + i * 92
        if i == 2:
            d.rounded_rectangle((20, y - 14, 340, y + 62), 14, fill=(219, 231, 255))
        d.rounded_rectangle((44, y, 44 + int(rng.integers(150, 250)), y + 18), 9, fill=(84, 92, 110))
        d.rounded_rectangle((44, y + 30, 44 + int(rng.integers(120, 230)), y + 42), 6, fill=(190, 195, 206))
    d.rounded_rectangle((430, 60, 900, 100), 14, fill=(36, 41, 54))
    for i in range(4):
        d.rounded_rectangle((430, 146 + i * 40, 430 + [1040, 980, 1060, 620][i], 164 + i * 40), 9, fill=(203, 207, 216))
    d.rounded_rectangle((430, 350, 1500, 820), 22, outline=(226, 229, 236), width=3)
    for i, v in enumerate((120, 170, 150, 230, 280, 350)):
        d.rounded_rectangle((500 + i * 165, 780 - v, 600 + i * 165, 780), 12, fill=(91, 155, 255) if i == 5 else (190, 211, 248))
    return im


def phone_screen(rng) -> Image.Image:
    """A made-up expenses app, as tall as a phone: a total on top, a list, one button."""
    w, h = 900, 1944
    im = Image.new("RGB", (w, h), (12, 19, 34))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((60, 130, 330, 170), 14, fill=(238, 243, 255))
    d.rounded_rectangle((52, 230, w - 52, 520), 52, fill=(15, 201, 139))
    d.rounded_rectangle((110, 290, 340, 318), 12, fill=(208, 247, 233))
    d.rounded_rectangle((110, 370, 560, 450), 22, fill=(255, 255, 255))
    for i, c in enumerate(((255, 183, 0), (255, 74, 61), (106, 54, 255), (10, 132, 255), (255, 95, 162))):
        y = 580 + i * 180
        d.rounded_rectangle((52, y, w - 52, y + 150), 36, fill=(23, 33, 56))
        d.rounded_rectangle((90, y + 33, 174, y + 117), 26, fill=c)
        d.rounded_rectangle((214, y + 60, 214 + int(rng.integers(160, 300)), y + 90), 14, fill=(214, 224, 245))
        d.rounded_rectangle((w - 230, y + 60, w - 100, y + 90), 14, fill=(255, 255, 255))
    d.rounded_rectangle((52, 1720, w - 52, 1864), 48, fill=(255, 183, 0))
    d.rounded_rectangle((330, 1776, 570, 1808), 14, fill=(23, 17, 0))
    return im


def meadow(rng) -> Image.Image:
    """A hill at dusk with a lone tree, in soft colours with a lot of light left in them."""
    im = _ramp((0, (176, 206, 214)), (0.45, (244, 214, 178)), (0.62, (247, 232, 206)), (1, (250, 244, 228)))
    for base, height, colour, to in ((0.60, 0.16, (148, 172, 190), (214, 220, 214)), (0.72, 0.15, (134, 164, 120), (206, 210, 164)), (0.90, 0.16, (92, 128, 78), (190, 188, 120))):
        im = _under(im, _ridge(rng, base, height, 0.38), colour, 0.3, to)
    d = ImageDraw.Draw(im)
    d.ellipse((430, 250, 540, 360), fill=(252, 226, 170))
    d.polygon([(1096, 700), (1106, 480), (1122, 480), (1134, 700)], fill=(92, 70, 56))
    for _ in range(70):
        x, y, r = 1114 + rng.normal(0, 78), 430 + rng.normal(0, 56), int(rng.integers(18, 46))
        d.ellipse((x - r, y - r, x + r, y + r), fill=[(96, 124, 70), (124, 146, 80), (164, 150, 84), (78, 104, 66)][int(rng.integers(0, 4))])
    return im.filter(ImageFilter.GaussianBlur(2))


DRAW = {f.__name__: f for f in (mountains, neon_city, road_lights, factory, app_screen, phone_screen, meadow)}
SIZES = {"phone_screen": (900, 1944)}             # the others are W x H


def draw(what: str, dest: Path, seed: int = 7) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    DRAW[what](np.random.default_rng(seed)).save(dest, quality=92)
    return dest
