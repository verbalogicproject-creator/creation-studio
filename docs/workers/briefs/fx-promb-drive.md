# Follow-up: per-band overdrive in the Pro Multiband (`promb`). Sonnet, clone `../cs-fx-promb`

The user (2026-10-12): "the multiband compressor needs over-drive for each of the bands, so I can overdrive the mids and keep the
sub and bass clear." Read `fx-common.md` (still binding), your own `fx-promb.md`, and `packages/synth-dsp/dsp/drive.lib` (Drive's
shapers: Soft, Tube, Tape, Hard, Fold with first-order ADAA; LABS §102).

## The task
1. **Per band** (`b1_`, `b2_`, `b3_`), appended parameters (never rename existing ones): `drive` (0 to 24 dB, default 0 = the exact
   current sound), `drive_type` (Soft, Tube, Tape, Hard, Fold; default Soft), and `drive_mix` (0 to 1, default 1). Placed **after each
   band's gain computer, before the band sum**, with the drive's output level compensated so pushing drive does not just add level
   (the existing per-band `gain` still trims). Use `drive.lib`'s ADAA shapers (import it; do not copy or edit it). No oversampling
   (state the aliasing honestly, measured as Drive's probe does); **band 1 (sub) defaults to 0 and the face labels it**.
2. **OTT mode:** a macro `drive_mids` that scales band 2's drive (and band 3's at half), so "crush the mids, keep the sub" is one knob.
3. **Quality:** with all drives at 0 the output is **bit-identical** to before (test against the current build); band-sum flatness
   still within 0.1 dB at drive 0; a drive sweep is click-free; 60 s extremes finite with no subnormals; CPU re-measured and calibrated
   (`packages/synth-dsp/scripts/calibrate-cpu.ts promb '<param sets>'` — it is on master now).
4. **Face:** a Drive row on each band strip (drive, type as segments, mix), the sub's drive dimmed with "keep the sub clean" as a hint
   (still usable); the OTT view gets the `drive_mids` macro. Only real controls.
5. **Presets:** two new ones ("Mid crush", "Growl squash": mids driven, sub clean); auditions soloed against bypass and the drive-0
   version, measured.

## Gates and report
As `fx-common.md` (regenerate SAG and the surface graph once at the end). Commit in your clone after each step ("Co-Authored-By:
Claude Sonnet 5.5 <noreply@anthropic.com>"). Report: the bit-identity result, aliasing per type, CPU, preset loudness.
