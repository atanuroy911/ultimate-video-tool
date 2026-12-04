"""PLAN-RUST.MD R5: three.js (~2 MB) is loaded into a composition only when a cartoon stands in a 3D set (world: "3d")."""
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
