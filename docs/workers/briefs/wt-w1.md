# Task F/W1: the Wavetable upgrade, phase 1: envelopes, the filter story, a second filter. Terra `high`, clone `../cs-wt-w1`

The user (2026-10-12) uses Xfer Serum for most sound design and wants our Wavetable to come close to Serum/Vital: "the LFOs,
macros, envelopes, modulation, connectivity, the way the filter can be linked to envelopes and LFOs". Read the research
`docs/synth/research/serum-vital-wavetable-research-2026-10-12.md` in full (its §2 is what exists; §6 the design; **§8 W1 is your
scope and acceptance**), `CLAUDE.md`, `docs/workers/rules.txt`, LABS §72 and §86, `packages/synth/src/engine/wavetable.ts`,
`wt.ts`, the descriptor `apps/web/public/wam/wavetable/descriptor.json`, the face `packages/plugin-ui/src/instruments/wavetable/` and
its layout. **Licences:** Vital is GPL-3.0: do not read or port its source; Serum is closed: features only. Write from published
methods.

## The task (research §8 W1, with §6.3's names)
1. **Subblock control interpolation first** (research §6.4): modulated controls computed every 8 samples and interpolated, to pay for
   the rest; measure the CPU change.
2. **Envelopes 3 and 4** (`env3_*`, `env4_*`: attack, hold, decay, sustain, release, `curve_a`, `curve_d`, `curve_r`, `sync`),
   per voice and per sample, as matrix sources (append to the sources list, never reorder). Curves by lookup, no per-sample `pow`.
3. **The filter story:** `filter2_*` (mode, cutoff, resonance, drive, keytrack), `filter_routing` (single, serial, parallel), per-source
   flags (`osc1_filter`, `osc2_filter`, `sub_filter`, `noise_filter`); `filter2_cutoff` as a matrix target. Filter models written by us
   (reuse our own Pro Filter / multimode maths where it fits, `packages/synth-dsp/dsp/mfilter.lib` or the native filter already in
   `wavetable.ts`).
4. **Compatibility (acceptance 1):** every old parameter keeps its name, range and default; with the new parameters at defaults, the
   factory Sounds render sample-identical to today (test against the current build). Version 0.2.0. Append only.
5. **Face:** envelopes 3/4 in the Envelopes tab, a Filter 2 section and the routing choice in the "Sub and filter" tab, the filter
   response drawing the modulated cutoff band. Only real controls, the kit, SAG ids.
6. **Quality and CPU** (research acceptance 2–5): envelope segment timing, curve 0 equals the old shape, release click-free, serial
   with a neutral second filter equals single; CPU calibrated with `packages/synth-dsp/scripts/calibrate-cpu.ts`-style measurement for
   a native unit (`measure.ts` with the Pro EQ reference), the heavy 8x4 scenario no more than +10 % over LABS §72. Three new factory
   Sounds that use env3/4 and filter 2 (a rolling bass with env 3 on the filter, a "dive" pluck with env 4 on pitch, serial LP into
   ladder), auditioned soloed and measured.

## Rules
Only `../cs-wt-w1` (branch `codex/wt-w1`). Files you own: `wavetable.ts`, a new `wtmod.ts`, the wavetable descriptor, its tests, the
wavetable face folder and layout, new Sounds in `apps/web/public/sounds/wavetable/`, an audition script, a new LABS section at the
end, a report `docs/workers/reports/wt-w1.md`. Never the schema, `commands.ts`, `validate.ts`, other engine units, other modules. No
browser, no network, no spend. Gates: typecheck, focused tests (`packages/synth/test/wavetable*`, `packages/plugin-ui`, the
wavetable face and sounds tests), `npm run build`, the licence audit; regenerate SAG then the surface graph at the end. Never the
whole suite, never `flock`, nothing left running.

## Report
Done/Blocked per part; the compatibility result; CPU before/after (cheap and heavy cases); envelope timing numbers; Sound loudness;
commits you would make ("Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>").
