"""Numbers said in words reach the screen as said: "eighty four percent" is 84 %, never "4 %" under the word "Eighty" (video lab round 1)."""
from vt.planner.rules import _number_items
from vt.schema import Word


def _ws(text: str) -> list[Word]:
    return [Word(id=f"w{i}", text=t, start=i * 0.3, end=i * 0.3 + 0.25) for i, t in enumerate(text.split())]


def test_compound_numbers_percent_money_and_scale():
    got = lambda text: [(n["disp"], n["kind"]) for n in _number_items(_ws(text), "en")]   # noqa: E731
    assert got("Eighty four percent of that was clothing.") == [("84%", "percent")]
    assert got("Bangladesh exported forty seven billion dollars last year.") == [("$47 billion", "money")]
    assert got("clothing was seventy-eight percent, so") == [("78%", "percent")]
    assert got("it costs twenty dollars") == [("$20", "money")]
    assert got("under two percent.") == [("2%", "percent")]


def test_a_comma_keeps_two_numbers_apart():
    assert [n["disp"] for n in _number_items(_ws("we tried twenty, five failed"), "en")] == ["20", "5"]


def test_a_bare_hundred_is_a_number():
    # the owner's lantern cartoon (2026-11-08): "Ravi ran up the hundred steps" and a card showing 100 was called a number never said
    from types import SimpleNamespace as N
    from vt.planner.rules import _number_items

    mk = lambda s: [N(text=t, start=float(i), end=i + .5, id=f"w{i}") for i, t in enumerate(s.split())]  # noqa: E731
    assert [n["val"] for n in _number_items(mk("Ravi ran up the hundred steps."), "en")] == [100.0]
    assert [n["val"] for n in _number_items(mk("one hundred people"), "en")] == [100.0]
    assert [n["val"] for n in _number_items(mk("two hundred and fifty five"), "en")] == [255.0]


def test_long_numbers_are_one_number():
    # the proof film (2026-12-24): 101 and 10,100 were called figures nobody said, and 10,001 was asked for
    got = lambda text: [n["val"] for n in _number_items(_ws(text), "en")]   # noqa: E731
    assert got("One plus one hundred is one hundred and one.") [-1] == 101
    assert got("Both rows make ten thousand one hundred.") == [10100]
    assert got("take half: five thousand and fifty.") == [5050]
    assert got("two hundred thousand people") == [200000]
    assert got("three hundred and twenty five thousand four hundred and six") == [325406]
    assert got("nineteen hundred and five") == [1905]
    assert [n["disp"] for n in _number_items(_ws("two hundred million dollars"), "en")] == ["$200 million"]
    assert got("one hundred, and one more")[0] == 100
    assert [n["label"] for n in _number_items(_ws("There are one hundred columns"), "en")] == ["columns"]


def test_a_working_may_hold_numbers_nobody_reads_out(tmp_path):
    from vt.craft import WORKING
    from vt.schema import Formula

    assert "formula" in WORKING
    f = Formula(at_word="w1", lines=["x^2 - 5x + 6 = 0", "x = 2"], line_words=["w1", "w4"])
    assert f.line_words == ["w1", "w4"]


def test_a_number_is_never_the_topic():
    from vt.visuals.terms import topic_terms

    said = "Add every number from one to one hundred. One plus one hundred, two plus ninety nine: every column gives one hundred and one. One hundred columns.".split()
    assert "hundred" not in topic_terms(said, said[:8], 3) and "column" in " ".join(topic_terms(said, said[:8], 3))


def test_a_year_in_two_parts():
    got = lambda text: [n["disp"] for n in _number_items(_ws(text), "en")]   # noqa: E731
    assert got("In eighteen sixty six, two ships raced")[0] == "1866"
    assert got("in twenty twenty four it opened") == ["2024"]
    assert got("nineteen ninety was warm") == ["1990"]
    assert got("nineteen people came") == ["19"] and got("twenty six people") == ["26"]


def test_a_places_position_is_not_a_figure_and_its_stops_have_their_moments():
    from types import SimpleNamespace as N

    from vt.craft import _shown
    from vt.schema import RouteMap

    words = {f"w{i}": N(start=float(i)) for i in range(1, 9)}
    el = RouteMap(at_word="w1", stops=["Fuzhou", "Cape of Good Hope | -34.36, 18.47", "London"], stop_words=["w1", "w4", "w8"])
    seen = _shown(N(scenes=[N(id="s1", elements=[el])]), words)
    assert [(s["t"], s["texts"][-1], s["numbers"]) for s in seen] == [(1.0, "Fuzhou", set()), (4.0, "Cape of Good Hope", set()), (8.0, "London", set())]


def test_a_year_on_a_card_is_a_shown_number():
    from vt.craft import _numbers_in, _strings

    assert _numbers_in(_strings({"type": "big_number", "value": "1866", "label": "the year"})) == {1866.0}      # it was taken for an emoji's code
    assert _strings({"type": "sticker", "text": "1f50b"}) == []
