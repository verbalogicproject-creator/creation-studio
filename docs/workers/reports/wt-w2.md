# Wavetable W2 continuation report (2026-10-13)

The face editor implementation and its gates are complete. DAW drawing remains blocked on one missing host read accessor; the write route is present. No engine file was changed in this continuation. The coordinator's commits are `d917ff5` (W2 core/data), `023fc98` (write action) and `ef7326a` (source indices and live Mode fixes).

Done — editor model and controls. `packages/plugin-ui/src/instruments/wavetable/lfo-model.ts:27` implements snapped add/replace, move, removal and continuous pen strokes with skipped-grid-column filling. The model preserves per-point curves/tension; Shift makes `hold` segments. Seven presets are sine, triangle, saw up/down, square, kick drop (ramp then hold) and half-time wobble. The phase axis is 0..1, with 4/8/16/32 snap. `LfoEditor.tsx:78` binds pointer capture, preview-only moves and a single save at pointer-up; Escape, pointer cancel and lost capture cancel a stroke. Right-click/double-click remove a point. Arrow keys select/change height, Alt + arrows move phase, Enter adds, Delete removes, H toggles a held segment. Menu/grid controls use kit SAG IDs and keyboard access. No LFO phase feed exists in the face's current voice row, so there is no invented playhead dot.

Done — Wavetable tab integration. `WavetableFace.tsx:149` selects LFO 1..4 and shows its editor beside real shape, mode, retrigger, sync, loop, rate, cycle length, phase, rise, delay and smooth controls. Inactive LFO sections stay mounted for port discovery and parameter reveal switches the chosen LFO. The shared sync divisions supply dotted and triplet selections. CSS reserves the existing 236 px deck and uses compact controls; no default scrolling is added. Actual fitting at the default face size still needs Chrome.

Done — atomic activation. `apps/web/src/pages/Synth/wavetable.ts:64`, a file owned by the original W2 brief, now saves `data.lfo<N>Shape` and sets the matching `params.lfoN_shape = 5` in the same channel-instrument update. Thus the face only calls `bridge.action("lfo-shape", { lfo, shape })` once; it does not issue a second parameter commit. Host tests assert one undo step, Drawn activation and simultaneous undo of the curve/activation, plus rejection of malformed payloads. Every preset and add/move/remove/stepper output is checked by the actual page `parseLfoShape` in `wavetable.table.test.ts:95`.

Blocked — reading the saved curve in the DAW. Contrary to the continuation brief's assumption, the committed bridge exposes no node-data reader: `apps/web/src/pages/Synth/pluginbridge.ts:202` builds only an oscillator reference reader and `:678` passes `tableView.table` as-is. `pluginTables.ts:48` provides only frames/name/list/subscribe. There is a write action at `pluginbridge.ts:326`, but neither it nor `ParamBridge.TableView` exposes LFO shapes. Drawing from a local cache would lose loaded Sounds, external edits and undo, so the editor is explicitly disabled when the reader is absent. The exported face-local `LfoTableView` contract (`lfo-model.ts:10`) is ready for the host. The existing table subscription already reports node-data changes, so no new notification system is needed.

Coordinator handoff: replace the table exposure at `pluginbridge.ts:678` with the following (the structural extension is already consumed by the face; no schema change):

```ts
...(tableView ? { table: {
  ...tableView.table,
  lfoShape: (lfo: 1 | 2 | 3 | 4) => structuredClone(node()?.state.data?.[`lfo${lfo}Shape`]),
} } : {}),
```

One remaining authority question: will the coordinator add this read getter in its owned `pluginbridge.ts`? That file was explicitly forbidden in this worker continuation and was not edited. Bar anchor remains outside this continuation and requires an engine/host contract; just adding Wavetable to `BEAT_SYNCED` cannot implement it because the current instrument has no anchor/beat parameter path.

Done — verification. The focused gate passes **32 files / 496 tests**, including the committed Wavetable engine/readback regressions, all plugin-ui tests, the two new face-local editor test files (**12 tests**), Sounds and host table/shape tests. Legacy retrigger bit-identity and the live Mode/source movement regressions still pass. `npm run typecheck` passes; `npm run build` passes with the existing large-chunk/dynamic-import warnings; sellable licence audit passes (**38 modules, 158 production dependencies; no GPL/AGPL**). No dependency or descriptor CPU change. Regenerated SAG then the surface graph: **7/7 and 12/12 tests pass**; `surface check` reports current/integrity passed, with the existing orphan warnings. SAG bytes are unchanged because numeric parameter/layout declarations did not change; the graph reflects the updated LABS evidence. New editor controls mint stable IDs through the kit's existing `c:face.{action}:{addressKey}#{ref}` family.

Done — refreshed auditions after the engine fixes. `node --import tsx packages/synth/scripts/audition-wt.ts auditions` regenerated all twelve finite/unclipped solo WAVs, without normalization. W2 peak/RMS dBFS: drawn wobble **-14.03/-33.35**, kick drop **-12.21/-26.76**, rise pad **-12.10/-26.88**. The kick-drop audition now uses its shipped Sound's sine table pair instead of accidentally inheriting analog. The earlier W2 levels were measured while LFO 3/4 did not reach the matrix and are superseded. Files are ignored under this clone's `auditions/`; none are committed. No CPU benchmark was run in this continuation; the coordinator owns the 20 s × 5 qualification. Prior short-run numbers are not a shipping CPU result.

Not verified: real Chrome pointer capture, keyboard/menu focus, detached-window interaction, default-window geometry, loaded Sound/undo readback after the missing host getter, live audio, the user's ear, and full W2 CPU/extreme-duration qualification. The specific one-sample-rise and 60-second extreme tests have not been added or claimed by this face continuation. No browser, network, full suite, spending or server. Full hand testing is not yet safe to announce: the reader needs to land and the coordinator must build/start its server.

Commit message to use: `W2: add the drawable LFO face editor and atomic Drawn activation`

Trailer: `Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
