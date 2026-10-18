# Task: pre-G06 wave, lane L2 (fades and gain in the player; the always-on true-peak guard). Terra 5.6 `xhigh`, clone `../cs-fades-engine`

You are an implementation worker on Creation Studio (a private web DAW). Infer the scope from this brief and do the whole job without asking. If a command is denied, try one other approach, then stop and report. Today is 2026-10-18. Work only in `../cs-fades-engine` (branch `codex/pre-g06-fades-engine`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"; never push.

## Why
1. **Clip gain and fades** are on the model (`Block.gainDb`, `fadeIn`, `fadeOut`) but the engine does not play them. Live render-ahead and offline export share `engine/events.ts` (`audioEvents`) and `engine/audioplayer.ts`, so one implementation serves both.
2. **Export ≠ what you hear:** playback always passes the output guard (`engine/output.ts`, ceiling only), but an export passes it only when the master has a limiter insert (`engine/compile.ts:715–722`). And the guard catches sample peaks only (true peaks reach −0.81 dBTP behind −1 dBFS, LABS §91). The user chose: **playback and every export pass the same true-peak guard**; its work is visible (a light on the master strip; the export report). The Limiter's hidden `true_peak` mode exists (`limiter.dsp:7`; 96 frames either way, so no latency change; about +1.3 phone-core points).

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md` (R7 two clocks), `docs/workers/briefs/pre-g06-common.md`, LABS §91, §100, §114, the plan's "Lane L2".

## The task
1. **Regions carry the clip:** `unroll.ts` audio regions carry the block's start and end, `gainDb` and fades; `audioEvents` turns them into frames on `AudioPlay` (`gain?`, `fade?: {inFrames, outFrames, inCurve, outCurve}`).
2. **The player applies them** (`audioplayer.ts`, around the edge ramps at :198): gain × fade envelope, computed from the **block's** start and end in song time (so a looping clip with several regions gets one fade, and chunk sizes and loop wraps give the same result); the 5 ms ramp stays the minimum; curves from a table (no per-sample `pow`/`sin`). `samePlay` compares the new fields; a gain-only change updates the voice in place (no restart, no phase reset).
3. **The guard, always and true-peak:** `OutputLimiter` (`engine/output.ts`) sets `true_peak = 1`; `compile.ts` adds the output guard to **every** offline render (not only with a master limiter), with `true_peak: 1`; latency and the audible clock stay as they are (check `stripLatencies`, `masterLatency`).
4. **The guard is visible:** its gain reduction reaches the page (a message from `transport-player.ts` at the meter rate) and a small light on the master strip in the mixer (that element only, `apps/web/src/desk/mixer/`); the export report (`node/export.ts`'s report object, coordinate with lane L3 by adding one field `guard: {peaks, maxDb}` that L3 prints) says "the guard reduced N peaks, max X dB".
5. **Identity:** bump `ENGINE_VERSION` (`node/render.ts:20`); update goldens on purpose (`UPDATE_GOLDENS=1`) and say which and why in the report.

## Tests
- `packages/synth/test/audio-fades.test.ts`: an offline render of a faded, looped and sliced clip follows the expected envelope; live render-ahead and offline give the same samples; a gain-only change does not restart a voice.
- `packages/synth/test/output-guard.test.ts`: an export of a song with no master limiter now passes the guard; true peak ≤ −1 dBTP on an inter-sample test signal; latency unchanged; the guard's reduction is reported.

## Files you own
`packages/synth/src/unroll.ts`, `packages/synth/src/engine/{events,audioplayer,output,compile}.ts` (compile: the output guard only), `packages/synth/src/host/browser/transport-player.ts` (the guard's message), `packages/synth/src/node/render.ts` (`ENGINE_VERSION`, and the guard numbers it collects), the guard light in `apps/web/src/desk/mixer/` (that element only), their tests, goldens on purpose, `docs/workers/reports/pre-g06-fades-engine.md`.
**Never:** the playlist UI files, `node/export.ts` (lane L3; give it the `guard` field through `render.ts`'s result), the coordinator files.

## Report
`docs/workers/reports/pre-g06-fades-engine.md`: Done or Blocked per task, the commits you would make, gate numbers, the goldens changed and why, the measured CPU of the true-peak guard, what needs a browser or ear check, any insight.
