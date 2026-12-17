"""Every style's colours can be changed: no colour is fixed inside a look, pictures included (vt/look_colours.py)."""
import re
import typing

from vt import look_colours, paths
from vt.project import load_theme
from vt.schema import Theme

CSS = (paths.RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
JS = (paths.RUNTIME / "vt.js").read_text(encoding="utf-8")


def _decls_outside_masks():
    for line in CSS.split("\n"):
        if line.lstrip().startswith("/*"):
            continue
        for seg in line.split(";"):
            head = seg.split("{")[-1].split(":", 1)[0]
            if "mask" in head:
                continue
            yield seg


def test_no_fixed_colour_in_a_look():
    fixed = []
    for seg in _decls_outside_masks():
        bare = re.sub(r"var\(--x\d+, #[0-9A-F]{6}\)", "", seg)
        bare = re.sub(r"rgba?\(\s*(0\s*,\s*0\s*,\s*0|255\s*,\s*255\s*,\s*255)\s*,[^)]*\)", "", bare)   # shade and shine
        if re.search(r"#[0-9A-Fa-f]{3,6}\b|rgba?\(\s*\d", bare):
            fixed.append(seg.strip()[:90])
    assert not fixed, fixed[:5]
    assert "data:image/svg" not in CSS.split(".look-oneline .bg")[1].split("\n")[0]


def test_each_look_numbers_its_colours_from_one():
    for look, d in look_colours.table().items():
        assert all(d.get("extra", ["x"])), look            # no gaps: --x1, --x2 ... in order
        for c in d.get("extra", []) + d.get("inks", []):
            assert re.fullmatch(r"#[0-9A-Fa-f]{6}", c), (look, c)


def test_picture_inks_belong_to_real_looks():
    looks = set(typing.get_args(Theme.model_fields["look"].annotation))
    inked = [k for k, d in look_colours.table().items() if d.get("inks")]
    assert len(inked) >= 18 and set(inked) <= looks
    assert "theme.color.inks" in JS and "addLookFilters(root, D.theme.look, D.theme)" in JS


def test_a_style_theme_carries_its_own_colours():
    t = load_theme("style-memphis-diorama")
    assert t.color.extra == look_colours.defaults("memphis")["extra"]
    assert len(t.color.inks) == len(look_colours.defaults("memphis")["inks"])
    w = load_theme("style-woodcut")
    assert w.color.inks == ["#171310", "#EFE5CC"]


def test_changed_colours_are_kept_and_stale_ones_replaced():
    base = load_theme("style-woodcut").model_dump()
    base["color"]["inks"] = ["#102040", "#FFEEDD"]
    assert Theme.model_validate(base).color.inks == ["#102040", "#FFEEDD"]
    base["color"]["inks"] = ["#102040"]                                  # a list made for another look
    assert Theme.model_validate(base).color.inks == ["#171310", "#EFE5CC"]
    base["look"] = ""
    assert Theme.model_validate(base).color.inks is None


def test_a_video_takes_its_own_colours_and_drops_them_with_another_style(ref):
    from fastapi.testclient import TestClient
    from vt.server.app import app

    with TestClient(app) as c:
        assert c.patch("/api/projects/reference", json={"theme": "style-woodcut"}).status_code == 200
        r = c.patch("/api/projects/reference", json={"colours": {"accent": "#2255aa", "inks": ["#102040", "#ffeedd"]}})
        assert r.status_code == 200 and r.json()["colours"] == {"accent": "#2255AA", "inks": ["#102040", "#FFEEDD"]}
        t = ref.theme(ref.meta().theme)
        assert t.color.accent == "#2255AA" and t.color.inks == ["#102040", "#FFEEDD"]
        assert load_theme("style-woodcut").color.accent != "#2255AA"          # the style itself is unchanged
        bad = c.patch("/api/projects/reference", json={"colours": {"inks": ["#102040"]}})
        assert bad.status_code == 422 and ref.meta().colours["accent"] == "#2255AA"
        assert c.patch("/api/projects/reference", json={"theme": "style-engraving"}).json()["colours"] == {}
