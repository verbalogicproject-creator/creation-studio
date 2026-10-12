# WT3 worker report, 2026-10-12

Worktree: `../cs-wt3`, branch `codex/wt3`. The face's idea is **the frame**: scan the real table stack on the left and compare the raw frame with the phase-warped frame on the right. The deck keeps one fixed height beneath it.

| Part | Status | Result |
|---|---|---|
| 1. Kit Tabs and Rail | Done | Six-state entries, automatic Left/Right/Home/End activation, roving tab stop, linked panels, remembered per-face choice with storage failure handling, bridge-derived cable dots, optional positive counts, fixed 236 px well. |
| 2. Read-only table bridge | Done | Optional contract, generated mock frames, studio catalogue and WAV decode reuse, shared cache per reference/fetcher, subscriptions and disposal. String refs preserve factory/asset identity and are accepted by the existing one-envelope table action. |
| 3. Registered Wavetable face | Blocked for the post-FM waveform only | Stack, applied sweep, gesture/reset/wheel, oscillator switch, table selection, six tabs, two EnvelopeGraphs, eight route slots, performance rail, key strip, real descriptor ports and parameter reveal are implemented. All phase-warps and position quantisation have a waveform preview. An actual post-FM waveform requires a played note and both oscillators; the supplied raw-frame/read-back contracts do not expose it. FM shows the dashed raw frame and an explicit hint. |
| 4. Table editor seam | Done | Optional `onOpenTool("wavetables")`; “Edit tables” appears at the end of the list only when that callback exists. The studio opens Samples and kits, which already contains the Wavetables tool. No table editor added. |
| 5. Tests and gates | Done | The specified tests, typechecks and build pass; extra native read-back, cache/decode, runtime freshness and licence checks pass. Chrome checks remain with the coordinator as requested. |

Implementation references:

- Small documented kit props and keyboard/storage helpers: `packages/plugin-ui/src/kit/Tabs.tsx:5`; Tabs: `packages/plugin-ui/src/kit/Tabs.tsx:36`; Rail: `packages/plugin-ui/src/kit/Tabs.tsx:70`.
- Optional table contract and string references: `packages/plugin-ui/src/bridge.ts:84`; native route ranges: `packages/plugin-ui/src/bridge.ts:99`; mock table data/action: `packages/plugin-ui/src/bridge.ts:178`.
- Studio catalogue/frame cache: `apps/web/src/pages/Synth/pluginTables.ts:11`; adapter table action: `apps/web/src/pages/Synth/pluginbridge.ts:285`; native matrix polling: `apps/web/src/pages/Synth/pluginbridge.ts:324`.
- Face: `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx:88`; deck and routes: `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx:142`; table/editor seam: `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx:162`; DOM-free gestures and drawing maths: `packages/plugin-ui/src/instruments/wavetable/model.ts:15`.
- Existing complete layout remains the face's control inventory; route target IDs now come from the engine's source of truth: `packages/plugin-ui/src/layouts/instruments.ts:473`.
- Registration: `apps/web/src/desk/windows/plugins.tsx:26`; host tool callback and self-hosted Barlow Semi Condensed: `apps/web/src/desk/plugin/PluginFrame.tsx:57` and `apps/web/src/desk/plugin/PluginFrame.tsx:27`.
- Tests: `packages/plugin-ui/test/tabs.test.tsx:11`, `packages/plugin-ui/test/wavetable-face.test.tsx:15`, `apps/web/src/pages/Synth/pluginTables.test.ts:15`, `apps/web/src/pages/Synth/pluginbridge.test.ts:251`, `packages/synth/test/wavetable-readback.test.ts:5`.
- Handoff and finding: `HANDOFF.md:18`, `LABS.md:1099`.

## Narrow engine addition

The existing native `param()` returns a saved target, so polling it could never animate an internal matrix route. Added a separate voice-0 `appliedParam()` getter and used it only in EngineCore's `appliedValue()` path. Position includes the oscillator's actual smoothing; base reads for the patch bay retain their existing behavior. The studio adapter now polls native matrix destinations as well as song cables, and refreshes destination modulation state when a slot changes. Native and external range contributions combine before clipping.

References: `packages/synth/src/engine/wavetable.ts:270`, `packages/synth/src/engine/core.ts:278`, `apps/web/src/pages/Synth/pluginbridge.ts:191`. All runtime bundles were regenerated using `npm run bundle -w packages/synth`. The regression compares observed and unobserved audio buffers exactly; read-back leaves saved values and audio unchanged. No parameter IDs, descriptor CPU values, audio algorithms, schema, command definitions, validator or forbidden lane files changed.

## Departures from the mockup

1. Real generated/shipped/imported frames replace its procedural sketches. At most sixteen offset traces are drawn, with the interpolated selected frame and engine-applied frame overlaid; the actual table's frame count is shown.
2. Static warps follow the engine. Bend uses its shared phase function; Sync uses its 1–16 ratio; Mirror mirrors phase; Quantise steps position. The mockup's Mirror amplitude fold and Quantise amplitude rounding would misrepresent the instrument. See `packages/plugin-ui/src/instruments/wavetable/model.ts:34`.
3. FM has no fabricated post-warp trace. Its raw frame and the hint “FM waveform needs the other oscillator and a played note” remain. Resolving this gap needs a host waveform feed or an approved, explicitly labelled reference-note preview. See `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx:117`.
4. The table and route lists use an in-face searchable overlay with keyboard navigation, focus return and a Tab loop, instead of the mockup's anchored, grouped thumbnail popovers. This keeps the list inside the scaled/detached face and avoids decoding every asset just to open a menu. See `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx:23`.
5. The performance rail keeps 36 px caps but puts numeric wells and applied values beside them, so all six controls fit the approved 236 px well. Main panels can scroll when extra applied readouts or wrapped controls need space; tab changes never move the key strip. See `packages/plugin-ui/src/instruments/wavetable/wavetable-face.css:69`.
6. Envelope knobs supplement the graphs, providing numeric entry and visible cable ports for every stage. LFO waveform glyphs and selector ordering keep the two LFO cards compact. The base face width remains the family's 960 px; glass height remains 300 px.

## Validation

- `npm run typecheck`: passed.
- `npx tsc -p apps/web --noEmit`: passed.
- `npx vitest run packages/plugin-ui apps/web/src/desk apps/web/src/pages/Synth/pluginbridge.test.ts packages/synth/test/surface-graph.test.ts`: **65 files, 743 tests passed**.
- `npm run build`: passed. Vite still reports large chunks and the History Surface static/dynamic import warning.
- Extra native read-back, existing Wavetable and runtime freshness checks: **3 files, 28 tests passed**.
- Studio table-cache/decode and bridge checks: **2 files, 21 tests passed**.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`: passed, 7 tests. Regenerated once; the SAG bytes were unchanged because the control inventory is unchanged.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: passed, 12 tests. Regenerated once after source and LABS edits; the artifact records the new LABS finding.
- Sellable licence audit: passed, 31 modules and 157 production dependencies. The `npm run studio` wrapper cannot create its tsx IPC socket in this sandbox (`listen EPERM`); the same CLI ran successfully with `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`.
- `git diff --check`: passed. No network calls, paid operations, browser runs, pushes or server starts were performed. No test/build/server process remains running.

The keyboard/gesture tests exercise DOM-free helpers and server-rendered accessibility/port structure, matching the existing kit tests. Actual pointer capture, geometry, zoom, detached-window behavior and hearing the keys remain unverified until the coordinator's Chrome pass.

## Coordinator Chrome checks, 100 % and 200 %

After review/merge, build and start the coordinator's own server. This worker has built assets but has no running server, so it does not claim a live “safe to test” session.

1. Open a Wavetable instrument in the Browser checks song. At both scales, compare the smoked bezel, 300 px glass, six-tab lip, 236 px deck and performance rail with the approved design. Check numeric wells/readouts, clipping, overflow and vector sharpness. Switch through every tab; the audition keys must keep their vertical position.
2. Use Left/Right/Home/End on the tab lip. Confirm automatic selection and one tab stop. Choose a tab, close/reopen and reload; that face should remember it independently of other faces.
3. Switch Oscillator 1/2. Drag its stack several times in one hold, release, Undo once and Redo. Only that oscillator's Position should change. Shift is fine movement; wheel edits its Warp amount; double-click resets its Position. Confirm equal pointer travel at 100 % and 200 %. Cancel a drag with Escape; close/minimise/detach while interacting and check that no gesture stays open.
4. Set Oscillator 1 Position near 50 %, route LFO 1 to it with nonzero depth, and hold/play a note. Confirm the route count, Oscillator tab dot, patina reach, live frame and set/applied readout. Repeat with Oscillator 2 audible. Disable the source/depth and confirm the mark/read-back clears. Add an external cable too and check their combined reach. Under reduced motion, the sweeping frame freezes while applied numbers continue updating.
5. Try None, Bend, Sync, PWM, Mirror and Quantise. Compare raw dashed versus warped solid traces; Quantise must step frames. FM should display its limitation hint and raw frame without a false post-FM curve. An accurate live FM waveform is the remaining Part 3 gap.
6. Pick generated, shipped AKWF and imported tables from the name button. Verify search, keyboard navigation, Escape/outside close, focus return and frame counts. One pick must be one undo step, including restoring the prior table's frames/name. Try “Edit tables”: it should open Samples and kits; the existing Wavetables section is there. A host without `onOpenTool` must omit that entry.
7. Reach all eight route sources, targets and depths. Verify the table list, route lists and port parameter menus stay usable at 200 % and in a detached window. Test depth drag/reset/arrows and one Undo. Reveal a hidden tab/oscillator parameter through SAG; it must become visible and focusable.
8. Hear audition keys, check note-off after pointer cancel/blur and closing the face, and test all four envelope stage controls/handles. In LFOs, Hz dims cycle length and Beats dims rate. Try the six rail controls under active modulation, preserving access to Output.

## Commits

**None created; commit creation is blocked by the sandbox.** Git can read this branch but `.git` is explicitly read-only. The first authorized step commit failed with:

```text
fatal: Unable to create '.../cs-wt3/.git/index.lock': Read-only file system
```

No approval was requested and no push attempted. All implementation, tests, generated artifacts and this report remain reviewable in the working tree. The coordinator must commit them from a writable Git context, using the requested trailer:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

Suggested subjects for the reviewed changes: `WT3: add fixed deck tabs, performance rail and read-only table bridge`; `WT3: build the compact Wavetable face and native matrix display`; `WT3: verify face gates and refresh surface evidence`.

Emergent insights: the native matrix and song cables can share the existing modulation display contract once applied read-back is separate from saved targets; this is implemented and recorded in LABS §82. No additional speculative upgrade proposed.
