# Task: INV-035, a Hats and Perc synth (`perc`): synthesized hats, shakers, rides, claps, snares and toms for psytrance. Sol `high`, clone `../cs-perc`

You are a DSP worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/docs-inventory.md` INV-035 (M11 expansion instruments), the Kick instrument (`packages/synth-dsp/dsp/kick.dsp`, its face in `packages/plugin-ui/src/instruments/kick/`) as the pattern for a percussive synth and face, the Drum Kit (pads, pad outputs), LABS on the Kick and the Drum Kit, and `CLAUDE.md`'s DSP rules (CPU in phone units against the **Pro EQ 0.1.0 reference build** `packages/synth-dsp/test/fixtures/proeq-v0.1.0.dsp`; after the DSP build restore every other module's descriptor with `git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json`; `x*x` → `sq()`; the JS math allow-list; parameter names are plugin IDs; a layout place for each parameter; licences).
- **Where:** only `../cs-perc` (branch `codex/perc`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## The task

1. **`perc` 0.1.0, an instrument** with voices for fast hats (polyphony 4, choke groups so an open hat is cut by a closed one): models Hat (six square oscillators at inharmonic ratios, the classic metallic bank, through band-pass and high-pass), Noise hat and shaker (filtered noise with a tight envelope), Ride and bell (the metallic bank with a longer, bell-weighted envelope), Clap (multiple noise bursts then a tail), Snare (a tuned body plus noise), Tom (a pitched sine with a pitch drop). Parameters: model, tune, decay, tone (the filter), metal (the oscillator spread), snap (the transient), noise mix, choke group, pan spread, level; velocity to level and tone; `bpm` host-written for tempo-locked decays (like Psy Bass's 1/16 rule, optional).
2. **Quality:** no clicks on retrigger or choke (envelopes from the current level); no NaN or denormals over 60 s; aliasing of the square bank kept under control (PolyBLEP squares or oversampling: measure and report); CPU in phone units per voice and for 4 voices (target under 2 % for 4 voices).
3. **The face** (`packages/plugin-ui/src/instruments/perc/`), in the compact family style with tabs only if it needs them: a glass drawing the envelope and the spectrum shape of the current model, model keys as glyphs, the key strip; registered in `apps/web/src/desk/windows/plugins.tsx`; the layout map places every parameter.
4. **Sounds:** about 16 (closed hats, open hats, shakers, rides, a psy clap, snares, toms, rolling 1/16 hats with velocity), auditioned soloed in a psytrance groove (the kick soloed with them for timing), against the init patch, measured (loudness and difference within the group), never by ear alone; via `apps/web/scripts/make-sounds.mjs` in its own section (read effect versions from the descriptors as that file does).

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never other modules' DSP; never `packages/synth/src/host/**`, `packages/synth/src/engine/compile.ts`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp` (then restore the other descriptors); `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/sounds.test.tsx packages/synth/test/sound*.test.ts`; `npm run build`; the licence audit; `UPDATE_SAG_SURFACE=1` and `UPDATE_SURFACE_GRAPH=1` once at the end. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; CPU; the aliasing choice; Sound measurements and audition paths; the commits; `path:line` cites.
