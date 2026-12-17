"""PLAN-CREATOR-KIT CK2: the owner's retention playbook as director's notes and as checks. A plan that greets in the first 5 s or announces the
end is flagged with the reason; a long video with no big event near 3 and 6 minutes gets a re-hook moment in its scorecard."""
import numpy as np

from vt import craft, house_rules, retention


def test_greetings_are_found_in_english_and_bangla():
    assert craft.greeting("Hello everyone, welcome to my channel") == "Hello"
    assert craft.greeting("আসসালামু আলাইকুম, কেমন আছেন সবাই") == "আসসালামু"
    assert craft.greeting("আজকে আমরা দেখব কীভাবে AI চাকরি নেয়") == "আজকে আমরা"
    assert craft.greeting("ChatGPT দিয়ে এক ঘণ্টায় একটা App বানালাম") is None
    assert craft.greeting("This app took one hour to build.") is None
    assert craft.greeting("Nothing high about this") is None          # 'hi' only as a word


def test_an_announced_end_is_found_in_english_and_bangla():
    assert craft.end_signal("আর ভিডিও এখানেই শেষ, দেখা হবে পরের ভিডিওতে") == "এখানেই শেষ"
    assert craft.end_signal("Thanks for watching!").lower() == "thanks for watching"
    assert craft.end_signal("So the bug was in the cache all along.") is None
    assert craft.end_signal("তাই ক্যাশেই ছিল আসল সমস্যা।") is None


def test_the_plan_check_flags_a_greeting_with_its_reason(ref):
    tr = ref.transcript()
    kept = tr.kept()
    kept[0].text = "Hello"
    ref.save_transcript(tr)
    v = [x for x in craft.check(ref)["violations"] if x["rule"] == "hook.no_greeting"]
    assert v and "Hello" in v[0]["says"] and v[0]["t1"] - v[0]["t0"] == craft.HOOK_S


def test_a_plan_without_a_greeting_passes(ref):
    out = craft.check(ref)
    assert "hook.no_greeting" in out["passed"]
    assert any(r["id"] == "hook.no_greeting" and r["measured"] for r in craft.rules("hook"))


def test_re_hooks_are_looked_for_near_three_and_six_minutes():
    fps = retention.FPS
    big = np.zeros(int(400 * fps))
    big[int(185 * fps)] = 0.6                                           # a chapter card at 3:05, nothing near 6:00
    got = retention.rehooks(big, fps, 400.0)
    assert got == [{"mark": 180.0, "at": 185.0}, {"mark": 360.0, "at": None}]
    assert retention.rehooks(big, fps, 200.0) == []                     # a short video has no re-hook marks
    small = big.copy()
    small[int(185 * fps)] = 0.2                                         # a caption swap is not an event
    assert retention.rehooks(small, fps, 400.0)[0]["at"] is None


def test_every_director_reads_the_playbook():
    plan = house_rules.prompt("plan")
    assert "আজকে আমরা দেখব" in plan and "re-hook near 3:00" in plan and "ভিডিও এখানেই শেষ" in plan
    assert "never a logo" in house_rules.prompt("cartoon")
