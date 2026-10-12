# Task: the Pro Gate (`progate`), a gate and expander in the Pro family. Terra `high`, clone `../cs-fx-progate`

You are a DSP and UI worker on Creation Studio. **First read `docs/workers/briefs/fx-common.md`**, then the research §4 (Pro
Gate) and §2, and the shipped sibling `packages/synth-dsp/dsp/procomp.dsp` with its face `packages/plugin-ui/src/procomp/` and
LABS §97 (your quality bar and your look). The user's decision (2026-10-12): the patch-bay source is `reduction` now; a
gate-open trigger comes later (do not touch the schema).

- **Where:** only `../cs-fx-progate` (branch `codex/fx-progate`). **Commits:** list them ("Co-Authored-By: GPT-5.6 Terra via
  Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report to the `-o` file.

## The task

1. **`progate` 0.1.0** (research §4.2 MVP, §4.3 parameter names): `threshold`, `hysteresis` (Schmitt: open above threshold,
   close below threshold − hysteresis), `range` (−80 = full mute, exact zero), `ratio` (1 to 20; 20 is a gate), `knee`,
   `attack`, `hold`, `release`, `lookahead` with procomp's fixed 240-frame latency contract (the detector moves, the graph
   latency never does), `detector` (peak to RMS), key: internal or external (`key` port, `key_on` hidden), `sc_hp`, `sc_lp`,
   `listen`, `stereo_link`, `makeup`, `mix`; hidden meters `reduction`, `input_level`, `output_level` (as procomp). Build on
   `dyn.lib`. Short detector peak release so low frequencies do not chatter. Never Faust `expander_N_chan` (GPL-3.0-only).
2. **Quality** (research §4.7, all ten): exact dry; latency = descriptor for every lookahead; hysteresis has exactly one
   transition on a slow ramp with hysteresis ≥ 3 dB; hold; lookahead preserves the onset; range; key filters; click-free; 60 s
   extremes; no audio-rate JS math. CPU in phone units (estimate 1 to 1.8 %).
3. **The face** (`packages/plugin-ui/src/progate/`), procomp's family (pewter): a scrolling time strip (input envelope, the
   open and close lines with the hysteresis band, the gain filled, hold as a flat segment), a transfer inset, an open/closed lamp
   from `reduction`, plates Gate / Timing / Key / Output. Only real controls.
4. **Presets and auditions** (§4.8, §4.10): eight presets; auditions soloed and measured against bypass.

## Gates and report
As `fx-common.md`. Report also: the hysteresis and hold measurements, CPU.
