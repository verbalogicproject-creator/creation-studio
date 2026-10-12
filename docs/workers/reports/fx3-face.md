# FX3 worker report, `codex/fx3`, 2026-10-12

Idea: the glass is one note's five sweeps; the sequencer shapes that held sound in a fixed deck well.

| Part | State | Evidence |
|---|---|---|
| 1. Face and integration | Done | `packages/plugin-ui/src/instruments/psyfx/PsyFxFace.tsx:109`; registration `apps/web/src/desk/windows/plugins.tsx:29`; custom manifest `packages/plugin-ui/src/manifest.ts:34`. |
| 2. Tests and gates | Done | `packages/plugin-ui/test/psyfx-face.test.tsx:17`: every tab, exact editable port inventory, six states, all 15 gestures, all five lanes, lane switching/cancellation, one action, read-only context, 64 steps and timing. |

Implementation:

- `packages/plugin-ui/src/instruments/psyfx/model.ts:25`: actual rational Faust bend; `:26`: Downlifter's untouched-default reversal; `:32`: Texture triangle; `:37`: logarithmic cutoff axis after interpolation in Hz.
- `packages/plugin-ui/src/instruments/psyfx/PsyFxFace.tsx:51`: start/end/bend handles, gesture preview, one commit, cancel/reset/arrows, parameter menu and port. Hidden curve handles stay mounted; reveal selects their curve (`:149`). Click a trace or its key to select it.
- `packages/plugin-ui/src/instruments/psyfx/PsyFxFace.tsx:142`: Sources, Filter, five Effects stages in signal order, Sequencer, Modulation. Every tab uses a 350 px well. Comb/Vox is the final stage heading; Time and output remain in the Rail (`:170`).
- `packages/plugin-ui/src/instruments/psyfx/PsyFxFace.tsx:73`: five-lane step grid, numeric 16/32/64 step choices, FX2's exact rate IDs, swing, dim rests, keyboard step edits and refusal feedback. `packages/plugin-ui/src/instruments/psyfx/model.ts:52`: detached draft, interpolation across skipped steps, one complete `seq` action. `:85`: lane changes cancel the previous draft without a song edit.
- `packages/plugin-ui/src/instruments/psyfx/PsyFxFace.tsx:117`: bridge audition wrapper and note-relative held-key sweep/step playheads. Reduced motion freezes animation. Optional `PatternContext.tempo()` reads the host tempo at the audible beat (`apps/web/src/pages/Synth/pluginbridge.ts:373`); host test `pluginbridge.test.ts:344`.
- `packages/plugin-ui/src/bridge.ts:215`: mock `seq` action, timing writes and a frozen detached sequence context. `packages/plugin-ui/src/kit/Segments.tsx:14`: optional SAG identity on an unbound radiogroup for non-contiguous numeric choices; negative index means no preset key matches the host value, while preserving a keyboard tab stop. `Tabs.tsx` is untouched.
- `packages/plugin-ui/src/layouts/instruments.ts:624`: Step length wording; `:656`: FX2's three sequencer source labels. Plugin tokens only in the new CSS. No native select, middle dots or all-caps legends. All real editable parameters are placed, with no invented numeric ports.

Departures from the illustrative mockup:

- The glass uses the shipped DSP's rational bend and linear Hz interpolation, rather than the mockup's power bend/log-value interpolation. Otherwise the picture would describe another sound.
- FX2's real sequencer sources are **Step sequencer pitch**, **Step sequencer filter** and **Step sequencer FX depth**, IDs 5/6/7, rather than one unspecified source. Pitch, filter and FX lanes require explicit modulation routes; Gate/Chance control the output gate. A note-length sweep continues through rests.
- Steps are stored as 16/32/64, not 0/1/2. Rates follow FX2's `1/16`, `1/8`, `1/32`, `1/8T`, `1/16T` order. The silent FX2 pattern remains silent until gates are drawn; no demo pattern replaces saved data.
- Length keys label fractional **bars** accurately, including 1/16 bar (0.0625) and 1/4 bar (0.25). The mockup labels 0.25 as 1/16. Intermediate legal host lengths select no preset key.
- Both LFO Sync controls and the full effect Sync vocabulary remain available through compact choice menus; the mockup omitted/reduced them. Inactive controls dim according to real tuning/sync/tail/filter conditions. FX depth's saved sweep is amber/neutral; patina is reserved for modulation, per plugin-spec.

Gates, final:

- `npm run typecheck`: passed.
- `npx tsc -p apps/web --noEmit`: passed.
- Requested focused regression: **68 files, 807 tests passed**, including the state-matrix, no-loose-ends, wording, bridge and surface-graph gates. New face/controller cases: **41**; one new host-tempo case. The custom-face registry expectation was updated deliberately from AutoFace to Psy FX.
- `npm run build`: passed; existing chunk-size and dynamic-import warnings remain.
- Sellable licence audit: passed; no GPL/AGPL or new dependencies.
- SAG regenerated **once**, then the surface graph **once**; final regression verifies drift without update flags. `apps/web/public/sag-surface.json:1`, `packages/synth/surface-graph.json:1`.
- `git diff --check`: passed. No worker-started server, browser, test or build process remains running. No network, spend, push, sample-pack or `artifacts/` writes; no restricted source edits.

Chrome checks for the coordinator (not performed by this worker):

1. Use only the existing **Browser checks** song. After merge/build with the coordinator's server running, it is safe to test this face. Check at 100% and 200%, including a detached face; verify readable layout, menus, no clipped controls and an unchanged key-strip position across all tabs.
2. Pick each sweep through its trace and key. Drag all start/end/bend handles with multiple movements: exactly one Undo each; Shift fine, Escape/pointer cancel no undo, double-click reset and arrows. Check default Downlifter reversal and Texture's return. Cable an endpoint/bend: saved amber and applied patina must stay distinct. Reveal a hidden curve/tab port in wiring mode; check menu, anchors and cable marks.
3. Sequencer: enable it, draw Gate before auditioning, choose 16/32/64, then all five lanes. Fast drags should fill skipped steps and make one Undo, restoring the whole previous pattern. Test Chance, rests, all five rates, Swing, lane-switch cancellation and timing edits. Add Pitch/Filter/FX depth routes explicitly; listen for lane movement and silenced rests while holding a key, and release it to stop the playhead/note.
4. Test reduced motion, focus/arrow lane switching, every choice menu, Ctrl+Z/redo, and host tempo changes. The pointer/DOM wiring and audible result remain unverified: automated tests drive the shared controllers and server-render the face, not Chrome gestures.

Gaps and commits:

- **Commits: none.** Staging failed: `fatal: Unable to create .../cs-fx3/.git/index.lock: Read-only file system`. This session exposes `.git` read-only and disables approvals. All implementation files remain in the working tree. Suggested subject: `FX3: add compact Psy FX face and sequencer deck`; trailer: `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. An ignored review patch, including new files, is in `auditions/fx3-review.patch`.
- The requested playhead starts at the latest audition key press. FX2's audible sequence is **song-clocked**, as documented in LABS §83, rather than note-retriggered. The face does not alter that engine contract; this visual marker is audition phase, not engine step read-back. It observes this face's audition keys, not external MIDI/computer-key notes. Aligning all live/playback playheads with actual engine steps requires a coordinator bridge/engine clock contract.
- CPU optimisation and factory Sounds belong to the existing FX tracks; this face changes neither DSP nor measured cost. No new offline audio was rendered because the audio implementation is unchanged. Listening remains a coordinator check.
