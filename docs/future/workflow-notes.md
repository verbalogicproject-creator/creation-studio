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

## A hypothesis (the user's hint, the coordinator's guess; unproven, 2026-10-01)

The user said a workflow DSL would "probably help with a constraint I haven't reached yet" and that the context already holds the missing piece. The coordinator's reading:

- The same move has appeared three times: the memory log put **state** outside the model (2025-06); the middleware put **connections** outside the components (2025-11); "the song is the bus" put both outside the instruments (2026-09).
- The one thing still inside a single participant's head is **the workflow itself**: roles, ownership, what a brief contains, what may merge, what waits on what. It lives in the coordinator's context and in prose.
- **The constraint not yet reached** would then be coordination capacity: more workers or projects than one coordinator can hold, a different coordinator picking the work up cold, or losing the coordinator (not only a worker) to a crash.
- **The guess:** the DSL is the universal I/O one level up. Agents are components with typed ports (in: a brief, the files allowed; out: a report, commits, "not verified", requests); the coordinator is the Node Director; the connection table says who feeds whom and which gates sit between. A workflow written that way is a document like a song: loadable by any coordinator, resumable after a crash, with rules ("nothing merges unverified") enforced by the table.

**How to test it:** the second project. If the PC migration needs the workflow's state rebuilt by hand, or a second coordinator has to be briefed in prose, the constraint is real. If two workers and one coordinator stay comfortable, it is not yet.

## Working backwards: what would have made the DSL necessary? (2026-10-01)

The user's question: in a future where the DSL exists and had to be built, because the goal was impossible or very expensive without it, what was the goal? The coordinator's answer, a guess from the pattern and not a finding:

**One person running a studio's worth of work that nobody is watching, with the rules guaranteed to hold instead of remembered.**

Today everything passes through two attentions (the coordinator's and the user's). That caps the work at about one project and two workers. Prose cannot lift the cap, because prose only works while someone reads it and remembers it.

Three things a language would give that prose cannot:

1. **Checking a workflow before it runs.** What `validate.ts` does for a song (a cycle is refused before any sound plays), done for work: "two workers own the same file", "this merges with no check in between", "this path spends with no click from the user" are refused before a token is spent.
2. **Surviving the loss of anyone, including the coordinator.** A workflow that runs for weeks across crashes, model changes and a machine move resumes from the document, not from someone's memory. State was rebuilt by hand several times this week; at ten workers that stops being possible.
3. **Routing the human's attention as a scarce part.** In this project the user is a component with typed ports: ears, taste, the spend click; everything else is closed to them on purpose. A language that knows which decisions need a human, which human, and when it is safe to ask could let one person hold several projects, because it brings them only what needs them.

**A side effect (third knowledge):** a workflow that is a document is a preset. A proven way of working could be applied to a new project in one step, changed by one connection and measured, shared or sold.

**Cautions:**

- Points 1 and 2 partly exist already (workflow engines and agent frameworks do resumable, checkable pipelines). A DSL that is only that would be a rebuild.
- Point 3 is the one the coordinator has not seen done well. That is weak evidence: no research was done. It is unproven.

**The test:** a second project running beside this one. If the user's attention becomes the bottleneck, the constraint is real.

## Observations from 2026-10-01 (evidence, not conclusions)

- **A step that repeated three times in one day:** compare honestly with a reference (FL Studio Mobile, Pro-Q, the user's own bass method), say plainly what is missing and what is hard, and the gap list is the task list. The user: "by saying what we don't have and what's hard to do, we again know exactly what needs to be done". It worked only because the comparison was not softened. Candidate primitive: *reference → honest gaps → tasks*.
- **Loss of the coordinator, again:** the session ended with both workers mid-task. Recovery came from what was outside any head: the worktrees' uncommitted files, the commit-per-step rule, and the briefs still in the workers' transcripts. What had to be rebuilt by hand: which agent was on which step, and whether the server was up.
- **The user's attention as a routed part:** testing windows opened and closed by announcement; the user tested the roll by finger while tests ran, and left to clean the house while the workers finished, with the outward steps (push, backup) approved in advance.
- **Where this leaves the hypothesis:** less disconnected than in the morning (the user's words, and the coordinator agrees) in the sense that the three things the DSL would carry each showed up as a real event today. Still one project, one coordinator, two workers: the constraint itself has not been hit.

## 2026-10-02: a second, smaller DSL showed up by itself

The user wrote a loop as text (`k121 k111 k121 k134`, with rides described in words) and the coordinator rendered it as written (insight T18). The user's reading: complex music will be hard to write this way, and a notation would solve that, "which I predicted". Fact: this is a **music** notation, not the collaboration workflow DSL of the hypothesis above; but it is the same move (something that lived in one head, here the user's shorthand, becomes a structure anyone can read and a machine can check), and it is the first time a DSL was actually *used* in this project before it was designed.

## 2026-10-02: "architectural awareness" and the harness built into the project (the user's description, the coordinator's check)

The user's description: the foundation work, the talk about how sounds should sound with its maths, and the open research have raised the confidence of predictions (the `k121` loop was built right the first time); "architectural awareness" has been reached; the code, git and the docs work together to give the right context on demand; what used to be an explicit workflow (the 2025 memory log) is now built into the project by habit, like what is called a harness.

The coordinator's check, as facts:

- **Where the awareness lives.** Not in the model: a session starts empty and reads `CLAUDE.md`, the memory index, `PLAN.md`, `LABS.md`, then the code. What makes the reading fast and reliable is the project: one architecture rule (the song is the bus), a schema that is the contract, findings logged with section numbers, ownership per file, a deterministic engine that can be rendered and measured. So "the project carries the awareness, and any session can pick it up" is the accurate form.
- **Evidence from this day:** a loop written as text became a song without asking what the shorthand meant; two read-only agents answered the planning questions for the playlist in about three minutes each with file and line; a crashed session lost no work; workers resume from briefs that point at documents.
- **Where it was wrong or thin the same day:** the first Acid was built from arithmetic and did not sound right until the circuit research; the coordinator guessed "wiring" for the kick and bass difference and the audit showed defaults and the limiter; "the engine plays automation" was assumed until an agent found it does not; the user's "I connect but no change" is still not reproduced. Prediction is strong for structure and weaker for sound and for anything not yet measured.
- **What it depends on:** the documents being updated at every merge. The harness is a habit; if LABS and PLAN drift from the code, the awareness goes with them.

