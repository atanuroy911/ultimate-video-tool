"""The server's idle memory: numpy's maths library must not reserve buffers for every core (PLAN-RUST.MD R0: 420 MB -> 67 MB idle)."""
import os
import subprocess
import sys


def _threads(env_extra: dict[str, str]) -> str:
    env = {k: v for k, v in os.environ.items() if k != "OPENBLAS_NUM_THREADS"} | env_extra
    code = "import vt, os; print(os.environ['OPENBLAS_NUM_THREADS'])"
    return subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True).stdout.strip()


def test_importing_vt_limits_numpy_threads():
    assert _threads({}) == "1"


def test_a_value_the_person_set_is_kept():
    assert _threads({"OPENBLAS_NUM_THREADS": "6"}) == "6"
