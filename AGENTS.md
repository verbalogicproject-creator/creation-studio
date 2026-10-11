# Repository Guidelines

## Read First
Read `CLAUDE.md` (its entire Rules section binds contributors), then `HANDOFF.md` and the current plan, `docs/synth/plans/how-it-all-fits-2026-10-02.md`. Use `index.md` and `architecture.mmd` for orientation; `docs/synth/PLAN.md` for ownership and decisions; `LABS.md` before changing surprising behavior. Older status descriptions may lag the handoff.

## Project Structure & Architecture
`packages/*` contains shared libraries, CLI, MCP, media pipelines, and Synth logic. `apps/server/src/` hosts the Hono API; `apps/web/src/` contains React views. Synth UI lives in `pages/Synth/`; Faust sources in `packages/synth-dsp/dsp/`; committed modules, kits, and Sounds in `apps/web/public/`. Cue presets use `presets/*.yaml`.

**The song is the bus; the connections table is the patch bay.** Components read one JSON song and edit through command envelopes (one undo step), never communicate directly. Parameters with specs are ports; cables live in `song.connections`, using `engine/convert.ts`. Reject structural targets, self-targets, and cycles. Keep models and gestures DOM-free. The deterministic engine supports identical live/offline rendering; engine-owned controls/macros require the page handover described in `HANDOFF.md`.

## Build, Test, and Development
Use Node 22 and npm 10+. Commands:

- `npm start`: API and built app at `http://127.0.0.1:5174`.
- `npm run build`: build web assets.
- `npm run typecheck`: check all packages.
- `npm test`: run Vitest with disposable data and zero spending budget.
- `npm run studio -- <cmd>`: CLI, including `song export`.
- `npm run build -w packages/synth-dsp -- <id>`: compile Faust. Our own `dsp/<name>.lib` files (e.g. `fm.lib`) are inlined into a .dsp that imports them, before hashing, compiling and the licence scan (LABS §61); the expanded source goes to the git-ignored `packages/synth-dsp/.expanded/`.

The project moved from the phone to a PC (see `CLAUDE.md` Environment); the phone's heavy-job lock is retired. Don't run several full test suites at once.

## Style & Testing
Match existing TypeScript: two spaces, double quotes, semicolons; React components use PascalCase. No root formatter/linter script is configured. Tests use `*.test.ts`, commonly under `packages/*/test/`; no coverage threshold is configured. Test contracts and determinism, never pin measured CPU/levels. Update goldens deliberately with `UPDATE_GOLDENS=1`. Use Faust `sq()`, memoised/primitive zustand selectors, and register new parameters in Synth `layouts.ts`.

## Contributions & Safety
Commits use descriptive subjects, sometimes task prefixes. PRs should explain behavior, validation, and relevant UI/audio evidence. Only the coordinator edits Synth schemas, `commands.ts`, and `validate.ts`; schema changes require a build. Update `HANDOFF.md`, and findings in `LABS.md`.

Never spend, push, delete user data, or change `.env` without explicit authorization; never print keys. Spending routes cannot answer GET. Preserve licence attribution and pass `studio licence-audit --profile sellable`.

## Current Work for Codex
- **Next task:** `docs/synth/eq-completion-refinements.md` (Pro EQ CPU fix, then full DAW integration: the High-quality FX tab, wiring mode, macros). It is the brief; `docs/synth/parametric-eq-SOT.md` holds the host contracts with file and line.
- The standalone Pro EQ lives in `tools/proeq/` (port 5180, `npm start --prefix tools/proeq`); its state and measured limits are in `tools/proeq/completion-report.md`. One equation source (`src/equations.mjs`) generates the Faust DSP (`scripts/faust-source.mjs`) and the JS response; keep it that way.
- Measure CPU the DAW's way (`packages/synth-dsp/scripts/measure.ts`, written to `descriptor.cpu`), so numbers compare with other modules (EQ3 0.4%, compressor 0.5%, reverb 1.6%, Acid voice 2.3% of a phone core).

## Working with the User
- The user is the product owner and a psytrance producer; this DAW is built for psytrance producers. They read every report and push back when they know better: state facts, grade honestly, say plainly what is unverified. No flattery.
- When a message ends with "explain your understanding", answer that first, then act.
- They test by hand: say when it is **safe to test** (server built and running, what to try, what to listen for).
- Show anything audible: render offline with the engine, copy to `/storage/emulated/0/Download/...` (Android apps cannot read the proot home), then `termux-open <file>` the one main file and say where the rest are.
- **Acid is a melody synth (their TD-3), never a bass.** The bass is the Psy Bass with the tempo-locked 1/16 method (LABS). The Wob is planned (`docs/future/wob-synth-draft.md`).
- A separate project, `~/projects/parents` (a family story, the father's 80th birthday gift, celebration 2026-10-23), takes priority whenever the user calls it. It has its own `CLAUDE.md` guardrails (no cloning a relative's voice or face, never commit `story/refs/`).
- Commit after every finished step (a crash ends the session) with a descriptive subject; **the user runs every GitHub push.** Never commit sample-pack files or anything under `artifacts/`.

## Environment Notes
- PC: Ubuntu 26.04 x86_64, 15 GB RAM (details in `CLAUDE.md` Environment). The coordinator's studio server uses port 5174; workers use their own port and a copy of the data folder (`pkill -f "[t]sx src/index.ts"` stops all servers, so kill yours by PID).
- Codex here runs without its background app server (`daemon_auto_start = false` in `~/.codex/config.toml`; the socket never appears in proot). If it still fails, use `codex --no-daemon`.
- Module CPU in descriptors stays in phone-core units; see the CPU rule in `CLAUDE.md`.
