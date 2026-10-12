# Task G: Psy Bass 0.4.0, waveforms (saw, square, super-saw) and an optional second voice. Sonnet, clone `../cs-psybass-v2`

The user (2026-10-12): "add a 2nd optional voice to the sub-bass, plus the psy-bass will have 3 waveforms: saw, square,
super-saw, so I can play around and have a 2nd voice 1 octave higher for a mid special sound." Confirmed: the second voice gets
**its own filter**, so the mids can be shaped (squelchy) while the sub stays clean.

Read first: `CLAUDE.md` (DSP rules: `sq()`, the JS import allow-list, parameter names are permanent plugin IDs, CPU in phone-core
units via `packages/synth-dsp/scripts/calibrate-cpu.ts`, a layout place for every parameter), `docs/workers/rules.txt`,
`packages/synth-dsp/dsp/psybass.dsp` (0.3.0: saw/pulse blend `wave` with `pulse_width`, sine `sub`, the tempo-locked envelope with
`sync`, `sync_decay`, `sync_release`, `env_link`, the resonance-compensated filter, `drive`, `level`), its face
`packages/plugin-ui/src/instruments/psybass/`, its layout in `packages/plugin-ui/src/layouts/instruments.ts`, the factory Sounds
`apps/web/public/sounds/psybass/`, LABS (grep "Psy Bass", "B16", "parity", "Rolling (link)"), and `docs/synth/acid-synth-design.md`
(the bass is the Psy Bass with the tempo-locked 1/16 method; Acid is never a bass).

## The task
1. **Super-saw** in the main voice: new appended parameters (never rename `wave`, `pulse_width`): `supersaw` (0 to 1, a
   crossfade from the current saw/pulse blend into a stack of detuned saws; default 0), `super_detune` (cents spread), `super_voices`
   (3 to 7; the extra saws only run while `supersaw > 0`, Faust enable/control as Pro EQ's listen path). Phase-randomised starts
   seeded deterministically (no JS random); keep the stack's level matched to the single saw.
2. **Second voice** (`v2_` family, all appended): `v2_on` (0/1, default 0), `v2_semi` (-24 to +24, default 12), `v2_fine`
   (cents), `v2_wave` (saw, square, super-saw), `v2_level` (dB), and **its own filter**: `v2_cutoff`, `v2_reso`, `v2_env_amount`
   (driven by the same filter envelope as the main voice, so it moves with the 1/16 roll), plus `v2_drive`. It plays from the same
   notes, glide and tempo-locked amplitude envelope as the main voice and is summed before `level`. When `v2_on` is 0 the whole path
   sleeps (zero cost, Faust enable) and the output is **bit-identical** to 0.3.0.
3. **Bit-identity:** with the new parameters at their defaults, every factory Sound and the template bass ("Rolling (link)")
   render sample-for-sample the same as 0.3.0 (compare against the committed 0.3.0 wasm, as the Pro Multiband lane did). Version
   0.4.0. Existing goldens must not change.
4. **Quality:** no NaN or subnormals over 60 s at extremes; click-free changes of `supersaw`, `v2_on`, `v2_semi`, `v2_cutoff`
   (bounded sample delta); no audio-rate JS math; alias behaviour of the super-saw stated honestly (it uses the same sawN as the
   main saw). CPU calibrated: default, super-saw 7 voices, second voice on, both.
5. **Face and layout:** the waveform choice as a segment (Saw, Square, Super) mapped onto `wave`/`supersaw` without changing what
   old songs mean (Saw = wave 0, Square = wave 1 with pulse width 0.5, Super = supersaw 1; intermediate values still play); a
   "Voice 2" plate (on latch, octave/semi, wave, level, its filter and env amount, drive), dimmed when off. Only real controls, the
   kit (SAG ids, one undo step per gesture).
6. **Sounds:** four new factory Sounds (e.g. "Rolling + mid saw", "Super roll", "Square sub + super mids", "Growl layer") at the
   Sounds level conventions (LABS, `apps/web/scripts/make-sounds.mjs` or the JSON format the folder uses), auditioned soloed over a
   kick at 145 BPM and measured (loudness against the default Rolling bass), renders under `auditions/psybass/` (git-ignored).

## Rules
Only your clone `../cs-psybass-v2` (branch `sonnet/psybass-voice2`). Files you own: `packages/synth-dsp/dsp/psybass.dsp`, its tests,
the psybass face folder, the psybass layout entry, `apps/web/public/sounds/psybass/` new files, an audition script, a LABS section
(append a new numbered section at the end), a report `docs/workers/reports/psybass-voice2.md`. Never `packages/synth/src/schema/**`,
`commands.ts`, `validate.ts`, `engine/**`, `host/**`, other modules. Restore every other descriptor after DSP builds. Focused tests
only (`packages/synth-dsp`, `packages/plugin-ui`, the psybass and sounds tests in `apps/web/src/pages/Synth/`), typecheck, build,
the licence audit; at the end regenerate SAG then the surface graph. No browser, no network, no spend. Commit after every step
("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## Report
Each part Done/Blocked/Cancelled; the bit-identity result; CPU per case; Sound loudness; what needs a browser or the user's ear.
