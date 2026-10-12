# Task: the Pro Multiband (`promb`), a three-band up/down compressor with an OTT mode. Sonnet, clone `../cs-fx-promb`

You are a DSP and UI worker on Creation Studio. **First read `docs/workers/briefs/fx-common.md`**, then the research §5 (Pro
Multiband) and §2, `packages/synth-dsp/dsp/procomp.dsp` (the gain computer you build on, via `dyn.lib`) and LABS §97. The
user's decisions (2026-10-12): **the Pro version (three bands, up and down per band, solo/bypass, an OTT macro mode), full
rate, CPU above the 2.5 % budget accepted** (log it, as Drive HQ).

- **Where:** only `../cs-fx-promb` (branch `sonnet/fx-promb`). **Commits:** commit after every finished step yourself
  ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **`promb` 0.1.0** (research §5.2 MVP, §5.3 parameter names): `xover1`, `xover2` (smoothed; `xo_split3` from `xover.lib`);
   per band (`b1_`, `b2_`, `b3_`): `thr`, `ratio`, `up_thr`, `up_ratio`, `attack`, `release`, `gain`, `solo`, `bypass`; shared
   `knee`, `link`; macros `depth`, `time`, `upward`, `downward`; `in_gain`, `out_gain`, `mix`, `mode` (0 Pro, 1 OTT: the macros
   drive the bands; a mapping, no new DSP). **Sub-safe by default:** band 1's upward ratio defaults to 1. A floor on the upward
   branch's detector (about −70 dBFS) so silence never pumps. An output soft ceiling. Hidden meters: `reduction` (the largest band
   reduction, the patch-bay source), `gr_low`, `gr_mid`, `gr_high`, `input_level`, `output_level`. Own constants chosen by
   measurement; `xfer_ott` (MIT) only as a structure reference; **never** Faust `FFcompressor_N_chan` or
   `peak_compression_gain_*` (GPL-3.0-only).
2. **Quality** (research §5.7, all ten): band sum flat within 0.1 dB 20 Hz to 20 kHz with every band neutral (several crossover
   settings); null by magnitude with processing off; solo equals the band's split; static curves within 0.2 dB; crossover sweeps
   click-free; **silence safety** (60 s loud then 60 s silence: finite, no subnormals, no pumping, meters zero); stereo link keeps
   the image; latency 0; no audio-rate JS math; attack/release in seconds at 44.1 and 48 kHz. CPU in phone units, logged.
3. **The face** (`packages/plugin-ui/src/promb/`, tint `squash`): a spectrum with two draggable crossover handles (the master's
   or the slot's analysis feed, as Pro EQ's face reads it), three band strips with live GR columns (`gr_*` through ParamBridge),
   S/M/ON latches, the macro row; Pro and OTT views by `mode`. Not drawn: linear phase, oversampling, SC listen (not features).
4. **Presets and auditions** (§5.8, §5.10): nine presets including "OTT 100" and "OTT soft"; auditions soloed and measured
   (loudness by BS.1770 against bypass), including the pump-on-silence before/after.

## Gates and report
As `fx-common.md`. Report also: the flatness numbers, the silence-safety result, CPU.
