# DAW Wave 3, lane O: compact Oracle face

2026-10-18. Branch `codex/wave3-oracle-face`, checkout `../cs-oracle-face`. The three enumerated implementation tasks are complete and uncommitted; the design's additional host preset-menu relocation needs coordinator-owned files. No push, spending, GPU job, browser, real-library write or audible render was performed.

## Task status

| Task | Status | Result |
|---|---|---|
| 1. Compact face | **Done (implementation); browser qualification pending** | Responsive 420–960 px face, approximately 352 px tall for six rows without keys by CSS geometry. 28 px head, Launch menu, Record, Warm up, 16 px scenes, 26 px cells/row heads, role ticks, level sliders and stop squares. Ready edge, playing fill with bottom progress bar, pending launch dot, generating stripes, dashed GPU waiting and failed `!`. Selected strip carries the row/scene, gate BPM/key or failure reason, full-labelled stem segments, Keys and Re-roll. Six small sound knobs; keyboard only in keys mode. At 960 px, ResizeObserver selects 16 columns and the eye appears beside the grid. |
| 2. CompactSlider | **Done** | Exported through the kit, with the six-state kit gate entry. 38–120 px width, 14 px hit area, 4 px track, 3×12 px thumb; 38/62 px Oracle sizes. The optional default-position mapping puts Oracle's 0 dB detent at 75% while retaining its actual −60…+6 dB range. Horizontal drag, Shift fine, wheel, double-click reset, arrows, Shift+arrows, PageUp/Down, Home/End, Escape/cancel and ARIA. Right-click/Shift+F10 use ParamMenu; “Type a value” opens an exact entry alongside host link/automation actions. Set/applied patina, default detent and hover/focus/drag readout. Readout and entry use the owning document's portal so grid scrolling cannot clip them. |
| 3. Contract and host | **Done** | `OracleCellView.bpm?`/`key?` come only from `cell.gate`, never recipe targets or the song key. `oracle-reroll {cell}` reaches the Oracle session. The planner preserves position, prompt, knobs and bars, changes the seed, and explicitly selects local `ace-turbo`; a cover keeps its source. Other recipe tasks become ACE text-to-music. It waits for the normal save barrier and uses the existing POST `/api/oracle/:song/cells` with one interactive cell. No new server route or cloud path. |

**Design ancillary item, blocked by lane ownership:** moving Oracle presets into the host window title menu. The face strip is removed as designed, but no equivalent host menu exists yet; see the note below.

The row/cell count limits stay at 8×16. Existing columns beyond the first eight remain horizontally accessible in a narrow window. Full stem names, row names, cell state, pending launch and key-cell information remain in accessible labels/tooltips. The old Grid/Eye toggle and preset strip are removed; width decides the eye. The design's further proposal to place presets in the **host window title menu** is not implemented: PluginFrame currently exposes scale/bypass, and host window-menu files are outside this lane. The preset bridge remains intact; the coordinator must supply that host menu if Oracle preset access is required. The legacy `initialView` prop is accepted but ignored.

Re-roll replaces the whole cell in one envelope and one undo step, keeping collection order. This clears stale audio, stems, gate, job and error fields; undo restores the previous complete cell, including after the new result arrives. Background progress/results remain quiet commits. Missing/busy cells and duplicate requests are refused; undo/song changes cancel page polling and stale replies cannot overwrite the restored cell. Cancelling page polling does **not** cancel GPU work already accepted by the server (the existing API contract).

Re-roll is disabled while recording, and the session also refuses it with a plain reason. Oracle takes snapshot cell data when armed and later commit launches by cell id; replacing that id's audio during a take would risk recording a different source. Stop recording before re-rolling.

The existing API poller previously left every in-flight cell “queued”. It now writes `generating` for loading/running jobs, once per status transition, so the actual face can show stripes and light its iris even before audio transport starts. Waiting jobs retain the dashed state. Playback progress and pending lights still use the existing audible-clock play feed (R7).

## Ownership notes

- All session changes are inside its Oracle block: one import, re-roll installation/record-arm guard, and the generation-light status check.
- Necessary bridge registration: **one case** in `pluginbridge.ts`'s existing Oracle-only switch forwards `oracle-reroll` to the session. It is the only changed line in that file; without it the face action would always be refused. This host file was not separately named in the owned globs.
- No synth schema, command, validator, playlist, mixer, Ears, workspace/registry, DSP, descriptor, sample or server changes.
- HANDOFF/LABS were left to the coordinator under lane ownership; the facts to fold into them are here.

## Gates and evidence

| Gate | Result |
|---|---|
| `npm run typecheck` | **Pass** |
| `npx tsc -p apps/web/tsconfig.json --noEmit` | **Pass**, also included in the final build |
| `npm run build` | **Pass** after the final implementation; 737 transformed modules. Vite reports the existing History Surface import/chunk-size warnings. |
| Focused tests, `--maxWorkers=2` | **260/260**, **13 files**, including the kit gates, six-state matrix and wording/boundaries. |
| Re-roll check after preserving collection order | **9/9**, with a neighbouring cell and exact JSON undo. |
| `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts --maxWorkers=2` | **7/7**, no generated diff. |
| Then `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts --maxWorkers=2` | **12/12**, no generated diff. |
| Sellable licence audit | **Pass**: 41 Faust modules, 160 production dependencies, no GPL/AGPL in the sellable profile. |
| `git diff --check` | **Pass** |

The 13 focused files are:

- `packages/plugin-ui/test/{oracle-compact,oracle-face,kit}.test.tsx` and `gates.test.ts`.
- `apps/web/src/pages/Synth/{oracle,oraclereroll,oracleApi,oracleplan,oraclerefill,oraclerec,addtrack.oracle}.test.ts`.
- `apps/web/src/desk/wording.test.ts` and `test/boundaries.test.ts`.

The compact tests render with React SSR and invoke captured real React event handlers for re-roll and pointer/reset/keyboard gestures; controller tests verify one begin/set/commit per one-shot gesture, repeated pointer release, fine drag, cancellation and range endpoints. They also check exact-menu composition, labels, measured facts and CSS contracts. **They do not measure browser layout, physical height, focus/portal behaviour, the installed wheel listener, zoom or live GPU/audio behaviour.** No full suite was run, as required for workers. No engine bundle was needed because the engine did not change.

The normal `npm run studio -- licence-audit --profile sellable` failed because the sandbox denied tsx's IPC Unix socket (`listen EPERM`). The one alternate approach succeeded:

```sh
STUDIO_DATA=/tmp/cs-oracle-face-licence-audit STUDIO_DAILY_USD=0 node --import tsx packages/cli/src/index.ts licence-audit --profile sellable
```

## Screenshots and live qualification needed from the coordinator

Use the Browser checks song and an isolated server/data folder. The web build is ready; **no worker server was started**, so this is not an announced live safe-to-test window. The host still uses its generic instrument-window opening geometry; resize the content to 420 px for compact qualification and 960 px for the wide face. Per-Oracle initial window geometry remains a coordinator/host decision.

1. **420 px, idle:** six rows, eight columns, selected ready cell with real measured BPM/key, all six knobs; verify actual height around 355 px and no accidental horizontal scrollbar.
2. **420 px, playing:** two playing cells with different progress, one pending launch, one GPU-waiting cell and one generating cell. Capture iris, stripes, dashed edge and corner dot. Listen for launches/stops at the chosen quantise boundary and confirm the bottom bars follow heard audio.
3. **420 px, failed:** select a failure, capture the reason and enabled Re-roll; hover the reason/cell to check full text.
4. **Slider:** capture hover readout, right-click menu and exact entry on the first row; test ordinary/Shift drag, wheel, double-click, arrows/Shift, pages, endpoints, Escape and one Ctrl+Z. Test applied patina with an existing cable. Check the portal in a detached face, and at 100%/200% scale.
5. **Keys mode:** key mark and short keyboard only when enabled; turn it off again. During a take, Re-roll must be disabled; stopping the take re-enables it.
6. **960 px:** sixteen columns plus the eye alongside; resize back down and verify access to any occupied later columns.
7. **After the worker wave, GPU available:** one deliberate free ACE Re-roll, wait for ready, launch/listen, then undo and verify the former cell's audio returns. Confirm its recipe engine is `ace-turbo`, its seed changed, and no paid provider was invoked. Do not run GPU work beside worker builds.

## Insights for the coordinator's logs

- Cell-state art needs real progress-state writes: a static face can draw “generating” perfectly while a poller that only commits terminal results leaves every live cell saying “waiting”. That small host/face connection is now implemented without another store or telemetry source.
- A dense slider's hover readout and exact editor need the same owning-document portal discipline as ParamMenu. Horizontal grid scrolling otherwise clips first-row readouts; detaching the face also rules out assuming the opener's document.
- Replacing a recorded cell in place exposes an identity/lifetime rule: Oracle take commits resolve cell ids against the current song. The current re-roll guard prevents replacement while armed. Immutable cell revisions would be the longer-term way to support re-roll during a take; no schema expansion was made here.

## Proposed commits (not created)

```text
feat(plugin-ui): add the compact parameter slider with exact entry and kit gates

Add horizontal/fine gestures, keyboard, ARIA, detent mapping, applied patina and owning-document readout/entry portals.

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

```text
feat(oracle): implement the compact responsive clip-grid face

Build the selected 420 px design, measured cell facts, state edges/progress bars, sound row, conditional keyboard and wide eye layout; extend the action manifest and tests.

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

```text
feat(oracle): wire undoable local ACE re-roll and generation progress

Forward the Oracle bridge action, preserve cell order and exact undo, wait for save, guard active takes and stale jobs, and report measured gate facts and pipeline progress. Include the lane report and host tests.

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```
