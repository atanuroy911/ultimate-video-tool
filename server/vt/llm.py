"""The local language model that plans scenes when Claude is not connected.

It talks to an Ollama server. The address comes from Settings (default http://127.0.0.1:11434). If nothing answers there and the
address is this computer, the app finds or downloads a portable copy of Ollama into its own data folder, starts it, and pulls a
model sized to the graphics card. Nothing is installed system-wide and no account or key is involved.

Settings keys (settings.json): llm_mode "auto" | "off", ollama_url, ollama_model ("" = recommended), llm_auto_download (bool).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path
from typing import Any, Callable, Optional

import httpx

from . import paths
from .util import ProgressFn, noop_progress, read_json

DEFAULT_URL = "http://127.0.0.1:11434"
WIN = sys.platform == "win32"
MAC = sys.platform == "darwin"
CREATE_NO_WINDOW = 0x08000000 if WIN else 0

_ASSET = ("https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip" if WIN else
          "https://github.com/ollama/ollama/releases/latest/download/ollama-darwin.tgz" if MAC else
          "https://github.com/ollama/ollama/releases/latest/download/ollama-linux-amd64.tar.zst")


class LLMUnavailable(RuntimeError):
    """The local model cannot be used right now (the caller falls back to the rule planner)."""


# --------------------------------------------------------------------------- settings
def settings() -> dict[str, Any]:
    s = read_json(paths.SETTINGS, {}) or {}
    return {
        "llm_mode": s.get("llm_mode", "auto"),
        "ollama_url": (s.get("ollama_url") or DEFAULT_URL).rstrip("/"),
        "ollama_model": s.get("ollama_model") or "",
        "llm_auto_download": bool(s.get("llm_auto_download", True)),
    }


def gpu_memory_mb() -> int:
    from . import nvml

    cards = nvml.cards()
    if cards:
        return int(max(c["total_mb"] for c in cards))
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True,
                             timeout=8, creationflags=CREATE_NO_WINDOW).stdout
        return max(int(x) for x in out.split() if x.isdigit())
    except Exception:
        return 0


def recommend_model() -> str:
    """The biggest model that fits this computer's card with its context (vt/engines/fit.py LANGUAGE), else a small one on the processor."""
    from .engines import fit

    return fit.language_model(server_vram_gb())["model"]


def server_vram_gb() -> float:
    """The card of the computer Ollama runs on. This computer's when Ollama is here; for one elsewhere Ollama does not say, so the ComfyUI on
    the same computer is asked (its /system_stats), else nothing is assumed (0: a small model)."""
    url = settings()["ollama_url"]
    if is_local(url):
        return gpu_memory_mb() / 1024
    host = urllib.parse.urlparse(url).hostname or ""
    comfy = str((read_json(paths.SETTINGS, {}) or {}).get("comfy_url") or "")
    if host and urllib.parse.urlparse(comfy).hostname == host:
        try:
            devs = httpx.get(comfy.rstrip("/") + "/system_stats", timeout=3).json().get("devices", [])
            return max((float(d.get("vram_total", 0)) / 1e9 for d in devs if d.get("type") == "cuda"), default=0.0)
        except Exception:                                               # noqa: BLE001
            return 0.0
    return 0.0


_PREFER = [r"^gemma[34]", r"^qwen3", r"^qwen2\.5:(32|14|7)b(-instruct)?$", r"^llama3\.[123]:(8|70)b", r"^llama3:(8b|latest)", r"^mistral", r"^phi[34]", r"^qwen2\.5:3b", r"^llama3\.2"]
_SKIP = re.compile(r"(vl|vision|llava|moondream|smolvlm|coder|embed|nomic|bge|minilm)", re.I)


def choose_installed(models: list[str], vram_gb: Optional[float] = None) -> Optional[str]:
    """The best model already on the server (so nothing needs downloading). First the models we measured, in their ranking, that stay whole on this
    card (vt/engines/fit.py LANGUAGE_MODELS); a measured model that does not fit is never picked by itself (it would run partly on the processor).
    Then any other general text model, by a fixed preference order."""
    from .engines import fit

    usable = [m for m in models if not _SKIP.search(m)]
    vram = server_vram_gb() if vram_gb is None else vram_gb
    for known in fit.LANGUAGE_MODELS:
        if known.name in usable and fit.fits_card(known.name, vram):
            return known.name
    for pat in _PREFER:
        for m in usable:
            if m not in fit.BY_NAME and re.search(pat, m):
                return m
    return None


_CAP: dict[str, tuple[float, int]] = {}


def context_cap(model: str) -> int:
    """The largest context worth asking this model for on the server's card (fit.max_context), kept for a minute."""
    from .engines import fit

    at, cap = _CAP.get(model, (0.0, 0))
    if time.time() - at > 60 or not cap:
        cap = fit.max_context(model, server_vram_gb())
        _CAP[model] = (time.time(), cap)
    return cap


def model_name() -> str:
    s = settings()
    if s["ollama_model"]:
        return s["ollama_model"]
    have = installed_models(s["ollama_url"])
    return choose_installed(have) or recommend_model()


def is_local(url: str) -> bool:
    return (urllib.parse.urlparse(url).hostname or "") in ("127.0.0.1", "localhost", "::1", "0.0.0.0")


# --------------------------------------------------------------------------- server
def patience(url: str, timeout: float) -> httpx.Timeout:
    """How long to wait for a program at `url`. On this computer a running one takes the call at once, but Windows tries a closed port for two
    seconds before it says so, so there the call itself gets a tenth of a second and only the answer gets the full time. A busy program is
    not missed: the system itself takes the call for it."""
    return httpx.Timeout(timeout, connect=min(timeout, 0.1) if is_local(url) else timeout)


def reachable(url: Optional[str] = None, timeout: float = 1.5) -> bool:
    url = url or settings()["ollama_url"]
    try:
        return httpx.get(url + "/api/version", timeout=patience(url, timeout)).status_code == 200
    except Exception:
        return False


def installed_models(url: Optional[str] = None) -> list[str]:
    url = url or settings()["ollama_url"]
    try:
        r = httpx.get(url + "/api/tags", timeout=patience(url, 5))
        return [m["name"] for m in r.json().get("models", [])]
    except Exception:
        return []


def has_model(name: str, url: Optional[str] = None) -> bool:
    have = installed_models(url)
    return name in have or (":" not in name and f"{name}:latest" in have)


def ollama_program_dir() -> Path:
    chosen=(read_json(paths.SETTINGS,{}) or {}).get('install_dir')
    if chosen:
        return Path(chosen)/'ollama'
    # where the setup installs it (setup.install_options, placement.own_dirs); copies from before 2026-11-09 sit in DATA/ollama
    new, old = paths.DATA/'engines'/'ollama', paths.DATA/'ollama'
    exe = "ollama.exe" if WIN else "ollama"
    return old if not (new/exe).exists() and (old/exe).exists() else new


def binary(root: Optional[Path] = None) -> Optional[Path]:
    exe = "ollama.exe" if WIN else "ollama"
    root = root or ollama_program_dir()
    for c in (root / exe, root / "bin" / exe, root / "Contents" / "Resources" / "ollama"):
        if c.exists():
            return c
    p = shutil.which("ollama")
    if p:
        return Path(p)
    if WIN:
        c = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe"
        if c.exists():
            return c
    return None


def _find(root: Path, name: str) -> Optional[Path]:
    for p in root.rglob(name):
        if p.is_file():
            return p
    return None


# How our own Ollama is started, so a small card holds the model AND the long context our planning calls need (measured on a 6 GB RTX 4050,
# 2026-11-21, docs/plans/PLAN-LOCAL-AI-6GB.MD): with Ollama's default cache, gemma3:4b and qwen3.5:4b at a 32k context keep only 77-78 % on the
# card and the rest runs on the processor; with flash attention and an 8-bit context cache both stay 100 % on the card, at no measurable loss.
# One model and one request at a time: two would each take their own share of a small card. The person's own environment wins over these.
OLLAMA_TUNING = {"OLLAMA_FLASH_ATTENTION": "1", "OLLAMA_KV_CACHE_TYPE": "q8_0", "OLLAMA_NUM_PARALLEL": "1", "OLLAMA_MAX_LOADED_MODELS": "1"}
TUNING = "fa1-kv-q8_0-p1-m1"                    # recorded with our copy (engines/pids.py) so an older copy started without it can be restarted


def _retune_if_ours(url: str) -> None:
    """Our own Ollama, started by an older version without OLLAMA_TUNING, is restarted with it, but only while it holds no model (nothing is answering).
    An Ollama the person runs themselves is never touched (pids.running knows only the one we started)."""
    from .engines import pids

    info = pids.recorded("ollama")
    if not info or info.get("tuning") == TUNING or not is_local(url) or pids.running("ollama", fresh=True) is None:
        return
    try:
        if httpx.get(url.rstrip("/") + "/api/ps", timeout=3).json().get("models"):
            return                                                     # busy or holding a model: next time
    except (httpx.HTTPError, ValueError):
        return
    pids.stop("ollama")


def _inside(p: Path, folder: Path) -> bool:
    try:
        return p.resolve().is_relative_to(folder.resolve())
    except OSError:
        return False


def start_server(url: Optional[str] = None, wait: float = 40.0, *, program_dir=None, model_dir=None, gpu=None) -> bool:
    url = url or settings()["ollama_url"]
    if reachable(url):
        _retune_if_ours(url)
    if reachable(url):
        return True
    exe = binary(program_dir) if program_dir else binary()
    if not exe or not is_local(url):
        return False
    host = urllib.parse.urlparse(url)
    chosen=(read_json(paths.SETTINGS,{}) or {}).get('models_dir')
    env = {**OLLAMA_TUNING, **os.environ, "OLLAMA_HOST": f"{host.hostname}:{host.port or 11434}", "OLLAMA_MODELS": str(model_dir or ((Path(chosen) if chosen else paths.DATA/'models') / 'ollama')),
           "OLLAMA_KEEP_ALIVE": "10m"}
    from . import gpuassign
    env.update(gpuassign.child_env(gpu) if gpu is not None else gpuassign.job_env("ai"))     # only a card Video Tool may use: the one chosen for this job, or a number given
    ours = bool(program_dir or model_dir) or _inside(Path(str(exe)), paths.DATA)          # the copy Video Tool installed, not one the person has
    if ours:                                                                            # it keeps its identity key and history in its own folder, not in the person's home folder
        home = paths.DATA / "engines" / "ollama-home"
        home.mkdir(parents=True, exist_ok=True)
        env["USERPROFILE" if WIN else "HOME"] = str(home)                               # Go asks Windows for USERPROFILE, whatever HOME says
    from . import footprint
    footprint.record_dir(env["OLLAMA_MODELS"], "the local AI models")
    if WIN and not ours:
        footprint.record_dir(Path(os.environ.get("USERPROFILE") or Path.home()) / ".ollama", "the local AI engine's keys and history")
    kw: dict[str, Any] = {"creationflags": 0x08000000 | 0x00000008} if WIN else {"start_new_session": True}   # detached: survives this process
    proc = subprocess.Popen([str(exe), "serve"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, **kw)
    if getattr(proc, "pid", None):
        from .engines import pids

        pids.remember("ollama", proc.pid, host.port or 11434, tuning=TUNING)                          # so a change of card can restart exactly this program, and nothing else
    t0 = time.time()
    while time.time() - t0 < wait:
        if reachable(url):
            return True
        time.sleep(0.5)
    return False


def _download(url: str, dest: Path, progress: Callable[[float], None]) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with httpx.stream("GET", url, follow_redirects=True, timeout=60) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length", 0))
        got = 0
        with dest.open("wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
                got += len(chunk)
                if total:
                    progress(got / total)


def install_local(progress: ProgressFn = noop_progress, *, program_dir=None) -> Path:
    """Download a portable Ollama into <data>/ollama (about 1.5 GB on Windows, 175 MB on macOS)."""
    exe = binary(program_dir) if program_dir else binary()
    if exe:
        return exe
    dest = program_dir or ollama_program_dir()
    with tempfile.TemporaryDirectory(prefix="vt-tmp-") as d:
        arc = Path(d) / Path(_ASSET).name
        progress("llm", 0.0, "Downloading the local AI engine")
        try:
            _download(_ASSET, arc, lambda f: progress("llm", f * 0.6, f"Downloading the local AI engine {int(f * 100)}%"))
        except Exception as e:
            raise LLMUnavailable(f"Could not download the local AI engine ({type(e).__name__}). Check the internet connection.") from e
        progress("llm", 0.62, "Unpacking")
        from . import footprint
        footprint.record_dir(dest, "the local AI engine")                     # removed by the uninstall (docs/plans/PLAN-UNINSTALL.MD)
        dest.mkdir(parents=True, exist_ok=True)
        tar = str(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "tar.exe") if WIN else "tar"
        args = [tar, "-xf", str(arc), "-C", str(dest)]
        if arc.name.endswith(".zst"):
            args = [tar, "--zstd", "-xf", str(arc), "-C", str(dest)]
        r = subprocess.run(args, capture_output=True, text=True, creationflags=CREATE_NO_WINDOW)
        if r.returncode != 0:
            raise LLMUnavailable("Could not unpack the local AI engine: " + (r.stderr or "")[-200:])
    exe = (binary(program_dir) if program_dir else binary()) or _find(dest, "ollama.exe" if WIN else "ollama")
    if not exe:
        raise LLMUnavailable("The downloaded package did not contain Ollama.")
    if not WIN:
        exe.chmod(0o755)
    return exe


def pull(model: str, progress: ProgressFn = noop_progress, base: float = 0.0, span: float = 1.0, *, url=None) -> None:
    url = url or settings()["ollama_url"]
    last = 0.0
    from .util import TimeLeft

    clock: Optional[TimeLeft] = None
    try:
        with httpx.stream("POST", url + "/api/pull", json={"model": model, "stream": True}, timeout=None) as r:
            r.raise_for_status()
            for line in r.iter_lines():
                if not line:
                    continue
                j = json.loads(line)
                if j.get("error"):
                    raise LLMUnavailable(j["error"])
                if j.get("total"):
                    f = j.get("completed", 0) / j["total"]
                    if clock is None or clock.total != j["total"]:              # Ollama reports one file at a time
                        clock = TimeLeft(j["total"])
                    if f - last >= 0.01 or f >= 1:
                        last = f
                        progress("llm", base + span * f, f"Downloading the writing model {int(f * 100)}%" + clock.words(j.get("completed", 0)))
    except httpx.HTTPError as e:
        raise LLMUnavailable(f"Could not download the model '{model}' ({type(e).__name__}).") from e


def status() -> dict[str, Any]:
    s = settings()
    up = reachable(s["ollama_url"])
    model = model_name()
    return {
        **s, "model": model, "recommended": recommend_model(), "reachable": up, "local": is_local(s["ollama_url"]),
        "engine_installed": bool(binary()), "model_ready": bool(up and has_model(model)), "gpu_mb": gpu_memory_mb(),
        "models": installed_models(s["ollama_url"]) if up else [],
    }


def ensure_ready(progress: ProgressFn = noop_progress, allow_download: Optional[bool] = None, *, storage=None, model=None) -> str:
    """Make a model answer questions: start/install the server, pull the model. Returns the model name or raises LLMUnavailable."""
    s = settings()
    if s["llm_mode"] == "off":
        raise LLMUnavailable("The local AI is turned off in Settings.")
    allow = s["llm_auto_download"] if allow_download is None else allow_download
    url = storage['url'] if storage else s["ollama_url"]
    model = model or model_name()
    program_dir=Path(storage.get('install_dir') or paths.DATA/'engines')/'ollama' if storage else None
    model_dir=Path(storage.get('models_dir') or paths.DATA/'models')/'ollama' if storage else None
    if reachable(url):
        _retune_if_ours(url)                                           # an idle copy of ours from an older version comes back with OLLAMA_TUNING
    if not reachable(url):
        if not is_local(url):
            raise LLMUnavailable(f"The Ollama server at {url} does not answer.")
        if not (binary(program_dir) if program_dir else binary()):
            if not allow:
                raise LLMUnavailable("The local AI engine is not installed.")
            install_local(progress,program_dir=program_dir) if storage else install_local(progress)
        progress("llm", 0.64, "Starting the local AI engine")
        started=start_server(url,program_dir=program_dir,model_dir=model_dir,gpu=storage.get('gpu')) if storage else start_server(url)
        if not started:
            raise LLMUnavailable("The local AI engine did not start.")
    if not has_model(model, url):
        if not allow:
            raise LLMUnavailable(f"The model '{model}' is not downloaded.")
        pull(model, progress, 0.65, 0.35,url=url) if storage else pull(model, progress, 0.65, 0.35)
    return model


_ROOM = {"at": 0.0}
ROOM_GB = 6.0                                       # the language model and its context need about this much of the card


def make_room(url: Optional[str] = None) -> bool:
    """Before the local AI answers: when ComfyUI runs on the same computer and leaves less than ROOM_GB of the card free, ask it to unload
    (the next picture loads its model again, ~40 s from an SSD). At most once a minute. Returns True when it asked."""
    if time.time() - _ROOM["at"] < 60:
        return False
    _ROOM["at"] = time.time()
    host = urllib.parse.urlparse(url or settings()["ollama_url"]).hostname or ""
    comfy = str((read_json(paths.SETTINGS, {}) or {}).get("comfy_url") or "")
    chost = urllib.parse.urlparse(comfy).hostname or ""
    same = host == chost or (is_local(f"http://{host}") and is_local(f"http://{chost}"))
    if not comfy or not same:
        return False
    try:
        devs = [d for d in httpx.get(comfy.rstrip("/") + "/system_stats", timeout=3).json().get("devices", []) if d.get("type") == "cuda"]
        if devs and min(float(d.get("vram_free", 0)) for d in devs) / 1e9 < ROOM_GB:
            httpx.post(comfy.rstrip("/") + "/free", json={"unload_models": True, "free_memory": True}, timeout=10)
            return True
    except Exception:                                                   # noqa: BLE001
        pass
    return False


def release(url: Optional[str] = None) -> list[str]:
    """Unload the models this Ollama holds on its card, so a picture model on the same card gets the room (one-card computers). Best effort;
    returns what was unloaded. The next question loads the model again in a few seconds."""
    base = (url or settings()["ollama_url"]).rstrip("/")
    try:
        loaded = [m["name"] for m in httpx.get(base + "/api/ps", timeout=3).json().get("models", []) if m.get("size_vram")]
        for name in loaded:
            httpx.post(base + "/api/generate", json={"model": name, "keep_alive": 0}, timeout=30)
        return loaded
    except Exception:                                                   # noqa: BLE001
        return []


def on_card_share(url: str, model: str) -> Optional[float]:
    """How much of this loaded model Ollama keeps on the graphics card (1.0 = all of it), or None when it does not say."""
    try:
        for m in httpx.get(url.rstrip("/") + "/api/ps", timeout=3).json().get("models", []):
            if m.get("name") == model or m.get("model") == model:
                size, vram = float(m.get("size") or 0), float(m.get("size_vram") or 0)
                return vram / size if size else None
    except (httpx.HTTPError, ValueError, TypeError):
        return None
    return None


def note_if_spilled(url: str, model: str) -> Optional[float]:
    """When part of the model ran on the processor, say so in the video's AI conversations: it is slow, and it must never be silent again
    (docs/plans/PLAN-LOCAL-AI-6GB.MD step 6)."""
    share = on_card_share(url, model)
    if share is not None and share < 0.995:
        from .ai import talk

        talk.record("ollama", model, kind="note", answer=f"Part of the local AI ran on the processor: {round(100 * share)}% of it was on the graphics card. "
                                                            "That is several times slower. A smaller model, or closing other programs that use the card, keeps it whole.")
    return share


# --------------------------------------------------------------------------- chat
def chat_json(messages: list[dict], schema: dict, *, model: Optional[str] = None, temperature: float = 0.2, num_ctx: int = 8192,
              timeout: float = 600, max_tokens: int = 2048) -> dict:
    """One structured answer. `schema` is enforced by the server while it generates, so the reply is always valid JSON of that shape."""
    s = settings()
    body = {"model": model or model_name(), "messages": messages, "stream": False, "think": False, "format": schema, "keep_alive": "10m",
            "options": {"temperature": temperature, "num_ctx": num_ctx, "num_predict": max_tokens}}
    from .ai import talk

    began = time.time()
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    prompt = "\n\n".join(m["content"] for m in messages if m["role"] != "system")
    try:
        make_room(s["ollama_url"])                                     # one card: the pictures' models step aside while the AI reads
        r = httpx.post(s["ollama_url"] + "/api/chat", json=body, timeout=timeout)
        r.raise_for_status()
        answer = r.json()["message"]["content"]
        note_if_spilled(s["ollama_url"], body["model"])
        talk.record("ollama", body["model"], system=system, prompt=prompt, schema=schema, answer=answer, seconds=time.time() - began)
        return json.loads(answer)
    except (httpx.HTTPError, KeyError, json.JSONDecodeError) as e:
        from .ai.failures import service_failure

        talk.record("ollama", body["model"], system=system, prompt=prompt, schema=schema, seconds=time.time() - began, error=f"{type(e).__name__}: {e}")
        raise LLMUnavailable(service_failure("The local AI", e, local=True)) from e
