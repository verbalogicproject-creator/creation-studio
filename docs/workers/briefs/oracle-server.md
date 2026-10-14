# Task: Oracle C2, lane F (server pipeline). Sol `high`, clone `../cs-oracle-server`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-server` (branch `codex/oracle-server`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first (all Oracle lanes)
- CLAUDE.md, HANDOFF.md, and `docs/synth/plans/oracle-2026-10-13.md` (the user's binding decisions, "Architecture", "Cycle 2").
- The C2 foundation (coordinator, 2026-10-14): `packages/synth/src/schema/oracle.ts` (the grid: rows, cells, scenes, quantize, keys), `song.oracle`, the collections `oracle`, `oracle/<id>/cells|rows|scenes` and the command `commit_oracle_take` in `commands.ts`, the Oracle rules in `validate.ts`, `engine/oracle.ts` (a silent stub unit), `apps/web/public/wam/oracle/descriptor.json` (parameter IDs are final: never rename), tests `packages/synth/test/oracle-schema.test.ts`.
- Never change `schema/**`, `commands.ts`, `validate.ts` or the descriptor's parameter IDs: if you need a schema change, report it.
- C1 server pieces to reuse: `apps/server/src/{gpu,stems,groove}.ts`, the broker `packages/gpu/src/{broker,models,jobs,fake}.ts` (tests use `fake.ts`), `packages/gpu/python/ace_server.py` (tasks `text2music`, `cover`, `repaint`, `complete`), `packages/core/src/{library,localgen}.ts` (sources `local-model`, `stems`, $0 ledger rows, `meta.provenance`), `packages/analysis/src/dsp.ts` (`analyseTempo`, `analyseKey`), Signalsmith use in `packages/synth/src/engine/stretch.ts`, `apps/server/src/origin-guard.ts`.

## The task
1. **`POST /api/oracle/:song/cells`** with recipes (free engines only: `ace-turbo`, `ace-base`, `minimax`, `own`). Lyria gets a 422 naming the click path (the existing estimate and `generateSmart`). Returns job ids; `GET /api/oracle/jobs/:id` reads state (GETs read only). The server never writes the song: the page commits cells quietly.
2. **`packages/prompt/src/oracle.ts`** (pure): recipe → prompt (row role, song bpm and key, knobs energy/darkness/density, strict "no vocals" for instrument rows; a quote's strict voice-only prompt for C3 can be a stub).
3. **The gate** `packages/analysis/src/gate.ts`: measured bpm and key (DSP, never a model) → verdict. Speech: `skipped`. Unpitched: key ignored. Key within ±2 semitones: `transposed`. Tempo match or close, including half or double: `stretched`. Otherwise `rejected`. A rejected ACE cell is retried once with a new seed; Lyria never.
4. **Conform** baked server-side with Signalsmith (`packages/synth/src/node/conform.ts`): the cell plays at tape rate in the song; record `gate.conformedAt` so a tempo or key change marks it stale (as freeze does).
5. **Seamless loops:** ask for N+1 bars, cut N, crossfade the extra head into the seam; return `srcIn`, `srcOut`, `lengthBeats`.
6. **Stems right after the gate** (Demucs via the broker); `nodrums` pre-summed. A job's result carries everything a cell needs (`asset`, `raw`, `stems`, `gate`, `root` when pitched) as the schema's shapes.
7. Provenance on every asset (engine, version, weights, licence, `termsCheckedOn`, seed, recipe; `releaseCheck` for MiniMax), `parentIds` for children.

## Tests
With `fake.ts` and canned WAVs: the route refuses Lyria and malformed recipes and passes the Origin guard; gate verdicts from injected measurements (never measured numbers in assertions); conform staleness; loop seam lengths; stems attached; one ACE retry on reject; provenance fields.

## Rules
- **Files you own:** `apps/server/src/oracle.ts` (+ one mount line in `app.ts`), `packages/analysis/src/gate.ts` (+ exports), `packages/synth/src/node/conform.ts`, `packages/prompt/src/oracle.ts`, tests, a LABS section, `docs/workers/reports/oracle-server.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, the engine, `apps/web/**`, the Python helpers (coordinator only: report what you need from them). No GPU, no browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; focused tests of your files plus `apps/server` tests that touch routes and `test/boundaries.test.ts`. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/oracle-server.md`: Done or Blocked per part, the commits, gate numbers, the route contract for the web lane.
