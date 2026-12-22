"""A deck and a voice become a video (vt/deck.py): slides from PDF and PowerPoint, each shown when it is talked about, or left to the director."""
import io
import types
import zipfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from vt import deck
from vt.schema import Word, validate_scenes
from vt.util import read_json, write_json

COLOURS = ["#aa3333", "#33aa33", "#3333aa"]


@pytest.fixture()
def pdf(tmp_path):
    f = tmp_path / "talk.pdf"
    pages = [Image.new("RGB", (960, 540), c) for c in COLOURS]
    pages[0].save(f, save_all=True, append_images=pages[1:])
    return f


def pptx(path, slides):
    """A PowerPoint file as far as the reader looks: [(words, notes, hidden)]."""
    ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    sp = lambda t, ph="": f'<p:sp><p:nvSpPr><p:nvPr>{ph}</p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{t}</a:t></a:r></a:p></p:txBody></p:sp>'
    rels = lambda rows: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(f'<Relationship Id="{i}" Target="{t}"/>' for i, t in rows) + "</Relationships>"
    with zipfile.ZipFile(path, "w") as z:
        # kept in the file in another order than they are shown
        z.writestr("ppt/presentation.xml", f"<p:presentation {ns}><p:sldIdLst>" + "".join(f'<p:sldId id="{256 + i}" r:id="r{i}"/>' for i in range(len(slides))) + "</p:sldIdLst></p:presentation>")
        z.writestr("ppt/_rels/presentation.xml.rels", rels([(f"r{i}", f"slides/slide{len(slides) - i}.xml") for i in range(len(slides))]))
        for i, (words, notes, hidden) in enumerate(slides):
            n = len(slides) - i
            z.writestr(f"ppt/slides/slide{n}.xml", f'<p:sld {ns}{" show=" + chr(34) + "0" + chr(34) if hidden else ""}><p:cSld><p:spTree>{sp(words)}</p:spTree></p:cSld></p:sld>')
            if notes:
                z.writestr(f"ppt/slides/_rels/slide{n}.xml.rels", rels([("n", f"../notesSlides/notesSlide{n}.xml")]))
                z.writestr(f"ppt/notesSlides/notesSlide{n}.xml", f'<p:notes {ns}><p:cSld><p:spTree>{sp(notes, "<p:ph type=" + chr(34) + "body" + chr(34) + "/>")}{sp("7", "<p:ph type=" + chr(34) + "sldNum" + chr(34) + "/>")}</p:spTree></p:cSld></p:notes>')
    return path


def script(ref, sizes):
    """The reference's own words as a script, one paragraph for each size."""
    w = [x.text for x in ref.transcript().kept()]
    out, at = [], 0
    for n in sizes:
        out.append(" ".join(w[at:at + n]))
        at += n
    return out, len(w)


def test_words_and_notes_of_a_powerpoint_file(tmp_path):
    f = pptx(tmp_path / "a.pptx", [("One", "Say one.", False), ("Secret", "", True), ("Two", "", False)])
    assert deck.pptx_words(f) == [{"text": "One", "notes": "Say one."}, {"text": "Two", "notes": ""}]
    (tmp_path / "b.pptx").write_bytes(b"no")
    with pytest.raises(deck.DeckError, match="could not be read"):
        deck.pptx_words(tmp_path / "b.pptx")


def test_without_powerpoint_or_libreoffice_the_person_is_asked_for_a_pdf(tmp_path, monkeypatch):
    monkeypatch.setattr(deck, "_powerpoint", lambda *a: False)
    monkeypatch.setattr(deck, "_libreoffice", lambda *a: None)
    with pytest.raises(deck.DeckError, match="as a PDF"):
        deck.read(pptx(tmp_path / "a.pptx", [("One", "", False)]), tmp_path)


def test_slides_become_pictures_in_order_and_a_new_deck_replaces_the_old(ref, pdf, tmp_path):
    items = deck.attach(ref, pdf)
    assert [i.id for i in items] == ["slide-001", "slide-002", "slide-003"] and items[0].width == 1920
    one = tmp_path / "one.pdf"
    Image.new("RGB", (400, 300)).save(one)
    deck.attach(ref, one)
    assert [m.id for m in ref.meta().media if m.source == "slides"] == ["slide-001"]


def test_marks_for_the_editor_are_never_said():
    from vt.stages.script_align import script_words

    t = "[Board 05] Hello there.\n[R] This is kept [sic].\n[Slide 2: the chart] Bye."
    assert script_words(t) == ["Hello", "there.", "This", "is", "kept", "[sic].", "Bye."]
    assert deck.spoken("As it is.\n\nTwo  spaces") == "As it is.\n\nTwo  spaces"


def test_each_slide_comes_on_when_it_is_talked_about(ref, pdf):
    from vt.pipeline import Pipeline
    from vt.stages.script_align import attach

    deck.attach(ref, pdf)
    ref.scenes_path.unlink()
    w = ref.transcript().kept()
    parts, _ = script(ref, (3, 8, len(w) - 11))
    parts[1] = parts[1].replace(w[4].text, "changed", 1)                    # read a little differently from the script
    attach(ref, "\n\n".join(parts))
    Pipeline(ref).stage_plan(force=True)
    sf = ref.scenes()
    assert [s.role for s in sf.scenes] == ["slide"] * 3 and sf.planner == "manual"
    shown = [s.elements[0].media for s in sf.scenes]                         # a wide slide in a tall video is a picture in the frame, not a cropped background
    assert shown == ["slide-001", "slide-002", "slide-003"]
    assert sf.scenes[0].start == 0 and sf.scenes[1].start == pytest.approx(w[3].start - .25, abs=.01) and sf.scenes[2].start == pytest.approx(w[11].start - .25, abs=.01)
    assert validate_scenes(sf, ref.transcript(), ref.beats(), None) == []


def test_a_wide_video_shows_the_slide_whole_and_marks_choose_the_slide(ref, pdf):
    from vt.stages.script_align import attach

    deck.attach(ref, pdf)
    ref.update_meta(aspect="16:9")
    w = [x.text for x in ref.transcript().kept()]
    attach(ref, f"[Slide 3] {' '.join(w[:6])}\n[Slide 1] {' '.join(w[6:12])}\n[Slide 3]\n{' '.join(w[12:])}\n[Slide 9] nothing")
    sf = deck.plan(ref, ref.transcript(), ref.beats(), "paper")
    assert [s.backdrop.media for s in sf.scenes] == ["slide-003", "slide-001", "slide-003"] and not sf.scenes[0].elements and sf.scenes[0].backdrop.motion == "none"


def test_notes_place_the_slides_and_a_mismatch_leaves_them_to_the_director(ref, pdf):
    deck.attach(ref, pdf)
    tr, beats = ref.transcript(), ref.beats()
    assert deck.sections(ref) == [] and deck.plan(ref, tr, beats, "paper") is None           # nothing says which words belong where
    parts, n = script(ref, (5, 7, 100))
    d = read_json(ref.dir / deck.FILE)
    write_json(ref.dir / deck.FILE, {**d, "slides": [{**s, "notes": t} for s, t in zip(d["slides"], parts)]})
    assert [s.elements[0].media for s in deck.plan(ref, tr, beats, "paper").scenes] == ["slide-001", "slide-002", "slide-003"]
    write_json(ref.dir / deck.FILE, {**d, "slides": [{**s, "notes": "words nobody said here at all"} for s in d["slides"]]})
    assert deck.plan(ref, tr, beats, "paper") is None


def test_order_and_missing_words():
    said = [types.SimpleNamespace(text=t) for t in "um alpha beta gamma delta one two three four".split()]
    assert deck.starts([(0, "alpha beta gamma delta"), (1, "zero one two three four")], said) == [1, 4]
    assert deck.starts([(0, "one two three four"), (1, "alpha beta gamma delta")], said) is None         # said in another order


def test_the_route(ref, pdf, monkeypatch):
    from vt.server.app import app

    c = TestClient(app)
    r = c.post("/api/projects/reference/slides", files={"file": ("My talk.pdf", pdf.read_bytes(), "application/pdf")})
    assert r.status_code == 200 and len(r.json()["slides"]) == 3 and r.json()["timed"] is False
    assert c.post("/api/projects/reference/slides", files={"file": ("a.docx", b"x")}).status_code == 400
    assert c.post("/api/projects/reference/slides", files={"file": ("a.pdf", b"broken")}).status_code == 422
