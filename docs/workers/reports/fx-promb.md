# FX wave lane C: Pro Multiband (`promb` 0.1.0), Sonnet, clone `../cs-fx-promb`, branch `sonnet/fx-promb`

## Parts

| Part | Status | Where |
|---|---|---|
| 1. DSP and descriptor (45 parameters, hidden meters, OTT mode, sub-safe default, upward floor, soft ceiling) | Done | `packages/synth-dsp/dsp/promb.dsp`, `apps/web/public/wam/promb/` |
| 2. Quality bar (all ten of research 5.7, plus parallel-mix flatness and mix-from-zero) | Done | `packages/synth-dsp/test/promb.test.ts` (17 tests), `test/promb-fixture.ts` |
| 3. Face (spectrum glass, two crossover handles, band washes with gain caps, three strips with S/B latches and gain columns, Pro/OTT views) | Done (no browser check) | `packages/plugin-ui/src/promb/`, test `packages/plugin-ui/test/promb-face.test.tsx` |
| 4. Presets (9) and auditions | Done | `apps/web/public/presets/promb/*.json`, `packages/synth-dsp/scripts/audition-promb.ts` |
| Full layout | Done | `packages/plugin-ui/src/layouts/promb.ts` |
| CPU in phone-core units | Done | `scripts/measure-promb.ts`, `descriptor.cpu` |
| Licence record | Done | `scripts/licence.ts` `LICENCE_EXTRAS.promb`; sellable audit OK |
| LABS section 105 | Done | `LABS.md` |
| `PRESETS_NOT_YET` | Done (promb removed) | `packages/plugin-ui/src/gates.ts:13` |
| `FX_WAVE_STUBS` | Left alone as told. **promb passes the cost bounds**: with it removed the four "has a measured cost" tests pass (cpu 4.683, 0.05 to 25 %). |

## Measurements

- **Flatness**, every band neutral, 20 Hz to 20 kHz: worst 0.0028 dB (xover 40/12000 and 40/1000), 0.0020 dB defaults, 0.0002 dB or less at 1000/1000, 1000/12000, 400/1000; same at `mix` 0.5 (dry goes through the same all-pass network). Bar was 0.1 dB.
- **Static curves**: down within 0.036 dB, up within 0.032 dB (bar 0.2).
- **Silence safety**: 60 s extreme loud then 60 s silence, both modes: finite, no subnormals (needed an output `dyn_zero` flush), no sample past the ceiling, last sample exactly 0, six meters 0. Pump on silence: pad dying into a -84 dBFS floor, strongest upward settings: with the floor the tail stays at -88.77 dBFS (the input's), without it +18 dB (-70.82 dBFS). Digital silence in gives exactly 0 out.
- **CPU**: Pro EQ 0.1.0 reference PC 2.318 %; promb PC 2.378 / 2.317 / 2.382 % (Pro / OTT / solo) = **4.45 / 4.33 / 4.46 % phone-core**; 4.455 written. Over the 2.5 % budget (accepted). Crossover trig is now in-WASM polynomial: imports are only `_expf`, `_powf`.
- **Preset loudness** (BS.1770 LU change vs the unprocessed source, synthetic programmes): Air lift +0.1, Bass tame -2.4, Glue bus -1.3, Kick punch -1.2, OTT 100 +0.2, OTT soft -0.1, Pad swell +1.5, Parallel crush +0.2, Wob squash -3.9. Psy bass ladder (neutral / OTT 50 / OTT 100): 0.0 / -2.5 / -4.4 (the sub band is only compressed).
- Audition WAVs: `auditions/promb/` (git-ignored): `<preset>.wav`, `source-*.wav`, `ladder-*.wav`, `pump-floor-on.wav`, `pump-floor-off.wav`, `measurements.json`, `cpu.json`.

## Commits (in `../cs-fx-promb`)

1. Pro Multiband DSP (dsp, tests, fixture, facts allow-list reasons).
2. OTT make-up, tuned OTT constants, the all-pass dry for the parallel mix, nine presets, the audition script.
3. The face, layout, manifest `custom(...)`, presets gate, face tests.
4. CPU script and descriptor cpu, licence record, LABS 105, this report, regenerated surface files.

## Decisions and deviations for the coordinator

- **Registration line is in `apps/web/src/desk/windows/plugins.tsx`** (where all `registerFace` calls live; `faces.tsx` only holds the registry), plus its `promb.css` import. `packages/plugin-ui/package.json` gained the two exports (`./promb`, `./promb.css`). Both outside the brief's list; unavoidable.
- **`packages/plugin-ui/test/faces.test.tsx`** edited (the custom-face list gained `promb`, and `CUSTOM` gained `ProMbFace`). The other three lanes will touch the same two lines: a merge conflict to resolve by taking all.
- **`apps/web/public/presets/index.json` not touched.** `apps/web/src/pages/Synth/presets.test.ts` "the index exactly matches all files" fails in the clone until you regenerate the index (I checked it passes with promb's nine entries added to a temporary index, then restored the file).
- Preset tags are from the schema's enum (no `ott` tag exists).
- **Pro view vs OTT view**: the macros are inert in Pro; in OTT the band threshold, ratio, up threshold, up ratio, attack and release are inert (dimmed on the face, never removed); band gain, solo, bypass, knee, link, in, out and mix work in both. OTT adds make-up scaled by `depth` (5/7.5/7.5 dB), so `depth` 0 is exactly neutral.
- Meters: `gr_*` are in dB (positive reduced), not 1-gain; `reduction` follows the 1-gain contract.
- `mix` blends against the input through the same all-pass (not the raw input) so a blend does not comb; at a settled `mix` 0 the output is the raw input, bit-exact.
- `IMPORT_ALLOW.promb` has `_expf` and `_powf` only; promb has its own LR4 split (`mb_*`) with polynomial sin/cos, `xover.lib` untouched.

## Gates

`npm run typecheck` clean. `npm run build` clean. `npx vitest run packages/synth-dsp/test/promb.test.ts` 17/17; `packages/plugin-ui` all pass (24 files, 548 tests with the temporary index); `packages/synth-dsp/test/facts.test.ts` passes (and promb passes its cost tests with the stub skip removed); licence audit (sellable) OK; SAG surface and surface graph regenerated. No process left running.

## Needs a browser (coordinator)

The face in Chrome: glass height and spectrum painting (the pre/post taps), dragging both crossover handles (pointer capture, Shift fine, double-click reset, arrow keys), the gain caps over the washes and the gain columns moving with audio, Pro/OTT dimming, face fit in the window (the face is 960 wide), tint, the two meters, cabling `reduction` to a target. Also listen to `auditions/promb/*.wav`: the OTT constants are tuned on synthetic programmes only.

## Not verified

A phone measurement (the CPU is the Pro EQ-calibrated estimate); real music; the face's look; hosting in a VST webview; the 44.1 kHz behaviour beyond the attack/release test; sample-rate dependence of the RMS windows (set in ms) at other rates.

## Follow-up: per-band overdrive (promb 0.2.0)

- **Done**: DSP (`dsp/promb.dsp`, imports `drive.lib`), 10 appended parameters (`b1_/b2_/b3_drive`, `_drive_type`, `_drive_mix`, `drive_mids`), 22 DSP tests (5 new), layout, face rows (a Drive row per strip: knob, type segments, mix; the sub's row dimmed with "Keep the sub clean" hint, still usable; OTT view dims the mids/highs drive and shows `drive_mids`), presets "Mid crush" and "Growl squash" (module version 0.2.0), audition pairs with a drive-0 version, aliasing probe `scripts/probe-promb-drive.ts`, CPU calibrated, LABS 105 extended, surfaces regenerated.
- **Bit-identity**: passes against the committed 0.1.0 wasm (`test/fixtures/promb-pre-drive/`), eight parameter sets; needs the `x + amt*(wet-x)` form (no `select2`); -0 input becomes +0.
- **Aliasing** (peak folded partial, 5 kHz tone in the high band, +24 dB): Soft -19.1, Tube -18.9, Tape -33.6, Hard -18.9, Fold -12.1 dBc; +12 dB: -38.9, -30.4, -58.8, -33.7, -20.2. No oversampling, as asked.
- **CPU**: idle drive now sleeps behind one `control(gate)`: 5.51 % phone-core at drive 0 (was 5.77 %; 0.1.0 measures about 4.6 % side by side), worst 7.49 % (Tape on all bands) written to the descriptor. The residual ~0.8 is the amount glide and blend around the shaper, not the shapers.
- **Preset loudness**: Mid crush -1.3 LU vs bypass (drive adds +2.0), Growl squash -3.4 LU (drive adds +0.9).
- Browser: the new Drive rows (layout in a 960 px strip, the sub dim and hint).
- `presets/index.json` untouched: add `mid-crush` and `growl-squash`.
