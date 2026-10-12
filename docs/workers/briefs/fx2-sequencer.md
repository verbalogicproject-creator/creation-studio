# Task: FX2, the Psy FX step sequencer (16 to 64 steps, tempo-synced, swing) as a mod-matrix source. Sol `high`, clone `../cs-fx2`

You are an implementation worker on Creation Studio, a private psytrance DAW (Faust modules in a shared-memory engine with render-ahead Workers). Read `docs/synth/plans/wavetable-psyfx-2026-10-12.md` (Track FX), LABS §73 (FX1: Psy FX, its four mod slots and its CPU), §33 (modulators are deterministic functions of the song frame), and `packages/synth/src/engine/modulators.ts`.
- **Where:** only `../cs-fx2` (branch `codex/fx2`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists

`psyfx` v0.1.0 (`packages/synth-dsp/dsp/psyfx.dsp` + `psyfx.lib`, descriptor `apps/web/public/wam/psyfx/descriptor.json`): four voices; per-note curves (pitch, cutoff, amp, pan, fx_depth: start, end, bend); two LFOs; **four mod slots** (`modN_source`, `modN_dest`, `modN_amount`); `bpm` host-written; `fx_sync`. Node state: `state.params` (numbers) and `state.data` (an opaque record kept by the schema: `packages/synth/src/schema/patch.ts:11`).

## The task

1. **The pattern lives in `state.data.seq`** (no schema change): `{ steps: 16..64, rate: "1/16" | "1/8" | "1/32" | "1/8T" | "1/16T", swing: 0..0.75, lanes: { pitch: number[] (semitones, −24..24), filter: number[] (0..1), gate: number[] (0..1, 0 = rest), fx: number[] (0..1), prob: number[] (0..1) } }`. A zod parser with defaults in a new `packages/synth/src/engine/psyfxseq.ts`; invalid or missing data falls back to an empty pattern, never throws in the engine.
2. **Deterministic evaluation:** `seqAt(pattern, songBeat, bpm, seed)` returns the step values at that beat; swing delays odd steps; probability uses a seeded hash of (node address, bar, step), so a fresh engine at beat 8 equals playing to beat 8 (the §33 contract), at any chunk size. No `Math.random`, no clock.
3. **Into the voice:** add `seq` as a mod-matrix source in `psyfx.dsp` (sources gain `seq_pitch`, `seq_filter`, `seq_fx` or one `seq` with lane choice; your call, explained) driven by host-written parameters (`seq_value_*`, `hostOwned`, hidden from the face), written per block from the transport the way `bpm` is (find where `TEMPO_SYNCED` / host-written params are set: `packages/synth/src/engine/events.ts`, `host/`). Gate and prob shape note gating per step. Glide between steps where it avoids clicks (no audible zipper: test with a step change on a held note).
4. **Parameters:** `seq_on`, `seq_steps`, `seq_rate`, `seq_swing` as real params with specs (they are plugin parameter IDs: name them for good). Every new parameter gets a place in the layout map (`packages/plugin-ui/src/layouts/`) or is marked hidden, or the panel tests fail.
5. **Bridge action for the face (FX3, later):** a `seq` action on the ParamBridge adapter (`apps/web/src/pages/Synth/pluginbridge.ts`) that writes `state.data.seq` through a command envelope (one undo step per edit), and `bridge.context` exposing the current pattern read-only.
6. **DSP gates:** rebuild (`npm run build -w packages/synth-dsp`), golden render for a 16-step pattern, no NaN or denormals, CPU in phone units with Pro EQ measured in the same session (CLAUDE.md rule; log PC numbers in LABS, never leave PC numbers in descriptors), licence audit.
7. **Tests:** parser defaults and clamps; determinism (fresh at beat 8 = played to beat 8; any chunk size); swing timing; probability seeded and stable; a rest step silences; the bridge `seq` action is one undo step; no measured numbers pinned.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts` (if you need a command shape, use the existing node-data command and say so); no network, no spend; Faust `x*x` → `sq()`. Never read GPL synth source.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp`; `npx vitest run packages/synth-dsp packages/synth/test packages/plugin-ui apps/web/src/pages/Synth/pluginbridge.test.ts`; `npm run build`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`. If you change a module or preset, run `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` once at the end. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–7: Done, Blocked or Cancelled; the mod-source design choice and why; CPU before and after; an audition render path in the ignored `auditions/` folder (soloed, against the sequencer off); the commits; `path:line` cites.
