# Task: P3.4, Pro Filter Stage B+ (Comb, Formant, Phaser types; 6 dB slope; Stereo/Mid/Side; a vowel A→B morph). Sol `high`, clone `../cs-pf-b`

You are a DSP worker on Creation Studio, a private psytrance DAW (Faust modules compiled to WASM). Read `docs/reviews/implementation-plan-2026-10-11.md` (P3.4 and the Pro Filter gap analysis below Phase 3), the current `packages/synth-dsp/dsp/profilter.dsp` (v0.1.0: type, cutoff, reso, slope, drive, character, spread, mix, level), our shared libraries `mfilter.lib`, `modfx.lib` and `vowel.lib` (the build inlines a `.lib` where a `.dsp` imports it), LABS on Pro Filter and FX0, and `CLAUDE.md`'s DSP rules (CPU in phone units against Pro EQ measured in the same session; `x*x` → `sq()`; the JS math import allow-list; a parameter name is its plugin ID: never rename one; a new parameter needs a place in the layout map or is marked hidden).
- **Where:** only `../cs-pf-b` (branch `codex/pf-b`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **One version bump (0.2.0)** with descriptor versioning: existing songs and presets keep their sound (the existing `type` values and every existing parameter unchanged; new types appended).
2. **New types:** Comb (positive and negative feedback, tuned by cutoff, from `modfx.lib` or a TPT comb), Formant (sharing `vowel.lib`'s tables: the vowel picked by a new `vowel` choice, cutoff shifting the formants), Phaser (the `modfx.lib` phaser structure driven by cutoff as its centre, resonance as feedback).
3. **Slope 6 dB** added to `slope`'s choices (one-pole TPT), for LP and HP.
4. **Stereo/Mid/Side** (`stereo_mode`: Stereo, Mid, Side): the filter runs on M or S only, the other passes, encoded and decoded cleanly (unity when mix is 0).
5. **Vowel morph A→B** (`vowel_a`, `vowel_b`, `morph` 0..1), WOW2-style, for the Formant type: an interpolation of the two vowels' formant sets, click-free when moved.
6. **Gates:** golden renders for each new type (deterministic), no NaN or denormals over a 60 s tail at extreme settings, exact dry at mix 0, click-free switching between types (the existing crossfade), CPU in phone units with every type measured (target: the module stays under 3.5 % phone-equivalent at its worst type), the licence audit (write the DSP from published methods: Zavalishin TPT/ZDF, RBJ; never Surge XT or Vital code).
7. **Presets:** six new factory presets using the new types (`apps/web/scripts/` where module presets are generated; audition each soloed against a bypass and measure; never only by ear: report levels and differences). Place every new parameter in Pro Filter's layout map (`packages/plugin-ui/src/layouts/`) so the panel gates pass; the Pro Filter face itself (`packages/plugin-ui/src/profilter/`) gets the new types in its type selector and the M/S and morph controls where its layout has room (keep it within the family rules).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/synth/src/host/**` (another lane), `packages/synth-dsp/dsp/psyfx*`; never rename or reorder existing parameters or choice values; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp`; `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`; `npm run build`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`; `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` once at the end. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–7: Done, Blocked or Cancelled; CPU per type (phone units); preset measurements; audition paths; the commits; `path:line` cites.
