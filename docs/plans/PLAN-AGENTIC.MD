# Plan: an agentic video tool

Owner, 2026-12-06: "Rethink our approach by re-evaluation. We want an agentic video tool. Find other tools that have done this already. Do
academic research if needed. Finish our old idea. Adapt to this new approach. Make a full comprehensive plan. And then start to implement."

This plan supersedes the step list of [PLAN-SELF-FIX.MD](PLAN-SELF-FIX.MD); that plan is now phase A here. It finishes the old idea of
[PLAN-DIRECTOR-MODULES.MD](PLAN-DIRECTOR-MODULES.MD) ("everything is a module; the director calls any module, at any point"), whose
agent level was built (`vt/direction/agent.py`) but never used to make a video.

---

## 1. Where we stand (re-evaluation)

**What exists.**
- 147 modules in a registry (`vt/modules/`). Each has typed inputs and outputs, when-to-use text, cost, a fallback, and a call log.
- An executor that validates, caches, takes locks and logs every call with a reason.
- An L1 plan director: one JSON plan, checked as a whole.
- An L2 agent loop (`run_agent`: state card, working set, step and time caps, no-progress detector). Nothing in the pipeline calls it.
- MCP tools, so Claude Code or Codex on the person's computer can direct.
- Since today, a review loop with six scene tools (`vt/director_review.py`, `vt/director_tools.py`).

**What goes wrong.**
1. A video is still made by a fixed pipeline plus one planning answer. The AI never builds the video through tools, and it sees the result
   only at the end.
2. When the result is wrong, a person (in practice, me) finds the fault and patches code. The owner noticed this across many sessions.
3. Claude on the person's computer answers the review one frame at a time through a single-shot call. It never uses its own agent loop,
   although that is what it is best at.
4. The local AI is weak at this. First real run of the new loop with gemma4:e2b (Caption News, 8 scenes, 2026-12-06):
   - It answered in 2 s and never once said finished.
   - It "redrew" pictures using a description of what it already saw.
   - It repeated the same action look after look.
   - It set values the element already had (scale 1.0), and "kept" facts that were not problems.

## 2. What others have done (research, 2026-12-06)

| System | What it does | What we take |
|---|---|---|
| **VIVID** (arXiv 2611.20688), a visual harness for coding agents doing video editing | Claude Code / Codex keep their own loop and get six tools (catalog, inspect, transcribe, retrieve, edit, verify) plus an evidence memory. Claude Code scored 32.4 → 55.1. Removing inspection cost 16.0 points, removing output review 14.6, removing evidence memory 10.8. | A strong agent should drive with **its own loop over our tools**, not answer one frame at a time. Inspection on demand, a verify step and an evidence memory are each worth 10–16 points. |
| **WeVisCut** (arXiv 2610.38352), narration to long-form video with one 9B policy | Roles are orchestrator, generator and critic. Tool returns are typed: `success`, `needs_fix`, `blocked_precondition` (with what is missing), `budget_exhausted`. Only checked results are committed. Shots are filled into verified HyperFrames templates by typed slots, never raw HTML. Before delivery: schema, render, duration and narration checks plus a minimum quality score. A trained 9B model scored 90.5, against Claude Opus 5 at 89.9 and an untrained 9B at 74.5. | Typed returns that say what to do next. Small models choose among templates and slots instead of writing free form. A delivery gate. **Our own trajectories can train a local director later.** |
| **Code2Video** (arXiv 2510.01174), Planner → Coder → Critic for Manim | The critic sees the rendered video plus a 6×6 **anchor grid** (A1…F6) and an occupancy table: which element sits on which anchors. Without anchors: −9.8 aesthetics, −26.8 quiz. Without the critic: −6.5 / −21.3. Fixes are scoped: line, then block, then the whole section. | Name places on the frame as a grid and give the occupancy, so "move it to C2" replaces guessed numbers. Fix at the smallest scope first. |
| **DataReel** (arXiv 2604.25220), Director → Plan Critic → Coder → Video Critic, HTML/D3 videos | The agentic pipeline beat a single model 138 to 12. Small models fail often: Qwen2.5-VL-7B 39.8 % errors, InternVL-8B 37.2 %, Claude Opus 4.5 0 %. Reported faults: clipped text, overlaps, animation late against the subtitle, the style ignored. | Critique and planning as separate steps, even within one model. Expect small local models to need narrow, checkable choices. |
| **EditDuet** (SIGGRAPH 2025), **Kubrick**, **ViMax** (arXiv 2606.07649), **Cutscene Agent** | An editor and a critic in a loop. A VLM reviewer looks at renders. A VLM-as-judge picks the best of several candidates. | Render, look, revise. Several candidates plus a judge is a cheap way to pick pictures. |
| **OpenMontage**, **Kinocut** (open source, MCP) | A coding assistant becomes the video studio over many MCP tools (OpenMontage: 52 tools and 500 skills; Kinocut: 18 by default, up to 208). | The same direction as our MCP path. Keep the default tool set small. |
| Anthropic, *Building effective agents* and *Writing tools for agents* | Use the simplest loop that works. Evaluator-optimizer fits when the checks are clear. Write few, clear tools with examples. Errors should say what to do next. Count tool errors to find unclear tools. | Already the shape of phase A. Error counts become a metric (phase G). |

The survey *Video Generation Meets Agent Harness* (arXiv 2610.40191) defines a harness as "the executable runtime that constructs context,
exposes tools, maintains state, routes feedback, and enforces budgets", and notes that "a quality score alone rarely specifies what to do
next". That is the job of Video Tool from now on.

## 3. Decisions

1. **Video Tool is a harness.** It builds the context, exposes the tools, keeps the state, sends back feedback and enforces budgets. The AI
   decides. Code never overrules a decision on taste; it only refuses what the plan cannot hold, and says why and what to do instead.
2. **One director per video, several roles.** The same AI plans, builds and critiques, with a separate prompt for each role. Its usage
   limit pauses the video; no other AI takes over halfway.
3. **Two ways to drive, one toolset.**
   - **Agent mode (strong directors: Claude, Codex).** The director runs its own loop over our tools through MCP. This is VIVID's result.
     For the review, the helper gets a *review task*, like the planning task it already gets.
   - **Guided mode (local AI and any single-shot provider).** Our loop asks one JSON answer per look. Answers are narrowed so a small model
     can still be right:
     - critique first: a list of faults, each naming an element;
     - every action names the fault it fixes;
     - fixes are offered as choices, such as anchor cells that are free;
     - an action that changes nothing, or repeats a refused one, is refused and stops the scene.
4. **Tools are modules.** The scene tools join the registry, so the guided loop, MCP, REST and the agent loop share one definition, one
   validation and one log. Results are typed: `done`, `needs_fix` (what is still wrong), `blocked` (what must happen first), `refused`
   (why, and what to do instead) and `budget_exhausted`.
5. **Perception.** The director can see three things:
   - frames, at any moment it asks for;
   - a contact sheet of the whole video, for pacing and consistency;
   - measured facts, with an **anchor grid**: 3 × 3 cells named A1…C3 for small models, 6 × 6 for strong ones, plus where every element
     sits.

   Evidence is stored with ids, so the director can refer to it instead of carrying it in its context.
6. **A delivery gate.** Before a video is called done, the harness checks:
   - the render exists and lasts the narration's length;
   - every scene has a frame;
   - no measured fault is left unless the director kept it, with its reason.

   What fails goes to the person in the Quality check. The person always has the last word in the editor.
7. **Trajectories are kept.** Every look, every action and every answer is already in the call log and in AI conversations. We save them in a
   form that could train a local director later (WeVisCut). Training itself is the owner's decision, on the V100.
8. **Faults in test films are fixed in the harness.** When a film looks wrong, the fix goes into the director's tools, its brief or its
   perception, never into a patch for that one case. Code is fixed only for real tool bugs.

## 4. Phases

Each phase ends with tests, a commit and a push to `workbench`, and the WORKLOG and ISSUES updated.

**A. The review loop (done 2026-12-06; PLAN-SELF-FIX F1–F4).**
- Six tools (set, remove, focus, redraw, look, keep), each answering done or refused-with-what-to-do.
- The loop runs on open scenes only, with history and refusals in every prompt.
- "Finished" is checked against the measurements.
- A limit pauses the loop.

**B. Guided mode that a small model can follow** (built 2026-12-06; measure again with gemma4:e2b and e4b).
1. The answer starts with `faults`: what is wrong, and which element. No faults means finished, so the model doesn't need to remember a flag.
2. Every action carries `fixes` (the number of the fault). An action with no fault is refused.
3. Typed results: `done`, `refused`, `no change` (the value was already set: "scale is already 1.0") and `repeat` (the same action as on an
   earlier look). A no change or a repeat counts as no progress. A scene with two looks without progress closes and goes to the person.
4. Redraw needs a fault about the picture's content, and a description of the *new* picture that differs from what was seen.
5. The anchor grid: each element's cells, and the free cells. `set` accepts `"cell": "B1"` as well as x/y.
6. Tests use the gemma run's real answers as fixtures: each must be refused or closed, never applied.

**C. Scene tools as modules** (`scene.act`, `scene.look`, `video.contact_sheet` and a caption tool built 2026-12-06; the guided loop runs the same tool and the same checks, and since 2026-12-17 each of its fixes is in the call log with its fault and its answer, `log_actions`).
- `scene.set`, `scene.remove`, `scene.focus`, `scene.redraw`, `scene.look` (frame plus facts plus grid), `scene.keep`, and `video.contact_sheet`
  join the registry with typed results.
- The guided loop calls them through the executor, so every action is in the call log with its reason.
- MCP gets them automatically.

**D. Agent mode for directors on the person's computer** (built 2026-12-06: `client_review` in director_review.py; first real run, Claude Sonnet on Caption News round 5: 8 changes, 4 facts kept with reasons, two harness faults found and fixed).
- After planning, the helper gets a review task with a short brief and our MCP tools (`scene.look`, `scene.*`, `video.contact_sheet`,
  `video.verify`).
- Claude Code or Codex runs its own loop until verify passes or its budget runs out.
- The guided loop stays the path for the local AI and for providers that answer once.

**E. The agent builds, not only reviews (finish PLAN-DIRECTOR-MODULES phase 5).** First part built 2026-12-06: Claude Code on the
server's computer reviews in agent mode too (`server_review`: the review task, one stdio MCP connection held to the project by
`VT_MCP_PROJECT`, no built-in tool). Planning on the person's computer already goes through tools (the helper's planning task); what is
left is the build steps on the server through `run_agent`.
**Done 2026-12-22, another way than planned:** Claude Code on the server plans as an agent too (`vt/direction/server_agent.py`), with its
own loop over our tools: it reads the task, submits a script, reads the notes, checks it (`craft.check`) and submits a better one. First real
run (17.6 s sample, Sonnet): 6 turns, 51 s. If the session does not finish, the same Claude answers once, as before. The steps between
the plan and the review (pictures, sounds, film) stay in the fixed pipeline: they ask for no decision. `run_agent` stays a tested building
block for an AI that has no loop of its own; the pipeline does not use it. Reels and cartoon stories keep their own planners.
- `run_agent` becomes the path for agent-mode directors on the server (Claude on this PC): plan, then build with modules, then review, in
  one loop with checkpoints.
- The fixed pipeline stays as the L0 recipe and as the fallback, step by step.

**F. The delivery gate and the person's view** (built 2026-12-06: `video.verify` module, called by the agent-mode director before it stops; the fixed list and the pause in the Quality check).
- `video.verify` runs the checks in decision 6.
- The Quality check shows a short "What the director fixed" list (one line per fix, folded by default) and what is left.
- Uncluttered: one list and one button to open Details.

**G. A bench to measure the harness.** One 60 s narration, three styles, both formats.

| Measure | How |
|---|---|
| Faults left | counted after the loop |
| Looks and calls | from the report |
| Refused and no-progress actions | from the report; Anthropic's "tool errors" signal |
| Time | wall clock |
| An editor's judgement of the frames | the same scale as the style films |

The directors compared: Claude Sonnet, gemma4:e4b and gemma4:e2b. The local default is picked by the bench, not by name.

**H. Trajectories for a local director** (built 2026-12-06: `director_trace` setting or VT_DIRECTOR_TRACE=1; scripts/lab/export_traces.py).
- Each look's prompt, frame reference, answer and tool results are saved as one record (`director_trace.jsonl`, scratch projects only by
  default).
- A small script exports the Claude runs as training data.
- Training waits for the owner.

**I. Back to the styles (PLAN-STYLES S2/S3) with the agent.**
- Each style film is made and then fixed by its director.
- I judge only what the director left, and every fault I find becomes a change to the harness (decision 8).

## 5. Risks

- **Cost and time.** Each look costs about 10 s of rendering and measuring plus the AI's answer. There are four looks per scene at most,
  finished scenes drop out, and one redraw takes about a minute (two per video).
- **Claude's usage limit.** It pauses the video. The owner can let it wait, or start the video again with another director.
- **Small models stay weak.** Guided mode narrows the choice. If the bench still shows more harm than good, the local loop is limited to the
  measured faults and the rest goes to the person.
