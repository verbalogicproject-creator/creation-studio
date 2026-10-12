# Task: WT0, the wavetable oscillator spike (a native engine unit), Sol `xhigh`, clone `../cs-wt0`

You are a DSP implementation worker on Creation Studio, a private psytrance DAW with a shared-memory engine. Its render Worker runs native TypeScript units beside Faust WASM units.
- **Where:** work only in `../cs-wt0` (branch `codex/wt0`).
- **Commits:** Codex can't commit: leave the work uncommitted and list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap.

## Read only this

- `docs/synth/plans/wavetable-psyfx-2026-10-12.md`: the WT0 row and the decisions table.
- `packages/synth/src/engine/samplesynth.ts`: a native polyphonic unit (voices, `render`, parameters), the pattern to follow. Also `packages/synth/src/engine/core.ts` lines 17–40, 100 and 217 (how native units are declared and run) and `BLOCK` (128 frames).
- `packages/synth-dsp/scripts/bench-modules.ts` and `native.ts`: how module CPU is measured, and how numbers become phone-core units (`CLAUDE.md`: `new_pc × 4.335 / proeq_pc`).
- `LABS.md` §18–§25 (the engine and click-free parameters) and §66 (graph), skimmed for the rules.

## The task: a standalone spike, not wired into the compiler yet

**1. `packages/synth/src/engine/wt.ts`:**
- `buildMips(frames: Float32Array[], sampleRate)`: a table is up to 256 frames of 2048 samples. Per octave, band-limit each frame by a real FFT: keep only the harmonics below Nyquist for the highest note that uses the mip; about 10 mips, from 20 Hz to Nyquist. Return a compact structure (one `Float32Array` per mip, frames stacked).
- A `WtVoice`:
  - phase and pitch, with glide;
  - frame position 0..1 (cubic Hermite within a frame, linear between frames), smoothed so position sweeps never click;
  - mip chosen by pitch, crossfaded between neighbouring mips over a quarter octave to avoid steps;
  - the **warp modes**: none, bend (phase power curve), sync (hard sync to a virtual master at a ratio), PWM-style (phase squash), mirror, FM (from an input buffer, through-zero), quantise (frame steps).
- **Unison:** up to 8 copies per voice with detune (cents), stereo spread and random start phase, mixed with equal-power gain.
- **Table generators** for tests and the factory set:
  - `tableFromHarmonics(fn)`;
  - `morphTable(a, b, frames)`;
  - basic analog: saw to square to triangle to sine;
  - a formant sweep from the Vowel's formant data (`packages/synth/src/vowels.ts`).

**2. Tests** (`packages/synth/test/wt.test.ts`):
- a saw table at 1 kHz versus 10 kHz: the 10 kHz render has no folded partial above −80 dB relative to the fundamental;
- the position sweep is continuous (no step larger than a tiny bound between blocks);
- every warp mode is finite and bounded, with no NaN or denormal;
- unison of 1 equals the plain voice;
- mip crossfades leave no discontinuity.
- Never pin measured numbers.

**3. The measurement** (`packages/synth/scripts/bench-wt.ts`):
- the cost per 128-frame block for 8 voices × 1, 4 and 8 unison, cubic, warp off and bend;
- printed as % of a block, and in phone units using the bench's Pro EQ reference (`bench-modules.ts`).
- **Decide:** is TypeScript within budget (8 voices × 4 unison at most about the FM synth's cost, which is in its `descriptor.json` `cpu`)? If not, say what WASM would need.
- Write the numbers in a short `docs/synth/research/wt0-spike.md`, with numbers and the go or no-go.

## Files you own

`packages/synth/src/engine/wt.ts`, `packages/synth/test/wt.test.ts`, `packages/synth/scripts/bench-wt.ts`, `docs/synth/research/wt0-spike.md`. Nothing in `schema/**`, `commands.ts`, `validate.ts` or `compile.ts`.

## Gates

`npm run typecheck`, `npx vitest run packages/synth/test/wt.test.ts`, and the bench run. Never the whole suite, never `flock`, no browser. Follow `docs/workers/rules.txt`.

## Report

- Parts 1–3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The numbers table and the go or no-go.
- Cite `path:line`.
