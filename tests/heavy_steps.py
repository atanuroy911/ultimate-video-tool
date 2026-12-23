"""Stand-ins for the steps that load a model, for test_heavy.py: the worker imports them by name."""
import logging
import os
import sys
import time

from vt import heavy

MODEL = {}


class Refused(Exception):
    def __init__(self, a, b):                            # cannot be unpickled from its message alone
        super().__init__(f"{a} and {b}")


@heavy.step
def where(x=0):
    MODEL["loads"] = MODEL.get("loads", 0) + (0 if MODEL else 1)
    return os.getpid(), MODEL["loads"], x


@heavy.step
def talks(progress, n=3):
    print("a library prints this")                        # must not reach the pipe
    for i in range(n):
        progress("asr", i / n, msg=f"part {i}")
        logging.getLogger("vt.asr").info("heard %d", i)
    return "said"


@heavy.step
def fails(kind):
    raise Refused(1, 2) if kind == "odd" else ValueError("the script is longer")


@heavy.step
def dies():
    os._exit(3)


@heavy.step
def long(seconds=30, cancel=None):
    time.sleep(seconds)


@heavy.step
def sees(name):
    return os.environ.get(name), "vt.server.app" in sys.modules


@heavy.step
def adds(values):
    fresh = "numpy" not in sys.modules
    import numpy as np                                    # a library that looks at its standard input while it loads
    return fresh, float(np.sum(values)) if values else 0.0
