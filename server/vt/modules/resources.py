"""Named, ordered resource locks shared by all executors in this process."""
from __future__ import annotations

import threading
from contextlib import contextmanager


_LOCKS: dict[str, threading.RLock] = {}
_GUARD = threading.Lock()
# Shared, not one-at-a-time: many steps may use the processor together. As a lock it deadlocked a director: the plan stage held "cpu"
# while it waited for Claude, and every module Claude called to make that plan (also "cpu") waited for it until the call timed out
# (style films round 3, Reel with Claude: six calls failed after five minutes each).
SHARED = frozenset({"cpu"})


@contextmanager
def acquire(names: tuple[str, ...]):
    from contextlib import ExitStack

    with _GUARD:
        locks = [_LOCKS.setdefault(name, threading.RLock()) for name in sorted(set(names) - SHARED)]
    with ExitStack() as stack:
        for lock in locks:
            stack.enter_context(lock)
        yield
