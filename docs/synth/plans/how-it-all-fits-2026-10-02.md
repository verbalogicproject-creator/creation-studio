# How it all fits: sound path, patch bay, modulation blocks, playlist, recorder, Patch view (2026-10-02)

> **Superseded 2026-10-11** by `docs/reviews/how-it-works-2026-10-11.md`. Kept for history: phases 1–5 were built; 6–9 moved to P4.4, P4.1–P4.3, the DK Routing view and Phase 6.

## Context

The user's reading of where the studio stands: the instruments and the two rolls work, but only as a loop. To write music, the piano roll and a **modulation recorder** need the **playlist**, and the playlist needs the **patch bay** underneath it ("a place for modulation recorded blocks… the middle ground between Lyria and the rest of the DAW… the macros should actually be part of the patch bay"). They also asked to **clean up the connections for optimal sound**, to **plan big**, and to keep building while they test by hand when they can. Planned with the user's planner prompt (`/storage/emulated/0/prompts/planner.md`): evidence first, questions only for decisions that are theirs.

**What the evidence showed (two read-only explorations, 2026-10-02):**

- The song format has **two automation models that nothing plays** (`AutomationPattern` and `AutomationLane` in `packages/synth/src/schema/song.ts`; `unroll.ts:45` skips automation; nothing in `engine/` reads `song.automation`). Painted **shapes** are what plays.
- A shape **cannot be placed like a block**: one `start` per shape, and in `once` mode it holds its first value before the start and its last after the end, so it never lets go of its target (`engine/bay.ts:247`, `shape.ts:25–63`).
- The engine **does not evaluate control or macro cables**; the page does (`apps/web/src/pages/Synth/bay.ts` `evaluateBay`, `audio.ts` `pushBound`) and pushes values through slots. So an offline render ignores them (LABS §53).
- Blocks already repeat their pattern, may overlap, and carry `offset` and `muted`; lanes are free containers; Lyria takes already land as audio blocks (`designer.ts` `audioTrackCommands`). **The playlist's data exists; its view does not** (`EmptyView`).
- The rolls edit "a pattern" (`rollui.ts` `useRoll.pattern`) and take the playhead from the first block that plays it (`roll.ts` `patternBeatAt`): **no notion of the block being edited**.
- The shape editor's Record tool records ONE control into ONE layer and is not reachable from the Macros tab.
- Sound path (B16 audit): the wiring is bit-identical to the audition renders; what differs is the default song (drums drive the limiter, bass defaults, a hot Acid track).

**Decisions**

| Decision | By | What |
|---|---|---|
| Recorded ride on playback | user | **The control moves by itself**: the recording drives the slider, knob or pad; everything cabled to it follows; grabbing it takes over until release |
| Placing blocks on the phone | user | **Paint with a chosen pattern** (a strip at the bottom; tap or drag on a lane); tap selects, drag moves, double tap deletes, as in the piano roll |
| New-song defaults | user | **Adopt now** ("rolling" bass, drums −12 dB, a quieter Acid, limiter only for accidents); existing songs untouched |
| Pace | user | **Keep building, test when possible**; the birthday project gets its own session and pauses this |
| What a modulation block is | evidence | **A shape placed by blocks.** The curve lives in a shape; an automation pattern refers to it; blocks place it, any number of times; outside its blocks it lets go. Its destination is a cable, so the playlist sits on the patch bay |
| Who evaluates controls and macros | evidence | **The engine.** One code path live and offline; a recorded ride can drive a control; export is right by construction |
| The two unused automation models | evidence | **Retired** (one way to automate) |
| Rolls and blocks | evidence | A roll opened from a block edits that block's pattern and follows that block's playhead |

Earlier user decisions stand (PLAN.md): FL-style free lanes; the Patch view as nodes, cables, on/off/solo, orbs; macros belong to the patch bay; wiring mode.

## Architecture in one picture

```
notes (rolls, recorder)      controls (Macros tab)      modulators, meters, song
        │                         ▲      │                      │
        ▼                         │      ▼                      ▼
   MIDI patterns      modulation blocks ──► connections table (the patch bay) ──► parameters
        │              (shape + blocks)          evaluated by the ENGINE
        ▼                         ▲
   blocks on lanes  ◄── the PLAYLIST arranges all three kinds ──►  audio blocks (Lyria takes)
```

Everything is still the song; views edit it through command envelopes; the engine plays what it says.

## Phases

Each phase ends with typecheck, build, full tests, a Chrome check when no worker is active, docs, and a testing window for the user.

### Phase 1: the sound path (Worker B, small)
- New-song defaults from B16 (`docs/synth/research/kickbass-parity-2026-10-02.md`): the "rolling" set as `PSY_BASS_PARAMS` (`template.ts`), the Drum Kit channel at −12 dB (`drumkit.ts` `drumsChannel`), a new Acid track's volume so it peaks near −8 dB (`addtrack.ts`). Existing songs are not migrated.
- A headroom rule for every new track kind (Add track, Forge, audio track): the default level leaves the master limiter idle with the starter song playing. Checked by one offline-render script (`apps/web/scripts/`), never pinned in a test.
- LABS note; the comparison files stay for the user's ears.

### Phase 2: wiring mode (Worker B, half built)
Finish B18 from `…-agent-a4cf6e6861b128c95.md`: the Wire key, sockets, marks per song, the Marked scope first in the cable picker, "Connect to…" with a new control and its cable in one envelope, tap-tap connect. One legal-target rule from `bay.ts` `targetCatalog`.

### Phase 3: the engine owns controls and macros (coordinator contract, Worker A, then Worker B)
- **Shared evaluation:** move the control/macro chain (`evaluateBay`, `nodeValues`, the sorted chain) from the page's `bay.ts` into `packages/synth` beside `convert.ts`, pure, used by both sides.
- **Engine:** `compileSong`'s BayPlan carries control and macro nodes with their values from `song.surface.controls` and the macros; `BayRuntime` evaluates those rows at block edges like the others (control → control and control → macro chains in order). Offline render therefore includes them.
- **Live:** one slot per control or macro axis (`transport.setControl(id, axis, value)`) replaces one slot per driven parameter; a moved control reaches the engine as one value. The page stops computing driven parameter values for sound (it still shows them: rings, panel values, from the same shared function).
- **Read-back for checks:** the bridge's `engine.observe` gains "the value the engine applied to parameter X" (LABS §53: a level meter is too blunt).
- Tests: a slider at 1 cabled to cutoff renders like the parameter set directly (the check that fails today); live and offline bit-identical with controls; chunk-size determinism; no-jump on control moves.

### Phase 4: modulation blocks (coordinator schema, Worker A engine, Worker B editor)
- **Schema (coordinator):** `AutomationPattern` becomes `{ kind: "automation", shape: Id, lengthBeats }` (no `target`, no `points`); `Shape.clock` gains `{ kind: "blocks" }`; `AutomationLane` and `Song.automation` are removed (parse tolerantly: old songs hold none). `validate.ts`: the pattern's shape exists and has clock `blocks`; a block's `offset` lies inside its pattern.
- **Engine (Worker A):** a `blocks` shape is active only inside a block that places it: clock = position in the block (+ offset, repeating with the pattern length); outside every block the row is inactive and the target keeps its base (as a note clock before its first note); where two blocks of one shape overlap, the later start wins; seek-exact; identical offline.
- **Touch takes over:** while a finger holds a control, the engine uses the finger's value and ignores the block for that control; on release the block takes it back at the next block edge.
- **Editor (Worker B):** the shape editor opens on a modulation block's shape; "Place on the playlist" from a shape tile.

### Phase 5: the playlist (Worker B, the big view; question round on details as it starts)
- Portrait first: a ruler in bars with the loop region, free lanes, blocks coloured by kind (notes, audio, modulation) with a miniature of their content, the playhead, two-finger scroll and zoom.
- **Pattern strip** at the bottom (all patterns, filter by kind, New): choose one, then **paint** by tap or drag on a lane; Select and Erase tools; tap selects, drag moves (time and lane), edge drag changes the length (repeats show their seams), double tap deletes, long press opens the block menu (Open, Make unique, Mute, Duplicate, Delete). One envelope per gesture; the gesture machine is pure and tested, modelled on `rollgesture.ts`.
- **Open a block** goes to the right editor on that block: piano roll, drum roll, shape editor, or the take's Forge/audio settings. `useRoll` gains the block; `patternBeatAt` follows that block.
- Lanes: add, rename, reorder, mute; song length and loop handles; sections row later.
- Modulation blocks appear when Phase 4 is merged; notes and audio blocks work before that.

### Phase 6: the modulation recorder (Worker A pure part, Worker B page)
- A record key in the Macros tab (and the transport): while recording, every control touched is captured at the audible beat (the method of `host/record.ts` and of `shapes.ts` `createRecorder` / `freehandToPoints`).
- On stop, ONE envelope: per control (and per XY axis) a shape with clock `blocks`, an automation pattern, a block on a "Modulation" lane over the recorded span, and a cable shape → **that control** (mode set). Playing back, the control moves and everything cabled to it follows. Recording again over a span replaces it there.
- The take is a block like any other: move it, repeat it, open it to repaint.

### Phase 7: playing and recording notes (notes cycle step 3; Worker B on Worker A's merged A13 parts)
Keys strip, record into the block being edited, note repeat, tap tempo, Web MIDI in, the pack's MIDI patterns into the drum roll, touch-and-tilt velocity.

### Phase 8: the Patch view (Worker B; notes cycle step 4)
Nodes (tracks with their instrument and effects, returns, master, controls, modulators, shapes and modulation blocks, note sources), cables as edges with on/off/solo, tap a cable to edit, tap-tap connect (shared with wiring mode), orbs along live cables driven by the engine's read-back.

### Phase 9: first result (export)
A full song to WAV and mp3 from the offline render (now complete: controls, macros, modulation blocks), then stems and MIDI for FL Studio.

## Pace: rapid development with strategic testing spots (the user, 2026-10-02)

The foundation makes speed safe (a deterministic engine that is bit-identical live and offline, over 2,100 tests, the song as the only meeting point). So:

- **Per merge:** typecheck and build only. **At checkpoints:** the full test run, Chrome checks, a rendered demo opened on the phone, docs, a testing window.
- **Checkpoints:** (1) after Phases 1–2; (2) after Phases 3–4; (3) after Phase 5; (4) after Phase 6; then 7, 8, 9 one each.
- **Stays careful:** anything touching the bass's timing; the engine and schema changes of Phases 3 and 4 (behind parity tests); anything that spends or pushes (the user's word).
- Minor corrections are taken as they come, without re-planning.

## Order and parallel work

- **Worker B:** 1 → 2 → 5 (notes and audio blocks first) → 4-editor → 6-page → 7 → 8.
- **Worker A:** 3 → 4-engine → 6-pure → export pieces of 9; Wob steps 3–6 stay after 2026-10-23.
- **Coordinator:** the Phase 3 contract and the Phase 4 schema before the workers need them; reviews, merges, tests, Chrome checks, docs, testing windows.
- Dependencies: 6 needs 3 and 4; modulation blocks in 5 need 4; 8's orbs need 3's read-back. 1, 2 and the first half of 5 need nothing new.

## Files that matter

`packages/synth/src/schema/{song,bay}.ts`, `validate.ts`, `commands.ts` (coordinator); `engine/{compile,bay,convert}.ts`, `unroll.ts`, `host/{record,browser/transport}.ts`, `node/render.ts` (Worker A); `apps/web/src/pages/Synth/{bay,audio,roll,rollui,shapes,template,addtrack,drumkit}.ts`, `parts/{EmptyView,ViewNav,MacrosView,ShapeEditor,RollView,DrumRoll}.tsx`, new `playlist.ts`, `playlistgesture.ts`, `parts/PlaylistView.tsx`, `wire.ts`, `parts/Wire.tsx` (Worker B). Design references: `docs/synth/design/stitch/playlist_*.jpg`, `patch_bay_*.jpg`, `automation_clip_editor_*.jpg`, `docs/synth/design/claude/specs/structure.md`.

## Risks

- **The phone:** the playlist is a large canvas view; keep it to one canvas and measure. One heavy job at a time; Chrome only when workers are idle.
- **Phase 3 changes a live path that works today** (sliders do reach the engine): it lands behind parity tests and a Chrome check with the new read-back before the page's old path is removed.
- **Schema change in Phase 4:** small (nothing uses the old automation models), but it touches the contract tests and the page's exhaustive tables; run `npm run build` after it.
- **The calendar:** the move and the birthday project (2026-10-23) interrupt this; every phase leaves master working.

## Verification

- Every phase: its own tests, full `npm test`, typecheck, `npm run build`, `studio licence-audit --profile sellable`.
- **The check that fails today and must pass after Phase 3:** offline render with a slider at 1 cabled to cutoff equals the parameter set directly; live read-back equals the offline value.
- **After Phase 4:** a modulation block moves its target only inside the block, twice when placed twice, and lets go outside.
- **After Phase 5 (Chrome, 412 × 900):** paint three blocks, move one, make one unique, open it in the roll (the playhead follows that block), arrange 16 bars from two patterns and a Lyria take, 0 underruns.
- **After Phase 6:** record an XY ride over 4 bars; on playback the pad moves and the cutoff follows; the export contains it (spectrum check); grabbing the pad overrides.
- **Rendered demos at every phase (the user, 2026-10-02: "now we know you can pre-compile sound"):** the coordinator builds a short song as data, renders it offline with the engine and opens the file on the phone (`termux-open`), so each phase is heard before it is touched: the new defaults (Phase 1), a slider-driven filter in a render (3), a modulation block placed twice (4), an arranged 16 bars (5), a recorded ride (6). Minor corrections are taken as they come.
- **The user's hands and ears** in each testing window; the first full song arranged and exported on the phone is the test of the whole plan.
