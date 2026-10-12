# Task: RV1, the core of "Space 3D": our own FDN reverb that beats Room, measured against RV0's bar. Sol `xhigh`, clone `../cs-rv1`

You are a DSP implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-rv1` (branch `codex/rv1`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap. Write your report only to the `-o` file.

## Read only this

- **The bar to beat:** `LABS.md` §74 (RV0): the six reverbs measured, the method (envelope spread, max-to-median tail bin ratio for ringing, 30–160 Hz share for mud, whole-tail L/R correlation, RT60 from the wet tail's −5 to −35 dB regression), and "The RV1 bar".
- **The base:** `packages/synth-dsp/dsp/room.dsp` (our own 8-line FDN, Hadamard mixing, input diffusers, separated taps; all code ours, helpers STK-4.3). Write the new module from it; never port Greyhole, Dattorro or any GPL code (IEM, Dragonfly, Surge, Faust `vital_rev`/`kb_rom_rev1`).
- **The design:** `docs/synth/research/space3d-reverb-2026-10-12.md` ("The recommended architecture", the parameter table, the staged build: this is the MVP stage).
- **RV0's measuring tools:** `packages/synth-dsp/spikes/rv0/audition-rv0.ts` and `bench-rv0.ts` (outside the build; copy what you need into `packages/synth-dsp/scripts/audition-rv1.ts` and `bench-rv1.ts`).
- **The Faust rules (`CLAUDE.md`):** `sq()` not `x*x`; no JS math imports outside the allow-list (`scripts/facts.ts` `IMPORT_ALLOW`): coefficients at control rate; every continuous control glides; no denormals or NaN, including a 60 s tail into silence.
- **CPU in phone units:** measure the module and `proeq` on this PC, write `new_pc × 4.335 / proeq_pc` into the descriptor, restore every other module's descriptor, and log the PC numbers in LABS (never PC numbers in descriptors).
- **A new module's loose ends:** a layout (`packages/plugin-ui/src/layouts/effects.ts` and `LAYOUTS`), a `FACES` entry (`packages/plugin-ui/src/manifest.ts`, `auto(...)`), and at least 4 factory presets (`apps/web/scripts/make-presets.mjs`, then run it).

## The module: `space3d`, version 0.1.0, an effect ("Space 3D")

Parameter names are plugin IDs forever; use exactly these (ranges from the research table where given):
`predelay` (0–500 ms; `predelay_sync` 0 free or a note value as in `modfx.lib`'s sync list, read with the host `bpm`), `decay` (0.2–30 s), `size` (0.5–2), `low_mult` and `high_mult` (0.25–2, decay multipliers below and above `crossover`), `crossover` (200–4000 Hz), `diffusion` (0–1), `mod_depth` (0–1) and `mod_rate` (0.05–3 Hz), `width` (0–2), `mono_low` (20–300 Hz: below it the wet is mono), `low_cut` and `high_cut` (on the wet path), `freeze` (0/1: loop gain 1, input muted, no click either way), `duck` (0–1: the dry input ducks the tail) and `duck_release` (0.05–2 s), `wet`, `level`. Host-written `bpm` hidden.

**Inside:**
- 4 input allpass diffusers (lightly modulated, scaled by `diffusion`);
- 8 delay lines with mutually prime lengths scaled by `size`, **Householder** feedback mixing (or Hadamard if you measure it better: say which and why);
- per-line **two-band decay**: a crossover filter in each line's loop with gains from `decay × low_mult` and `decay × high_mult` (the standard per-line T60 formula), so the decay is per band;
- **slow random delay modulation** (`mod_depth`, `mod_rate`) per line, smooth (no chorusing at defaults), to break modal ringing;
- stereo taps decorrelated (different lines and signs per side), `width` by mid/side, `mono_low` crossover on the wet;
- freeze and duck as above.

## The task

1. `packages/synth-dsp/dsp/space3d.dsp` and its facts; built with `npm run build -w packages/synth-dsp`.
2. **Measure against the bar** with RV0's method on RV0's sources (the four-bar loop and the lead stab, wet on a send mixed at −12 dB, loudness-matched to Zita within 0.5 LU): presets "short room" (target RT60 1.2 s) and "big psy space" (8 s). Report RT60, ringing flag, mud share, correlation and CPU next to Room, Zita and Space from LABS §74. **Iterate until it meets the bar** (decays within 20 %, CPU under 3 % phone, correlation below 0.2, ringing and mud better than Room), or say exactly which line of the bar it misses and why.
3. Renders for the user's ear into `../cs-rv1/auditions/` (not committed): both presets on the loop and the stab, the same through Room and Zita, a bypassed reference, a freeze demo (freeze on bar 3), and a duck demo. Loudness-matched.
4. Layout, manifest, 5 presets (short room, plate-like, big psy space, huge FX tail, ducked lead space), the add-effect lists pick it up automatically.
5. Tests (`packages/synth-dsp/test/space3d.test.ts`, offline engine like `test/modfx.test.ts`): bounded output and no NaN or subnormal over a 60 s tail, freeze holds the level without growth and releases without a click, `decay` and `size` change RT60 in the right direction (never pin the measured numbers), `wet` 0 is the dry signal, the duck lowers the tail while the input plays.
6. `LABS.md`: one new section with the comparison table and the CPU.

## Gates

`npm run typecheck`, `npm run build -w packages/synth-dsp`, `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`, `npm run build`, and the licence audit (`node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`). Never the whole suite, never `flock`, no browser, no process left running.

## Report

Parts 1–6: Done, Blocked or Cancelled. The commits. The comparison table and whether each line of the bar is met. The parameter list. Cite `path:line`.
