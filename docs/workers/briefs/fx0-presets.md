# Task: factory presets for the four FX0 effects (Phaser, Flanger, Chorus, Shifter), auditioned and measured. Sonnet, clone `../cs-fx0-presets`

You are a Sonnet sound-design and implementation worker on Creation Studio, a private web DAW for psytrance.
- **Where:** work only in `../cs-fx0-presets` (branch `claude/fx0-presets`).
- **Commits:** commit after each part, ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push.
- **Gaps:** never stop the lane for one gap.

## Read only this

- `apps/web/scripts/make-presets.mjs`: how factory module presets are written (`apps/web/public/presets/<module>/<id>.json` and `index.json`). Copy the house style of the existing effects' presets: plain names, one-line descriptions saying where it sits in a track, tags from the fixed `PresetTag` list (`packages/synth/src/schema/preset.ts`), no artist names.
- The four modules' parameters: `apps/web/public/wam/{phaser,flanger,chorus,shifter}/descriptor.json`. Use only real names, within their ranges. The sync values are listed at the top of `packages/synth-dsp/dsp/modfx.lib`.
- `LABS.md` §70: what each effect does at its extremes, and its safety limits.
- `packages/plugin-ui/src/gates.ts` `PRESETS_NOT_YET` and `packages/plugin-ui/test/gates.test.ts`: take the four modules off the list when they each have at least 4 presets.
- **The audition rule** (the user found earlier preset auditions "all the same"):
  - solo the processed source;
  - make one bypassed reference per source;
  - measure the difference before anyone listens.
  - See how `apps/web/scripts/audition-presets.ts` solos a part by tag.

## The task

**1. Presets.** 5 or 6 per module, each one clearly different in what it does, for psytrance. For example:
- **Phaser:** a slow 1-bar sweep on pads, a fast 1/16 resonant phaser on a lead, a barber-pole-style deep sweep, a subtle stereo widener, a 12-stage "liquid" acid phaser.
- **Flanger:** a jet sweep over 2 bars, a through-zero flange for a riser, a short metallic comb with negative feedback, a gentle chorus-flange on hats.
- **Chorus:** a Juno-style dimension on pads, a wide 4-voice lead chorus, a subtle bass-safe chorus (the lows stay mono if the module allows), a seasick slow detune.
- **Shifter:** a +/- few Hz detune widener, a barber-pole rising shift with feedback, an alien ring-like shift for FX, a downward spiral.

**2. Auditions** into `../cs-fx0-presets/auditions/` (not committed). 4 bars at 145 BPM:
- each preset on the source it is meant for, soloed: the FM or acid lead for leads, a Lite Synth pad chord for pads, the hats or drums for drums;
- plus one bypassed reference per source.
- **Measure before finishing:** each file's level, and its difference from the bypassed reference and from the other presets of the same module (RMS of the sample difference, or spectral centroid and modulation depth over time).
- **Redo any preset** that is within 0.5 dB and nearly identical to the reference or to a sibling.
- Report the table.

**3. Tests:** the existing preset tests pass. `PRESETS_NOT_YET` is empty. A test checks every new preset's parameters exist and are in range, if one doesn't already cover all presets.

## Files you own

`apps/web/scripts/make-presets.mjs` (the four modules' entries), `apps/web/public/presets/{phaser,flanger,chorus,shifter}/**` and `index.json`, the audition script you extend, `packages/plugin-ui/src/gates.ts` (only `PRESETS_NOT_YET`), and the tests for them.

## Gates

`npm run typecheck`, `npx vitest run packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`, and `npm run build` at the end. Never the whole suite, never `flock`, no browser, no process left running.

## Report

- Parts 1–3: Done, Blocked or Cancelled.
- The commits.
- The measured table (file, level, difference from the reference, nearest sibling).
- The audition folder's path.
