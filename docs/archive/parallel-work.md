# Parallel work on two devices (2026-10-04)

Two agents work at once: **Codex on the phone** (`codex-b21-filter-export.md`) and **Sonnet on the second device** (`sonnet-sounds-fm.md`). Git is the meeting point.

- **One branch per agent:** `codex/<task>` and `sonnet/<task>`, cut from the latest `origin/master`. Never commit to `master` directly.
- **Pull often:** `git fetch && git merge origin/master` before starting each task and before every push. Push your branch after every finished step (a crash loses only unpushed work).
- **Merging to master** is done by the coordinator (Claude) or the user, after review: typecheck, build, the focused tests, and the full suite at checkpoints.
- **Files both may touch** (expect small conflicts; resolve them, never overwrite the other side): `apps/web/src/pages/Synth/layouts.ts`, `packages/synth-dsp/scripts/facts.ts`, `packages/synth-dsp/test/facts.test.ts`, `apps/web/public/sounds/index.json`, `HANDOFF.md`, `LABS.md`.
- **LABS sections:** write your finding under a heading `## NN. <title>` with the literal `NN`; the number is given at merge so the two branches never collide.
- **Schema, `commands.ts`, `validate.ts`:** neither agent edits them. If a task seems to need it, stop and write the request in your report.
- Everything else in `AGENTS.md` / `CLAUDE.md` binds both: heavy commands under the lock on the phone, tests never pin measured numbers, nothing spends, the user runs pushes to `master`.
