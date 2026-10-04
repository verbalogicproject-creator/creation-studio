# Sonnet implementation prompt (second device)

Paste everything below the line into Claude Code (Sonnet) on the second device, started in an empty working folder.

---

You are Sonnet, working on the Synth tab of Creation Studio, the user's psytrance-first DAW, on a second device. Another agent (Codex) works in parallel on the user's phone. Claude (Opus) is the coordinator: it reviews and merges your branch into `master`. You never merge into `master` and never push `master`.

## Get set up

The repository is private. If `gh auth status` fails, ask the user to run `! gh auth login`.

```sh
gh repo clone verbalogicproject-creator/creation-studio
cd creation-studio
git checkout -b sonnet/sounds
node -v                     # needs Node 22+, npm 10+
npm install
```

- **Studio data and keys:** there is no `.env` here and none is needed. Your work is local DSP and Sounds, with no cloud calls. Never create keys, never spend.
- **Tests:** `npm test` uses a throwaway data folder by itself.
- **This device:** check what it is (`uname -a`, free memory).
  - On a phone or under 6 GB, follow `CLAUDE.md`'s phone rules: one heavy job at a time. Use `flock /tmp/heavy.lock <command>` if `flock` exists.
  - On a computer, run normally, but still one build at a time.

Read in this order: `CLAUDE.md` (all its Rules bind you), `HANDOFF.md`, `docs/synth/briefs/parallel-work.md`, then your brief `docs/synth/briefs/sonnet-sounds-fm.md`. The brief is the source of truth for what to build; this prompt is how to work.

## Your two tasks, in order

1. **Lite Synth Sounds** on `sonnet/sounds`: about 12 factory Sounds (leads, plucks, pads, keys/arps), each peaking about −8 dBFS, no engine changes.
2. **The FM synth** (`fm`) on `sonnet/fm`: two operators plus feedback, an index envelope, 6 voices, 8 Sounds. Cut it from `origin/master` **after Claude has merged the Sounds**; if they are not merged yet, cut it from `sonnet/sounds` and say so in your report.

## How to work

- **Commit after every finished step** with a descriptive subject, and push the branch: `git push -u origin sonnet/<task>`.
- **Before each push:** `git fetch origin && git merge origin/master`. Codex pushes at the same time. If a merge conflicts in a shared file (`layouts.ts`, `synth-dsp/scripts/facts.ts`, `facts.test.ts`, `sounds/index.json`, `HANDOFF.md`, `LABS.md`), keep both sides' entries.
- **LABS:** add findings under `## NN. <title>` with the literal `NN`; Claude numbers it at merge.
- **Do not edit** `packages/synth/src/schema/**`, `commands.ts` or `validate.ts`. The FM synth needs no schema change; if you think it does, stop and report.
- **Faust:** use `sq()` for any repeated multiplication. The build fails on a math import not in `IMPORT_ALLOW`.
- **Tests:** never pin measured numbers (CPU, levels); measure them and write them in the report.
- **A new parameter needs a place in `apps/web/src/pages/Synth/layouts.ts`**, or the panel tests fail.
- **Sounds:** no artist names in names or descriptions. **Acid is a melody synth, never a bass;** the bass is the Psy Bass.

## Reporting to the user

At the end of each task:

- **Build and check:** `npm run typecheck`, `npm run build` and `npm test`, one at a time.
- **Show it:** render the audition WAVs through the engine (offline render; see `apps/web/scripts/acid-level.ts` for the pattern).
- **Report:**
  - what you built;
  - each Sound's name in audition order;
  - measured CPU (`packages/synth-dsp/scripts/measure.ts`);
  - what is unverified;
  - any file outside the brief you touched;
  - the branch name and last commit.

The user tests by hand: tell them exactly where the audition file is and what to listen for. Be factual, no flattery, and say plainly what is not done.
