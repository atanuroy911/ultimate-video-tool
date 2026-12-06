# Plan: the director fixes its own cut

> Superseded as a step list by [PLAN-AGENTIC.MD](PLAN-AGENTIC.MD) (2026-12-06): this is its phase A.

Owner, 2026-12-06: "Tool should communicate with AI to get things fixed by itself based on available toolset. Use local AI too. Good prompts to LLM would
naturally help. Our tool should be the perfect agent to an LLM." Then: "We need agentic AI here. Research on this. And then implement."

## Why

Until now the director got one look at one frame per scene and one revision (`ROUNDS = 1` in `server/vt/director_review.py`). Its tools were few
(set fields, remove), it never saw what its change did, and some changes were dropped without a word. Every fault it could not fix came back to a
person, and a developer patched the case in code, round after round. This plan makes the director an agent: it looks, acts with real tools, sees the
result, and goes on until the cut is right or its budget is spent. The person still has the last word in the editor.

## What the research says (2026-12-06)

- Anthropic, "Building effective agents": start from the simplest loop that works. The evaluator-optimizer pattern fits when the checks are clear
  and another try measurably helps. Both are true here: the frame facts measure overlaps, cut-off text and covered faces exactly.
- Anthropic, "Writing effective tools for agents": few, clear tools. Each answer tells the agent what happened, and a refusal says what to change
  next instead of a bare error. Keep answers short and count tool errors: many refusals mean a tool's description is unclear.
- Render-then-critique agents (Kubrick, Cutscene Agent, Thinking on Shots): an agent that edits a picture must see its own result. Working "blind"
  is the failure they all name first.
- Local models: gemma 4 has native tool calls in Ollama (v0.20 and later), but under long prompts with pictures it is reported to break its own
  tool calls. JSON constrained by a schema (Ollama `format`, Claude's `--json-schema`) already works for every director we have.

## Decisions

1. **One loop for every director.** Each turn the director answers one JSON object: what it sees, a list of actions, and whether the scene is
   finished. This uses the same schema-checked call as everything else, so Claude on this PC, Claude through the helper, Codex and the local AI run the
   identical loop. We don't use native tool calls: the Claude CLI answers once per call, and gemma's tool calls are unreliable.
2. **The tools.** Each action answers `done: ...` or `refused: ... (what to do instead)`:
   - `set`: change fields on an element, or on one item of a story element. This also moves, resizes and retimes with `x`, `y`, `scale`, `at_word`
     and similar fields.
   - `remove`: take away an element, or one item of a story element.
   - `focus`: say where the picture's subject is, so the crop and the camera keep it in frame.
   - `redraw`: paint the scene's picture again from a new description. It costs a minute, so it is limited per video.
   - `look`: see the scene at another moment, given in seconds into the scene.
   - `keep`: leave a measured fact as it is on purpose, with the reason. The director may judge a fact to be intended. Code doesn't overrule it.
3. **When a scene is finished.** The director says it is finished and no measured problem is left that it hasn't kept on purpose. If it says
   finished while problems remain, it is told which ones, once.
4. **Budget.** Up to `director_turns` looks per scene (setting, default 4) and up to 2 redraws per video. Scenes that are finished drop out, so later
   turns only render and ask about the open ones. What is still wrong when the budget runs out is listed in the Quality check for the person, as
   before.
5. **The brief.** Each turn's prompt says, in order:
   - the goal: what the viewer should get from this scene;
   - what finished means;
   - the tools, with one example each;
   - the turns left;
   - the scene's elements;
   - the measured facts;
   - what the director did on earlier turns and what each action answered.
   The new frame is attached. Everything is recorded in Details, AI conversations, as now.
6. **A usage limit pauses, it never switches.** If the director hits its usage limit inside the loop, the loop stops for the whole video. The report
   says it paused at the limit. No other AI finishes the job (one director per video).

## Steps

- [x] F1 Plan (this file).
- [x] F2 Tools: `vt/director_tools.py` runs one action on a scene and answers done/refused. Tests cover each tool, each refusal, and an unknown tool.
- [x] F3 Loop: `review()` keeps looking at open scenes until they are finished or the budget is spent. Each turn's prompt carries the history.
  Tests use the fake provider: a fix that takes two turns, a refused change that is corrected next turn, a `keep`, the budget, and a limit that pauses.
- [x] F4 Brief: rewrite the system prompt as a brief with the tools and examples. The person sees it in Details, AI conversations.
- [ ] F5 Real runs: one style film directed by Claude (Sonnet) and one by gemma 4, judged as an editor would. Count turns, refusals and what was
  left, and improve the brief or the tools, not the case.
- [ ] F6 Docs: WORKLOG, ISSUES, CODEX-HANDOFF, and the director section of the user guide.
