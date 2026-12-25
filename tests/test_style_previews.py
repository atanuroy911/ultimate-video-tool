"""Every style a person can choose has a demo film for the gallery, and each demo is a valid plan whose pictures we can draw (nothing is rendered here)."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import style_pictures  # noqa: E402
import style_previews as P  # noqa: E402


def test_every_ready_style_has_a_demo():
    from vt import styles

    assert {s["id"] for s in styles.catalog()["styles"] if s["ready"]} == set(P.demos())


@pytest.mark.parametrize("slug", P.demos())
def test_a_demo_is_a_valid_film(slug, tmp_path, monkeypatch):
    drawn = []
    monkeypatch.setattr(style_pictures, "draw", lambda what, dest, seed=7: (drawn.append(style_pictures.DRAW[what]), dest.write_bytes(b"x"))[1])
    from vt import shots
    monkeypatch.setattr(shots, "cached_render", lambda d, **k: ((d / "x.mp4").write_bytes(b"x"), d / "x.mp4")[1])     # what a scene looks like is not asked here
    comp, seconds = P.compose(slug, tmp_path)
    data = json.loads((comp / "data.json").read_text(encoding="utf-8"))
    assert len(data["scenes"]) >= 2 and 3 < seconds < 9
    assert all(sc.get("elements") or sc.get("backdrop") or sc.get("stick") or sc.get("story") for sc in data["scenes"])
