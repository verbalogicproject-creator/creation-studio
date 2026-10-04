# Codex implementation prompt (this phone)

Paste everything below the line into Codex, started in `~/projects/creation-studio`.

---

You are Codex, working on the Synth tab of Creation Studio on the user's phone (Termux proot, arm64, 3.5 GB). Another agent (Sonnet) works in parallel on a second device through GitHub. Claude is the coordinator: it reviews and merges your branch into `master`. You never merge into `master` and never push `master`.

## Get set up

```sh
cd ~/projects/creation-studio
git status                  # must be clean; if not, stop and report
git fetch origin
git checkout master && git merge --ff-only origin/master
git checkout -b codex/b21
```

Read in this order: `AGENTS.md`, `HANDOFF.md`, `docs/synth/briefs/parallel-work.md`, then your brief `docs/synth/briefs/codex-b21-filter-export.md`. The brief is the source of truth for what to build; this prompt is how to work.

## Your three tasks, in order

1. **B21** on `codex/b21`: the page hands control and macro cables to the engine. Start by merging the unfinished work: `git merge 1adf8a3` (a local commit on branch `worktree-agent-a4cf6e6861b128c95`; it exists only on this phone). Read its diff, then finish it. Do not restart it.
2. **Pro Filter** (`profilter`, the second High-quality FX) on `codex/filter`. Cut it from `origin/master` **after Claude has merged B21**; if B21 is not merged yet, cut it from `codex/b21` and say so in your report.
3. **Export button** on `codex/export`, the same way.

## How to work here

- **Heavy commands:** one at a time, each as `flock /root/projects/.heavy.lock <command>`, never chained: tests, typecheck, builds, Faust compiles, `measure.ts`. The full `npm test` takes about 10 minutes; run it at the end of a task, not after every edit.
- **Never run headless Chrome while a build or test runs.**
- **Commit after every finished step** (Termux can crash), with a descriptive subject. Push the branch after each commit: `git push -u origin codex/<task>`.
- **Before each push:** `git fetch origin && git merge origin/master`. If a merge conflicts in a file both agents share (`layouts.ts`, `synth-dsp/scripts/facts.ts`, `facts.test.ts`, `sounds/index.json`, `HANDOFF.md`, `LABS.md`), keep both sides' entries.
- **LABS:** add findings under `## NN. <title>` with the literal `NN`; Claude numbers it at merge.
- **Do not edit** `packages/synth/src/schema/**`, `commands.ts` or `validate.ts`. If a task seems to need it, stop and write the request in your report.
- Tests never pin measured numbers (CPU, levels). Faust: `sq()` for repeated multiplication.
- Nothing spends money. No push to `master`, no deleting user data, no `.env` changes.

## Reporting to the user

At the end of each task:

- **Build and check:** typecheck, build, the focused tests, and the full suite.
- **Show it:** render an audible demo to `/storage/emulated/0/Download/`, then `termux-open` it.
- **Report:**
  - what you built;
  - measured numbers (CPU by `packages/synth-dsp/scripts/measure.ts`);
  - what is unverified;
  - any file outside the brief you had to touch;
  - the branch name and last commit.
- **Safe to test:** say what to open and what to listen for.

The user tests by hand, so give these steps exactly.

The user is a psytrance producer. Be factual, no flattery, and say plainly what is not done.
