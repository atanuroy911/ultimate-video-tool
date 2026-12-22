"""PLAN-STYLES S2, film styles made for real: each has its own look, its own moves and its own words (bible.md), and the motion picker
keeps to the style's moves. Chalkboard first (chalk on slate), then Caption News (social news captions)."""
import json
import re
from pathlib import Path

from vt import styles, visual_motion
from vt.compose import motion as MO
from vt.schema import Theme

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / "server" / "renderer" / "runtime"


def _packs_with_moves():
    return [d.name for d in sorted(styles._dir().iterdir()) if (d / "moves.json").is_file()]


def test_chalkboard_is_a_ready_film_style_in_its_group():
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["chalkboard"]
    assert t["ready"] and t["kind"] == "explainer" and t["theme"] == "style-chalkboard" and t["group"] == "Hand-made"
    assert "chalkboard" in [s["slug"] for s in styles.index()] and len(styles.index()) == 71
    assert not (styles._dir() / "chalkboard.json").exists()               # the adapted file is gone; the folder is in our own words
    assert "lemo" not in styles.bible("chalkboard").lower().split("inspired by")[0]
    assert "Chalk writing" in styles.brief("chalkboard") and "Eraser wipe" in styles.bible("chalkboard")


def test_every_move_a_style_names_exists_in_the_runtime():
    cat = visual_motion.catalogue()
    have = {k: {m["id"] for m in v} for k, v in cat.items()}
    names = {m["id"]: m["name"] for v in cat.values() for m in v}
    assert names["chalk-write"] == "Chalk writing" and names["eraser-wipe"] == "Eraser wipe" and names["chalk-circle"] == "Chalk circle"
    assert _packs_with_moves()
    for slug in _packs_with_moves():
        m = styles.moves(slug)
        for pool in m.get("entrances", {}).values():
            assert set(pool) <= have["entrances"], (slug, pool)
        assert set(m.get("transitions", [])) <= have["transitions"], slug
        for key in ("openings", "outros", "camera", "rhythm"):
            assert set(m.get(key, [])) <= have["cameras"], (slug, key)
    assert styles.moves("../chalkboard") is None and styles.moves("stick") is None


def _data(n=9):
    scenes = []
    for i in range(n):
        scenes.append({"id": f"s{i}", "elements": [{"type": "title", "text": "Hello there"}, {"type": "keyword", "text": "Battery"},
                                                    {"type": "icon", "name": "watch"}]})
    return {"scenes": scenes}


def test_the_motion_picker_keeps_to_the_style():
    style = styles.moves("chalkboard")
    d = MO.apply(_data(), "auto", seed="p1", style=style)
    allowed = {x for pool in style["entrances"].values() for x in pool}
    fx = {e["fx"] for sc in d["scenes"] for e in sc["elements"]}
    assert fx <= allowed and "chalk-write" in fx
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "eraser-wipe"} and any(sc.get("tx") for sc in d["scenes"])
    moves = [m for sc in d["scenes"] for m in sc.get("moves") or []]
    assert moves == ["grain-dissolve"]                                     # no opening, camera or rhythm move; the last scene fades like dust
    plain = MO.apply(_data(), "auto", seed="p1")                           # without a style: the general pools, as before
    assert any(sc.get("moves") for sc in plain["scenes"][:1]) and {e["fx"] for sc in plain["scenes"] for e in sc["elements"]} - allowed


def test_a_named_move_still_wins_over_the_style():
    d = _data(3)
    d["scenes"][1]["elements"][0]["entrance"] = "slam-entrance-moves"
    d["scenes"][2]["transition_effect"] = "circle-match-iris"
    MO.apply(d, "auto", seed="p1", style=styles.moves("chalkboard"))
    assert d["scenes"][1]["elements"][0]["fx"] == "slam-entrance-moves" and d["scenes"][2]["tx"] == "circle-match-iris"


def test_the_chalk_theme_and_its_runtime():
    t = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-chalkboard/theme.json").read_text(encoding="utf-8")))
    assert t.look == "chalk" and t.background.kind == "chalkboard" and t.picture == "line"
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert ".look-chalk" in css and "url(#vt-chalk)" in css and "url(#vt-chalk-picture)" in css
    wipe = re.search(r"\.look-chalk \.wipe \{([^}]+)\}", css)       # the style films: a wipe on the board was a full-height slab of orange
    assert wipe and "var(--bg)" in wipe.group(1) and "--accent" not in wipe.group(1)
    js = (RUNTIME / "vt.js").read_text(encoding="utf-8")
    assert 'id: "vt-chalk"' in js and 'id: "vt-chalk-picture"' in js and '"look-" + D.theme.look' in js
    composer = (ROOT / "server/vt/compose/composer.py").read_text(encoding="utf-8")
    assert 'href="runtime/vt-looks.css"' in composer and re.search(r'"vt-looks\.css"', composer)


def test_caption_news_is_the_second_style_made_for_real():
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["caption-news"]
    assert t["ready"] and t["kind"] == "mixed" and t["group"] == "News & documentary" and t["needs"] == ["footage"]
    assert not (styles._dir() / "caption-news.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-caption-news/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "news" and theme.color.accent == "#FFD400" and theme.caption.style == "keyword"
    assert ".look-news" in (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    d = MO.apply(_data(), "auto", seed="p2", style=styles.moves("caption-news"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "beat-cut-moves", "streak-slide"}      # the white flash is the director's, once
    assert "chunk-slam" in {e["fx"] for sc in d["scenes"] for e in sc["elements"]}


def test_data_storytelling_is_the_third_style_made_for_real():
    """Ink and two pencils on paper. Checked on the Claude-directed battery film: a compare card's text had vanished (tag colour = card colour)
    and every keyword was red; now words are ink and red marks one thing."""
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["dataviz"]
    assert t["ready"] and t["kind"] == "infographic" and t["group"] == "Explainers" and t["theme"] == "style-dataviz"
    assert not (styles._dir() / "dataviz.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-dataviz/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "chart" and theme.picture == "line" and theme.caption.style == "paper" and theme.shape.shadow.blur == 0
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert ".look-chart .cmp-side.b" in css and ".look-chart .kw-text { color: var(--ink)" in css
    d = MO.apply(_data(), "auto", seed="p3", style=styles.moves("dataviz"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "line-carry-transition"}
    assert {e["fx"] for sc in d["scenes"] for e in sc["elements"] if e.get("fx")} <= {m for v in styles.moves("dataviz")["entrances"].values() for m in v}


def test_glass_product_is_the_fourth_style_made_for_real():
    """A launch film in a dark studio. Checked on the battery film re-themed: the keyword captions drew the words not yet said in near-black on
    the dark ground, so they vanished; the captions are plain white now, the spoken key word in blue."""
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["glass-product"]
    assert t["ready"] and t["kind"] == "explainer" and t["group"] == "3D & materials" and t["theme"] == "style-glass-product"
    assert not (styles._dir() / "glass-product.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-glass-product/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "glass" and theme.picture == "line" and theme.caption.style == "box" and theme.caption.style != "keyword"
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert "backdrop-filter: blur(18px)" in css and ".look-glass .cmp-side.b .cmp-val" in css
    d = MO.apply(_data(), "auto", seed="p4", style=styles.moves("glass-product"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "shot-transitions"}


def test_kino_montage_is_the_fifth_style_made_for_real():
    """A montage poster: paper, ink and one red; every picture printed in ink on paper by the look's own filter; cuts, not dissolves."""
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["kino-montage"]
    assert t["ready"] and t["kind"] == "mixed" and t["group"] == "News & documentary" and t["theme"] == "style-kino-montage"
    assert not (styles._dir() / "kino-montage.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-kino-montage/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "kino" and theme.color.accent.upper() == "#D52B1E" and theme.shape.radius == 0
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert "filter: url(#vt-print)" in css and ".look-kino .title" in css
    assert 'id: "vt-print"' in (RUNTIME / "vt.js").read_text(encoding="utf-8")
    d = MO.apply(_data(), "auto", seed="p5", style=styles.moves("kino-montage"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "beat-cut-moves", "wipe-transitions"}


def test_ink_wash_is_the_sixth_style_made_for_real():
    """An ink painting on rice paper, made as a Reel (one painting per stretch of speech). Checked on the battery film re-themed: the drawn
    figure, the emoji, the bars and the ring kept their colours, so pictures in inline SVG are painted in ink too and the bars and ring are ink."""
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["ink-wash"]
    assert t["ready"] and t["kind"] == "reel" and t["group"] == "Hand-made" and t["theme"] == "style-ink-wash"
    assert not (styles._dir() / "ink-wash.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-ink-wash/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "ink" and theme.caption.style == "paper" and theme.color.accent.upper() == "#B02E22"
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert "svg:not(.ring-svg)) { filter: url(#vt-ink)" in css and ".look-ink .bar-col .bar" in css and ".look-ink .ring-arc" in css
    assert 'id: "vt-ink"' in (RUNTIME / "vt.js").read_text(encoding="utf-8")
    d = MO.apply(_data(), "auto", seed="p6", style=styles.moves("ink-wash"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "ink-bloom"}
    from vt.reel.style import film_style_text
    look = film_style_text("ink-wash")                     # what the picture model is told: an ink painting, no colour
    assert look.startswith("Ink Wash style") and "ink" in look.lower() and "vermilion" in look


def test_italic_cormorant_is_bundled_for_the_inscriptions():
    css = (ROOT / "server/design/fonts/fonts.css")
    js = (ROOT / "server/renderer/scripts/build-fonts.mjs").read_text(encoding="utf-8")
    assert 'pkg: "cormorant-garamond", weights: [400, 600, 700], italic: true' in js
    if css.exists():                                        # built by the installer (not in git)
        assert "font-style: italic" in css.read_text(encoding="utf-8")


def test_cel_anime_80s_is_the_seventh_style_made_for_real():
    """A late-80s anime on videotape, made as a Reel. Checked on the battery films re-themed: the subtitle outline at 7 px clogged the letters,
    so it is thinner; the chrome title, neon edges, gold numbers and the tape (scanlines, dark edge) read as the style."""
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["cel-anime-80s"]
    assert t["ready"] and t["kind"] == "reel" and t["group"] == "Retro & games" and t["theme"] == "style-cel-anime-80s"
    assert not (styles._dir() / "cel-anime-80s.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-cel-anime-80s/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "vhs" and theme.caption.style == "none"
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert ".look-vhs::after" in css and "background-clip: text" in css and "3.5px * var(--s)) var(--x11, #120A1C)" in css
    assert 'id: "vt-vhs"' in (RUNTIME / "vt.js").read_text(encoding="utf-8")
    d = MO.apply(_data(), "auto", seed="p7", style=styles.moves("cel-anime-80s"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "streak-slide", "white-flash-logo-simplify-cut"}
    from vt.reel.style import film_style_text
    assert "cel anime" in film_style_text("cel-anime-80s").lower()


def test_living_screencast_is_the_eighth_style_made_for_real():
    """A screen recording kept whole (vt/screen_recording.py) and framed as an app window on a desktop: a title bar, a soft shadow, frosted
    caption pills. Its pixel mascot is not part of this version."""
    tiles = {s["id"]: s for s in styles.catalog()["styles"]}
    t = tiles["living-screencast"]
    assert t["ready"] and t["needs"] == ["screen recording"] and t["theme"] == "style-living-screencast"
    assert not (styles._dir() / "living-screencast.json").exists() and len(styles.index()) == 71
    theme = Theme.model_validate(json.loads((ROOT / "server/design/themes/style-living-screencast/theme.json").read_text(encoding="utf-8")))
    assert theme.look == "screen" and theme.caption.style == "pill"
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    assert ".look-screen .scene.has-backdrop .bd::before" in css and ".look-screen.a916 .scene.has-backdrop .bd" in css
    assert ".look-screen.a169 .scene.has-backdrop .bd { inset: auto; left: 50%; top: 3.5%; height: 82%" in css   # captions below the window, never on its text
    d = MO.apply(_data(), "auto", seed="p8", style=styles.moves("living-screencast"))
    assert {sc.get("tx") for sc in d["scenes"]} <= {None, "beat-cut-moves"}


def test_pictures_are_not_told_how_the_film_is_played_and_follow_the_projects_shape():
    """Cel Anime 80s round 3: 'played on an old television' put a TV set in 13 of 16 pictures; a 16:9 film asked for vertical pictures."""
    from vt.reel.style import film_style_text, prompt_for

    look = film_style_text("cel-anime-80s").lower()
    assert "television" not in look and "videotape" not in look and "cel anime" in look
    assert "wide composition" in prompt_for("a cat", "line-art", aspect="16:9") and "vertical" not in prompt_for("a cat", "line-art", aspect="16:9")
    assert "vertical composition" in prompt_for("a cat", "line-art")


def test_paper_captions_never_colour_the_emphasis_word_with_a_transparent_colour():
    """Data Storytelling round 3: paper captions paint the emphasis word in highlight_bg, which was transparent: 'and ___ percent'."""
    import json
    from pathlib import Path

    files = list((Path(__file__).resolve().parents[1] / "server/design/themes").glob("*/theme.json"))
    assert files
    for f in files:
        d = json.loads(f.read_text(encoding="utf-8"))
        if (d.get("caption") or {}).get("style") == "paper":
            assert d["color"].get("highlight_bg", "").lower() not in ("transparent", ""), f.parent.name


def test_every_runtime_stylesheet_closes_its_comments():
    """An unclosed /* swallowed the rules after it: the ink look's pictures came out in colour (2026-12-06, caught by eye before commit)."""
    import re
    from pathlib import Path

    for f in (Path(__file__).resolve().parents[1] / "server/renderer/runtime").glob("*.css"):
        rest = re.sub(r"/\*.*?\*/", "", f.read_text(encoding="utf-8"), flags=re.S)
        assert "/*" not in rest and "*/" not in rest, f.name


def test_a_painting_on_paper_fills_a_wide_frame_as_a_sheet_cut_around_its_subject():
    """Ink Wash round 4: a tall painting shown whole in 16:9 was a strip a seventh of the frame wide."""
    import re
    from pathlib import Path

    css = (Path(__file__).resolve().parents[1] / "server/renderer/runtime/vt-media.css").read_text(encoding="utf-8")
    rule = re.search(r"\.a169 \.bd\.bd-paperfit \.bd-media \{([^}]*)\}", css).group(1)
    assert "aspect-ratio: 4 / 3" in rule and "object-fit: cover" in rule and "margin: 0 auto" in rule and "translate:" not in rule


def test_a_highlight_sweep_gives_the_word_the_ink_that_reads_on_the_accent():
    """Caption News, 2026-12-06: the sweep turned its wrapper black and the word inside stayed accent on the accent block, an empty card."""
    from vt import paths

    js = (paths.RENDERER / "runtime" / "vt-motion.js").read_text(encoding="utf-8")
    sweep = next(line for line in js.splitlines() if 'T["highlight-sweep"]' in line)
    assert '"--letter-ink": "var(--accent-on)"' in sweep and '"#000"' not in sweep
    assert ".quote-mark" in sweep and "opacity: 0" in sweep, "round 5: the quote mark stayed accent on the accent bar, a stray fragment"


def test_text_the_colour_of_the_box_behind_it_is_measured():
    from vt import paths

    m = (paths.RENDERER / "scripts" / "measure-frame.mjs").read_text(encoding="utf-8")
    assert "cannot be seen" in m and "e.node.querySelectorAll(\"*\")" in m, "a sibling block behind the text counts, not only parents"


LAST = {"archive-lighttable": "lighttable", "briefing-board": "board", "city-symphony": "city", "countdown": "count", "data-physical": "physical",
        "desktop-flythrough": "desk", "lidar-survey": "lidar", "lowpoly-island": "lowpoly", "microgame": "party", "brick-toy": "brick", "hd-2d": "hd2d",
        "microscope": "micro", "paper-popup": "popup", "pixel-rpg": "pixel", "teardown": "teardown", "telestrator": "tele",
        "visual-investigation": "evidence", "white-model": "model"}


def test_every_film_style_is_finished():
    """The last eighteen (2026-12-22): nothing is read from an adapted file any more, and every style can be chosen."""
    assert json.loads((styles._dir() / "index.json").read_text(encoding="utf-8")) == []
    assert [f.name for f in styles._dir().glob("*.json")] == ["index.json"]
    assert len(styles.index()) == 71 and all(s["ready"] for s in styles.catalog()["styles"])
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    for slug, look in LAST.items():
        t = Theme.model_validate(json.loads((ROOT / f"server/design/themes/style-{slug}/theme.json").read_text(encoding="utf-8")))
        assert t.look == look and f".look-{look} .bg " in css, slug
        assert styles.moves(slug) and "## Avoid" in styles.bible(slug) and (styles._dir() / slug / "demo.json").is_file(), slug


def test_a_looks_own_colours_are_numbered_without_a_gap():
    """vt.js draws a scene with var(--x5, ...): a colour the stylesheet does not name could not be changed in Themes."""
    from vt import look_colours
    js = (RUNTIME / "vt.js").read_text(encoding="utf-8")
    for slug, look in LAST.items():
        assert "" not in look_colours.defaults(look)["extra"], look
    art = js[js.index("const SCENE_ART"):js.index("function addLookArt")]
    known = {c for v in look_colours.table().values() for c in v.get("extra", [])}
    assert set(re.findall(r"var\(--x\d+, (#[0-9A-F]{6})\)", art)) <= known


def test_the_pixel_styles_have_a_real_pixel_face():
    mjs = (ROOT / "server/renderer/scripts/build-fonts.mjs").read_text(encoding="utf-8")
    pkg = json.loads((ROOT / "server/renderer/package.json").read_text(encoding="utf-8"))
    assert '"jersey-10"' in mjs and "@fontsource/jersey-10" in pkg["dependencies"]
    for slug in ("pixel-rpg", "hd-2d"):
        t = json.loads((ROOT / f"server/design/themes/style-{slug}/theme.json").read_text(encoding="utf-8"))
        assert t["font"]["headline"][0] == "Jersey 10" and t["font"]["headline_weight"] == 400      # one weight: a bold would be smeared


NEW_KINDS = {"worked-proof": "proof", "kinetic-type": "kinetic", "product-demo": "demo", "lyric-video": "lyric", "map-story": "atlas"}


def test_the_new_kinds_of_video_are_finished_and_need_what_only_the_person_has():
    css = (RUNTIME / "vt-looks.css").read_text(encoding="utf-8")
    for slug, look in NEW_KINDS.items():
        t = json.loads((ROOT / f"server/design/themes/style-{slug}/theme.json").read_text(encoding="utf-8"))
        assert t["look"] == look and f".look-{look} .bg " in css and "## Avoid" in styles.bible(slug)
        assert "lemo" not in (styles.get(slug)["source"] + styles.bible(slug)).lower()
    alone = {c["slug"] for c in styles.choices()}
    assert {"worked-proof", "kinetic-type", "map-story"} <= alone and not {"product-demo", "lyric-video", "living-screencast"} & alone


def test_the_word_being_said_never_takes_a_see_through_colour():
    """Film styles have no highlight box; Pop captions painted the spoken word in it and the word vanished (seen 2026-12-23, Lyric Video)."""
    js = (RUNTIME / "vt.js").read_text(encoding="utf-8")
    assert ".find(onDark)" in js and "highlight_bg || theme.color.accent" not in js
