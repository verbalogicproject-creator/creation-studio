# Task: WT1, the Wavetable synth as an instrument (a native engine unit on WT0's oscillator), Sol `high`, clone `../cs-wt1`

You are a DSP and engine implementation worker on Creation Studio.
- **Where:** work only in `../cs-wt1` (branch `codex/wt1`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap.

## Read only this

- `docs/synth/plans/wavetable-psyfx-2026-10-12.md`: the decisions, the research section and the WT1 row.
- `docs/synth/research/wt0-spike.md` and `packages/synth/src/engine/wt.ts`: WT0, merged. Its verdict: warp off fits; **the bend warp at 4 unison is too slow in TypeScript** (about 25 % of a phone core). **Fix that first:** replace any per-sample `pow` or `exp` in the warps with a precomputed curve table or a cheap polynomial, and keep the bend shape audibly the same. **Target:** 8 voices × 4 unison with bend at most about the FM synth's cost (its `descriptor.json` `cpu`). Re-run `packages/synth/scripts/bench-wt.ts` and update the doc with the new numbers.
- How a native instrument is wired:
  - `packages/synth/src/engine/samplesynth.ts` (a native polyphonic unit: parameters, voices, `render`);
  - `packages/synth/src/engine/core.ts` (where native units are declared and run: search `samplesynth`);
  - `packages/synth/src/engine/compile.ts` (search `native === "samplesynth"`);
  - `apps/web/public/wam/samplesynth/descriptor.json` (a native module's descriptor);
  - `packages/synth-dsp/scripts/native.ts`.

## The task

**1. The `wavetable` instrument** (native: `native: "wavetable"`), version 0.1.0:
- **Two oscillators.** Each has: table (from `node.data`), position, warp mode and amount, octave, semitone and fine, level, pan, and unison (voices 1 to 8, detune, spread, blend).
- **A sub** (sine or square, octave) and **noise** (level, colour).
- **The filter:** port the zero-delay-feedback SVF (LP, HP, BP, notch) and a 4-pole ladder to TypeScript now, with cutoff, resonance, drive, key tracking and the envelope amount. FX0 builds the full "crazy" filter in Faust; the instrument adopts it later, so keep the filter behind one small interface.
- **Two ADSR envelopes:** amp, and mod.
- **Two LFOs:** sine, triangle, saw, square and sample-and-hold; rate in Hz or synced to the host-written `bpm`; phase; retrigger.
- **A mod matrix of 8 slots:** each has a source (env 2, LFO 1, LFO 2, velocity, key, mod wheel, macro 1 to 4) and a target (any continuous parameter above), with depth −1..1.
- **Voice handling:** mono and legato, glide, voices up to 8.
- **Macros 1 to 4** are parameters (`macro1`..`macro4`), so the patch bay can drive them too.
- **Parameter names are final once shipped:** pick them carefully (`osc1_pos`, `osc1_warp`, `osc1_warp_amt`, `filter_cutoff`, …). Write the descriptor (parameters with ranges, units, labels; `isInstrument: true`; `native`) in `apps/web/public/wam/wavetable/descriptor.json`.
- Every continuous parameter glides, so nothing clicks (LABS §22).
- **Tables:** `node.data.osc1Table` / `osc2Table` hold either `{ kind: "factory", id }` or `{ kind: "asset", id }`.
  - Factory tables are generated at load by `wt.ts` generators: analog (saw to square to triangle to sine), harmonic sweep, formant sweep (vowels), FM-made, digital/PWM, metallic, and 3 or 4 psy growl seeds. **About 16** in this step; WT2 adds the rest and the AKWF tables.
  - Asset tables are loaded like samples (`packages/synth/src/engine/compile.ts`'s sample id collection shows how ids reach the Worker). Leave the asset path stubbed to a clear refusal if it needs server routes: WT2 builds import.
  - Mips are built once per table in the Worker and cached.
- **Registration:** the compiler and core run it like `samplesynth`; `layouts`/`FACES`/`gates` entries in `packages/plugin-ui` (an `auto` face for now: the coordinator designs the real one); `PRESETS_NOT_YET` gets `wavetable`; `TRACK_MODULES` in `apps/web/src/pages/Synth/addtrack.ts` gets "Wavetable" (with a starter line like the Lite Synth's).
- **CPU:** measured and written into the descriptor in phone units, following the `CLAUDE.md` rule; numbers logged in `LABS.md` as a new section.

**2. Tests:**
- the engine renders a held note at the expected pitch (autocorrelation or the FFT peak);
- position and warp changes do not click (a bounded sample delta);
- the mod matrix routes LFO 1 to position (the measured frame moves);
- mono legato and glide;
- unison is stereo;
- an offline render of a 4-bar song with the new track is deterministic;
- the descriptor's parameters are all placed in a layout;
- the registry and face gates pass.
- Never pin measured numbers.

**3. An audition:** `packages/synth/scripts/audition-wt.ts` renders 6 short soloed examples (a saw lead, a moving pad via LFO to position, a formant growl via bend, a sync lead, a sub bass, a supersaw-style unison chord) to a folder given as an argument. Run it into `../cs-wt1/auditions/` (not committed), then measure their levels (the coordinator checks them too).

## Files you own

- `packages/synth/src/engine/{wt.ts, wavetable.ts}`, and `core.ts` / `compile.ts` / `index.ts` (registration only);
- `apps/web/public/wam/wavetable/**`;
- `packages/synth/scripts/{bench-wt.ts, audition-wt.ts}`;
- the `packages/plugin-ui` layout, manifest and gates entries;
- `apps/web/src/pages/Synth/addtrack.ts` (one entry);
- `LABS.md` (one section);
- tests.
- **Not** `schema/**`, `commands.ts` or `validate.ts`: if the schema needs a change, stop and describe it. `data` is already a free-form record.

## Gates

- `npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run packages/synth/test packages/plugin-ui apps/web/src/pages/Synth/{addtrack,panels,tracks}*`, `npm run bundle -w @creation-studio/synth` (the runtime bundle must be fresh), and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser.
- Follow `docs/workers/rules.txt`.

## Report

- Parts 1–3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The parameters list.
- The CPU before and after the bend fix.
- The audition levels.
- Cite `path:line`.
