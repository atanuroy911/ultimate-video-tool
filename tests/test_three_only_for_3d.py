"""PLAN-RUST.MD R5: three.js (~2 MB) is loaded into a composition only when a cartoon stands in a 3D set (world: "3d") or a 3D title is used."""
import json

from vt.compose.composer import _uses_3d, write_composition
from vt.project import load_theme


def _data(world):
    el = {"type": "cartoon", "at": 0.0, "start": 0.0, "end": 2.0, **({"world": world} if world else {})}
    return {"duration": 2.0, "format": {"width": 1080, "height": 1920, "tag": "9x16"}, "media": {},
            "scenes": [{"id": "s1", "start": 0.0, "end": 2.0, "elements": [el]}]}


def test_only_a_3d_set_needs_three():
    assert _uses_3d(_data("3d"))
    assert not _uses_3d(_data("flat")) and not _uses_3d(_data(None))


def test_the_page_imports_three_only_when_a_scene_needs_it(tmp_path):
    theme = load_theme("paper")
    flat = write_composition(tmp_path / "flat", _data(None), theme).read_text(encoding="utf-8")
    deep = write_composition(tmp_path / "deep", _data("3d"), theme).read_text(encoding="utf-8")
    assert "three.module.js" not in flat and "window.VTX.start();" in flat
    assert "import * as THREE from './runtime/three.module.js';\nwindow.THREE = THREE;\nwindow.VTX.start();" in deep
    assert "__THREE__" not in flat + deep
    json.dumps(_data("3d"))


def test_a_3d_title_brings_three_to_the_page_and_a_flat_graphic_does_not(tmp_path):
    data = _data(None)
    layer = {"id": "g", "type": "graphic", "preset": "title-3d-gold", "text": "শ্রেষ্ঠ", "start": 0, "dur": 2, "end": 2, "x": .5, "y": .5, "w": .8, "style": {}}
    assert _uses_3d({**data, "layers": [layer]}) and not _uses_3d({**data, "layers": [{**layer, "preset": "confetti"}]})
    page = write_composition(tmp_path / "t", {**data, "layers": [layer]}, load_theme("paper"))
    assert "import * as THREE" in page.read_text(encoding="utf-8") and (page.parent / "runtime" / "vt-title3d.js").is_file()


def test_the_editor_can_fetch_three_when_a_3d_title_is_put_on():
    from vt import effects

    assert all(effects.runtime_file(n).is_file() for n in ("three.module.js", "three.core.js"))
    assert "three.module.js" not in effects.RUNTIME, "asked for only when a 3D title is shown"
