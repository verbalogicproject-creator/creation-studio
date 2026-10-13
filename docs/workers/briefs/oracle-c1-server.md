# Task: Split stems and Groove capture on the server, CLI and MCP (Oracle C1, lane C)

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-server` (branch `codex/oracle-server`). Codex cannot commit: leave the work uncommitted and list
the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
CLAUDE.md, HANDOFF.md, `docs/synth/plans/oracle-2026-10-13.md` (the plan: "GPU service", "Providers, ledger, provenance",
cycle 1), `packages/gpu/src/protocol.ts` (the `GpuBroker` interface you call: lane A builds the real broker in parallel),
`packages/core/src/library.ts` (`addAsset`, the new `local-model` and `stems` sources), `packages/core/src/local.ts` and
`ledger.ts` (`record`), `apps/server/src/render-jobs.ts` and `apps/server/src/jobs.ts` (route and SSE patterns),
`apps/server/src/samples.ts` (`ensureWav`), `packages/analysis/src/{python.ts,listen/musical.ts}` (`toMidi`, `fineOnsets`),
`packages/synth/src/midi/drums.ts` (`GM_DRUM_MAP`), `packages/mcp/src/index.ts` (`LIVE_URL` tools).

## The task
1. **`apps/server/src/gpu.ts`:** the server's single broker.
   - `gpuBroker()` returns `idleBroker()` from `@creation-studio/gpu` until the coordinator swaps in `createBroker` after lane A merges. Write it so the swap is one line, and let tests inject any `GpuBroker`.
   - Routes, mounted in `app.ts` behind the existing guard. GETs only read; everything that starts or stops work is a POST:

     | Route | Does |
     |---|---|
     | `GET /api/gpu/status` | `GpuStatus` |
     | `GET /api/gpu/jobs/:id` | One job |
     | `GET /api/gpu/events` | SSE of job changes from `onJob` |
     | `POST /api/gpu/jobs/:id/cancel` | Cancel a job |
     | `POST /api/gpu/pause` `{on}` | Pause or resume loads |
     | `POST /api/gpu/release` | Unload now |
2. **`apps/server/src/stems.ts`:** `POST /api/gpu/stems {asset, two?: "vocals"}`.
   - Resolve the asset to a WAV path with `ensureWav`, then submit `{task:"stems", src}` with `tag {asset}`.
   - When the job is `done`, ingest each file with `addAsset({source:"stems", kind:"derived", parentIds:[asset], model:"htdemucs_ft", title:"<parent title> · <Stem>", meta:{stem, provenance:{engine:"demucs", model:"htdemucs_ft", licence:"MIT", termsCheckedOn:"2026-10-13", gpuSeconds}}})`.
   - Write a $0 ledger row through a new `packages/core/src/localgen.ts` `recordLocal({engine, task, assetId, gpuSeconds, audioSeconds})`.
   - Cache: the same parent asset (content hash) plus model returns the existing stems without a job. Look them up through the stems' `meta.stemsOf`.
   - `GET /api/gpu/stems/:job` returns `{status, stems:{drums,bass,other,vocals|no_vocals: AssetRef}}`, ready for the page's `place_stems` command (`packages/synth/src/commands.ts`).
3. **Groove capture:** `packages/analysis/src/groove.ts` (exported from the analysis index) and `POST /api/groove {asset, part:"drums"|"bass", bpm, startSeconds?}` in `apps/server/src/groove.ts`.
   - **Drums:**
     - `fineOnsets` gives the onsets.
     - Each onset gets a class from band energies in a short window after it: kick (low band dominant), snare or clap (mid and noise), hat (high).
     - Snap to the 1/16 grid at `bpm`, with velocity from the onset strength.
     - Output `{notes:[{pitch, beat, velocity}]}` with GM pitches from `GM_DRUM_MAP` (kick 36, snare 38, closed hat 42), so the page maps them onto the user's Drum Kit pads.
   - **Bass:**
     - `toMidi` (Basic Pitch).
     - Then a mono cleanup: one note per 1/16 step, keeping the strongest; fold into MIDI 28–52; drop notes under 1/32.
     - Output `{notes:[{pitch, beat, duration, velocity}]}`.
     - When Basic Pitch is missing, return its existing clear message.
   - The route returns notes only. The page commits them (song edits stay client-side).
4. **`packages/core/src/local.ts`:** add `setLocalGate(acquire: () => Promise<() => void>)`.
   - `localChat` waits on it before calling llama.cpp and releases after.
   - While it waits, `localHealth` reports `busy` with the reason.
   - The default gate is a no-op, so nothing changes until the server installs `gpuBroker().acquire("qwen")`. Install it in `gpu.ts`.
5. **CLI** (`packages/cli/src/gpu-tools.ts`, registered in `index.ts`), through the server's HTTP routes:
   - `studio gpu status|pause|resume|release`;
   - `studio stems <asset> [--two vocals]`, which waits and prints the stem ids;
   - `studio groove <asset> --part drums|bass --bpm N`.
6. **MCP:** `split_stems {asset, two?}` and `groove_capture {asset, part, bpm}` through `LIVE_URL`. Both free; say so in their descriptions.

## Rules
- **Files you own:** `apps/server/src/{gpu,stems,groove}.ts`, the mount lines in `apps/server/src/app.ts`, `apps/server/test/{gpu,stems,groove}.test.ts`, `packages/analysis/src/groove.ts` plus one export line in `packages/analysis/src/index.ts`, `packages/analysis/test/groove.test.ts`, `packages/core/src/{localgen.ts,local.ts}` plus its test, `packages/cli/src/gpu-tools.ts` plus its registration line, the two tools in `packages/mcp/src/index.ts`, `docs/workers/reports/oracle-c1-server.md`.
- **Not yours:** `packages/gpu/**` (lane A), the schema, `commands.ts` and `validate.ts`. If you need a change there, stop and describe it.
- **Tests use a fake `GpuBroker`** that completes jobs with fixture WAVs. Never the GPU, never Python models, never a browser, never the network, never spend.
- **Groove tests use synthetic fixtures:** kick, snare and hat bursts at known beats. They assert classes and grid steps, never measured levels.
- **Quality:** no broad try/catch, no success-shaped fallbacks, no silent early returns, no `as any`. An error says what to do.

## Gates
- `npm run typecheck`.
- Focused tests: `npx vitest run apps/server/test/{gpu,stems,groove}.test.ts packages/analysis/test/groove.test.ts packages/core test/boundaries.test.ts`.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/oracle-c1-server.md`: Done or Blocked per numbered part, the commits, files, gate numbers, and what needs the coordinator (the real broker swap, a GPU smoke test).
