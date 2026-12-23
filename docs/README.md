# Documentation: start here

Ultimate Video Tool is **0.6 (beta)**. These pages let a person or an agent pick it up cold.

## Read in this order
| # | Read | For |
|---|---|---|
| 1 | [dev/CODEX-HANDOFF.md](dev/CODEX-HANDOFF.md) and the end of [dev/WORKLOG.md](dev/WORKLOG.md) | how to work here, the owner's rules, and what was done last |
| 2 | [STATUS.md](STATUS.md) | what is proven, how, and the honest list of gaps |
| 3 | [TODO.md](TODO.md) | what is left, in order |
| 4 | [plans/README.md](plans/README.md) | every plan and how far it is |

## Folder map
```
docs/
  README.md        this page
  STATUS.md        what is proven and what is not
  TODO.md          what is left, in order, with what is for later
  TEST-PLAN.md     the test layers, the acceptance videos and the human checklist
  OPEN-QUESTIONS.md  questions held for the owner, with the default taken meanwhile
  GLOSSARY.md      one name for each thing in the product
  DEVELOPMENT-INSTALL.md  running the app and the engine from source
  index.html       the project's web page (its pictures are in assets/)
  dev/             the handoff, the worklog, known issues, measurements, screenshots
  plans/           the detailed plans
  ops/             a GPU server's runbook (kept for reference)
  research/        what good reels do, and the best models for each job
  history/         earlier roadmap, plans, audits and handoffs, word for word
```
The raw evidence logs up to November 2026 are in `docs-evidence-2026-11.zip` on the 0.5.0 release; links to `evidence/` point there.

## Conventions
* A path in `backticks` in STATUS.md or this page **must exist**: `python scripts/check_docs.py` fails on a broken link, a missing path, a test name not in its file, or a measured number that drifted.
* Paths are relative to the repository root.
* What is left goes into TODO.md and the plan's own boxes; what was done goes at the end of dev/WORKLOG.md; faults go at the top of dev/ISSUES.md.
