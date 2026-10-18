# Pre-G06 L1: playlist clip gain and fades

2026-10-18. Worker: GPT-6.1 Sol via Codex, high. Checkout: `../cs-clipfades`, branch `codex/pre-g06-clipfades`.

Implementation **Done**. Browser interaction and audible qualification remain the coordinator's merge checks. All changes are uncommitted; no push, browser, server, spending, engine edit or user-data access.

## Tasks

| Task | Status | Result |
|---|---|---|
| 1. Fade handles | Done | Audio-only `fadeIn` / `fadeOut` hit parts. Handles move to the fade boundaries, drag inward to lengthen, snap to the playlist grid and use the tick grid with Alt. Draft curves are drawn over the waveform; release emits one `set_clip_fades` command in one envelope. Cancel commits nothing. Each fade fits beside its opposite. |
| 2. Gain line | Done | Audio-only `gain` hit part, 0.5 dB per vertical pixel, clamped to −60…+12 dB, draft dB readout. One command/envelope on release. Double-click resets only gain with `gainDb: null`; fades stay. |
| 3. Source waveform | Done | Asset peaks plus asset duration are cached. The miniature maps the clip offset and source window in seconds, pattern repetitions, source looping, stretch/source tempo and tape pitch. One-shots show their silent tail. Clip gain scales the displayed amplitude. Repeat seams respect offsets greater than one pattern and are hidden for one-shots. |
| 4. Crossfades | Done | Staggered audio edge overlaps on one lane offer Crossfade on right-click. Two `set_clip_fades` commands travel in one envelope: outgoing and incoming fades equal the overlap, with `curve: "eq"`. Conflicting outer fades are shortened to fit. The overlap overlay uses each actual fade's curve and length. Disjoint, different-lane and contained placements are not edge-crossfade pairs. |
| 5. Properties | Done | New anchored `ClipPopover.tsx`, opened by audio double-click/title or the shared `clip.properties` verb. Typed gain, fade lengths and curves, offset, source in/out, loop, playback mode, source BPM and pitch; Bake uses the existing shared verb and guards. Number fields commit on Enter or blur, one envelope per changed value; selects/toggles commit once. Reset uses explicit nulls. Esc/outside click closes; focus enters the dialog, Tab wraps, and focus returns on close. Uses the owning document for detached windows. Source/loop/stretch property edits make a shared pattern unique inside the same envelope. Only the two authorized verb entries were changed. |
| 6. Moves/copies | Done | `diffBlocks` detects gain and fades, including JSON-safe removals. Moves between lanes and duplicates retain the complete block. Resize fits existing fades into the shortened block. |

## Verification

All checks ran in this clone with a disposable test data directory and zero spending budget. No whole-suite run and no `flock`.

| Gate | Result |
|---|---|
| `npm run typecheck` | Pass, exit 0 |
| `npm run build` | Pass, exit 0, 735 modules transformed |
| Focused tests below, `--maxWorkers=2` | **7 files / 141 tests passed**, no skips |
| `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts --maxWorkers=2` | **1 file / 7 tests passed**; generated declaration unchanged |
| `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts --maxWorkers=2` | **1 file / 12 tests passed**; generated graph unchanged |
| `git diff --check` | Pass |

Focused files: `clip-fades-ui.test.ts`, `playlistgesture.test.ts`, `playlist.test.ts`, `playlist-range.test.ts`, `desk/editors/editors.test.tsx`, `desk/wording.test.ts`, and `test/boundaries.test.ts`. The CLI prefix `desk/editors/editors.test.ts` selects the existing `.tsx` file.

The new tests exercise the real gesture model and edit/store path: no envelope during previews, exactly one on release, both fade handles, Alt timing, gain limits, cancel, double-click safety, selected-overlap hit priority, the crossfade payload and its undo, exact properties payloads, source copy-on-write and unset undo, properties verb installation, reset, gain-only reset, move/copy/JSON reload, resize, and waveform arithmetic against synthetic peak fixtures. These are model/integration tests, not mounted browser tests.

After adding the 4096-beat overlap disabled state, typecheck/build passed again; clip-fades UI, wording and boundaries passed again (3 files / 32 tests), followed by SAG (7) and surface graph (12) in order.

Build warnings: the existing HistoryBody/Surface mixed static/dynamic import warning and Vite's large-chunk warning. No engine changes, so no runtime bundle rebuild, goldens, CPU measurement or licence-affecting additions were needed.

## Browser and ear checks still needed

**Not yet marked safe for user hand-testing:** this worker built the app but did not start a server. The coordinator should merge L1 with L2, rebuild, and run its own server using the Browser checks song before inviting the user to test.

1. Drag both top handles, with grid and Alt, including a sliced and repeated texture. Listen for the block-relative fade in L2; check one undo per drag and cancellation on a second touch.
2. Drag the gain line; verify the dB readout, waveform scaling and audible change. Double-click its line and undo: reset must retain the fades.
3. Double-click the audio title and use right-click > Properties. Type exact values and curves, press Enter or Tab, then undo; check Esc, focus return, viewport clamping, and a detached playlist window.
4. Set source in/out and offset on one of two placements sharing a pattern: its neighbour must retain its original source settings. Check waveform alignment with playback, including tape pitch, pitch-preserving stretch, one-shot silence and repeats.
5. Overlap two clips on the same lane, right-click the overlap and choose Crossfade. Verify both equal-power curves, one undo restoring both clips, and clickability of the selected clip's handles above its neighbour. Correlated sources can still rise in level with equal-power crossfades.
6. Move, duplicate and shorten a gained/faded clip; save/reload; ensure all settings survive. Verify P/E/D/C/T behavior remains tool-dependent.
7. Bake to tempo through the existing command; its existing measured-tempo/untrimmed-source guards still apply. Qualify the asynchronous operation with the coordinator's server.

No audio was rendered: L1 supplies UI/model edits; actual clip-envelope playback belongs to L2 and is not present in this checkout's engine. The exponential preview uses t²; the coordinator should confirm that L2's audible `exp` curve uses the same convention. The model caps a fade at 4096 beats; Crossfade is disabled with a reason for longer overlaps, which exceed the command contract.

## Insights

- A waveform needs two independent repeat clocks: the pattern restarts at `lengthBeats`, and a looping audio source wraps inside `srcIn..srcOut`. Treating either as a normalized whole-file strip misrepresents trimmed/sliced clips and silent one-shot tails. The asset's duration is essential for placing its peak bins.
- Selected clips already draw above overlapping neighbours. Matching the hit-test order to that z-order makes the exposed fade handles editable; drawing order alone is insufficient.
- Pointer capture can deliver double-click to the lane container. The audio action is also resolved geometrically there so opening Properties or resetting gain does not depend on the DOM event retaining the original child target. Audio double taps are exempt from the phone's old delete-on-double-tap behavior.
- Source settings live on patterns, while gain/fades live on placements. A clip-local properties panel needs copy-on-write for source edits to avoid changing another placement unexpectedly; the existing `make_unique` command makes that possible in the same undo step.

These findings are recorded here for the coordinator to incorporate into HANDOFF/LABS/emergent-insights; those files are outside L1 ownership.

## Proposed commits (not created)

1. Implementation and tests:

   ```text
   feat(playlist): add audio clip gain, fade handles and exact properties

   Draw source-window waveforms and crossfades, commit each gesture once,
   and preserve per-clip levels through moves, copies and JSON undo.

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
   ```

2. Worker report:

   ```text
   docs(workers): report pre-G06 clip fades lane and merge checks

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
   ```
