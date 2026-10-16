# Wave 2b — Lane D: Ears on the selected track

Status: Done. No commit was made, per worker instruction.

## Numbered tasks

1. Done — `EngineCore.tapAudio()` now accepts a channel strip's `post` face. It captures post-fader, pan, mute, and duck PCM into the existing raw SAB ring path; `audioTapKeys` now includes compiled channel strip keys. A live strip tap also prevents the canvas silent-strip shortcut from skipping its zero PCM. `packages/synth/test/strip-tap.test.ts` verifies post-fader ring data, muted zeros, and release.

   CPU was measured with the existing render-ahead tap method, adapted only to open one `c/strip` post tap: 7 alternating 30-second trials at 48 kHz / 512-frame chunks on this PC (Node v22.23.3). Median baseline was 2.6684% of one local Node core; median with one strip tap was 2.6829%; median added load was **0.0136 percentage points**. This is a local P3.6 render-load measurement, not a phone-core descriptor value and is deliberately not pinned in a test.

2. Done — Ears has `tap-worklet.ts`, a pullable stereo AudioWorklet source. It receives the transport shared buffer and raw tap ring in `processorOptions`, reads `RING.READ - heardFrames`, accepts only complete stamped blocks, and emits silence across a tap epoch reset/rebuild rather than stale PCM. The normal master branch remains unchanged.

3. Done — Ears sources are `track | master | microphone`. Track is the default and follows `useSelectedChannel`; changing selection releases the old lease before opening the new one, and closing/minimising releases it. Master is an explicit toolbar source. If all four raw-tap leases are occupied, Ears says “All 4 track-analysis tap leases are in use” and continues on master. `apps/web/src/desk/ears/ears-track.test.ts` covers selection/release, Master, and the full-table fallback.

4. Done — `listen_live` accepts and returns the `track` source status, with wording describing selected-track/master/microphone sources. The registry now offers “Listen to the selected track” and “Listen to the master”; matching handlers open Ears and select the source so the command registry stays complete.

## Gates

1. `npm run -w packages/synth bundle` — passed; runtime bundle rebuilt.
2. `npm run typecheck` — passed.
3. `npm run build` — passed.
4. Focused validation — passed: 55 tests in the strip-tap, insert-tap, Ears controller/body/track, MCP listen, commands, wording, boundaries, SAG surface, and surface-graph suites.
5. `UPDATE_SAG_SURFACE=1 ... surface.test.ts` — passed; `apps/web/public/sag-surface.json` regenerated.
6. `UPDATE_SURFACE_GRAPH=1 ... surface-graph.test.ts` — passed; `packages/synth/surface-graph.json` regenerated.

## Browser check still needed

The production build is safe to test; no server or browser was started by this worker. Start the normal studio server, open Ears, and check the following while the song plays:

1. With Track selected, change the selected channel. Pitch/loudness/onsets should immediately follow that channel after its fader, pan, mute, and duck; muting it should make Ears silent.
2. Press Master. Ears should instead follow the full mix. Switch back to Track and confirm it follows the current selection again.
3. Rebuild or edit the engine while Track is open. Ears should briefly wait/silence, never replay pre-rebuild audio, then resume.
4. Occupy all four raw tap leases and choose Track. Ears should state the full-table message and remain on Master.

## Insight

The strip already had a post-fader sample path for stems. Keeping the raw tap callback separate lets Ears share the four-lease SAB infrastructure without giving a page reader access to render-ahead frames or changing offline audio.

## Commit(s) I would make

`DAW Wave 2b: make Ears follow the selected track`

`Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
