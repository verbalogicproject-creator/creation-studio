# Oracle web lane G2a, report

## Done
1. **`commitQuiet`** (`apps/web/src/pages/Synth/store.ts`): a pure `commitQuiet(state, {label, commands}, env)` and a store action `commitQuiet(label, commands)`. Source `agent`, queued for the server, logged, no undo step, redo stack untouched. (The store already had `quiet` with the same behaviour; `commitQuiet` is the Oracle lane's name for it, both stay.) Tests in `store.test.ts`: the undo stack is the same array, a later undo skips it, a refused batch changes nothing.
2. **Adding an Oracle track** (`addtrack.ts`): `addOracleTrackCommands(song, {name?})`, one envelope with the channel (head `oracle` 0.1.0, EQ insert, sends off, fader `ORACLE_TRACK_DB` -6) and the grid in `song.oracle` (`ORACLE_DEFAULT_ROWS` with engine ace-turbo, eight scenes `ORACLE_COLUMNS`, quantize `bar`, no cells); one undo step. `Browser.tsx` `addInstrument` handles `oracle` (click the Oracle in the Instruments list). Choice: Oracle is NOT in `TRACK_MODULES`, so the phone's Add-track sheet, `defaults.test.ts` and the rack drop (`editors/drops.ts`, not mine) do not offer it; dropping Oracle on the rack still says "cannot start a track yet". Tests: `addtrack.oracle.test.ts`.
3. **The face host** (`oracle.ts`): `gridView(entry)`, `oracleHost(channel, {store?, play?})`, `oracleHostFor(channel)` (one per channel, used by the frame), `createOraclePlayStore()` and the app's `oraclePlay`. `grid()` returns the same object until the trimmed grid changed by value (every song edit clones the song, so entry identity alone is not enough); `play()` is `EMPTY_PLAY` until fed. `subscribe` fires only for this channel's grid or play change.
4. **The action adapter** (`pluginbridge.ts`, `oracleAction`): all eight `oracle-*`, only on an Oracle's instrument node. `oracle-view` (needs stems unless `full`), `oracle-quantize`, `oracle-keys` (keys must be a ready cell; `null` turns it off) edit the song, one undo step each; keys also calls the session. `oracle-launch/stop/scene/arm/warm-up` call the session. Bad payloads and unknown names return false. `StudioBridgeDeps.oracle` injects a session for tests.
5. **Planners** (`oracleplan.ts`): `planWarmUp`, `planRefill`, `planCommands`, constants. See below.
6. **`PluginFrame.tsx`**: no INTERIM line needed (Oracle has a custom face); `faceOf` passes `oracle={oracleHostFor(channel)}` for module `oracle`.

## The `oracleSession` seam (for the engine lane), in `apps/web/src/pages/Synth/oracle.ts`
```ts
export type OracleSession = {
  launch(channel: string, cell: string): boolean | Promise<boolean>;
  stop(channel: string, row: string): boolean | Promise<boolean>;
  scene(channel: string, col: number, scene?: string): boolean | Promise<boolean>;
  keys(channel: string, cell: string | null): boolean | Promise<boolean>; // grid.keys is already updated
  arm(channel: string, armed: boolean): boolean | Promise<boolean>;
  warmUp(channel: string): boolean | Promise<boolean>;
};
export const NO_ORACLE_SESSION: OracleSession;   // every method returns false (the face says "not accepted")
export const oracleSession: OracleSession;        // forwards to the installed session (what the bridge calls)
export function setOracleSession(impl?: Partial<OracleSession>): OracleSession; // installs, returns the previous
export const oraclePlay: OraclePlayStore;         // .set(channel, OraclePlayView), .clear(channel?)
export function oracleHost(channel, deps?): OracleHost;  export function oracleHostFor(channel): OracleHost;
export function gridView(o: Oracle): OracleGridView;  export function oracleEditCommands(song, channel, name, payload)
```
The engine lane feeds `oraclePlay.set(channel, view)` (a new object per change) and writes arrivals with `synthStore.getState().commitQuiet(label, commands)`. `oracleplan.ts`: `planWarmUp(song, channel, {perRow=4, limit=24, bars=8})` returns `{cells: PlannedCell[], skipped}`; `planRefill(song, channel, {playing, warming}, {maxQueued=2})` returns `{cells, reason?}`; `planCommands(channel, plan)` makes the queued `add` commands (the engine sets `job`, `raw`, `asset` later with quiet commits). Warm-up: empty places only (a failed cell counts as occupied), row by row, free engines only (never `lyria`; `own` skipped, with a reason), prompt from the row (or its role's words), song tempo and key, stable seed, 8 bars. Refill: ACE `cover` of the playing cell nearest the end of its loop first, in the nearest empty column of its row, not a one-shot, not twice for a source in flight, at most N queued or generating in the whole grid, nothing while warming.

## Issue for the coordinator (schema/commands, not mine)
- **Keys off is a `{keys: undefined}` update.** Locally it works (the object spread removes the key, the inverse restores it), but a pending envelope is sent to the server as JSON, which drops `undefined`, so the server would keep the old `keys`. Needs either a command to clear an optional field or `keys: null` accepted by the `update` primitive and the `Oracle` schema. `oracleEditCommands` in `oracle.ts` is the one place to change.
- The grid has no stored column count; the eight scenes made at add time are what give a new grid eight columns.

## Not verified (needs Chrome, coordinator)
The face mounting in a real PluginFrame with the host, clicking Oracle in the Browser, the quantise and stem controls, the keys latch. Tests are on the store, bridge and pure functions.

## Commits
See `git log --oneline master..HEAD`.

## Gates
- `npm run typecheck`: clean. `npm run build`: built (`tsc -b` also typechecks the test files; it caught one error in my test, fixed).
- Focused: `store`, `oracle`, `oracleplan`, `addtrack.oracle`, `addtrack.perc`, `addtrack.wavetable`, `defaults`, `pluginbridge`, `pluginbridge.menu` tests, `apps/web/src/desk/wording.test.ts`, `test/boundaries.test.ts`: 11 files, 110 tests pass. New: 2 store, 2 addtrack, 12 oracle, 10 oracleplan.
- SAG regenerated (`surface.test.ts`: 7 pass) and the surface graph last (`surface-graph.test.ts`: 12 pass); neither changed a committed file.
