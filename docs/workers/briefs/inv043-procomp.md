# Task: INV-043, a pro compressor (`procomp`), the next High-quality effect beside Pro EQ and Pro Filter. Sol `high`, clone `../cs-procomp`

You are a DSP worker on Creation Studio, a private psytrance DAW (Faust modules compiled to WASM). Read `docs/reviews/docs-inventory.md` INV-043, the existing `comp` (`packages/synth-dsp/dsp/comp.dsp`: its key input, `key_on` set by the compiler, the `reduction` meter and LABS §67's silence note), the Pro EQ and Pro Filter modules and faces as the quality bar (`packages/plugin-ui/src/proeq/`, `profilter/`, `docs/design/plugin-spec.md`), and `CLAUDE.md`'s DSP rules (CPU in phone units beside Pro EQ in the same session, and **after measuring, restore every other descriptor to its committed version**: the build rewrites them with PC numbers; `x*x` → `sq()`; the JS math allow-list; parameter names are plugin IDs; a layout place for each parameter; licences).
- **Where:** only `../cs-procomp` (branch `codex/procomp`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **`procomp` 0.1.0:** feed-forward, peak and RMS detection (a blend), soft knee, ratio 1 to 20 plus a limit mode, attack, release with an auto-release option (program-dependent, two time constants), lookahead 0 to 5 ms (reported as latency to the graph's compensation), a sidechain key input (the same port role as `comp`'s, so `set_key` works) with a detector high-pass and a listen switch, stereo link, mix (parallel), makeup with auto-gain, and the reduction as a read-only meter plus input and output level meters. Optional: three styles (Clean, Punch, Glue), which only change the detector and the knee curve.
2. **Quality:** exact dry at mix 0 (latency-compensated); no NaN or denormals over 60 s; click-free changes; the gain computer and detector tested on known signals (a step's attack and release times within 10 % of the set values; the static curve against the formula); CPU in phone units (target under 2 %); the silence rule for the meter (no reduction is reported on silence).
3. **The face** (`packages/plugin-ui/src/procomp/`) in the family: a glass with the transfer curve (input against output, the knee, the ratio, the live point), a scrolling gain-reduction history, the detector and sidechain controls, registered like Pro EQ and Pro Filter; the layout map places every parameter.
4. **Presets:** six (Bus glue, Drum punch, Bass sidechain duck keyed from the kick, Vocal-style leveler, Limiter safety, Parallel smash), auditioned soloed against bypass and measured (loudness, crest factor, reduction), never by ear alone.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never other modules' DSP (`psyfx*`, `profilter*`, `drive*`, `comp.dsp`); never `packages/synth/src/host/**`, `packages/synth/src/engine/compile.ts` (another lane); no network, no spend, no browser.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp` (then restore every descriptor except `procomp`'s with `git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json`, and say so); `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`; `npm run build`; the licence audit; `UPDATE_SAG_SURFACE=1` and `UPDATE_SURFACE_GRAPH=1` once at the end. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; measured attack and release against the set values; CPU; preset measurements; the commits; `path:line` cites.
