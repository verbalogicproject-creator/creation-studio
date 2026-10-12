# Waveform feed worker — 2026-10-12

Checkout: `../cs-wavefeed`, branch `codex/wavefeed`, starting commit `9c88f9a`. No network, spending, browser, server, DSP changes, schema/command/validator edits, or pushes.

| Part | Status | Evidence |
| --- | --- | --- |
| 1. On-demand voice state | Done | Optional bridge subscription; four shared-history slots, engine capture only while watched, reused buffers, engine publication and bridge callback limits of 30 Hz. |
| 2. WT3 and FX3 consumers | Done | WT3 renders the received post-warp/FM cycle and keeps its dashed raw reference; FX3 marks the audible engine sequencer step independently of held face keys. |
| 3. Tests | Blocked at environment gate | New feed, face and adapter tests pass. The required scoped gate has 3,148 passing tests and five existing `ffprobe` checks denied with `spawnSync ffprobe EPERM`. The coordinator must rerun those checks outside this sandbox. |

## Contracts and implementation

- `packages/plugin-ui/src/bridge.ts:125`: optional `voice.subscribe(listener)`, returning an unsubscribe. The callback receives detached `VoiceState | undefined`; undefined means the engine/slot/node is unavailable.
- `packages/synth/src/engine/voice.ts:5`: fixed payload layout, 256 points, four slots, 128 timestamped rows. Float64 metadata preserves frame and seed precision; each Wavetable row contains both oscillators.
- `packages/synth/src/engine/voice.ts:22`: two capture buffers swap at the seam; samples are linearly resampled over one nominal carrier period. FM can be aperiodic or through-zero, so this is a played carrier window, not a promise of a repeating waveform.
- `packages/synth/src/engine/wavetable.ts:264`: capture allocation on subscribe and removal on last unsubscribe. `:269` copies the first active non-stealing voice's cycle, position and MIDI note into the reused row. `:431` captures the actual oscillator mono scratch after warp/FM, before oscillator level, filter and envelope; it never creates a UI oscillator or substitutes the raw frame.
- `packages/synth/src/engine/core.ts:181`: watches own preallocated rows. `:195` publishes at most once per `ceil(sampleRate / 30)` frames; `:688` runs readback after MIDI/parameter events and the sequencer tick, without introducing render splits. The new capture/readback path allocates no arrays or objects per audio block. Existing sequencer allocations are unchanged.
- `packages/synth/src/host/render-ahead.ts:239`: slot lifecycle and timestamped publication; unique watched nodes share one engine capture. `:365` reconnects on engine rebuild. Seek clears history.
- `packages/synth/src/host/ring.ts:181`: newest complete row at or before the audible cursor; rejects future and previous-epoch rows and checks for overwrite during copy.
- `packages/synth/src/host/browser/transport.ts:424`: audible ring cursor includes output latency and output-guard delay; maps it to playback song frames using the epoch. Slot tokens prevent an old stopped reader from releasing a reused slot.
- `packages/synth/src/engine/voice.ts:55`: Psy FX recomputes the exact current step with the shared `seqFrame` at that audible song frame, using the timestamped engine's effective rate, steps, swing, seed and lane data. This includes the engine's half-sample bias, seeded probability and loop mapping. The worker row also contains its actual step and lane values.
- `packages/synth/src/host/voice-feed.ts:6`: one 34 ms callback timer/feed per bridge, lazy open/retry, last-reader cleanup and disposal.
- `packages/plugin-ui/src/kit/voice.ts:5`: face subscription cleanup. `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx:116` selects the received oscillator trace/position; `packages/plugin-ui/src/instruments/psyfx/PsyFxFace.tsx:141` uses the engine's step. Psy FX's held-key timer remains only for its per-note sweep reference.

The shared voice history adds approximately 2.08 MiB per transport, allocated once. No capture calls or voice copies occur with no reader. Snapshot-dependent note/position/live timing/lanes can lag a change by one feed interval; the sequencer's ordinary step transitions are evaluated at the current audible frame, rather than being held to the snapshot step. A low note needs a complete carrier period before its first trace. Frozen/removed instruments have no live voice state. Chrome timing and device cost are unverified.

The INV-013 tap brief was read; no INV-013 merge/implementation was present in this checkout's history. Voice history therefore uses a separate, small lane beside the existing spectrum lane, rather than assuming insert taps are installed.

## Host changes, listed in full

- `packages/synth/src/host/ring.ts`: shared voice rows/stamps and audible row reader.
- `packages/synth/src/host/render-ahead.ts`: watched voice slots, publication callback, rebuild reconnect and seek invalidation.
- `packages/synth/src/host/browser/transport-worker.ts`: one `voice` message variant and dispatcher.
- `packages/synth/src/host/browser/transport.ts`: four-slot `voice(key)` reader, audible-frame mapping and destroy cleanup.
- `packages/synth/src/host/voice-feed.ts` (new), `packages/synth/src/host/index.ts`: reference-counted 30 Hz subscription helper/export.
- `apps/web/src/pages/Synth/audio.ts:443`: `watchVoice` forwarding while audio is ready.
- `apps/web/src/pages/Synth/pluginbridge.ts:370`: node-bound subscription, reset on node/audio status changes and adapter disposal; optional only for Wavetable/Psy FX.

No scheduling, live-monitoring, parameter, compiler, schema or DSP behavior was changed.

## Validation

- `npm run typecheck`: pass.
- `npx tsc -p apps/web --noEmit`: pass.
- `npx vitest run packages/synth/test packages/plugin-ui apps/web/src/pages/Synth`: 192 files, 190 passed / 2 failed; 3,148 tests passed / 5 failed, 263.09 s. All failures are existing external-process `ffprobe EPERM`: three WAV-format checks in `packages/synth/test/core.test.ts:193`, two continuous export checks in `packages/synth/test/render.test.ts:29` and `:37`.
- Final focused rerun of `packages/synth/test/voice-feed.test.ts`, `packages/plugin-ui/test/voice-faces.test.tsx`, `apps/web/src/pages/Synth/pluginbridge.test.ts`: **35 passed across three files**, 3.70 s.
- `npm run bundle -w packages/synth`: pass; rebuilt committed `synth-core.js`, `transport-worker.js`, `transport-player.js`, `transport.js`.
- `npm run build`: pass; Vite's existing mixed static/dynamic import and large-chunk notices remain.
- `git diff --check`: pass. No whole-suite run, lock, golden updates or measured level/CPU assertions.

Tests prove actual FM harmonics differ from the raw sine, 256-point resampling with reused buffers, first-voice switching/silence, rate caps, no capture/copy with no subscriber and after close, timestamp lifecycle/cap/seek handling, exact Psy FX `seqFrame`/`seqAt` parity through swing and loop wraps, fractional live timing rounded as the engine rounds it, sample-identical audio for both instruments, adapter address binding/reference counting/disposal, and the faces' received-cycle/engine-step rendering. See `packages/synth/test/voice-feed.test.ts:31`, `:81`, `:155`, `packages/plugin-ui/test/voice-faces.test.tsx:16`, and `apps/web/src/pages/Synth/pluginbridge.test.ts:355`.

## Coordinator Chrome checks

Built assets are ready; no server was started or left running. Start the merged coordinator server before declaring it safe to test. Use the existing **Browser checks** song, and rerun the five blocked ffprobe checks outside the worker sandbox.

1. Wavetable: sine tables on both oscillators, oscillator 2 one octave up, oscillator 1 FM amount 20%, play A4. The bright cycle should differ visibly from the dashed raw sine; both oscillator tabs should show their received traces. Repeat with sync and bend. Release all notes: the FM trace disappears and the dashed reference remains.
2. Play a Wavetable pattern without using the face keys; vary native position modulation and change active notes. Check the trace, raw reference and frame position follow the played voice. Close/reopen the face while audio continues; listen for unchanged audio and no added glitches.
3. Psy FX: enable sequencing, use 50% swing and a loop from beat 0.5 to beat 2. Play a pattern or held controller note without a face key. Step 1 persists until beat 0.375; after the loop wrap to beat 0.5, step 3 is marked (1-based). Gate/Chance rests must not shift the step. Toggle sequencing off: no highlighted cell.
4. Check both faces at 100% and 200% in attached and detached windows. Close/reopen repeatedly and restart audio with faces open; feeds should reacquire. Open more than four supported faces: excess readers should fall back until a slot is freed, then recover. Check the console and render/underrun readouts.

## Commits and handover gap

No commit could be created: `git add` failed with `fatal: Unable to create '.../cs-wavefeed/.git/index.lock': Read-only file system`. The sandbox explicitly makes `.git` read-only and has no approval path. The task continued through implementation and verification; all changes remain reviewable in this checkout. Nothing was pushed.

Suggested coordinator commit subject: `Feed audible Wavetable cycles and Psy FX steps to instrument faces`.

Required trailer: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`.

Full review/apply patch (including new files and rebuilt runtime bundles): `/tmp/cs-wavefeed.patch`.
