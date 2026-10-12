# Task: the Auto-Pan (`autopan`), a tempo-locked panner. Terra `high`, clone `../cs-fx-autopan`

You are a DSP and UI worker on Creation Studio. **First read `docs/workers/briefs/fx-common.md`**, then the research §6
(Auto-Pan) and §2.4 (the host `beat` write, now landed), `packages/synth-dsp/dsp/modfx.lib` (LFO shapes and the sync table:
copy what you need with an `ap_` prefix, do not edit it) and `utility.dsp` (balance pan). The user's decision (2026-10-12): **a
real module with the `beat` write**, for sample-accurate hard and fast pans locked to the bar.

- **Where:** only `../cs-fx-autopan` (branch `codex/fx-autopan`). **Commits:** list them ("Co-Authored-By: GPT-5.6 Terra via
  Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report to the `-o` file.

## The task

1. **`autopan` 0.1.0** (research §6.3 MVP, §6.4 parameter names): `rate` (free Hz) and `sync` (0 free; 1–10 the shared table,
   never renumbered; **11 = 1/32, 12 = 1/1, 13 = 2 bars, 14 = 4 bars** appended), `shape` (sine, triangle, saw up, saw down,
   square, random S&H), `depth`, `width`, `phase`, `smooth`, `mode` (balance, constant-power, stereo rotate ±45°, M/S width),
   `mix`, `level`; hidden `bpm`, `beat`, and a `pan_out` bargraph (the live pan, −1..1, for the face). The phase integrates
   bpm/60/SR per sample from the last `beat` write, so the pan lands on the bar after a seek or loop; free rate when `sync = 0`.
   Mode switches crossfade. No delay line (Haas-free). Sine/cos without JS imports (a polynomial accurate to about 0.01 dB).
2. **Quality** (research §6.8, all): exact dry at depth 0 and mix 0 in every mode; constant power within 0.1 dB (mode 1);
   rotation preserves power; **phase lock to the bar**: with `sync` 1/4, the pan's extremum lands within one sample of each
   integer beat after a simulated seek (drive the hidden `beat` yourself in the test, as the host does); rate accuracy within
   0.1 %; click bounds; M/S mode mono-sums bit-exactly to the input's mono sum; latency 0; 60 s extremes. CPU in phone units.
3. **The face** (`packages/plugin-ui/src/autopan/`): a horizontal pan strip with a live dot from `pan_out`, over the shape's
   curve drawn from the same equations as the DSP (one shared `src/autopan-shapes.mjs`, as `profilter-equations.mjs`), the shape
   and mode segments with a one-line mode caption, the sync selector. Only real controls.
4. **Presets and auditions** (§6.9, §6.11): nine presets; auditions soloed and measured, including the bar-locked kick-and-bass
   loop and a mono-sum render of each mode.

## Gates and report
As `fx-common.md`. Report also: the phase-lock and rate measurements, CPU.
