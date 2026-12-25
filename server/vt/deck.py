"""A slide deck and a voice become a video (PLAN-CREATOR-KIT section 7, C11).

A PDF or PowerPoint file gives one picture per slide, with the words on it (and the speaker notes). When it is known which words belong to which slide,
each slide comes on 0.25 s before its first word:
* the script has one paragraph per slide (empty lines between), or marks them: [Slide 3] or [Board 05];
* or every slide has speaker notes that were read, more or less.
The match is made on the words that were said, so a changed or skipped word does not matter. When none of this fits, the slides are ordinary pictures
that carry their words, and the video's director decides where they go.

PowerPoint files are drawn by PowerPoint itself (Windows) or LibreOffice, whichever is on the server; without either the person is asked for a PDF.
Slides are still pictures: animations inside PowerPoint are not kept.
"""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from difflib import SequenceMatcher
from pathlib import Path
from typing import Optional
from xml.etree import ElementTree as ET

from .util import CREATE_NO_WINDOW, read_json, write_json

FILE = "deck.json"
EXT = {".pdf", ".pptx", ".ppsx", ".ppt"}
MAX_SLIDES = 150
WIDTH = 1920
LEAD = 0.25                                   # a slide is there a moment before it is talked about
MATCHED = 0.4                                 # share of a slide's words that must have been heard
CUE = re.compile(r"\[\s*(?:slide|board)\s*0*(\d+)[^\]\n]*\]", re.I)
TAG = re.compile(r"\[\s*(?:(?:slide|board)\s*\d+[^\]\n]*|R\s*\d*)\s*\]", re.I)       # what is written for the editor and never said


class DeckError(Exception):
    """A reason in plain words, shown to the person as it is."""


# ---------------------------------------------------------------------------------------------------------------------------- the file -> pictures
def _pdf(path: Path, out: Path) -> list[dict]:
    import pypdfium2 as pdfium

    try:
        doc = pdfium.PdfDocument(str(path))
    except pdfium.PdfiumError as e:
        raise DeckError("This PDF could not be opened. If it has a password, save a copy without one.") from e
    try:
        if len(doc) > MAX_SLIDES:
            raise DeckError(f"This PDF has {len(doc)} pages. The most is {MAX_SLIDES}.")
        slides = []
        for i in range(len(doc)):
            page = doc[i]
            w, h = page.get_size()
            im = page.render(scale=WIDTH / max(w, h, 1)).to_pil().convert("RGB")
            f = out / f"slide-{i + 1:03d}.png"
            im.save(f)
            slides.append({"file": f, "text": " ".join(page.get_textpage().get_text_bounded().split()), "notes": ""})
        return slides
    finally:
        doc.close()


NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main", "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}


def _rels(z: zipfile.ZipFile, part: str) -> dict[str, str]:
    """Relationship id -> the part it names."""
    d, _, name = part.rpartition("/")
    try:
        root = ET.fromstring(z.read(f"{d}/_rels/{name}.rels"))
    except KeyError:
        return {}
    out = {}
    for r in root:
        bits = f"{d}/{r.get('Target', '')}".split("/") if not r.get("Target", "").startswith("/") else r.get("Target", "").strip("/").split("/")
        path: list[str] = []
        for b in bits:
            path = path[:-1] if b == ".." else path + [b]
        out[r.get("Id", "")] = "/".join(path)
    return out


def _words_of(xml: bytes, notes: bool = False) -> str:
    root = ET.fromstring(xml)
    paras = []
    for sp in root.iter(f"{{{NS['p']}}}sp"):
        ph = sp.find(".//p:nvPr/p:ph", NS)
        if notes and (ph is None or ph.get("type") != "body"):          # the page number and the small picture of the slide are not notes
            continue
        paras += ["".join(t.text or "" for t in p.iter(f"{{{NS['a']}}}t")) for p in sp.iter(f"{{{NS['a']}}}p")]
    return " ".join(" ".join(paras).split())


def pptx_words(path: Path) -> list[dict]:
    """[{text, notes}] of the slides that are shown, in order. Hidden slides are left out, as they are when presenting."""
    out = []
    try:
        with zipfile.ZipFile(path) as z:
            main = "ppt/presentation.xml"
            rel = _rels(z, main)
            for s in ET.fromstring(z.read(main)).findall("p:sldIdLst/p:sldId", NS):
                part = rel.get(s.get(f"{{{NS['r']}}}id", ""), "")
                xml = z.read(part)
                if ET.fromstring(xml).get("show") == "0":
                    continue
                note = next((v for v in _rels(z, part).values() if "/notesSlides/" in v), "")
                out.append({"text": _words_of(xml), "notes": _words_of(z.read(note), notes=True) if note else ""})
    except (zipfile.BadZipFile, KeyError, ET.ParseError) as e:
        raise DeckError("This PowerPoint file could not be read. Save it again, or save it as a PDF and add that.") from e
    return out


# Macros stay off, the file is opened read-only without a window, and PowerPoint is only closed if nothing else is open in it.
POWERPOINT = r"""
param([string]$In, [string]$Out, [int]$W)
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$had = $app.Presentations.Count
$safe = $app.AutomationSecurity
try {
  $app.AutomationSecurity = 3
  $p = $app.Presentations.Open($In, -1, 0, 0)
  try {
    $h = [int]($W * $p.PageSetup.SlideHeight / $p.PageSetup.SlideWidth)
    $n = 0
    foreach ($s in $p.Slides) {
      if ($s.SlideShowTransition.Hidden -ne 0) { continue }
      $n++
      $s.Export((Join-Path $Out ('slide-{0:d3}.png' -f $n)), 'PNG', $W, $h)
    }
  } finally { $p.Close() }
} finally {
  $app.AutomationSecurity = $safe
  if ($had -eq 0 -and $app.Presentations.Count -eq 0) { $app.Quit() }
}
"""


def _powerpoint(path: Path, out: Path) -> bool:
    if sys.platform != "win32":
        return False
    import winreg

    try:
        winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, "PowerPoint.Application"))
    except OSError:
        return False
    script = out / "export.ps1"
    script.write_text(POWERPOINT, encoding="utf-8-sig")
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(script), "-In", str(path), "-Out", str(out), "-W", str(WIDTH)],
                           capture_output=True, timeout=300, creationflags=CREATE_NO_WINDOW)
        return r.returncode == 0 and any(out.glob("slide-*.png"))
    except subprocess.TimeoutExpired:
        return False
    finally:
        script.unlink(missing_ok=True)


def _libreoffice(path: Path, out: Path) -> Optional[Path]:
    exe = shutil.which("soffice") or shutil.which("libreoffice")
    if not exe and sys.platform == "win32":
        found = Path(r"C:\Program Files\LibreOffice\program\soffice.exe")
        exe = str(found) if found.exists() else None
    if not exe:
        return None
    try:
        subprocess.run([exe, f"-env:UserInstallation={(out / 'profile').as_uri()}", "--headless", "--convert-to", "pdf", "--outdir", str(out), str(path)],
                       capture_output=True, timeout=300, creationflags=CREATE_NO_WINDOW)
    except subprocess.TimeoutExpired:
        return None
    pdf = out / f"{path.stem}.pdf"
    return pdf if pdf.exists() else None


def read(path: Path, out: Path) -> list[dict]:
    """[{file, text, notes}], one per slide."""
    path, ext = Path(path), Path(path).suffix.lower()
    if ext not in EXT:
        raise DeckError("Add the slides as a PDF or a PowerPoint file.")
    if ext == ".pdf":
        slides = _pdf(path, out)
    else:
        words = pptx_words(path) if ext != ".ppt" else []
        if len(words) > MAX_SLIDES:
            raise DeckError(f"This deck has {len(words)} slides. The most is {MAX_SLIDES}.")
        for old in out.glob("slide-*.png"):
            old.unlink()
        if _powerpoint(path, out):
            slides = [{"file": f, "text": "", "notes": ""} for f in sorted(out.glob("slide-*.png"))]
        elif pdf := _libreoffice(path, out):
            slides = _pdf(pdf, out)
        else:
            raise DeckError("PowerPoint files can only be opened when PowerPoint or LibreOffice is on the server. Save the deck as a PDF and add that.")
        if len(words) == len(slides):
            slides = [{**s, **w} for s, w in zip(slides, words)]
    if not slides:
        raise DeckError("There are no slides in this file.")
    return slides


def attach(project, path: Path) -> list:
    """The deck's slides as pictures of the project, in order. A new deck takes the old one's place. Returns the media items."""
    from .director import media as M

    with tempfile.TemporaryDirectory(prefix="vt-tmp-", ignore_cleanup_errors=True) as d:
        slides = read(path, Path(d))
        for s in (read_json(project.dir / FILE, {}) or {}).get("slides", []):
            M.remove_media(project, s["media"])
        items = [M.add_media(project, s["file"], caption=(s["text"] or f"Slide {i}")[:80], tags=["slide"], source="slides", media_id=f"slide-{i:03d}") for i, s in enumerate(slides, 1)]
    write_json(project.dir / FILE, {"name": Path(path).name[:120], "slides": [{"media": m.id, "text": s["text"][:2000], "notes": s["notes"][:4000]} for m, s in zip(items, slides)]})
    return items


# ---------------------------------------------------------------------------------------------------------------------------- when each slide comes on
def spoken(text: str) -> str:
    """A script without its marks for the editor ([Slide 3], [Board 05], [R], [R2]): what is said and captioned."""
    return re.sub(r"[ \t]{2,}", " ", TAG.sub(" ", text or "")).strip() if TAG.search(text or "") else text


def _script(project) -> str:
    from .stages.script_align import script_of

    return script_of(project) or (read_json(project.script_path, {}) or {}).get("text", "")


def sections(project) -> list[tuple[int, str]]:
    """[(slide index, the words said over it)] in speaking order; empty when nothing says which words belong to which slide."""
    slides = (read_json(project.dir / FILE, {}) or {}).get("slides", [])
    if not slides:
        return []
    text = _script(project)
    cues = list(CUE.finditer(text))
    if cues:
        out = []
        for i, m in enumerate(cues):
            n, body = int(m.group(1)) - 1, spoken(text[m.end(): cues[i + 1].start() if i + 1 < len(cues) else len(text)])
            if 0 <= n < len(slides) and body.strip():
                out.append((n, body))
        return out
    paras = [p for p in re.split(r"\n\s*\n", text) if p.strip()]
    if len(paras) == len(slides):
        return list(enumerate(paras))
    if all(s["notes"].strip() for s in slides):
        return [(i, s["notes"]) for i, s in enumerate(slides)]
    return []


def _norm(word: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFC", word).lower() if unicodedata.category(c)[0] in "LMN")


def starts(parts: list[tuple[int, str]], words: list) -> Optional[list[int]]:
    """For each part the index of the first word said over it; None when what was said does not follow the parts."""
    want, owner = [], []
    for k, (_, text) in enumerate(parts):
        for w in text.split():
            if n := _norm(w):
                want.append(n)
                owner.append(k)
    said = [_norm(w.text) for w in words]
    if not want or not said:
        return None
    first: dict[int, int] = {}
    hits = [0] * len(parts)
    begins = {k: owner.index(k) for k in set(owner)}
    for a, b, n in SequenceMatcher(None, want, said, autojunk=False).get_matching_blocks():
        for j in range(n):
            k = owner[a + j]
            hits[k] += 1
            first.setdefault(k, max(0, b + j - (a + j - begins[k])))       # a missed first word: count back from the first one heard
    if any(k not in first or hits[k] < MATCHED * owner.count(k) for k in range(len(parts))):
        return None
    out = [first[k] for k in range(len(parts))]
    return out if all(a < b for a, b in zip(out, out[1:])) else None


def plan(project, tr, beats, theme: str):
    """One scene per slide at the moment it is talked about, or None when the director should place the slides."""
    from .compose import FORMATS
    from .schema import Backdrop, MediaFrame, Scene, ScenesFile

    parts, words = sections(project), tr.kept()
    if not parts or not words or not beats.beats:
        return None
    at = starts(parts, words)
    if at is None:
        from .notices import record

        record(project, "plan", "What was said does not follow the slides one by one, so the slides are placed by the video's director.")
        return None
    meta = project.meta()
    slides = read_json(project.dir / FILE)["slides"]
    items = {m.id: m for m in meta.media}
    fmt = FORMATS[meta.aspect]
    index = {w.id: i for i, w in enumerate(words)}
    scenes = []
    for k, (n, _) in enumerate(parts):
        lo, hi = at[k] if k else 0, at[k + 1] if k + 1 < len(parts) else len(words)
        # a sentence belongs to the slide most of it is said over
        mine = [b.id for b in beats.beats if (mid := index.get(b.word_ids[len(b.word_ids) // 2])) is not None and lo <= mid < hi]
        item = items.get(slides[n]["media"])
        if item is None:                                                 # the person removed this slide's picture
            return None
        fills = abs((item.width / max(1, item.height)) / (fmt["width"] / fmt["height"]) - 1) < 0.04
        start = 0.0 if k == 0 else max(0.0, round(words[lo].start - LEAD, 3))
        scenes.append(Scene(id=f"s{k + 1}", beats=mine, start=start, layout="hero", transition_in="cut" if k == 0 else "fade",
                            transition_effect="none", camera_move="none", role="slide",
                            backdrop=Backdrop(media=item.id, motion="none") if fills else None,
                            elements=[] if fills else [MediaFrame(media=item.id, at_word=words[lo].id, start=start, frame="rounded", motion="none")]))
    return ScenesFile(theme=theme, planner="manual", scenes=scenes)
