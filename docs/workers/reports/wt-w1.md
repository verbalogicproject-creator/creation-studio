# W1 Wavetable report — 2026-10-12

## Result

- Done — subblock control path: new-envelope and Filter-2-cutoff matrix routes evaluate every eight samples and linearly interpolate their control endpoint. The old WT1 matrix branch remains unchanged when no W1 control is used, which preserves old Sound samples.
- Done — Envelopes 3 and 4: per-voice AHDSR sources, hold, A/D/R curve lookups and optional beat sync are appended at `WT_MOD_SOURCES` indices 11 and 12. `wtmod.ts` contains only original, published-standard envelope maths.
- Done — filter story: appended Filter 2 controls, routing (single/serial/parallel), source flags, and `filter2_cutoff` target index 52. Serial with Filter 2 bypass equals single in the hash contract.
- Done — descriptor/face: version 0.2.0, append-only IDs, panels for Envelopes 3/4, Filter 2 and routing, and a display-only modulated cutoff band. The SAG surface and then the surface graph were regenerated.
- Done — three factory Sounds and the audition extension: `wt-w1-rolling-env3`, `wt-w1-dive-env4`, `wt-w1-serial-ladder`.
- Blocked — CPU acceptance: the short calibration gives 61.659 phone units for the old heavy case, 10.55% above the 55.774 baseline (bar is at most 61.351). The mandated 20 s × 5 calibration cannot finish under this shell's 30-second hard command lifetime; it must be rerun by the coordinator before changing `descriptor.cpu` or calling W1 CPU-qualified.
- Blocked — audible handoff: renders exist under `/tmp/wt-w1-audition`, but this worker cannot write `/home/eyaln/Downloads` (`ENOENT`/sandbox mount). No browser or hand listening was performed.

## Compatibility and timing

`packages/synth/test/wavetable.test.ts` proves explicit W1 defaults hash-identically to the old default route, and a neutral serial second stage hashes identically to single. Existing factory Sounds do not contain appended W1 controls and therefore use that same preserved branch. AHDSR curve zero reaches a 1 ms segment endpoint at sample 48 at 48 kHz; release starts continuously from its current value and reaches zero at its requested endpoint.

## Measurement and audition

Short calibrated run: Pro EQ 2.198% PC; cheap 12.263% PC → 24.185 phone units (old 22.614); heavy 31.263% PC → 61.659 (old 55.774). Values are not written to the descriptor.

Solo render peak/RMS: rolling Env 3 −10.02/−24.34 dBFS; dive Env 4 −15.04/−27.51 dBFS; serial ladder −16.51/−30.65 dBFS. The latter two need producer loudness balancing before release judgement.

## Gates

Passed: `npm run typecheck`; focused Wavetable/readback, plugin gate and sounds tests (102 tests); `npm run build`; `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`; SAG regeneration test; surface graph regeneration test.

The normal `npm run studio -- licence-audit --profile sellable` is blocked by tsx IPC pipe permissions; the direct Node invocation passed. No browser was started.

## Handoff

Coordinator commit to make after reviewing the CPU decision:

`Wavetable W1: envelopes 3/4 and dual filters`

`Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
