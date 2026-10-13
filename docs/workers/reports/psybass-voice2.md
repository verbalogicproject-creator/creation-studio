# Psy Bass 0.4.0, super-saw and a second voice (task G)

Branch `sonnet/psybass-voice2`. Full detail in LABS section 107.

| Part | Status | Where |
|---|---|---|
| 1 Super-saw (`supersaw`, `super_detune`, `super_voices`) | Done | `packages/synth-dsp/dsp/psybass.dsp` |
| 2 Second voice (`v2_*`, own filter, same filter envelope, sleeps when off) | Done (sleep is control-rate: ~+20% default CPU, see LABS 107) | same |
| 3 Bit-identity with the committed 0.3.0 wasm | Done: byte-identical for the default, every old Sound, free/driven/pulse sets and with dormant parameters moved | `packages/synth-dsp/test/psybass.test.ts`, fixture `test/fixtures/psybass-v0.3.0/` |
| 4 Quality tests, CPU calibrated | Done | tests above; `calibrate-cpu.ts` |
| 5 Face and layout | Done (browser check pending) | `packages/plugin-ui/src/instruments/psybass/`, `layouts/instruments.ts` |
| 6 Four factory Sounds, audition and loudness | Done | `apps/web/scripts/make-sounds.mjs`, `packages/synth-dsp/scripts/audition-psybass-v2.ts` |

CPU (phone-core %): default 0.846, super-saw 7 voices 1.143, second voice 1.340, both 1.927 (descriptor).
Sounds: all four at -20.20 LUFS like Rolling (link) on the same line.

Needs a browser: the Waveform segment and Voice 2 plate layout, dimming, one undo step per pick. Needs the user's ear: the four Sounds' timbre, the super-saw width, the v2 filter squelch.
Switching `supersaw` or `v2_on` off carries the last value on and decays it (about 10 ms) while the branch sleeps; tested at 24 phases (LABS 107).
