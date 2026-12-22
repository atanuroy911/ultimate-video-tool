"""Build server/design/maps/ (the route map's countries and places) from Natural Earth, which is in the public domain.

    python scripts/build_maps.py <folder with ne_50m_admin_0_countries.geojson and ne_10m_populated_places.geojson>

Get the two files from github.com/nvkelso/natural-earth-vector (tag v5.1.2, folder geojson). The result is committed, so nobody else needs to run this.
"""
from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "server" / "design" / "maps"
Q = 50                      # a point is kept to 1/50 of a degree: finer than the 1:50m outlines themselves

# places the owner's stories need and Natural Earth leaves out: name, Bangla name, lat, lon
EXTRA = [("Cox's Bazar", "কক্সবাজার", 21.43, 91.97), ("Bogura", "বগুড়া", 24.85, 89.37), ("Dinajpur", "দিনাজপুর", 25.63, 88.63), ("Kushtia", "কুষ্টিয়া", 23.90, 89.12),
         ("Faridpur", "ফরিদপুর", 23.61, 89.84), ("Gazipur", "গাজীপুর", 24.00, 90.42), ("Noakhali", "নোয়াখালী", 22.87, 91.10), ("Feni", "ফেনী", 23.02, 91.40),
         ("Savar", "সাভার", 23.86, 90.27), ("Bandarban", "বান্দরবান", 22.20, 92.22), ("Rangamati", "রাঙ্গামাটি", 22.65, 92.18), ("Sreemangal", "শ্রীমঙ্গল", 24.31, 91.73),
         ("Kuakata", "কুয়াকাটা", 21.82, 90.12)]


def ring(points: list) -> list[int]:
    """One outline as whole numbers: the first point, then the steps from each point to the next."""
    out, last = [], None
    for lon, lat in points:
        p = (round(lon * Q), round(lat * Q))
        if p == last:
            continue
        out += p if last is None else (p[0] - last[0], p[1] - last[1])
        last = p
    return out


def write(name: str, data) -> None:
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    (OUT / name).write_bytes(gzip.compress(raw, 9, mtime=0))
    print(name, f"{(OUT / name).stat().st_size / 1024:.0f} KB")


def main(src: Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    countries, places = [], []
    for f in json.loads((src / "ne_50m_admin_0_countries.geojson").read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        rings = [r for r in (ring(poly[0]) for poly in polys) if len(r) >= 8]
        countries.append({"name": p["ADMIN"], "rings": rings})
        places.append([p["NAME_LONG"], p.get("NAME_BN") or "", [p["ADMIN"], p["NAME"]], p["ADMIN"], round(p["LABEL_Y"], 2), round(p["LABEL_X"], 2), 0])
    for f in json.loads((src / "ne_10m_populated_places.geojson").read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        alts = {x.strip() for k in ("NAMEALT", "NAMEASCII", "NAME_EN", "MEGANAME") for x in (p.get(k) or "").split("|")} - {"", p["NAME"]}
        places.append([p["NAME"], p.get("NAME_BN") or "", sorted(alts), p["ADM0NAME"], round(p["LATITUDE"], 3), round(p["LONGITUDE"], 3), max(1, p["POP_MAX"])])
    places += [[n, bn, [], "Bangladesh", lat, lon, 100000] for n, bn, lat, lon in EXTRA]
    write("countries.json.gz", {"scale": Q, "countries": countries})
    write("places.json.gz", places)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
