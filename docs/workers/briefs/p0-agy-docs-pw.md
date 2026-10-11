# Task: Phase 0 P0.7 (refresh stale docs) and P0.8 (stale view text, two browser-check scripts)

You are a documentation and maintenance worker on Creation Studio (a private web DAW and media studio). It moved from an Android phone (Termux) to an Ubuntu PC on 2026-10-11.
Infer the scope from this brief and do the whole job without asking questions.
Work only in this worktree (`../cs-agy`, branch `agy/p0-docs-pw`), plus the two `~/pw` scripts named below. Commit after every finished item; end each commit message with
"Co-Authored-By: Antigravity (gemini-3.8-flash-high) <noreply@google.com>". Never push. Two other workers are changing code at the same time: touch only the files listed here.

## Read first

`CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`, `docs/reviews/implementation-plan-2026-10-11.md` (§2 and **§6, your checklist**), `docs/reviews/docs-inventory.md` (§1 and the stale-docs table).

## The task

**P0.7: fix every stale claim in §6 of the plan.** Facts to use:
- The PC: Ubuntu 26.04, repos in `~/Desktop/codex/my_project/`, no `/storage` paths.
- On `master` as of 2026-10-11: typecheck clean, 130 test files / 2,452 tests pass, 25 skipped.
- Export (`POST /api/songs/:id/export`) and Pro Filter Stage A are merged (LABS §63). The user listened to `profilter-sweep.wav` and approved Stage A on 2026-10-11.
- Workers are now Sonnet subagents, `codex exec`, `grok` and `agy` (`docs/workers/`).
- The user's decisions:
  - Q1: beside FL Studio.
  - Q2: phone later, as a light version.
  - Q3: direction A now, E after Phase 3.
  - The desktop GUI will use FL-style floating windows, decided by a design bake-off.

What to do, file by file:
- **`HANDOFF.md`:** the phase table, "Next, in order", the agenda, the environment note, the `/storage` paths, and "until B21" all point to the plan. Keep the top banner.
- **`LABS.md` §63:** add one line recording the user's approval (2026-10-11). Edit only inside §63; do not add new sections.
- **`AGENTS.md`:** the `/storage` path near line 40.
- **`index.md`:** remove phone-first wording, mark the "next" items that are done, change "61 sections" to 63, and update the test count with its date.
- **`README.md`:** line 3.
- **`docs/synth/PLAN.md`:**
  - the Windows+WSL2 row;
  - Pro EQ "pending";
  - R11/R12/B10 automation, superseded by shapes;
  - B11 xyflow, still undecided;
  - the done table up to 2026-10-11;
  - the dependency row;
  - `export.json/zip`, which is not built.
- **`codex-b21-filter-export.md`:** the status header, and the real route.
- **Archive to `docs/archive/`** with `git mv`, leaving a one-line pointer where other docs link to them: `codex-implementation.md`, `sonnet-implementation-prompt.md`, `parallel-work.md`, `handoff/pre-init.md`.
- **Status headers or columns:**
  - `docs/handoff/pc-start-prompt.md` (status per step: Step 0 done, Step 1 done);
  - `codex-coldstart-2026-10-02.md`;
  - `future/wob-synth-draft.md`, `future/notes-for-future.md`, `future/future-upgrades-emergent-insights.md`;
  - `acid-synth-design.md` (header: built; TD-3 tuning left);
  - `parametric-eq-SOT.md` and `eq-completion-refinements.md` (decisions taken);
  - `docs/synth/design/HANDOFF.md`;
  - `research/research-engine-stack.md` ("superseded by LABS §18").
- Use `find docs -name '<file>'` to locate each one.
- After moving files, fix every relative link that pointed at them (`grep -rn '<name>' --include=*.md .`).

**Do not edit:**
- `CLAUDE.md` or `docs/reviews/*` (the coordinator owns them). List any CLAUDE.md fix in your report instead.
- Anything under `packages/` or `apps/`, except the one file below.

**P0.8 (part):**
- **`apps/web/src/pages/Synth/parts/EmptyView.tsx`:** the Playlist and Mixer entries say "not built yet", but both views are built. Remove those two entries and narrow the `TEXT` type so it still compiles (for example `Partial<Record<…>>` with a guard, or a key union of only the unbuilt views). Check its callers in `apps/web/src/pages/Synth/index.tsx` and `shell.test.tsx` and keep them passing.
- **`~/pw/synth-mixer.mjs` and `~/pw/studio-loop.mjs`:** they fail because the UI changed:
  - the delay-sync control is now a −/+ stepper;
  - the loop script expects a take named "Arrival".
  - Read the current components (`apps/web/src/pages/Synth/**`, the `data-ctl` attributes) and update the selectors and steps.
  - Make the loop script use whatever take exists in the library instead of a fixed title.
  - **Do not run the scripts**: they need a running server and a browser, and the coordinator runs them.
  - These files are outside the git repo, so they are not committed; describe your changes in the report.

## Rules (non-negotiable)

1. Never spend money; never call paid APIs.
2. Never read, print or copy `.env`, `~/.codex/auth.json`, `~/.ssh` or any key.
3. Touch only the files above. Never push, never force, never delete branches.
4. Plain, direct English; no marketing words; keep each doc's existing style and structure. Date status lines 2026-10-11.
5. Do not invent facts. If you are not sure something is done, write "unverified" rather than "done".

## Gates (run before you finish)

`npm run typecheck`, `npm test` (for the EmptyView change), and `git status` clean after your last commit.

## Report

Plain prose: your commits, every file changed or moved, the `~/pw` script changes, the CLAUDE.md fixes for the coordinator, the gate numbers, and anything left stale.
