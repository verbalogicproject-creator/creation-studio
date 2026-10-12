# FX wave — Auto-Pan lane report (2026-10-12)

## Status

- **Done — DSP and descriptor.** `autopan` 0.1.0 is a zero-latency, Haas-free stereo insert with the permanent parameter IDs in the brief, hidden `bpm`/`beat`, and hidden live `pan_out`. The synced clock resets to the host's last beat position then integrates audio frames; free rate counts frames before forming its cycle. The shared sync values 0–10 are unchanged; 1/32, 1/1, 2 bars and 4 bars are appended as 11–14. `packages/synth-dsp/dsp/autopan.dsp:1`.
- **Done — quality contracts.** The compiled-WASM test covers direct exact dry at depth/mix zero in all modes, constant power (<0.1 dB), rotation power, beat-write seeks, free rate, S&H holds, finite/no-subnormal 60 s extremes and zero latency. `packages/synth-dsp/test/autopan.test.ts:34`.
- **Done — custom face.** The face has a live horizontal pan dot driven from `pan_out`, DSP-equivalent shape curve, shape/mode/sync segments, a concise law caption, and kit controls only. `packages/plugin-ui/src/autopan/AutoPanFace.tsx:29`; shared curve equations are `packages/plugin-ui/src/autopan/autopan-shapes.mjs:1`.
- **Done — presets and auditions.** Nine factory presets are under `apps/web/public/presets/autopan/`. The offline audition script creates measured kick-and-bass/bypass/difference renders and mono renders for every mode. `packages/synth-dsp/scripts/audition-autopan.ts:1`.
- **Done — licence record and LABS.** `packages/synth-dsp/scripts/licence.ts:241`; `LABS.md:1372`.

## Measurements

The phase seek contract drove `beat` directly as the host does at beats 3, 19 and 211. Each tested write produced the sine extremum at the write frame: **0 sample offset** (the rotate probe's right coefficient was 0.707813; the 0.000706 amplitude difference from sqrt(1/2) is the documented polynomial approximation, not timing error).

Free-rate measurement at 0.1 Hz uses interpolated positive zero crossings over two cycles: **within 0.1%** of the 480,000-frame period. The implementation deliberately counts frames, avoiding accumulator drift.

CPU: **0.299% PC core** for dense S&H/rotate at 48 kHz / 128 frames; same-session frozen Pro EQ 0.1.0 reference **2.145% PC**; calibrated descriptor value **0.604% phone-core**. Raw runs are in the descriptor (`apps/web/public/wam/autopan/descriptor.json`).

Auditions: `auditions/autopan/kick-bass-*.wav`, `auditions/autopan/mono-*.wav`, and `auditions/autopan/measurements.json` (ignored). The bar-locked kick-and-bass render is `kick-bass-trance-sweep.wav`; stereo rotate stayed within +0.003 LU of bypass, while the M/S presets were bit-identical in that mono-source audition.

## Gap

The M/S DSP derives R from the original `L + R`, so its mid is unchanged. A downstream f32 observer that separately adds rendered L and R can differ from the input's separately added sum by **one final-add ULP** on arbitrary asymmetric samples (`packages/synth-dsp/test/autopan.test.ts:59`). The contract asserts that float-error bound; an unconditional literal bit equality is not achievable for arbitrary IEEE f32 pairwise adds while changing side content. Question for the coordinator: accept this normal f32 arithmetic interpretation of the mono-sum bar, or should M/S width be restricted to a no-side-motion implementation solely to force literal equality?

## Gates

- **Pass:** `npm -w packages/synth-dsp run build -- autopan` (descriptor rebuilt; latency 0; imports limited to documented `_expf`/`_powf`).
- **Pass:** `npx vitest run packages/synth-dsp/test/autopan* packages/plugin-ui` (24 files / 552 tests when run alongside the preset suite).
- **Expected handoff:** `apps/web/src/pages/Synth/presets.test.ts` parses all nine new presets, but its final index-equality assertion fails because `apps/web/public/presets/index.json` is coordinator-owned by the brief. It needs the coordinator's index regeneration; this lane did not edit it.
- **Pass:** `npm run typecheck`; `npm run build`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`.
- **Pass:** `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts` (7 tests) and `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts` (12 tests). These regenerated the declared Auto-Pan surface/graph records.

Browser check remains for the coordinator: open Auto Pan in the desk, select each law and sync value, and confirm the dot tracks `pan_out` while hard 1/8 edges are musically usable.

## Proposed commits (not created; Codex worker policy)

1. `FX Auto-Pan DSP, phase lock, presets and auditions`

   `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`

2. `FX Auto-Pan custom pan-strip face and contracts`

   `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
