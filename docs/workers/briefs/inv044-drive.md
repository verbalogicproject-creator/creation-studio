# Task: INV-044, a Drive insert (saturation with character), from published methods. Sol `high`, clone `../cs-drive`

You are a DSP worker on Creation Studio, a private psytrance DAW (Faust modules compiled to WASM in a shared-memory engine). Read `docs/reviews/docs-inventory.md` INV-044 and INV-043 (more effects; drive exists only inside Acid and Psy Bass), how FX0 built its four effects (LABS §70, `packages/synth-dsp/dsp/modfx.lib`, the descriptor facts and presets they shipped), and `CLAUDE.md`'s DSP rules (CPU in phone units beside Pro EQ in the same session; `x*x` → `sq()`; the JS math import allow-list; parameter names are plugin IDs; a new parameter has a layout place or is hidden; licences recorded).
- **Where:** only `../cs-drive` (branch `codex/drive`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **`drive` (0.1.0), an effect insert:** modes Soft (tanh-like), Tube (asymmetric, even harmonics), Tape (soft knee with a gentle high loss), Hard (clip), Fold (wave folder) and Bit (bit depth and rate reduction); `drive` (dB), `tone` (a tilt after the shaper), `bias` (asymmetry), `mix`, `output` (dB, auto-gain optional with `auto`), and a pre and post filter pair (`low_cut`, `high_cut`) so drive can be applied to the mids only. Antialiasing: 2x oversampling for the shaping modes, or ADAA (first order) where it measures better; report which and why.
2. **Quality gates:** exact dry at mix 0; aliasing measured (a 5 kHz sine at full drive: folded partials below −60 dB with the chosen method); no NaN or denormals over 60 s at extremes; click-free mode switching; CPU per mode in phone units (target under 1.5 %).
3. **Integration:** descriptor facts, the layout map (`packages/plugin-ui/src/layouts/`), the module in the effect catalogue (the desk's browser lists effects from descriptors; check), six factory presets (Warm, Tube push, Tape glue, Crunch, Fold growl, Lo-fi) auditioned soloed on a bass and a lead against bypass and measured (loudness and difference), never by ear alone.
4. **Licences:** write from published methods (Parker and Esqueda's ADAA papers, standard waveshapers); never GPL code; record the module's licence.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth-dsp/dsp/{psyfx,profilter}*` (other lanes); never `packages/synth/src/host/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp`; `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`; `npm run build`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`; `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` and `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` once at the end. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; the antialiasing choice with its numbers; CPU per mode; preset measurements and audition paths; the commits; `path:line` cites.
