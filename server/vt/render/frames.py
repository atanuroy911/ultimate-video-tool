"""Single frames and measurements of a composition, from a small headless browser that the engine drives itself.

HyperFrames' own `snapshot` starts Node and a new browser for every call and inspects the whole project first: 13 s for one frame of a 17 s
video, and a director looks dozens of times. Here one browser stays ready for a minute after its last use and is spoken to over a pipe
(Chrome's DevTools protocol), so a look costs only opening the page. The pipe is also the leash: when the engine goes away, however that
happens, the browser ends by itself. Exports are still drawn by HyperFrames, and so is a page this cannot draw the same way (`can_draw`).
"""
from __future__ import annotations

import atexit
import base64
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Iterator, Optional
from urllib.parse import unquote, urlsplit
from urllib.request import url2pathname

from .. import paths
from ..util import CREATE_NO_WINDOW, find_tool, json_value, read_json

log = logging.getLogger(__name__)
IDLE_SECONDS = 60.0
AT_ONCE = 2                                     # browsers side by side: a long list of scene pictures must not hold up a look
# the renderer's own text settings (HyperFrames starts Chrome this way): text measures the same here as in an export, so fitting ends the same
# the swiftshader switch: 3D in drawn scenes, drawn by the processor; without it Linux has no 3D here at all
ARGS = ["--headless", "--no-sandbox", "--disable-gpu", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        "--disable-background-networking", "--disable-component-update", "--disable-sync", "--allow-file-access-from-files", "--font-render-hinting=none",
        "--disable-lcd-text", "--force-device-scale-factor=1", "--force-color-profile=srgb"]


class Gone(RuntimeError):
    """The browser ended or did not answer in time."""


def _start(exe: str, profile: str) -> tuple[subprocess.Popen, Any, Any]:
    """The browser with one pipe to it and one from it."""
    to_r, to_w = os.pipe()
    from_r, from_w = os.pipe()
    cmd = [exe, *ARGS, f"--user-data-dir={profile}", "--remote-debugging-pipe"]
    quiet: dict[str, Any] = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    try:
        if os.name == "nt":
            import msvcrt

            handles = [msvcrt.get_osfhandle(to_r), msvcrt.get_osfhandle(from_w)]
            for h in handles:
                os.set_handle_inheritable(h, True)
            proc = subprocess.Popen([*cmd, f"--remote-debugging-io-pipes={handles[0]},{handles[1]}", "about:blank"], creationflags=CREATE_NO_WINDOW,
                                    startupinfo=subprocess.STARTUPINFO(lpAttributeList={"handle_list": handles}), **quiet)
        else:                                                                        # there the browser reads 3 and writes 4
            # through the shell's own input and output: a plain sh cannot name a pipe above 9
            proc = subprocess.Popen(["/bin/sh", "-c", 'exec "$@" 3<&0 4>&1 </dev/null >/dev/null', "sh", *cmd, "about:blank"], **{**quiet, "stdin": to_r, "stdout": from_w})
    except BaseException:
        for fd in (to_r, to_w, from_r, from_w):
            os.close(fd)
        raise
    os.close(to_r)
    os.close(from_w)
    return proc, os.fdopen(to_w, "wb", 0), os.fdopen(from_r, "rb", 0)


def _forget(profile: str) -> None:
    """The browser's folder, once the last of its processes has let go of it."""
    for _ in range(20):
        shutil.rmtree(profile, ignore_errors=True)
        if not os.path.exists(profile):
            return
        time.sleep(0.1)


@lru_cache(maxsize=1)
def _sweep() -> None:
    """Folders of engines that were ended from outside, so that nobody cleaned up after them. Once in the life of an engine."""
    from ..engines.installers import _alive

    for d in Path(tempfile.gettempdir()).glob("vt-frames-*"):
        owner = re.match(r"vt-frames-(\d+)-", d.name)
        if not (owner and _alive(int(owner.group(1)))):
            shutil.rmtree(d, ignore_errors=True)


class Browser:
    """One headless browser, used by one thread at a time."""

    def __init__(self, exe: str) -> None:
        _sweep()
        self.profile = tempfile.mkdtemp(prefix=f"vt-frames-{os.getpid()}-")
        self._n = 0
        self._rest = b""
        self._events: list[dict] = []
        try:
            self.proc, self._to, self._from = _start(exe, self.profile)
        except BaseException:
            _forget(self.profile)
            raise

    def close(self) -> None:
        for pipe in (self._to, self._from):
            try:
                pipe.close()
            except OSError:
                pass
        try:
            self.proc.wait(3)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        _forget(self.profile)

    def _read(self) -> dict:
        while b"\0" not in self._rest:
            part = self._from.read(1 << 20)
            if not part:
                raise Gone("the browser ended")
            self._rest += part
        one, self._rest = self._rest.split(b"\0", 1)
        return json_value(one)

    def _send(self, method: str, params: Optional[dict], session: str) -> int:
        self._n += 1
        try:
            self._to.write(json.dumps({"id": self._n, "method": method, "params": params or {}, **({"sessionId": session} if session else {})}).encode() + b"\0")
        except OSError as e:
            raise Gone("the browser ended") from e
        return self._n

    def _within(self, seconds: float) -> threading.Timer:
        t = threading.Timer(seconds, self.proc.kill)                                 # a read cannot time out; a killed browser closes the pipe
        t.daemon = True
        t.start()
        return t

    def call(self, method: str, params: Optional[dict] = None, session: str = "", seconds: float = 60.0) -> dict:
        watch = self._within(seconds)
        try:
            n = self._send(method, params, session)
            while True:
                m = self._read()
                if m.get("id") == n:
                    if "error" in m:
                        raise RuntimeError(f"{method}: {m['error'].get('message')}")
                    return m.get("result") or {}
                if "method" in m:
                    self._events.append(m)
        finally:
            watch.cancel()

    def wait(self, event: str, session: str, seconds: float = 60.0) -> dict:
        watch = self._within(seconds)
        try:
            while True:
                for i, m in enumerate(self._events):
                    if m["method"] == event and m.get("sessionId") == session:
                        return self._events.pop(i)
                m = self._read()
                if "method" in m:
                    self._events.append(m)
        finally:
            watch.cancel()


class Page:
    def __init__(self, browser: Browser, session: str) -> None:
        self._b, self._s = browser, session

    def js(self, expression: str, seconds: float = 60.0) -> Any:
        """What an expression gives; a promise is waited for."""
        r = self._b.call("Runtime.evaluate", {"expression": expression, "awaitPromise": True, "returnByValue": True, "userGesture": True}, self._s, seconds)
        if r.get("exceptionDetails"):
            d = r["exceptionDetails"]
            raise RuntimeError(str((d.get("exception") or {}).get("description") or d.get("text"))[:600])
        return (r.get("result") or {}).get("value")

    def png(self) -> bytes:
        return base64.b64decode(self._b.call("Page.captureScreenshot", {"format": "png"}, self._s)["data"])


# ---- the browsers that are ready
_free: list[Browser] = []
_lock = threading.Lock()
_room = threading.BoundedSemaphore(AT_ONCE)
_idle: Optional[threading.Timer] = None


def _let_go() -> None:
    with _lock:
        gone, _free[:] = list(_free), []
    for b in gone:
        b.close()


atexit.register(_let_go)


@contextmanager
def _browser() -> Iterator[Browser]:
    global _idle
    from .hyperframes import _browser as where

    with _room:
        with _lock:
            if _idle:
                _idle.cancel()
            b = _free.pop() if _free else None
        if b is not None and b.proc.poll() is not None:
            b.close()
            b = None
        b = b or Browser(where())
        ok = False
        try:
            yield b
            ok = True
        finally:
            if ok:
                with _lock:
                    b._events.clear()
                    _free.append(b)
                    if _idle:
                        _idle.cancel()
                    _idle = threading.Timer(IDLE_SECONDS, _let_go)
                    _idle.daemon = True
                    _idle.start()
            else:                                                                     # whatever state it is in: the next one starts clean
                b.close()


# the page as it stands: its data is there, and the layout guard has run (it waits for the fonts)
_READY = """new Promise((done, fail) => { const from = performance.now(), look = () => {
  const s = performance.now() - from, up = window.__vt && window.__vt.duration > 0;
  if (up && (window.__guardDone === true || s > 5000)) return done(true);
  if (!up && s > 30000) return fail(new Error('The composition did not start.'));
  setTimeout(look, 15); }; look(); })"""
# a drawn scene on its own: one paused timeline moves everything. One that moves by other means is left to HyperFrames, which knows them.
_READY_SCENE = """new Promise((done, fail) => { const from = performance.now(), look = () => {
  const all = window.__timelines || {}, root = document.querySelector('[data-composition-id]'), tl = root && (all[root.dataset.compositionId] || Object.values(all)[0]);
  if (tl) {
    if (Object.keys(all).length > 1 || document.getAnimations().length || document.querySelector('video, [data-composition-src], [data-composition-file]')) return fail(new Error('This scene moves by more than its timeline.'));
    window.__vt = { duration: Number(root.dataset.duration), seek: (t) => { tl.pause(); tl.time(Math.min(t, tl.duration())); } };
    return done(document.fonts.ready.then(() => true));
  }
  if (performance.now() - from > 10000) return fail(new Error('The scene did not start.'));
  setTimeout(look, 15); }; look(); })"""
# the video clips on the page at a moment (their attributes say when and from where, as HyperFrames reads them). They are hidden: their pictures come next.
_CLIPS = """((t) => { const on = [];
  for (const v of document.querySelectorAll('video')) {
    const d = v.dataset, start = parseFloat(d.start) || 0, dur = parseFloat(d.duration), from = parseFloat(d.playbackStart ?? d.mediaStart) || 0;
    if (d.playbackRate || d.automation || v.defaultPlaybackRate !== 1 || v.loop || !(dur > 0) || !v.id) throw new Error('A clip with a timing of its own.');
    v.style.setProperty('visibility', 'hidden', 'important');
    const shot = v.nextElementSibling;
    if (shot && shot.classList.contains('__render_frame__')) shot.remove();
    if (t < start - 1e-4 || t >= start + dur - 1e-4 && !(start + dur >= window.__vt.duration - 1e-3)) continue;
    let seen = v.getClientRects().length > 0;
    for (let e = v; seen && e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) === 0) seen = false;
    const b = v.getBoundingClientRect();
    if (seen) on.push({ id: v.id, src: v.currentSrc || v.src, at: Math.max(0, t - start + from), size: Math.ceil(Math.max(b.width, b.height)) });
  }
  return on; })"""
_LOOKS = ("object-fit object-position z-index filter mix-blend-mode backdrop-filter border-width border-style border-color border-radius overflow clip-path mask mask-image "
          "mask-size mask-position mask-repeat transform transform-origin translate rotate scale opacity").split()
# the frame of a clip as a picture in the clip's place, looking as the clip does
_PUT = """((id, url, looks) => { const v = document.getElementById(id), s = getComputedStyle(v), i = document.createElement('img');
  i.className = '__render_frame__';
  for (const p of looks) i.style.setProperty(p, s.getPropertyValue(p));
  Object.assign(i.style, { position: 'absolute', inset: 'auto', left: v.offsetLeft + 'px', top: v.offsetTop + 'px', width: v.offsetWidth + 'px', height: v.offsetHeight + 'px',
    boxSizing: 'border-box', pointerEvents: 'none', visibility: 'visible' });
  i.src = url; v.after(i); return true; })"""
# at a moment: every picture on the page decoded, and two frames drawn
_SETTLED = """(async () => { await document.fonts.ready;
  const pics = [...document.images].filter((i) => i.getClientRects().length).map((i) => i.decode().catch(() => {}));
  await Promise.race([Promise.all(pics), new Promise((r) => setTimeout(r, 3000))]);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })"""


@contextmanager
def opened(comp_dir: Path, size: Optional[dict] = None) -> Iterator[Page]:
    """The composition in a page of its own, ready to be moved to a moment. The page is thrown away afterwards."""
    comp_dir = Path(comp_dir).resolve()
    ours = (comp_dir / "data.json").exists()
    fmt = size or read_json(comp_dir / "data.json")["format"] if ours or size else _scene_size(comp_dir)
    with _browser() as b:
        context = b.call("Target.createBrowserContext")["browserContextId"]
        target = b.call("Target.createTarget", {"url": "about:blank", "browserContextId": context})["targetId"]
        s = b.call("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
        b.call("Page.enable", session=s)
        b.call("Emulation.setDeviceMetricsOverride", {"width": fmt["width"], "height": fmt["height"], "deviceScaleFactor": 1, "mobile": False}, s)
        went = b.call("Page.navigate", {"url": (comp_dir / "index.html").as_uri()}, s)
        if went.get("errorText"):
            raise RuntimeError(f"the composition could not be opened: {went['errorText']}")
        b.wait("Page.loadEventFired", s)
        page = Page(b, s)
        page.js(_READY if ours else _READY_SCENE)
        yield page
        b.call("Target.disposeBrowserContext", {"browserContextId": context})


def _scene_size(comp_dir: Path) -> dict:
    """The frame of a drawn scene, from its own page."""
    html = (comp_dir / "index.html").read_text(encoding="utf-8")
    root = re.search(r"<[^>]*\bdata-composition-id\b[^>]*>", html)
    got = {k: re.search(rf"\bdata-{k}=[\"'](\d+)", root.group(0)) if root else None for k in ("width", "height")}
    if not (got["width"] and got["height"]):
        raise ValueError("this page does not say how large it is")
    return {k: int(m.group(1)) for k, m in got.items() if m}


def can_draw(comp_dir: Path) -> bool:
    """Is this a page whose frames come out here as in an export? Not a 3D one: it needs the graphics card or its stand-in."""
    from ..compose.composer import _uses_3d

    comp_dir = Path(comp_dir)
    if not (comp_dir / "index.html").exists():
        return False
    if not (comp_dir / "data.json").exists():                                       # a drawn scene on its own
        html = (comp_dir / "index.html").read_text(encoding="utf-8")
        return "runtime/vt-stage.js" in html or not re.search(r"three(\.\w+)*\.js|\bTHREE\.|webgl", html)          # our stage draws the same here: it has no clock of its own
    try:
        data = read_json(comp_dir / "data.json")
    except ValueError:
        return False
    return isinstance(data, dict) and "format" in data and not _uses_3d(data)


# ---- video clips: this browser has no H.264, so the moment's own frame is read from the file and put in the clip's place
WINDOW = 0.5                                    # seconds before a moment in which its frame must have begun


@lru_cache(maxsize=64)
def _clip_facts(path: str, _mtime: int, _size: int) -> tuple[list[str], list[str]]:
    """What ffmpeg needs to give a clip's colours as the browser would: (arguments before the file, filters)."""
    out = subprocess.run([find_tool("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", path],
                         capture_output=True, check=True, creationflags=CREATE_NO_WINDOW, timeout=60).stdout
    v = json_value(out)["streams"][0]
    if v.get("color_transfer") in ("smpte2084", "arib-std-b67"):
        raise RuntimeError("an HDR clip")
    alpha = any(k.lower() == "alpha_mode" and str(x) == "1" for k, x in (v.get("tags") or {}).items())
    before = ["-c:v", {"vp9": "libvpx-vp9", "vp8": "libvpx"}[v["codec_name"]]] if alpha and v["codec_name"] in ("vp8", "vp9") else []
    if v.get("color_space", "unknown") not in ("unknown", ""):
        return before, ["setparams=color_primaries=bt709:color_trc=iec61966-2-1"]
    hd = int(v["height"]) >= 720 and v["codec_name"] not in ("vp9", "av1")
    return before, [f"setparams=colorspace={'bt709' if hd else 'smpte170m'}", "setparams=color_primaries=bt709:color_trc=iec61966-2-1"]


def clip_frame(file: Path, at: float, size: int) -> bytes:
    """The PNG of the frame that a clip shows at this moment: the last one that began by then."""
    st = file.stat()
    before, filters = _clip_facts(str(file), st.st_mtime_ns, st.st_size)
    start = max(0.0, round(at - WINDOW, 3))
    # the last frame that began by then; a millisecond is for files that count time coarsely
    filters = [f"select='lte(t,{at - start + 0.001:.6f})'", *filters, f"scale='min(iw,{size})':'min(ih,{size})':force_original_aspect_ratio=increase", "reverse"]

    def read(place: list[str], how: list[str]) -> subprocess.CompletedProcess:
        return subprocess.run([find_tool("ffmpeg"), "-v", "error", "-threads", "2", *before, *place, "-i", str(file), "-map", "0:v:0",
                               "-vf", ",".join(how), "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-"], capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=60)

    r = read(["-ss", f"{start:.6f}", "-t", f"{at - start + 0.1:.6f}"], filters)
    if not r.returncode and not r.stdout:                                       # past its end a clip holds its last frame, as in an export
        r = read(["-sseof", f"{-WINDOW}"], filters[1:])
    if r.returncode or not r.stdout.startswith(b"\x89PNG"):
        raise RuntimeError(f"no frame of {file.name} at {at:.3f} s: {r.stderr.decode(errors='replace')[-200:]}")
    return r.stdout


def _move(page: Page, t: float) -> None:
    """The page at a moment, with every clip's own frame in its place and everything drawn."""
    page.js(f"window.__vt.seek({float(t)!r})")
    clips = page.js(f"{_CLIPS}({float(t)!r})")
    if clips:
        files = [Path(url2pathname(unquote(urlsplit(c["src"]).path))) if c["src"].startswith("file:") else None for c in clips]
        if None in files:
            raise RuntimeError("a clip that is not a file")
        with ThreadPoolExecutor(2) as pool:
            got = list(pool.map(lambda x: clip_frame(x[0], x[1]["at"], x[1]["size"]), zip(files, clips)))
        for c, png in zip(clips, got):
            page.js(f"{_PUT}({json.dumps(c['id'])}, 'data:image/png;base64,{base64.b64encode(png).decode()}', {json.dumps(_LOOKS)})")
    page.js(f"{_SETTLED}()")


def name(i: int, t: float) -> str:
    return f"frame-{i:02d}-at-{re.sub(r'[.]?0+$', '', f'{t:.3f}')}s.png"


def draw(comp_dir: Path, out_dir: Path, times: list[float]) -> list[Path]:
    """PNG frames at these moments, in this order."""
    out: list[Path] = []
    with opened(comp_dir) as page:
        for i, t in enumerate(times):
            _move(page, t)
            f = Path(out_dir) / name(i, t)
            f.write_bytes(page.png())
            out.append(f)
    return out


def ask(comp_dir: Path, expression: str, at: float = 0.0, screenshot: Optional[Path] = None) -> Any:
    """Move to a moment and give what an expression says there."""
    with opened(comp_dir) as page:
        page.js(f"window.__vt.seek({float(at)!r})")
        said = page.js(expression)
        if screenshot:
            Path(screenshot).write_bytes(page.png())
        return said


def _script(file: str) -> str:
    """A script of ours that runs inside a page, without what makes it a module."""
    return re.sub(r"^export\s+(?=(async\s+)?function|const|let)", "", (paths.RENDERER / "scripts" / file).read_text(encoding="utf-8"), flags=re.M)


def shot_facts(page_dir: Path) -> dict:
    """scripts/shot-facts.mjs for a drawn scene that was built here."""
    with opened(page_dir, {"width": 1920, "height": 1920}) as page:
        return page.js(f"(() => {{ {_script('shot-facts-page.mjs')}\nreturn shotFacts(); }})()")


def measure(comp_dir: Path, times: list[float], acceptance: bool = False) -> dict[float, Any]:
    """scripts/measure-frame.mjs at these moments."""
    source = _script("measure-frame.mjs")
    data = read_json(Path(comp_dir) / "data.json")
    # scenes whose elements the composer found no free room for beside a person
    no_room = {s.get("src") or s["id"]: True for s in data.get("scenes") or [] if s.get("no_room_beside_person")}
    with opened(comp_dir) as page:
        return {float(t): page.js(f"(() => {{ {source}\nreturn measureFrame({float(t)!r}, {json.dumps(no_room)}, {json.dumps(acceptance)}); }})()") for t in times}


def or_else(own: Callable[[], Any], hyperframes: Callable[[], Any]) -> Any:
    """The fast way; if it fails for any reason, the way it always was."""
    try:
        return own()
    except Exception as e:                                                             # noqa: BLE001
        log.warning("the engine's own browser could not do this, HyperFrames does: %s", str(e)[:300])
        return hyperframes()
