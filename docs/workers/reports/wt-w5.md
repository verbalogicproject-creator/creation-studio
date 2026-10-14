# Wavetable W5 — warm banks

Work is uncommitted in `cs-wt-w5`, branch `codex/wt-w5`, baseline `e649e2d31ac0b88814e14da4a42136b3464a364d`. No forbidden source files, schema, commands, validation, parameters or DSP equations changed. Generated runtime and surface artifacts belong to the requested gates. HANDOFF is left to the coordinator because it is outside this lane's ownership.

| Part | Status | Evidence |
| --- | --- | --- |
| 1. Warm at load | Done | Compiler records saved oscillator modes and conservative direct shape ranges through the existing converter, including y/z and intermediate modes. Applied Sounds become saved node params. Initial/stopped render-ahead load and offline construction prepare them. Playback song/Sound edits queue them. Non-shape cables/macros leave other modes lazy. Late table delivery now triggers the Wavetable rebuild/warm hook. |
| 2. No full bank build in render-ahead audio | Done | Parameter writes and fresh voices use the queue. Current mode/bank stays audible until ready; next block starts the existing 5 ms fade. One 1 ms / 32-operation allowance per step across all units, also while the ring is full. Synchronous offline path remains available. |
| 3. Bounded cache | Done | 256 MiB LRU retention target across tables, exact array byte accounting including metadata, current/fading/awaited voice leases protected. One partial bank at once. Held working sets can exceed the retention target; details in LABS §119. |
| 4. Preparation state | Done | `preparing_warp` through Wavetable param/appliedParam → existing EngineCore readback/meter watch. No parameter added. Dedicated face status slot: not found; no face edit. |
| 5. PC measurement | Done | Actual RenderAhead.step before/after, 32-frame and maximum 256-frame imports, same held-note switch. Browser stress remains unverified. |

The work is host preparation, not a Faust/sample-math rewrite. The original warp-frame operations and mip arithmetic now run through the same yielded generator for load/offline and live preparation. Shape warm metadata and the live-mode flag are non-enumerable to preserve graph identities when values change. Cache pressure can evict an unheld warm mode; a later visit prepares it in slices again.

## Measurement

Node 22.23.3 / npm 10.9.9, 48 kHz, 128 frames per render step, one held note, imported analog periodic frames, `osc1_warp_amt=.7`, None → harmonic-shift (14). The test consumer advances the ring once per step. No concurrent local test/build jobs ran during these measurements. Run: `node --import tsx packages/synth/test/wt-w5.measure.ts`.

| Import | Before first/worst step | After first step | After worst step | Steps until ready | Sum of measured after steps |
| --- | ---: | ---: | ---: | ---: | ---: |
| 32 frames | 188.651 ms | 0.819 ms | 2.872 ms | 196 | 241.486 ms |
| 256 frames | 1,201.065 ms | 0.156 ms | 2.241 ms | 1,378 | 1,528.389 ms |

Before has no preparation readback; the baseline script stops after the synchronous switch and one follow-up step. After stops when `preparing_warp` clears. These are recorded timings, not pinned test requirements. Cooperative slices can overrun by one operation, and garbage collection/OS scheduling can still delay a Worker. A 128-frame quantum is 2.667 ms; the 32-frame worst step exceeds it. This does not establish zero underruns in Chrome. The cold maximum import trades the old ~1.2-second blocking step for a delayed mode change while the old bank plays.

## Validation

- `npm run typecheck`: pass, exit 0.
- `npm run build`: pass, exit 0; existing chunk-size/dynamic-import warnings.
- Requested `npx vitest run packages/synth/test/wavetable* packages/synth/test/wt* packages/plugin-ui test/boundaries.test.ts`: 41 files, 677 tests pass, exit 0 (final run 63.34 s).
- Additional final W5 + transport-value + transport regressions: 3 files, 49 tests pass (includes 10 W5 tests).
- `npm run bundle -w @creation-studio/synth`: pass, four runtime bundles regenerated.
- Sellable audit: npm/tsx wrapper denied opening `/tmp/tsx-1000/14.pipe` with EPERM. One alternate invocation, `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`, passes: 40 modules, 160 production dependencies, no GPL/AGPL in the sellable profile. The denied wrapper was not retried.
- SAG regenerated first: 1 file, 7 tests pass, exit 0. Surface graph regenerated last: 1 file, 12 tests pass, exit 0. SAG bytes were unchanged; surface-graph.json changed for LABS §119. No whole suite, no flock.

`fixtures/wavetable-w5-warm.json` was captured before engine edits. All three stereo hashes remain byte-identical, also at 511-frame chunks. It covers six static bank warps in pairs, held-note non-block-aligned warm switches, plus the existing W4/legacy gates. No golden was updated. New tests use counters/operation caps and sample comparisons rather than measured timing thresholds.

## Limits and coordinator handover

Browser/hardware playback, the user's ear, many simultaneous large imported banks, and true Worker scheduling/underruns are unverified. No server was started, so this worker cannot announce a running app as safe to test. After merging, building and running the coordinator server, test a held note while selecting a previously unused warp, automate warp selection, apply a Sound during playback, and repeat with a large imported table; listen for continued old sound followed by a smooth mode change. Watch `preparing_warp` through the existing readback seam.

The separate stopped light/live AudioWorklet host (`host/live.ts`) still creates a default synchronous EngineCore and has no slice hook in this lane; this edit qualifies the render-ahead Worker path only. Base-table mip generation on a structural table/asset load remains synchronous. The descriptor CPU is unchanged. The 256 MiB target covers shared banks; held current/fading/awaited banks, one partial bank, base mips and scratch are additional compulsory memory. At 48 kHz a maximum partial bank is 176 MiB. The kernel accepts rates through 768 kHz, where it can reach 240 MiB. No claim of a hard process memory ceiling.

## Proposed commits (not made)

1. W5: warm reachable warp banks and slice render-ahead cold switches; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
2. W5: add cold-switch, cache and pre-edit warm parity contracts; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
3. W5: record PC measurements and refresh runtime and surface artifacts; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

`git diff --check` passes. Nothing committed or pushed.
