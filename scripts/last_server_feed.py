"""The update files for computers that still run the retired server-only app (PLAN-SETUP S6): every release carries them, and they lead to that
app's last version, which says where to go next. Run once, with the version that was its last:

    python scripts/last_server_feed.py 0.6.24

Its updater looks for server.yml in the newest release and builds the installer's address as releases/download/<newest tag>/<name>, so the name
goes one folder up to the release that has the file.
"""
import re
import sys
import urllib.request
from pathlib import Path

RELEASES = "https://github.com/atanuroy911/ultimate-video-tool/releases/download"
OUT = Path(__file__).resolve().parents[1] / "server" / "packaging" / "last-server"


def lead_to(text: str, version: str) -> str:
    return re.sub(r"^(\s*(?:- )?(?:url|path): )(?!\.\./)(\S+)$", rf"\g<1>../v{version}/\g<2>", text, flags=re.M)


if __name__ == "__main__":
    version = sys.argv[1].lstrip("v")
    OUT.mkdir(parents=True, exist_ok=True)
    for name in ("server.yml", "server-linux.yml"):
        with urllib.request.urlopen(f"{RELEASES}/v{version}/{name}", timeout=60) as r:
            (OUT / name).write_text(lead_to(r.read().decode("utf-8"), version), encoding="utf-8", newline="\n")
        print(name)
