# Task: the 3D Delay (`delay3d`), a binaural multi-tap delay. Sol `high`, clone `../cs-fx-delay3d`

You are a DSP and UI worker on Creation Studio, a private psytrance DAW. **First read `docs/workers/briefs/fx-common.md`**
(the foundation, the files you own, the gates), then the research §3 (3D Delay) and §2. The user's decision (2026-10-12):
**headphone binaural from the start**.

- **Where:** only `../cs-fx-delay3d` (branch `codex/fx-delay3d`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via
  Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report to the `-o` file.

## The task

1. **The binaural basis, shared (`packages/synth-dsp/dsp/binaural.lib`, prefix `bin_`), built to be reused by the reverb's RV3.**
   - Data: SADIE II subject D1 (Neumann KU100), 48 kHz, 256-tap stereo WAVs, copied into your clone at `.hrir/D1_HRIR_WAV/48K_24bit/`
     (git-excluded; file names carry `azi_<deg>_ele_<deg>`). Licence: Apache-2.0, Copyright 2018 University of York; the
     dataset asks to be referenced (Armstrong et al. 2018, doi:10.3390/app8112029). `.hrir/LICENSE.txt` and `.hrir/README.md`.
   - Write `packages/synth-dsp/scripts/bake-hrir.ts`: choose a virtual-speaker ring (start with 8 on the horizontal plane at
     0, ±45, ±90, ±135, 180; justify), convert each HRIR pair to **minimum phase**, truncate (64 to 128 taps; measure the error
     you accept), extract the ITD separately (onset or group delay), and write `packages/synth-dsp/src/hrir-sadie-ku100.mjs`
     (+ `.d.mts`) with the coefficients, the ITDs, the speaker angles and the notice/attribution text. Commit the table, never the
     raw WAVs.
   - `binaural.lib`: `bin_encode(az, dist, x)` places a mono signal on the speaker ring (constant-power pairwise panning between
     the two nearest virtual speakers) with distance gain and air absorption; `bin_decode` convolves each virtual speaker with its
     fixed min-phase FIR pair plus its ITD and sums to L/R. Faust FIRs with constant coefficients (unrolled multiply-adds).
   - A `mode` parameter: `headphones` (the HRIR decode) and `speakers` (no HRIR: a head-model pan of the same positions, ITD
     capped small, safe in mono). Record the licence in `scripts/licence.ts` and the notice in LABS §103.
2. **`delay3d` 0.1.0** (research §3.3 MVP, §3.4 parameter names): 4 taps (`tap1..4_mult`, `_level`, `_az`, `_dist`), `sync`
   (the shared 0–10 table) and `time_ms`, `tap_count`, `feedback` (≤ 0.95) with `fb_route` (ping-pong, circular, parallel),
   `fb_lowpass`, `fb_highpass`, `drive` and `tone` (a cheap non-oversampled soft clip in the loop; state the aliasing honestly),
   `diffusion` (two all-passes), `spread`, `orbit_depth`/`orbit_rate`/`orbit_sync` locked to the host `beat` when synced,
   `duck` and `duck_release` with a **key input** (duck under the kick through the stereo `key` port; self-duck from the dry when
   no key is wired: `key_on` hidden as procomp), `width`, `mix`, `level`, `mode`. Time changes through a two-read crossfade
   (as `delay.dsp`, copied into your file); a Lagrange/`de.fdelay4` read only where a time is modulated.
3. **Quality** (research §3.8, plus): binaural mode places a tap audibly (test: interaural level and time differences have the
   right sign and grow with azimuth; at 0° L equals R); mono-sum of each mode reported; CPU per mode in phone units, **target
   under 8 %** (as RV3); if headphones mode misses it, cut speakers to 6 or taps to 64 and say so.
4. **The face** (`packages/plugin-ui/src/delay3d/`): a top-down listener (a head, the four taps as draggable nodes: angle =
   azimuth, radius = distance, drawn live including the orbit), a beat-grid time ruler, plates Time & taps / Loop / Space /
   Output, a headphones/speakers switch with a one-line caption. Only real controls.
5. **Presets and auditions** (research §3.9, §3.11): the eight presets; auditions of a psy bass stab and a lead in both modes,
   soloed and measured against bypass; a headphones-only note for the user.

## Gates and report
As `fx-common.md`. Report also: the HRIR truncation length and its error, the ring size, CPU per mode, the aliasing figure for
`drive > 0`.
