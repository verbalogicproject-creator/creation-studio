# Review: trust wave and Oracle C2 foundation

Read from the commits through `4ce0e54` and the files named in the brief. Nothing was changed.

## Stretch guard

**Minor** — `packages/synth/src/host/browser/transport-worker.ts:59` and `packages/synth/src/host/telemetry.ts:33`. A live tape substitution is posted only when CPU telemetry posts, which is at most every 250 ms, and only for voices still alive at that instant. A stretched region shorter than that gap (a one-shot, a loop restart) can play at tape pitch and never appear in the status bar. `transport.ts:645` then clears the warning whenever `FLAG.PLAYING` is off, which is right for stop, but it does not recover a miss. Post the fallback list on the first change, not only on the CPU timer.

**Minor** — `packages/synth/src/engine/audioplayer.ts:95`. `startStretch` also returns no stretcher when the resampled slice rounds to an empty span (`stretch` path around `audioplayer.ts:115`), after handing the stretcher back. Offline then throws "stretch library unavailable". Live plays tape and labels the reason `unavailable` even though the library ran. Distinguish an empty slice from a missing library.

**Nit** — `packages/synth/src/node/fit.ts:26`. Unlike `render.ts:161`, `renderFit` never calls `releaseAudio`. Offline stretchers are not in the live pool, so this does not stick them there; they wait for garbage collection, including when the render throws.

Offline export itself is clean: `render.ts:104` sets `offline: true`, a missing library throws and names the block (`audioplayer.ts:100`), and `releaseAudio` runs in `finally`. Live fallbacks sit on the current voices only (`audioplayer.ts:80`, `core.ts:323`) and the status bar drops them when the count is 0.

## Wavetable W5

No finding. `held` in `wt.ts:221` keeps a bank while a live voice's `holdsBank` or `wantsBank` is true, including the fade's previous bank (`wt.ts:447`). `saveBank` trims with that bank protected (`wt.ts:244`). Offline `EngineCore` does not set `slicedPreparation`; `prepareWarp` (`wt.ts:257`) finishes the generator before any audio. `stepWarpPreparation` (`wt.ts:286`) uses `performance.now` only on the live render-ahead step (`render-ahead.ts:520`). A cold live switch still waits on the wall clock; that does not enter an offline render.

## Loudness profiles

**Minor** — `packages/synth/src/node/export.ts:217`. The clip warning is still "true peak above -0.1 dBTP" for every profile. A club report (`-0.5 dBTP`, `export.ts:68`) can say the peak is over the ceiling while this warning stays quiet, or the reverse for a custom ceiling. Compare against `report.targets.truePeakDb`.

No finding on the rest. The sheet sends `club` or `{ lufs, truePeakDb }` (`exportApi.ts:51`); streaming omits `target` and the server default is streaming. `GET /:id/export/file` only reads a finished file (`synth.ts:227`). Custom bounds match the server schema. `keys`-style JSON loss does not apply: `profile` is written on the summary (`export.ts:110`).

## Oracle C2 foundation

**Major** — `packages/synth/src/commands.ts:362` and `:368`. Pattern reuse ignores `lengthBeats`, `stretch.mode`, and `stretch.sourceBpm`. It only matches channel, asset, `srcIn`, `srcOut`, loop, and semitones.

A later launch of another cell with the same asset and trim but `lengthBeats: 8` reuses a pattern whose `lengthBeats` is 4. `unroll.ts:40` restarts the audio every pattern length, so an 8-beat loop plays as a 4-beat loop. If that launch's `offset` is 6, `validate.ts:119` rejects the whole take (`offset` must be `< lengthBeats`), so nothing is recorded.

Separately, stretch is added only when `semitones` is non-zero. Semitones 0 plays at rate 1 (`events.ts:148`). Semitones 2 stores `mode: "stretch"` and `sourceBpm: conformedAt.bpm`. Same cell, file conformed at 120, song now 145: the root block stays at tape speed and the transposed block runs at 145/120. Include `lengthBeats`, `mode`, and `sourceBpm` in the key, and record stretch at 0 semitones when the conform tempo is not the song tempo.

**Minor** — `packages/synth/src/commands.ts:357`. If `${oracleId}-${rowId}` already names a channel, the take does not create one. An instrument channel has no audio player (`compile.ts:579`), so `audioEvents` drops the blocks and the take is silent. The same string can also exceed `Id`'s 80 characters and fail the whole command. Refuse that id, or allocate a free audio-channel id.

**Minor** — `packages/synth/src/commands.ts:378`. A muted lane whose blocks are all this row's audio still "fits". New blocks land on it, and `unroll.ts:37` plays nothing on a muted lane. Skip muted lanes and open a new one.

No finding on one-undo-step (`applyCommands` returns one inverse list; the schema test round-trips it), `keys: null` surviving JSON (`oracle.ts:94`, `oracleEditCommands` at `oracle.ts:155`, `applyPrimitive` keeps null), `removeTrack` removing the grid and restoring it (`routing.ts:352`), or project slots for `asset`, `raw`, stems, and `recipe.source` (`project.ts:60`). Overlap on a lane is half-open and updated as the take is built (`commands.ts:376`).

## Oracle face and web

**Minor** — `packages/plugin-ui/src/instruments/oracle/OracleFace.tsx:137` and `oracle-face.css:36`. The grid view sets `--cols`. The eye view's chips do not, so they stay on the CSS default of 8. A grid with 10–16 columns shows that many scene buttons and wraps the cells underneath them. Set `--cols` on the eye stage too.

No finding on zustand selectors (the new reads are field selectors or memoised `grid()` / `play()`), effect cleanup (`OracleFace.tsx:74` and `:80` both return unsubscribers), `commitQuiet` (no undo step, `store.ts:120`), or adding an Oracle track as one envelope (`addtrack.ts:134`, `Browser.tsx` calls `edit` once). `oracleHostFor` keeps one host per channel for the page lifetime; subscriptions end when the face unmounts. Warm-up and refill never select Lyria (`oracleplan.ts:72` and `:118`).

## Security

No finding. Export and fit that render are POST. `GET /:id/export/file` does not render or spend. Those routes sit under the existing `/api/*` Origin guard.

## Determinism

No finding for offline renders. Stretch either uses a fresh offline stretcher or fails the render. Wavetable offline banks are built with `prepareWarp` before audio, independent of the live slice clock and of whether a bank was already cached (a finished bank is a pure function of the table and the mode).