# Oracle face (C2 lane G1), report

## Done
- Hand-made face `packages/plugin-ui/src/instruments/oracle/` (`OracleFace.tsx`, `model.ts`, `fixture.ts`, `oracle-face.css`, `index.ts`); export paths `./instruments/oracle` and `./instruments/oracle.css` in `packages/plugin-ui/package.json`.
- Manifest entry switched from `auto` to `custom("oracle", ...)` with the eight actions listed (`packages/plugin-ui/src/manifest.ts`). `PRESETS_NOT_YET` keeps "oracle". `faces.test.tsx`: customs list and the state-matrix map updated on purpose.
- Registered in `apps/web/src/desk/windows/plugins.tsx` (import, css, `registerFace("oracle", OracleFace)`): the only line outside plugin-ui. Without a host it shows an empty grid.
- Grid view: up to 8 rows by 16 columns (default 6 by 8). Row header: name, level knob (`row<n>_level`), Stop. Column header launches the scene. Cell states: empty, queued, generating (pulse), ready, playing (bar-progress arc), failed (error as tooltip and in the inspector); a dot marks a launch waiting for the quantise boundary. Arrow keys move between cells.
- Eye monitor: one ring per row, arcs for bar progress, iris lit while the GPU generates. The eye-centred view is a "View" toggle (Grid / Eye): large eye plus a strip of cells per row plus scene keys. The user picks one in Chrome (`initialView` prop sets the first).
- Toolbar: View, Launch on (quantise: Now, Beat, Bar, 2 bars, 4 bars), Record arm, Warm up (waits while warming). Inspector for the selected cell: Stem segments (Full, Drums, Bass, Other, Vocals, No drums; off without stems), Keys latch. Key strip audition. Deck: Gain, Energy, Darkness, Density, Crossfade, Refill chance. Every descriptor parameter is a port (row levels for rows that exist).
- Choice to note: the stem switch is one control for the selected cell (selection follows focus or press), not one per cell, to avoid up to 128 radio groups; each cell shows its stem name when it is not Full.

## Contract for the web lane (G2)
Mount: `<OracleFace bridge={...} oracle={host} initialView?="grid"|"eye" />` (`OracleFaceProps = FaceProps & {...}`). The face reads nothing else.
`OracleHost = { grid(): OracleGridView; play(): OraclePlayView; subscribe(fn): unsubscribe }` (subscribe fires after either changed). Types in `instruments/oracle/model.ts`:
- `OracleGridView { rows: {id,name,role}[]; scenes: {id,col,name}[]; cells: OracleCellView[]; quantize; keysCell?; cols? }`, `OracleCellView { id,row,col,status: queued|generating|ready|failed, view (stem), hasStems, note?, error?, bars? }` (a trimmed `song.oracle[channel]`; `hasStems` = `!!cell.stems`).
- `OraclePlayView { playing: {row,cell,progress 0..1}[]; pending: cellId[]; generating; warming; armed }`. "Pending" = a launch waiting for its quantise boundary; "generating" lights the iris.
Actions through `bridge.action(name, payload)` (return false to refuse; the face then says "That change was not accepted."):
- `oracle-launch {cell}`, `oracle-stop {row}`, `oracle-scene {col, scene?}`, `oracle-view {cell, view}` (full|drums|bass|other|vocals|nodrums), `oracle-quantize {quantize}` (immediate|beat|bar|2bars|4bars), `oracle-warm-up {}`, `oracle-arm {armed}`, `oracle-keys {cell: id|null}`.
The face fires `oracle-launch` only for a ready cell and `oracle-stop` for a playing one. The web adapter (`pluginbridge.ts`) must accept these names; the mock bridge refuses them (as for any unknown action). No schema change is needed.

## Commits
See `git log --oneline master..HEAD`.

## Gates
- `npm run typecheck`: clean. `npm run build`: built.
- `npx vitest run packages/plugin-ui`: 33 files, 532 tests pass (including the new `oracle-face.test.tsx`).
- `apps/web/src/desk/wording.test.ts` + `test/boundaries.test.ts`: 11 pass.
- SAG regenerated (`UPDATE_SAG_SURFACE=1 ... surface.test.ts`: 7 pass) and surface graph last (`UPDATE_SURFACE_GRAPH=1 ... surface-graph.test.ts`: 12 pass); neither changed a committed file. `apps/web/src/desk/sag` plus the surface graph test: 55 pass.

## Not verified (needs Chrome, coordinator)
Looks and layout, animations, click and keyboard behaviour (tests are static renders plus the pure action and navigation helpers; there is no DOM environment), and the face inside the real PluginFrame with a host. The new SAG ids (`c:face.cell|scene|stop|view|quantize|arm|warm-up|stem|keys`) are not in the surface graph (face ids are not extracted); none of the SAG tests flagged them.
