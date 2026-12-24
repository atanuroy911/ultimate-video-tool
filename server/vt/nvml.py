"""NVIDIA's own library (NVML), asked directly: the numbers `nvidia-smi` prints, without starting a program for them. The System panel asks every
2 seconds, and starting nvidia-smi three times for each answer cost about half a second of work on Windows. `cards()` is None when the library is
not there or anything about it is unexpected; the callers then ask nvidia-smi as before.
"""
from __future__ import annotations

import ctypes
import os
import shutil
import sys
import threading
from pathlib import Path
from typing import Any, Optional

_lock = threading.Lock()
_lib: Any = None
_failed = False
_GPU_TEMPERATURE = 0
_CLOCK_SM = 1


class _Utilization(ctypes.Structure):
    _fields_ = [("gpu", ctypes.c_uint), ("memory", ctypes.c_uint)]


class _Memory(ctypes.Structure):
    _fields_ = [("total", ctypes.c_ulonglong), ("free", ctypes.c_ulonglong), ("used", ctypes.c_ulonglong)]


class _Memory2(ctypes.Structure):                                       # keeps what the driver holds for itself apart, as nvidia-smi does
    _fields_ = [("version", ctypes.c_uint), ("total", ctypes.c_ulonglong), ("reserved", ctypes.c_ulonglong), ("free", ctypes.c_ulonglong), ("used", ctypes.c_ulonglong)]


def _used(lib: Any, handle: Any, otherwise: int) -> int:
    m = _Memory2()
    m.version = ctypes.sizeof(m) | (2 << 24)
    ask = getattr(lib, "nvmlDeviceGetMemoryInfo_v2", None)              # older drivers do not have it
    return m.used if ask is not None and ask(handle, ctypes.byref(m)) == 0 else otherwise


def _real_smi() -> bool:
    """nvidia-smi is the driver's own. A stand-in placed before it on PATH (the tests' pretend cards) is what counts then, so NVML keeps quiet."""
    exe = shutil.which("nvidia-smi")
    if not exe:
        return False
    if sys.platform == "win32":
        return Path(exe).resolve().parent == Path(os.environ.get("SystemRoot", r"C:\Windows"), "System32").resolve()
    return str(Path(exe).parent) in ("/usr/bin", "/bin", "/usr/lib/wsl/lib")


def _load() -> Any:
    global _lib, _failed
    if _lib is None and not _failed:
        try:
            lib = ctypes.CDLL(str(Path(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "nvml.dll")) if sys.platform == "win32" else "libnvidia-ml.so.1")
            if lib.nvmlInit_v2() != 0:
                raise OSError("NVML did not start")
            _lib = lib
        except (OSError, AttributeError):
            _failed = True
    return _lib


def _uint(fn: Any, *args: Any) -> Optional[int]:
    out = ctypes.c_uint()
    return out.value if fn(*args, ctypes.byref(out)) == 0 else None


def _text(fn: Any, handle: Any) -> str:
    buf = ctypes.create_string_buffer(96)
    if fn(handle, buf, 96) != 0:
        raise OSError("NVML gave no name")
    return buf.value.decode("utf-8", "replace")


def cards() -> Optional[list[dict[str, Any]]]:
    """Every card in nvidia-smi's order (by its place in the computer), memory in MB; a number the driver does not give is None."""
    if sys.platform == "darwin" or not _real_smi():
        return None
    with _lock:
        lib = _load()
        if lib is None:
            return None
        try:
            n = _uint(lib.nvmlDeviceGetCount_v2)
            if n is None:
                return None
            out = []
            for i in range(n):
                h, mem, use = ctypes.c_void_p(), _Memory(), _Utilization()
                if lib.nvmlDeviceGetHandleByIndex_v2(ctypes.c_uint(i), ctypes.byref(h)) != 0 or lib.nvmlDeviceGetMemoryInfo(h, ctypes.byref(mem)) != 0:
                    return None                                         # nvidia-smi knows how to say what is wrong with a card
                known = lib.nvmlDeviceGetUtilizationRates(h, ctypes.byref(use)) == 0
                power, limit = _uint(lib.nvmlDeviceGetPowerUsage, h), _uint(lib.nvmlDeviceGetEnforcedPowerLimit, h)
                out.append({"index": i, "name": _text(lib.nvmlDeviceGetName, h), "uuid": _text(lib.nvmlDeviceGetUUID, h),
                            "percent": use.gpu if known else None, "memory_percent": use.memory if known else None,
                            "used_mb": _used(lib, h, mem.used) / 2**20, "total_mb": mem.total / 2**20, "free_mb": mem.free / 2**20,
                            "temperature": _uint(lib.nvmlDeviceGetTemperature, h, _GPU_TEMPERATURE), "clock": _uint(lib.nvmlDeviceGetClockInfo, h, _CLOCK_SM),
                            "power": None if power is None else round(power / 1000, 2), "power_limit": None if limit is None else round(limit / 1000, 2)})
            return out
        except (OSError, AttributeError):
            return None
