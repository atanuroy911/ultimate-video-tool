"""The plain notation of formulas and graphs (`formula`, `graph`): x = (-b +- sqrt(b^2 - 4ac)) / (2a). The page reads and draws it
(renderer/runtime/vt-lesson.js); here it is checked, so a director is told what is wrong before anything is drawn."""
from __future__ import annotations

import math
import re

FUNCTIONS = {"sin": math.sin, "cos": math.cos, "tan": math.tan, "ln": math.log, "log": math.log10, "exp": math.exp, "abs": abs, "sqrt": math.sqrt}
_TOKEN = re.compile(r"\s*(?:(\d+(?:\.\d+)?)|([A-Za-z]+)|(.))")
_LEFT = re.compile(r"^\s*(?:y|f\s*\(\s*x\s*\))\s*=")


def check(line: str) -> str:
    """What is wrong with a line of notation, "" when nothing is."""
    if "\\" in line or "$" in line or "{" in line:
        return "this is LaTeX; write it plainly: (a + b) / 2, x^2, a_1, sqrt(x), +-, <=, pi"
    bare, depth = re.sub(r'"[^"]*"', " 1 ", line), 0
    if '"' in bare:
        return 'a quotation mark is not closed'
    for ch in bare:
        depth += (ch == "(") - (ch == ")")
        if depth < 0:
            return "a bracket closes that never opened"
    if depth:
        return "a bracket is not closed"
    if re.search(r"[/^_]\s*(?:$|[)=+*/^_,])", bare) or re.match(r"\s*[/^_]", bare) or re.search(r"[(=]\s*[/^_]", bare):
        return "something is missing beside /, ^ or _"
    return ""


def function(src: str):
    """A function of x as Python can work it out, for checking a graph. ValueError says what is wrong."""
    src = _LEFT.sub("", src).replace("−", "-")
    if wrong := check(src):
        raise ValueError(wrong)
    toks: list[tuple[str, str]] = []
    for num, word, ch in _TOKEN.findall(src):
        if num:
            toks.append(("num", num))
        elif word in FUNCTIONS:
            toks.append(("fn", word))
        elif word == "pi" or (word and set(word) <= {"x", "e"}):
            toks += [("name", w) for w in ([word] if word == "pi" else word)]
        elif word:
            raise ValueError(f"{word} is not known in a graph; use x, numbers, pi, e and {', '.join(FUNCTIONS)}")
        elif ch.strip():
            if ch not in "+-*/^()":
                raise ValueError(f"{ch} cannot be drawn in a graph")
            toks.append(("op", ch))
    out: list[str] = []
    prev = ""
    for kind, v in toks:                                   # 2x and 3(x + 1) are products
        if prev in ("num", "name", ")") and (kind in ("num", "name", "fn") or v == "("):
            out.append("*")
        if kind == "fn":
            out.append(f"F[{v!r}]")
        else:
            out.append(repr(float(v)) if kind == "num" else {"^": "**"}.get(v, v))
        prev = v if kind == "op" else kind
    try:
        code = compile(" ".join(out), "<graph>", "eval")
    except SyntaxError:
        raise ValueError("this is not a function of x; example: x^2 - 4x + 3, or sin(x)") from None
    names = {"F": FUNCTIONS, "pi": math.pi, "e": math.e, "__builtins__": {}}

    def f(x: float) -> float:
        try:
            v = eval(code, {**names, "x": x})              # noqa: S307 — only the tokens above can be in it
            return float(v) if not isinstance(v, complex) else math.nan
        except (ValueError, ZeroDivisionError, OverflowError):
            return math.nan
        except TypeError:
            raise ValueError("write a function with its brackets: sin(x)") from None
    return f
