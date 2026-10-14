# Oracle C2, lane E — Done

2026-10-14. Local clone `cs-oracle-engine`, branch `codex/oracle-engine`. Work is uncommitted. No network, browser, spend, commit or push. HANDOFF is outside this lane's explicit file ownership; the coordinator should add the completed lane and remaining browser/session qualification there. Generated browser runtime/SAG files are outputs of the requested gates; no app source was edited.

## Parts

| Part | Status | Delivered / limitation |
|---|---|---|
| 1. launch.ts | Done | Pure nextBoundary for immediate, beat, bar, 2bars, 4bars; strict next line; meter changes, 7/8, partial bars, tempo points, loop wrap. Uses the existing transport clock rather than introducing a second loop-time model. |
| 2. OracleUnit | Done | One shared-table AudioPlayer; current cell per row; independent row1_level…row8_level and gain in dB; equal-power launch/view/key replacement over xfade ms, including interrupted fades; launch/stop/scene/key/view; original-phase late entry; stems retain phase, rate and end; one-shot end notifications; ±24 Signalsmith keys, live pool/fallback telemetry and lease release. -Infinity mutes a level; zero xfade replaces immediately. |
| 3. value-only cells | Done | Program.oraclePlans keyed by instrument unit, no cells in unit structure; core.updateOracle(key, plan), stable structureKey, live player preserved on grid update. sampleAssets/missingSamples include full/stem audio. Pure Oracle addSamples returns false and never seeks. If the same asset is also used by an ordinary audio pattern/sampler, its existing restart policy remains. |
| 4. host/messages | Done | RenderAhead.oracle computes boundary from audibleFrame, queues on core at max(boundary, render cursor), posts applied state through callback/Worker/transport subscriptions. transport.monitorOracle(channel/null) exposes 20 ms shared monitoring for window visibility. The web lane must wire session, visibility, playback, lights and recorder. State resets on seek/rebuild; no window implementation in this lane. |
| 5. offline | Done | Oracle performance/MIDI silent with offline:true; ordinary recorded audio still renders. |
| 6. LABS | Done | §123 documents launch accuracy, late entry, meter/loop clock semantics, fixed-rate tempo limit, and completed mixing/compatibility checks. |

## Approved hook and completed row mixing

The coordinator approved the narrow gain hook on 2026-10-14. AudioPlayer.render accepts optional `AudioGain = (play: AudioPlay, frame: number) => number | null`. The hook supplies that voice's entry/region gain before stereo summation; null ends it and returns its stretcher. Nonfinite hook results become silence. stop(id, frame) retains its existing 5 ms cut. With no hook, entry fades, region fades, cuts and sample arithmetic stay unchanged.

Oracle owns the envelopes through this hook. Each replacement snapshots the outgoing row's coefficients, scales them together by cosine, and gives the new voice the sine. For a normally sounding row the sum of squared coefficients stays one, including rapid interrupted launches. The 15 mixing tests check rendered orthogonal sources and isolated rendered components, rather than merely testing the trigonometric identity. Correlated source material can still change the summed waveform's level. xfade is clamped to 0…2000 ms and captured per launch; zero removes outgoing voices at the replacement frame. Row levels and overall gain remain live, including on outgoing tails. Row1…row8 map to the current grid row order. Negative infinity silences exactly the requested row, or all rows for gain; NaN/positive infinity controls are ignored. Stop cuts every tail of its row, and completed fades release their voices instead of retaining silent looping/stretch voices. A first late entry still has the 5 ms entry fade; a replacement/stem switch uses its equal-power envelope without stacking a second late-entry fade.

Before editing AudioPlayer, `oracle-audio-fixture.ts` captured three 8,192-frame stereo SHA-256 renders into `test/fixtures/oracle-audio-before-gain.json`, along with the pre-hook source hash `50221dfbe50844afca88a6280fdccf766720ed4dcb5515cb3d255df98242cc38`. The deterministic fixtures cover tape resampling, late entry and real Signalsmith stretch, each with overlaps, fades, stop and reconciliation. All three still match the pre-edit hashes at chunk sizes 128 and 173. No golden was updated after the hook edit.

## Contract for the web lane

Browser export types: OracleMessage, OracleState, OraclePlaying from `@creation-studio/synth/browser`. Desk access stays through session.ts (web lane).

Call `transport.oracle(msg)`; Worker receives `{ type: "oracle", msg }`; RenderAhead accepts the same message. `oracle` is the Oracle/channel id, not the unit key.

```ts
type OracleMessage = { oracle: string } & (
  | { kind: "launch"; cell: string }
  | { kind: "stop"; row?: string }             // omit row: all rows
  | { kind: "scene"; col: number }             // zero-based column; ready/decoded cells only
  | { kind: "key"; note: number; on?: boolean; velocity?: number }
  | { kind: "view"; cell: string; view: "full" | "drums" | "bass" | "other" | "vocals" | "nodrums" }
);
```

All explicit operations use the grid's quantize setting. Keys default to on; on:false or velocity:0 releases that note if still current. Nonzero velocity is currently a trigger, not a level multiplier. The selected keys cell is grid.keys.cell; root defaults to MIDI 60 when absent, and semitones clamp to ±24. Shared-monitor MIDI also reaches Oracle keys at the render cursor. Unknown/unready/unloaded cells and inactive view requests are ignored, with no state launch claimed. Stop of an older key does not stop a newer current note. Scene leaves rows without a ready/decoded cell in that column playing. View affects the current cell only; saved future default views still travel via song.oracle value updates.

`transport.onOracleState(callback)` returns an unsubscribe function. Worker sends applied (not speculative queued) state:

```ts
type OracleState = {
  type: "oracle-state";
  oracle: string;
  key: string;                                // compiled instrument key
  kind: "launch" | "stop" | "scene" | "key" | "view" | "ended" | "reset";
  requestedFrame: number;                     // quantized boundary, absolute playback frames
  frame: number;                              // actual application / one-shot end / reset
  playing: {
    row: string; cell: string; asset: string;
    view: "full" | "drums" | "bass" | "other" | "vocals" | "nodrums";
    startFrame: number;                       // original phase clock, retained by a stem switch
    fromFrame: number;                        // actual launch/switch entry into render output
    endFrame: number | null;                  // null = looping, finite = one-shot exclusive end
    srcIn: number; srcOut: number;            // seconds in the selected decoded source
    rate: number; semitones: number; note?: number;
  }[];
};
```

Snapshots include every selected row; they exclude outgoing crossfade and stop tails. Diff cell/view/fromFrame to find newly launched regions; snapshots for other rows retain their earlier fromFrame. Recorder must start the audible region at fromFrame, retaining the phase difference from startFrame as its source offset, and map playback frames through beatAt/songPosition for playlist/loop splitting. State is posted while rendering ahead; UI must align the lights to the audible frame. Stem switches preserve phase but produce a new fromFrame and asset. Seek/rebuild produces reset with an empty playing array. Grid deletion also clears its player. If a row ends as a one-shot, ended is stamped at its exact exclusive end frame.

Open/close window: call `transport.monitorOracle(channelId)` / `transport.monitorOracle(null)`. This uses the existing single monitored-channel facility and does not itself set FLAG.PLAYING; the web lane manages transport play and shared arm ownership. Normal CPU telemetry carries current Oracle stretchFallbacks, including capacity/unavailable tape substitutions.

The foundation schema has no grid xfade field; the final descriptor's xfade parameter controls the launch envelope, in milliseconds. No parameter IDs changed. Continuous tempo ramps were not found in time.ts; points are piecewise constant. A region uses launch BPM / gate.conformedAt.bpm (or recipe.bpm); without either, rate is 1. Rate holds for the region. Host timing edits retain their existing seek behavior.

## Gates

- `npm run typecheck`: exit 0, final sources checked.
- `npm run build`: exit 0; 694 modules transformed. Existing large-chunk and ineffective-dynamic-import warnings.
- Focused command, skipping the two known ffprobe tests **by name**:

```sh
npx vitest run packages/synth/test/oracle* packages/synth/test/launch* packages/synth/test/audio* packages/synth/test/render* test/boundaries.test.ts --testNamePattern='^(?!.*(?:streams a WAV of the song plus its tail, identical run to run|writes 24-bit with seeded dither, reproducibly)).*$'
```

Result: **8 files pass, 105 tests pass, 2 tests skipped (107 total)**, exit 0. Skipped names: `streams a WAV of the song plus its tail, identical run to run` and `writes 24-bit with seeded dither, reproducibly`. Their ffprobe subprocesses are known sandbox EPERM failures; no subprocess retry or test-source relaxation. This gate includes 15 new mixing cases and 3 pre-edit compatibility cases, alongside prior launch, playback, schema, audio, render and boundary checks. No whole suite or flock.

- `npm run bundle -w @creation-studio/synth`: final result below, four runtime bundles.
- SAG regeneration then surface-graph regeneration run last; final results below.
- No browser, server, ear check or CPU measurement. Engine lane E is complete; end-to-end hand testing still belongs to the coordinator after the web/session merge and a running server. No claim of audible/browser qualification.

## Proposed commits (none made)

1. Oracle C2: schedule meter-aware launch boundaries on the transport clock; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
2. Oracle C2: add complete live row mixing and value-only host messages; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
3. Oracle C2: preserve pre-hook audio fixtures and refresh runtime and surface artifacts; Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

Final derived results: bundle exit 0 (4 runtime files); SAG regeneration exit 0 (1 file / 7 tests); surface-graph regeneration last, exit 0 (1 file / 12 tests). SAG bytes were unchanged; surface-graph.json reflects the completed LABS §121. Final whitespace check passes. Forbidden source ownership is unchanged: schema, commands, validation, descriptor IDs, app source and Wavetable files were not edited. The coordinator-provided untracked `docs/workers/briefs/oracle-engine-resume.md` was read and left untouched.
