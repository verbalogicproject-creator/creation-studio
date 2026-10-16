# DAW Wave 2b — lane C: inline automation clips

2026-10-16. Worker checkout: `../cs-autoclip`, branch `codex/wave2b-autoclip`. Work is uncommitted; nothing pushed. No browser, server, network, spending, sample-pack files, engine edits, coordinator-file edits, or dependency changes.

Status: implementation finished in owned files. **Named integration blocker: C5-shared-unique-tile**, below. Browser qualification remains the coordinator's.

## Numbered tasks

1. **Done — correct preview.** `playlist.ts:modMini` accepts a block span (`offset`, `length`, `patternLength`). The shared `curveAt` samples the real phase, including slices and repetitions. The exclusive right edge reads the outgoing pass's left limit. Immutable shape objects key a weak revision cache, bounded to 64 sampling configurations per revision. AutoClip samples only the visible part of long clips; point rendering and hit tests also restrict their repetition scan to the visible/hit window.

2. **Done — editor and pure maths.** `autoclip.ts` contains x-to-pattern-phase and y-to-unit-value conversion, repeated source-point instances, point/segment hit tests, stroke conversion and point-edit planners. `parts/AutoClip.tsx` draws inside automation blocks. It edits the first unmuted layer's y curve (or the first layer when all are muted). Other layers and z are preserved; the full Shape window remains their editor. The title and final eight pixels of the body remain available for arranging/resizing. D, C and T retain the playlist's clip behavior. The time-range highlight passes pointer events to clips underneath it.

3. **Done — Paint and steps.** P keeps a local stroke draft. Pointer-up runs `freehandToPoints` and `replaceSpan`, then sends one update envelope. Sparse forward/backward strokes split at pattern seams before simplification; later passes edit the same source points. Step mode fills touched playlist-grid cells with hold points, including cells skipped between pointer events. Select 1/16 in the playlist Snap row for sixteenth-note moves. The step toggle is transient editor state, shared by the tool-row control and clip menus; the resulting hold points are saved song data. The shared non-looping punch helper preserves nonlinear tails outside the painted range using the recorder's existing adaptive sampling policy.

4. **Done — Select.** E adds on empty clicks, moves a hit point within its neighbours, and bends a hit segment by vertical dragging. Right-click on a point offers deletion and outgoing-curve choices; right-click on a segment offers curve choices and reset bend. Smooth is a preset of the existing linear curve with tension 0.5; Linear resets tension. Exponential, logarithmic, hold, gain and equal-power use the engine reader's existing curve enum. Point edits, curve choices and tension drags each submit one envelope. Cancel, capture loss, a changed shape/tool and a second pointer discard the local draft. An edit beyond a shortened shape's end extends its existing length field in the same update, leaving the pattern clock unchanged; the schema's existing maximum shape length still applies.

5. **Blocked — C5-shared-unique-tile (owned menu paths are done).** Legacy knob/fader menus now enable Create automation clip and call the same creation planner used by `automationCommands`, with native values and patch-bay reach caps. The inline automation clip menu offers Step mode and Make unique; the playlist inspector uses the same unique path. Make unique still issues the coordinator's domain command, which copies the shape and cables. If the original has a Macros shape tile, `uniqueShapeTileCommands` adds a tile pointing at the new shape in that same envelope; the original tile continues to show the original shape. A full Macros surface refuses the combined operation with its existing explanation.

   **Remaining coordinator change:** `apps/web/src/desk/editors/verbs.ts:69`, the shared `clip.unique` handler, directly submits `makeUniqueBlock(...).command`. Route its result through `uniqueShapeTileCommands(song, made.command)` and submit that command list once (or show its returned problem), as PlaylistView now does. This gives the menu bar/palette/shared verb the same tile behavior as the inline menu and inspector, satisfying R2. That file is explicitly forbidden to lane C, so it was not edited. Shape/cable isolation already works through the shared verb; the missing part is the copied Macros tile.

## Copy and recorder risks handled

- `automationOn` prefers a matching cable with an active clip at the audible playhead, then a selected clip, then the existing fallback. A later copied cable no longer automatically hides the original's automation.
- Recorded rides use that cable's shape/layer and its placement's **pattern** length. A ride crossing original and unique placements splits at placement edges and punches the appropriate shapes in one submitted command list. Tests cover recording directly into a unique copy and crossing between the two sources, including undo.
- All inline copies edit the shared shape until made unique. z and other layers survive JSON serialization and undo. No undo relies on removing an optional field through `undefined`.
- The tile helper is supplementary to the core domain command; it does not replace or reimplement the coordinator's cable-copy contract.

## Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run build` (includes web TypeScript) | PASS; existing large-chunk and history Surface dynamic/static import warnings |
| Focused tests, `--maxWorkers=2` | **246 passed, 15 files** |
| SAG regeneration, `UPDATE_SAG_SURFACE=1`, `--maxWorkers=2` | **7 passed**; generated bytes unchanged |
| Surface graph regeneration, `UPDATE_SURFACE_GRAPH=1`, `--maxWorkers=2`, after SAG | **12 passed**; generated bytes unchanged |
| Sellable licence audit | PASS: 41 Faust modules, 160 production dependencies, no GPL/AGPL remaining in sellable profile |
| `git diff --check` | PASS |

Focused files: `autoclip.test.ts` (20 cases), `automation.test.ts`, `playlist.test.ts`, `playlistgesture.test.ts`, `playlistview.test.tsx`, `longpress.test.tsx`, `shapes.test.ts`, `shapeeditor.test.tsx`, `modrec.test.ts`, `modrec.ui.test.tsx`, `pluginbridge.menu.test.ts`, `pluginbridge.test.ts`, `desk/wording.test.ts`, `test/boundaries.test.ts`, and `packages/synth/test/wave2b-contracts.test.ts`.

The standard `npm run studio -- licence-audit --profile sellable` launcher was denied `listen EPERM` while opening tsx's local IPC socket. The one alternate invocation, `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`, succeeded. No approval escalation was attempted. No whole test suite was run.

## Browser and ear checks still needed

No worker server was started. **This checkout has built assets, but no running test URL is claimed.** Safe to test after the coordinator integrates the shared-verb hook and serves this build on a worker port with disposable data; never use the user's songs for automated checks.

- Create cutoff automation from a knob; draw a sweep with P; one Ctrl+Z restores it. Verify the body captures the stroke while title movement and right-edge resizing still work.
- Slice at a nonzero offset, lengthen into repeats, pan and zoom. Check the curve and point locations against playback at seams, including a pattern whose length differs from its shape.
- Choose 1/16 snap and Auto steps; paint across multiple cells in either direction. Listen for distinct held cutoff moves. Toggle steps from both clip and point menus and verify the tool-row indicator agrees.
- With E, add, move, delete, choose each curve, and bend rising/falling segments; check one undo for each gesture. Check cancellation and double-click opening Shape. Hold curves use the reader's existing hold behavior; tension alone does not change a hold segment.
- Duplicate a clip, edit shared points, make one unique, then edit and record into the copy. Check original/copy cable readouts and separate Macros tiles. Exercise the shared verb after the coordinator hook. Check a ride crossing the two clips and a transport loop wrap.
- Verify context sheets in both the desk and a detached playlist, clipping at viewport edges, and phone touch behavior. Browser pointer geometry, audio playback and audible results have not been qualified here; no audio artifact is claimed.

## Insights for the coordinator's log

- The inline editor and recorder needed the same nonlinear punch behavior. Sharing that helper fixes partial freehand edits without adding another interpolation rule; the engine's `curveAt` remains the reader everywhere.
- Copies introduce two separate references: cables identify the sounding automation source, while Macros tiles identify an editable shape. Copying only shape/cables preserves sound but does not expose the new shape on Macros. The small combined-envelope tile helper closes that UI gap without changing core schemas.
- Pattern phase is independent of the shape's length. Preview, point instances, seam splitting and recording must share that rule; rescaling to shape length makes a sliced or repeated editor disagree with the engine.

## Proposed commit (coordinator to make)

```text
feat(synth): edit automation clips inline on the playlist

Add offset-aware cached previews, freehand and point editing, grid hold strokes,
working creation menus, and recorder routing across unique automation copies.
Preserve nonlinear punch tails and expose copied tiled shapes on Macros.
Include focused tests and the lane report; finish C5-shared-unique-tile before merge.

Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```
