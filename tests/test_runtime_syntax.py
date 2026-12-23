"""Every renderer script parses (a syntax error in one file blanks every video: 2026-10-24, a comment swallowed a statement in vt.js)."""
import shutil
import subprocess

import pytest

from vt import paths


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
@pytest.mark.parametrize("name", sorted(p.name for p in paths.RUNTIME.glob("*.js") if not p.name.endswith(".min.js")))
def test_runtime_script_parses(name):
    r = subprocess.run(["node", "--check", str(paths.RUNTIME / name)], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-400:]


def test_no_transition_animates_a_path_shape():
    """GSAP reads "h181v193" in a path() as units to convert and lays the whole page out for every number: 5,600 times in a 4-minute film (2026-12-23).
    A path is put on the page by a setter instead, see mosaic-reframe in vt-motion.js."""
    import re
    for f in sorted(paths.RUNTIME.glob("vt*.js")):
        for call in re.findall(r"tl\.(?:set|to|from|fromTo)\([^;]*;", f.read_text(encoding="utf-8")):
            assert not re.search(r"clipPath:\s*[`'\"]path\(", call), f"{f.name}: {call[:120]}"
