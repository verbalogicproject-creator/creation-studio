# Task: Psy FX CPU optimisation (8.4 % of a phone core per voice, about 34 % for four voices) without changing its sound. Sol `high`, clone `../cs-fxopt`

You are a DSP worker on Creation Studio, a private psytrance DAW (Faust modules compiled to WASM, a shared-memory engine). Read LABS §73 (FX1: Psy FX's cost, its stage probes and `audition-psyfx.ts --cpu --stages`), §83 (FX2's sequencer cost), the CPU rule in `CLAUDE.md` (phone-core units: measure on the PC with `measure.ts` beside Pro EQ in the same session, write `new_pc × 4.335 / proeq_pc`, never leave PC numbers in descriptors), and the Faust gotchas (`x*x` → `sq()`; the build fails on JS math imports off its allow-list).
- **Where:** only `../cs-fxopt` (branch `codex/fxopt`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **Profile first:** run the stage probes; list each stage's share (sources, curves, filter, the five effects, LFOs, the sequencer, the sub) and the math imports per block (`count-imports.ts psyfx`).
2. **Cut the cost, keeping the sound:** candidates to try, keep only what measures: control-rate computation of the per-note curves and the sequencer values (with smoothing) instead of audio rate; skipping each effect stage entirely when its amount and depth are zero (Faust `select2` still computes both sides: restructure with gated sub-blocks or an amount-zero bypass that genuinely avoids work); cheaper oscillator or noise paths; sharing coefficient computation across voices; removing any `pow`/`exp` per sample.
3. **Prove the sound is unchanged:** render every FX4 Sound's audition and the existing goldens before and after (`packages/synth-dsp/test/goldens/`, `audition-psyfx.ts`); the difference signal must be at least 60 dB below the signal for each (report the table), or explain the change and its audibility for any that is not, and never update a golden without saying why (`UPDATE_GOLDENS=1` only on purpose).
4. **CPU:** the new phone-unit number in the descriptor, the PC numbers and method in LABS, the per-stage table before and after.
5. **Gates:** no NaN or denormals over a 60 s tail, the licence audit, the DSP build.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/**` (FX3 is building the face); never the Sounds' data (`apps/web/public/sounds/**`). No network, no spend. Parameter names are plugin IDs: never rename one.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp`; `npx vitest run packages/synth-dsp packages/synth/test/psyfxseq.test.ts packages/synth/test/core.test.ts`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; CPU before and after (phone units); the difference table; the commits; `path:line` cites.
