# AL3 live ears worker report

Checkout: `/home/eyaln/Desktop/codex/my_project/cs-al3`, branch `codex/al3`, base `e2625c5a36b15d9ed803899a12fe1bae098c6767`. No push, network service, spend, browser or real microphone use. No server is left running.

| Part | Status | Delivered and evidence |
|---|---|---|
| 1. Live DSP and AudioWorklet | Done | Pure streaming DSP (`packages/analysis/src/live/index.ts:13`), monophonic YIN (`packages/analysis/src/live/pitch.ts:7`), K weighting and R128 windows/gates (`packages/analysis/src/live/loudness.ts:16`), sliding tempo autocorrelation (`packages/analysis/src/live/tempo.ts:6`), silent worklet (`apps/web/src/desk/ears/worklet.ts:10`). Readings are computed for every input block; tuner updates every 2048 frames and tempo every 0.5 s. The page receives snapshots at about 20 Hz. |
| 2. Live identify | Blocked | The rolling eight-second excerpt, client flow, local landmarks-only route, result formatting and injectable AL2 interfaces are implemented and tested. AL2's fingerprint directory and report are absent from this clone. Production fingerprint/index bindings remain required; actual take recognition is not established. The default route returns 503 for an unavailable index, distinct from a successful empty match list. See `packages/analysis/src/live/identify.ts:4`, `apps/web/src/desk/ears/controller.ts:107`, `apps/server/src/ears.ts:10`. |
| 3. Ears window | Done | Registered body, command and Windows menu, Engine/Microphone source keys, trusted-click microphone opening, note/cents/confidence tuner, LUFS strips with -14/-9 marks and reset, tempo/lock/confidence/song tempo, Identify key. Desk tokens, no native select, sentence case. `apps/web/src/desk/ears/EarsBody.tsx:15`, `apps/web/src/desk/registry.ts:35`, `apps/web/src/desk/windows/ears.tsx:4`. Agent-safe window declaration and exact control identities: `apps/web/src/desk/sag/windows.ts:6`, `apps/web/src/desk/ears/ids.ts:2`. Agent microphone acts are refused and synthetic DOM events cannot open it. |
| 4. listen_live MCP | Done | Empty input, strict JSON output with units in field names, stale flag, source/status and Apache-2.0 provenance. Read-only annotations; no audio, microphone access, identification or engine start. Reuses the existing bridge locks. `packages/mcp/src/live-listen-tools.ts:8`, `packages/mcp/src/live-listen-tools.ts:20`, `apps/web/src/desk/ears/state.ts:10`. |
| 5. System journeys | Done | Microphone and Identify report permission, stream, worklet and result stages; failures identify their stage. Permission waits do not falsely time out after the director's ordinary 3 s deadline. A per-journey timeout override preserves existing journeys' deadlines. Cancellation closes its journey and frees resources. `apps/web/src/desk/ears/controller.ts:46`, `apps/web/src/desk/ears/controller.ts:107`, `packages/director/src/index.ts:80`. |
| 6. Tests and artifacts | Done | Generated signals test cents within 3, steady BPM within 0.5 and momentary LUFS within 0.5 of an independent published-coefficient reference. Fixtures include Voss pink noise calibrated to -23 LUFS, swung eighths, tempo changes, held notes without false tempo, silence/DC/noise, stereo phase, reset, block invariance, 44.1 kHz and bounded excerpts. Window render without a microphone, cancellation/teardown, real processor glue, injected identify contract and MCP schema tests. SAG and surface graph regenerated once, in that order. `packages/analysis/test/live.test.ts:45`, `apps/web/src/desk/ears/ears.test.tsx:15`, `apps/web/src/desk/ears/controller.test.ts:10`, `apps/web/src/desk/ears/worklet.test.ts:4`, `packages/mcp/test/live-listen-tools.test.ts:8`. |

T22 provides log spectrum bands, not PCM. A waveform and channel power cannot be recovered accurately from those bands. Ears borrows the session's master output node at `apps/web/src/pages/Synth/audio.ts:71`; it measures the actual audible PCM, adds a silent branch and uses no extra engine or T22 spectrum slot. History and the plugin kit keep their shared feed. Microphone processing requests disable echo cancellation, noise suppression and automatic gain. Raw PCM stays in page/worklet memory and is never posted to the local server. Identify sends only landmarks. Closing, minimising, source switching or Stop releases the microphone; restoring a microphone window requires another click.

Tempo searches 60–200 BPM, updates from an eight-second window and locks after four consecutive stable half-second comparisons with confidence at least 0.55. It never edits the song. This is a monophonic tuner and an onset-based tempo estimate, not source separation. A 40 ms power envelope plus an 8% RMS rise threshold prevents a held note's carrier from inventing a locked beat. Integrated loudness uses 400 ms blocks at 100 ms hops, -70 LUFS absolute and -10 LU relative gating, with a bounded 0.1 LU histogram. There are no weights or third-party DSP dependencies; all new shipped source is Apache-2.0.

## AL2 merge seam

The coordinator must bind both sides after reading AL2's actual exports:

1. At browser startup, call `bindLiveFingerprint` with AL2's pure landmark adapter. Input is mono `Float32Array` PCM and sample rate. Output is `{ hash: unsigned32, timeSeconds: 0..8 }[]`.
2. Supply the AL2 local query adapter to `createEarsRoutes` instead of its unavailable default. It accepts those landmarks and returns `{ matches: [{ takeId, offsetSeconds, confidence }] }` in best-match order.

These are deliberately small interfaces, not guesses about AL2's unmerged signatures. The client, route and tests share the interface. The matching client test uses an injected adapter and proves that offset 83 renders as `This is take X at 1:23`, and an empty result renders as `No match`; it does not prove fingerprint accuracy. Do not replace the adapter with cloud identification or post PCM to the server.

## Worklet CPU per block

Command: `node --import tsx packages/analysis/scripts/measure-worklet.ts`, after `npm run build`.

The harness loads the actual Vite-built `al3-ears` processor with inert Web Audio globals in Node, warms 4000 blocks and measures 11250 blocks of stereo tone plus 145 BPM clicks at 48 kHz/128 frames. It runs the shipped `process()` including DSP, silent output and reporting code. No audio device is opened. Built bundle: `worklet-Bugp9k_u.js`.

| Measurement | Result |
|---|---:|
| Block quantum | 2.6667 ms |
| Mean block | 0.06233 ms |
| p99 block | 0.18233 ms |
| Maximum block | 0.54161 ms |
| Mean / quantum | 2.34% |

This is a PC Node wall-clock proxy, not a Chrome AudioWorklet CPU measurement or phone-core descriptor number. It excludes actual MessagePort serialization and Chrome audio-thread scheduling. No `descriptor.cpu` values changed. A browser/hardware deadline claim remains unverified. Timing values are observations, never test assertions.

## Validation

- `npm run typecheck`: passed.
- `npx tsc -p apps/web --noEmit`: passed.
- `npx vitest run packages/analysis apps/web/src/desk packages/mcp/test`: **65 files, 506 tests passed**. After the final stop-status wording change, the affected Ears tests passed again: **3 files, 9 tests**; build passed again.
- `npm run build`: passed. Worklet emits as a standalone asset. Existing chunk-size and History static/dynamic import warnings remain.
- Additional `npx vitest run apps/server/test/ears.test.ts apps/server/test/bridge.test.ts apps/web/src/pages/Synth/sync.test.ts packages/director/test`: **4 files, 64 tests passed**. All Ears/controller/worklet and MCP checks are also included in the required 506-test gate.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`: 7 passed.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: 12 passed.
- `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`: passed, zero production GPL/AGPL. The npm/tsx CLI wrapper could not open its IPC pipe in this sandbox, so the same CLI was run through Node's TypeScript import hook.
- Final surface graph check: current and deterministic, zero error issues. Informational orphan warnings remain, including the new LABS note.
- `git diff --check`: passed.
- No forbidden file edits, microphone/browser tests, whole-suite run, flock, data deletion, sample-pack/artifacts files or spending.

## Chrome checks for the coordinator

The worker did not open Chrome. It is **safe to test after the coordinator builds and starts this clone's server** with disposable data on its own port; no server is running now. No song change is needed for any check.

1. Open Windows, Ears with the engine off: there must be no microphone prompt. Start the engine and play; confirm LUFS readings begin, tempo follows a steady click and the song tempo stays unchanged. Stop Ears and click Engine to resume. Check there is no added sound or feedback.
2. Choose Microphone: still no prompt. Read the explanation and click Open microphone. Chrome should ask for permission. Test Deny, then Allow; leave the prompt open for over 3 s and confirm the system journey remains pending. Cancel listening while the prompt is open, then allow it: the late stream must close.
3. Sing or play one steady note. Confirm its note/octave, cents needle and confidence; move slightly sharp/flat. Silence should clear the note. A held note must not invent a locked tempo. Check momentary after 0.4 s, short-term after 3 s, integrated and Reset.
4. Close/minimise Ears or switch sources; confirm Chrome's microphone-use indicator clears. Restore the window: opening the microphone again must need a click. Toggle the engine independently while on Microphone; it must not close the microphone. Check mic unplug/revoked permission handling and absence of audio feedback.
5. Enable the existing agent bridge and Allow agent control. `listen_live` should return readings or an off/stale JSON snapshot, never audio. Agent opening Ears must not prompt; agent Open microphone must be refused.
6. After AL2 is bound and indexed, identify a known excerpt: confirm the take and offset; try unrelated sound for No match. Inspect the request body: landmarks only. Check the system journey and cancel during identification.
7. Check CPU/underruns on Chrome during playback and a low sung note. The Node timing proxy does not verify Chrome scheduling.

## Commits and gaps

Actual commits: **none**. An authorized commit was attempted with subject `AL3: add streaming tuner, R128 loudness and tempo DSP` and trailer `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. Git could not create `.git/index.lock`: **Read-only file system**. The environment gives read-only access to this clone's `.git` and has approval policy `never`; worktree changes are intact and unstaged. No permission request or push was made. The coordinator must commit the reviewed changes with the requested trailer.

Outstanding gaps: real AL2 fingerprint/index binding; Chrome prompt, sung-note and scheduling checks; commits blocked by the filesystem. Everything independently implementable proceeded. No work was Cancelled.
