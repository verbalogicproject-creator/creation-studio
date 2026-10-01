# Workflow notes: what the collaboration is made of (observations, 2026-10-01)

Not a design and not a DSL. A record of the primitives this project's human + coordinator + workers workflow actually uses, written while they are in use, so a later conversation about a reusable core ("an AI collaboration workflow language") starts from observations. **When to have that conversation:** after the first result, and after the workflow has run on a second, different project (the PC migration is the first chance): what survives the move is a candidate for a core; what disappears was circumstance.

## Roles

| Role | Does | Never does |
|---|---|---|
| The user | Sets goals in the domain's own units, decides at gates, judges by ear and hand, pushes | Is not asked to test what a machine can measure |
| The coordinator | Plans with the user, owns contracts (schema, commands, validation) and docs, writes briefs, reviews, tests, merges, logs | Does not implement worker tasks |
| Workers (two, in separate worktrees) | Implement inside their file ownership, test, report in a fixed format | Do not edit contracts, docs, or each other's files; do not push or merge |

## Primitives observed

| Primitive | What it is here | Likely core or circumstance |
|---|---|---|
| **Contract** | A schema, command set or API owned by exactly one party; others ask for changes in their report | Core |
| **File ownership** | A table of who may edit what | Core |
| **Brief** | Goal, context to read, files allowed, what to build, tests required, done-when, report format | Core (the shape); the content varies |
| **Report** | Branch and commits; what changed; results; what was NOT verified; what is needed from others; doubts; insights | Core; "not verified" and "doubts" are the valuable lines |
| **Evidence gate** | Nothing merges without typecheck, tests, and (for UI) a browser check; nothing is "done" on a claim | Core |
| **Human gate** | The user's ears or fingers decide what a meter cannot (sound character, feel) | Core |
| **Log with grades and corrections** | LABS (findings), the insights log (graded A–D, caveats, corrections left visible), the plan (what is done, with dates) | Core |
| **Memory at session start** | Memory files and CLAUDE.md read first; the user's 2025 "manual memory log" method | Core |
| **Decision round** | A few structured questions with a recommended option before building | Core |
| **One heavy job at a time** (the lock) | Serialises tests, builds and browser checks | Circumstance of a 3.5 GB phone; the PC may relax it |
| **Commit after every step; relaunch from the brief after a crash** | Survives session deaths | Partly circumstance; the habit is cheap and good anywhere |
| **Browser checks only when workers are idle** | Avoids memory kills | Circumstance |
| **Safe-to-test windows** for the user | The user's own browser is the biggest app on the device | Circumstance |
| **No spend without a click; no writes to the user's data in checks** | Standing rules of this studio | Core as a pattern (side effects need consent), specific in content |

## Things that went wrong, and what each taught

- A worker's tests pinned measured numbers → "tests never pin measurements".
- A contract change by the coordinator broke the other worker's exhaustive tables → run the stricter build after every contract change.
- Background agents were lost with the session → briefs must be complete enough to relaunch from scratch.
- A plan assumed data that was not there (106 scoreable takes; there were 8) → verify inputs before setting targets.
- Claims in the insights log were overstated by the coordinator → corrections stay visible; grade honestly.

## Open questions for the later conversation

- Which of these are rules, which are templates, and which (if any) need a language?
- What is the smallest set that would have made this project work from day one?
- What does the second project (the PC) show to be circumstance?
