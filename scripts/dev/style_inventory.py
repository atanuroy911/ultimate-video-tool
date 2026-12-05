"""Print the per-style table of docs/dev/STYLE-INVENTORY.md (PLAN-STYLES S0) from server/design/styles and server/design/themes.

    python scripts/dev/style_inventory.py
"""
from __future__ import annotations

import collections
import json
import re
from pathlib import Path

DESIGN = Path(__file__).resolve().parents[2] / "server" / "design"


def main() -> None:
    index = json.loads((DESIGN / "styles" / "index.json").read_text(encoding="utf-8"))
    rows, groups, needs_count = [], collections.Counter(), collections.Counter()
    for s in index:
        d = json.loads((DESIGN / "styles" / f"{s['slug']}.json").read_text(encoding="utf-8"))
        theme_file = DESIGN / "themes" / s["theme"] / "theme.json"
        theme = json.loads(theme_file.read_text(encoding="utf-8")) if theme_file.exists() else {}
        materials = " ".join(d.get("materials") or []).lower()
        pitfalls = " ".join(d.get("pitfalls") or []).lower()
        needs = []
        if re.search(r"footage|archive|wikimedia|photograph|film still", materials):
            needs.append("footage or photos")
        if re.search(r"image generator|generated image|diffusion|midjourney|flux", materials + pitfalls):
            needs.append("pictures engine")
        if re.search(r"screen record|screencast|ui recording", materials + d["summary"].lower()):
            needs.append("screen recording")
        needs_count.update(needs)
        groups[s["category"]] += 1
        rows.append(f"| {s['name']} (`{s['slug']}`) | {s['category']} | {', '.join(s.get('uses', [])[:3])} | "
                    f"{theme.get('picture', 'shapes') if theme else '?'} | {len(d.get('native_moves') or [])} | {', '.join(needs) or 'voice only'} |")
    print("Groups: " + ", ".join(f"{k} {v}" for k, v in groups.most_common()))
    print("Needs (from each bible's materials, by keyword, to be checked by hand in S2): " + ", ".join(f"{k} {v}" for k, v in needs_count.most_common()))
    print()
    print("| Style | Group | Made for | Picture mode (theme) | Signature moves in the bible | Needs |")
    print("|---|---|---|---|---|---|")
    print("\n".join(rows))


if __name__ == "__main__":
    main()
