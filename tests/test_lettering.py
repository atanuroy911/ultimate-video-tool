"""Pictures with made-up lettering are drawn again (lettering.py, comfy/still.py)."""
from pathlib import Path

import pytest
from PIL import Image, ImageDraw, ImageFont

from vt import lettering, models
from vt.comfy import still


def test_prompts_that_ask_for_words_are_left_alone():
    assert not lettering.wants_words("A beetle on a leaf. Clear, simple illustration, no text, no letters, no watermark.")
    assert not lettering.wants_words("A robot walking through a puddle, side view")
    assert not lettering.wants_words("The robot's arm and the cat's tail")
    assert lettering.wants_words('A shop sign that says "OPEN" in red')
    assert lettering.wants_words("A newspaper headline about rain")
    assert not lettering.wants_words("A labelled diagram, no labels")        # the "no" wins


class Client:
    """A picture engine that answers each run with the next file of `pictures`."""
    url = "http://fake"

    def __init__(self, pictures):
        self.pictures, self.runs = list(pictures), []

    def submit(self, graph):
        self.runs.append(graph)
        return f"p{len(self.runs)}"

    def wait(self, prompt_id, progress, cancelled, timeout):
        return {"outputs": {"9": {"images": [{"filename": f"{prompt_id}.png", "subfolder": "", "type": "output"}]}}}

    def download(self, filename, subfolder, kind, target):
        Image.open(self.pictures[len(self.runs) - 1]).save(target)
        return target


class Flow:
    kind, id, version, label, output, graph = "image", "fake", 1, "Fake pictures", "9", {}

    def patched(self, **values):
        return {"3": {"inputs": {"seed": values["seed"]}}}, {"seed": values["seed"], "width": 64, "height": 64}


def _pictures(tmp_path):
    words, clean = tmp_path / "words.png", tmp_path / "clean.png"
    Image.new("RGB", (64, 64), "white").save(words)
    Image.new("RGB", (64, 64), "lightblue").save(clean)
    return words, clean


def _project(tmp_path):
    from vt.project import Project

    source = tmp_path / "talk.wav"
    source.write_bytes(b"RIFF")
    return Project.create("letters", source, language="en", theme="paper")


def test_a_picture_with_lettering_is_drawn_again_and_the_clean_one_kept(projects_dir, tmp_path, monkeypatch):
    words, clean = _pictures(tmp_path)
    monkeypatch.setenv("VT_LETTERING_CHECK", "1")
    monkeypatch.setattr(lettering, "lines", lambda p: [(0, 0, 60, 8)] * 2 if Image.open(p).getpixel((1, 1)) == (255, 255, 255) else [])
    client = Client([words, clean])
    item, record = still.generate_still(_project(tmp_path), client, Flow(), "A beetle on a leaf, no text", aspect="1:1", seed=5, checked=True)
    assert len(client.runs) == 2 and client.runs[1]["3"]["inputs"]["seed"] != 5
    assert record["lettering"] == 0 and record["redrawn"] == {"seed": 5, "lettering": 2}
    assert record["seed"] == client.runs[1]["3"]["inputs"]["seed"]
    assert item.id == "still" + record["key"]                 # named as before the check


def test_the_first_is_kept_when_the_second_is_no_better_and_words_asked_for_are_not_redrawn(projects_dir, tmp_path, monkeypatch):
    words, _ = _pictures(tmp_path)
    monkeypatch.setenv("VT_LETTERING_CHECK", "1")
    monkeypatch.setattr(lettering, "lines", lambda p: [(0, 0, 60, 8)])
    client = Client([words, words])
    _, record = still.generate_still(_project(tmp_path), client, Flow(), "A cat on a mat", aspect="1:1", seed=5, checked=True)
    assert len(client.runs) == 2 and record["seed"] == 5 and record["redrawn"]["kept_first"]
    client = Client([words])
    _, record = still.generate_still(_project(tmp_path), client, Flow(), 'A sign that says "OPEN"', aspect="1:1", seed=6, checked=True)
    assert len(client.runs) == 1 and "lettering" not in record


@pytest.mark.skipif(not models.ready("text-finder"), reason="the lettering finder is not downloaded on this computer")
def test_the_finder_tells_words_from_dots_and_shapes(tmp_path):
    words = Image.new("RGB", (960, 540), "white")
    draw = ImageDraw.Draw(words)
    draw.ellipse((380, 220, 580, 420), fill="tan", outline="black", width=4)
    draw.text((300, 60), "RRRUSTIER", fill="black", font=ImageFont.load_default(size=64))
    words.save(tmp_path / "words.png")
    shapes = Image.new("RGB", (960, 540), "white")
    draw = ImageDraw.Draw(shapes)
    for i in range(12):                                   # a grid with dots and small squares, like the planner's charts
        draw.line((60 + 70 * i, 40, 60 + 70 * i, 500), fill="black", width=2)
        draw.ellipse((80 + 70 * i, 100 + 25 * (i % 7), 96 + 70 * i, 116 + 25 * (i % 7)), fill="black")
        draw.rectangle((90 + 70 * i, 300, 110 + 70 * i, 320), fill="gray")
    shapes.save(tmp_path / "shapes.png")
    assert len(lettering.lines(tmp_path / "words.png")) >= 1
    assert lettering.lines(tmp_path / "shapes.png") == []
