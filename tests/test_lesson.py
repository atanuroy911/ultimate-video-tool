"""Formulas, graphs, clicks on a screenshot and cuts on a song's beat (PLAN-STYLES S9)."""
import json
import math
import shutil
import subprocess

import numpy as np
import pytest
from pydantic import ValidationError

from vt import beatsync, paths
from vt.mathtext import check, function
from vt.schema import Device, Formula, Graph

SAME = [("x^2 - 4x + 3", 5), ("-x^2", 3), ("sin(x)^2", 1), ("1/2x", 4), ("100 / x", 4), ("2(x+1)(x-1)", 3), ("sqrt(x+1)/2", 3), ("e^x", 1), ("x^-1", 4), ("2^x^2", 2), ("ln(x) + pi", 2), ("y = x/2 - 1", 6)]


def test_a_formula_is_told_what_is_wrong_with_it():
    assert Formula(at_word="w1", lines=["x = (-b +- sqrt(b^2 - 4ac)) / (2a)", '"speed" = d / t', "sum_(i=1)^n i"]).lines
    for bad, why in (("\\frac{a}{b}", "LaTeX"), ("(a + b", "not closed"), ("a + b)", "never opened"), ("a /", "missing")):
        assert why in check(bad)
        with pytest.raises(ValidationError):
            Formula(at_word="w1", lines=[bad])


def test_a_graph_must_be_a_function_with_values():
    assert Graph(at_word="w1", curves=[{"f": "x^2"}], at_x=2)
    for kw in ({"curves": [{"f": "a x"}]}, {"curves": [{"f": "sqrt(x)"}], "x_min": -5, "x_max": -1}, {"curves": [{"f": "x"}], "x_min": 3, "x_max": 1},
               {"curves": [{"f": "1/x"}], "at_x": 0}, {"curves": [{"f": "sin x"}]}, {"curves": [{"f": "().__class__"}]}):
        with pytest.raises(ValidationError):
            Graph(at_word="w1", **kw)
    assert math.isnan(function("9^9^9^9")(1))                        # too large is no value, not a computer that hangs


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_page_and_the_check_work_a_function_out_the_same_way():
    js = "const m=require(process.argv[1]);console.log(JSON.stringify(JSON.parse(process.argv[2]).map(([s,x])=>m.value(m.parse(s.replace(/^y =/,'')),x))))"
    out = subprocess.run(["node", "-e", js, str(paths.RUNTIME / "vt-lesson.js"), json.dumps(SAME)], capture_output=True, text=True, check=True).stdout
    assert np.allclose(json.loads(out), [function(s)(x) for s, x in SAME])


def test_clicks_may_open_a_screenshot():
    d = Device(at_word="w1", media="a", clicks=[{"x": 0.2, "y": 0.4, "media": "b"}])
    assert d.clicks[0].zoom == 1.6 and d.clicks[0].media == "b"


def test_a_songs_pictures_change_on_the_beat_and_the_singer_stays_in_time():
    def data():
        return {"duration": 12, "media": {"v": {"role": "a_roll"}}, "scenes": [
            {"id": "s1", "start": 0.0, "end": 4.2, "elements": []},
            {"id": "s2", "start": 4.2, "end": 8.1, "elements": [], "backdrop": {"media": "v", "offset": 4.2}, "sfx": [{"t": 4.2, "id": "x"}]},
            {"id": "s3", "start": 8.1, "end": 12.0, "elements": [], "edited": True}]}
    d = data()
    beatsync.apply(d, 60.0, 0.0, cuts=True)
    a, b, c = d["scenes"]
    assert a["end"] == b["start"] == b["backdrop"]["offset"] == b["sfx"][0]["t"] == 4.0
    assert b["end"] == c["start"] == 8.1                              # a scene the person timed keeps its time
    d = data()
    beatsync.apply(d, 60.0, 0.0)
    assert d["scenes"][1]["start"] == 4.2                             # background music never moves the cuts
