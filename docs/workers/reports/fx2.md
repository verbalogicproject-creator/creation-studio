# FX2 worker report — `codex/fx2`, 2026-10-12

Implemented only in `/home/eyaln/Desktop/codex/my_project/cs-fx2`. No schema, commands or validator edits. No network, spend, push, browser, persistent server, sample-pack files or `artifacts/` writes.

| Part | State | Evidence |
|---|---|---|
| 1. Pattern/parser | Done | `packages/synth/src/engine/psyfxseq.ts:10`: Zod defaults, clamps, 16–64 steps, all five lanes. `:24`: malformed/missing data becomes silent. |
| 2. Deterministic evaluation | Done | `packages/synth/src/engine/psyfxseq.ts:31`: swing and seeded probability, independent of history/chunk size. `:59`: rounded sample boundaries, tempo map and loop seams. |
| 3. Into the voice | Done | `packages/synth-dsp/dsp/psyfx.dsp:19`: controls and hidden host values; `:113`: sources 5–7; `:175`: output gate after wet processing. `packages/synth/src/engine/core.ts:639`: host writes after parameter events/bay writes and splits rendering at step edges. |
| 4. Parameters/layout | Done | `packages/plugin-ui/src/layouts/instruments.ts:621`: all four controls placed; `:656`: source labels. `apps/web/public/wam/psyfx/descriptor.json:1175`: phone CPU. Hidden values inherit hostOwned from the existing spec logic. |
| 5. Bridge | Done | `apps/web/src/pages/Synth/pluginbridge.ts:300`: complete-pattern `seq` action; `:362`: frozen detached `context.seq()`. Existing `update` of the instrument channel plus `set_params` in ONE envelope; no node-data command exists. |
| 6. DSP/gates | Done | Built Psy FX v0.2.0, deliberate 16-step golden, finite normal samples, exact rest silence after 4 ms, CPU reference measurement, licence audit. Gate results below. |
| 7. Tests | Blocked (regression environment) | `packages/synth/test/psyfxseq.test.ts:6`; `packages/synth-dsp/test/psyfxseq.test.ts:35`; `apps/web/src/pages/Synth/pluginbridge.test.ts:251`: parser/timing/probability, seek/chunk parity, DSP silence/glide, host clocks, undo/redo. |

Three separate sources preserve old IDs 0–4 and need no extra per-slot lane selector: **5 Seq Pitch**, **6 Seq Filter**, **7 Seq FX**. Any lane can reach any existing destination through any of the four slots. Pitch is semitones/48: amount 1 into the existing 48-semitone pitch destination reproduces the lane exactly. Filter and FX are unipolar 0–1. Set the slots explicitly; enabling sequencing alone activates gate/probability. A 4 ms finite output slew silences rests including wet tails; the existing 10 ms modulation glide smooths held-note pitch/filter/FX changes. Steps preserve the note-length sweep.

Probability is keyed by the song seed/full node address, onset bar and absolute step ordinal. Bars here are four quarter-note beats; the ordinal distinguishes two repeats of a 16-step 1/32 pattern in one bar. Using the onset bar keeps a probability choice stable across a bar crossed during a step. All voices share this song-clock sequence. Fresh at beat 8 reproduces lane values; a fresh DSP's oscillator/filter/smoothing history is not claimed to equal an already sounding voice (§33).

Lane edits keep held notes: `packages/synth/src/engine/core.ts:297`, `packages/synth/src/engine/compile.ts:605`, `packages/synth/src/host/render-ahead.ts:299`, `packages/synth/src/host/browser/transport.ts:283`. Data/seed changes replace plans without rebuilding. Applied real parameters override timing in `seqWithParams`; the bridge writes matching stored timing on pattern edits. The light live host uses the audible playhead during playback (`packages/synth/src/host/live.ts:303`) and its own frame while stopped. Export reuses the existing `setBayClock` offset. Tempo was already host-written to Psy FX by `packages/synth/src/engine/events.ts:187`; no duplicate tempo scheduler was introduced.

CPU measurement used the DAW's EngineCore/measure.ts method: 48 kHz, 128 frames, four held Texture notes, all FX at 1, five alternating 20-second held-minus-asleep runs after a two-second warm-up. Baseline binaries/meta came from `be97ed299500ff4d0b347a64bbc10452ea684e7b`. Pro EQ measured **2.243% PC per instance**, in the same session; phone conversion is `PC × 4.335 / 2.243`.

| Psy FX state | PC % per voice | Phone estimate % per voice |
|---|---:|---:|
| Before FX2 | 4.283934 | 8.279 |
| After, sequencer off | 4.456208 | 8.612 |
| After, sequencer on | 4.438009 | 8.577 |

Enabled four-voice estimate: **34.309%**. The previously shipped descriptor was 8.369% per voice in another session; the before/after table uses one session's reference. On/off noise does not establish a CPU saving. The inherited FX1 CPU target is still missed. Common host scheduler work cancels in the standard held-minus-asleep calculation. Raw PC measurements are logged in `LABS.md:1081` and ignored `auditions/psyfxseq-cpu.json`; only converted phone measurements are in the Psy FX descriptor. Pro EQ and all other descriptors were preserved/restored after the full DSP build generated unrelated facts and a PC Psy Bass measurement.

Auditions are safe to open without a server:

- `/home/eyaln/Desktop/codex/my_project/cs-fx2/auditions/psyfxseq-on.wav`
- `/home/eyaln/Desktop/codex/my_project/cs-fx2/auditions/psyfxseq-off.wav`

Both are soloed through `renderSongToFile`, stereo float/48 kHz, eight beats at 145 BPM plus a short tail (3.510 seconds); peaks −20.17 / −19.41 dBFS. Compare the on file's pitch/filter/FX movement and rests with the off file's continuous held texture. Listening remains unverified; no FX3 face was built here. Reproduce with `node --import tsx packages/synth-dsp/scripts/audition-psyfxseq.ts`; add `--cpu --baseline-dir <FX1 module directory>` for the CPU comparison. The 16-step SHA-256 golden was intentionally created with `UPDATE_GOLDENS=1` and is identical at chunk sizes 37/100/128/4096 (`packages/synth-dsp/test/goldens/psyfxseq.json:1`); no measured levels or CPU are pinned.

Gate results:

- `npm run typecheck`: passed.
- `npm run build -w packages/synth-dsp`: passed; Psy FX rebuilt, unchanged modules checked.
- Requested focused regression command ran: 95 files, 1,669 passed, 30 skipped, 10 failures. Five failures were corrected (Node version in CPU provenance, and regenerated browser bundles). Follow-up `facts.test.ts`, `runtime-fresh.test.ts` and `surface-graph.test.ts`: 3 files, 156 passed, 30 existing skips. All four browser bundles are fresh.
- **Remaining regression blocker:** five existing ffprobe calls fail with `spawnSync ffprobe EPERM` in this sandbox: three codec tests at `packages/synth/test/core.test.ts:193`, two export probes at `packages/synth/test/render.test.ts:29` / `:37`. No tests were weakened or skipped. The export assertions preceding those probes pass. Direct shell ffprobe validates both audition files as `pcm_f32le`, 48 kHz, stereo. Coordinator: rerun the specified regression outside the worker sandbox before merge.
- The new parser/DSP/bridge tests pass (14 new FX2 cases). Final bridge run after the saved-data timing fix: 19 passed. A face reads the same data-only timing defaults as the compiler, so moving back to a descriptor default still persists an edit.
- `npm run bundle -w @creation-studio/synth`: passed; four committed browser bundles regenerated.
- `npm run build`: passed (existing Vite chunk/dynamic-import warnings).
- `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`: passed, no GPL/AGPL.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: run once, 12 tests passed; artifact refreshed.

Commits: **none — blocked by the session's read-only `.git` permission**. `git add` failed with `Unable to create .../.git/index.lock: Read-only file system`; approvals are disabled. The implementation remains in the working tree. A binary review patch including new files is saved at ignored `auditions/psyfxseq-review.patch` for the coordinator. Suggested subject: `FX2: add deterministic Psy FX step sequencing and bridge edits`, with trailer:

`Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

`HANDOFF.md:9` and `LABS.md:1071` record the branch state. No worker-started process is left running when this report is final.
