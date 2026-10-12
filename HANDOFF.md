# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

> **Start with `docs/reviews/how-it-works-2026-10-11.md`** (how the desk is built and the order of work, §4), then `docs/synth/plans/wavetable-psyfx-2026-10-12.md` (the engine tracks now running) and `docs/reviews/implementation-plan-2026-10-11.md` (Phases 0–6).

*Updated 2026-10-12, late (DK1–DK5, WM, P4 and P4.4, L1–L2, AL1, WT0–WT2, FX0–FX1, RV0 merged; review `docs/reviews/dk3-dk5-review.md`). Update this file whenever a stage lands; it is the one place that says where things stand.*

## Where the work is

*Gates on master (2026-10-12, late): 240 test files, 3,697 tests pass (30 skipped); typecheck, build and the sellable licence audit pass. Last pushed: `d6780f2`; everything after it is local until the user says push.*

| Track | State |
|---|---|
| **DK (the desk)** | **Done** (DK1–DK5). 22 of 22 windows built; the desk is the desktop's Synth tab (`?desk=0` and `?desk=1` force either); every module has a face (hand-made: Pro EQ, Pro Filter, Psy Bass, Acid, FM, Lite Synth, Kick, Drum Kit) and at least 4 presets; cables drawn across the desk; a parameter menu on every control. Reviews: `dk3-dk5-review.md`, Grok's `dk4-grok-review.md` and `dk5-grok-review.md` (all findings fixed) |
| **WM (wiring mode)** | **Done.** W lights every port on every window (faces included), the source shelf holds every source, connect in either direction or by keyboard, legal ends only with reasons, marks in the parameter menu (workspace-spec §3.1) |
| **P4 (play and record)** | **Done:** MIDI input (Project, MIDI), computer keys (K; piano layout A W S E D F T G Y H U J K O L P), the Record key (R) with count-in, metronome and quantise (a take is one undo step), note repeat, tap tempo, MIDI learn on every control; **P4.4** "Record automation" on every control with touch takeover. Recording arms the track on screen |
| **L (local model)** | L1 and L2 done: the local provider, the lamp, the Copilot window, CLI `studio song copilot` (asks before `--apply`), MCP `copilot_propose`; a sidechain meaning check. Qwen3.5-9B stays the model (LABS §71) |
| **AL (listening)** | AL0 and AL1 done (`studio listen`, `listen diff`, MCP `listen_take`/`listen_diff`/`listen_region`). AL2+ next |
| **WT (Wavetable)** | **WT0, WT1, WT2 done:** the `wavetable` instrument (LABS §72), 41 generated tables, 46 AKWF tables (CC0), import (`clm` chunk) and resample routes, the Wavetables section in Samples. **WT3 face designed** (`docs/design/instruments/claude/wavetable.html`, waiting for the user's look). Next: WT3 build, WT4 Sounds |
| **FX (Psy FX)** | **FX0 and FX1 done:** four effects with 22 presets; the `psyfx` instrument (LABS §73; 8.4 % of a phone core per voice, an optimisation item). **FX3 face designed** (`psyfx.html`, waiting for the user's look). Next: FX2 sequencer, FX3 build, FX4 Sounds |
| **RV (Space 3D reverb)** | RV0 done (LABS §74). **RV1 done: `space3d`** (LABS §75), our own FDN, meets every line of RV0's bar (decays within 20 %, ringing and mud far below Room, 2.6 % of a phone core, correlation under 0.2); five presets; renders in `~/Downloads/rv1-space3d-auditions/`. Next: RV2 early reflections and 3D, RV3 binaural, RV4 the face |

## Next, in order

1. The user's ear on RV1 (`~/Downloads/rv1-space3d-auditions/`: Space 3D against Room, Zita and Space, plus freeze and duck).
2. After the user's look at the two mockups: WT3 and FX3 face lanes; FX2 sequencer; WT4 and FX4 Sounds (soloed, measured auditions).
3. RV2 (early reflections, 3D), RV3 (binaural), RV4 (the face).
4. The yardstick: one full song made, exported and opened in FL Studio; the §1 ear gate.

## Open for the user

- **Look:** the Wavetable and Psy FX face mockups (`docs/design/instruments/claude/{wavetable,psyfx}.html`); the Pro EQ and Pro Filter faces; History's Surface; the cable layer and wiring mode in use.
- **Ear:** `~/Downloads/{fx0-preset-auditions,wt1-wavetable-auditions,rv0-reverb-auditions}/`.
- **Hardware:** the Launchkey Mini MK3 (MIDI and keys window, Connect MIDI, allow Chrome's prompt; velocity, bend, mod strip, knobs by MIDI learn); live monitoring on real hardware.
- **Push:** the local commits after `d6780f2`.
- **Machine:** a zram or swap setup in `../setup-sudo.sh` (needs your sudo).
- **Wavetables:** which free packs to download for import (FM Legacy, BVKER, KRC, Chiqui, Kimura Taro).

## Unverified right now

- Count-in and metronome alignment by ear (a 25 ms page timer hands over to playback).
- Touch takeover clicks at touch-down and release, by ear.
- The cable layer and wiring under heavy real use (many cables, detached faces).
- The Copilot on large songs (its 8k-context guard refuses them in words).

## Decisions to respect

- Acid is a melody and pattern synth (the user's TD-3), **never a bass**; the bass is the Psy Bass with the tempo-locked 1/16 method (`docs/synth/acid-synth-design.md`).
- Wob: steps 1–2 merged (Vowel effect, syllable picker); steps 3–6 after 2026-10-23 (`docs/future/wob-synth-draft.md`).
- Pro EQ: a separate effect beside EQ3; brief in `docs/synth/parametric-eq-SOT.md`.
- Pace: rapid development; typecheck and build per merge; full tests, a browser check and a rendered demo at checkpoints.
- The desk is the desktop's Synth tab; the phone keeps the page.
- The Copilot's model stays Qwen3.5-9B (LABS §71). Local models load on the GPU and never beside a worker wave.
- Grok reviews read-only after each merge wave and never writes code here (headless writing needs `--always-approve`).

## How to work with the user

- They say what they mean; their messages end with a question to check understanding: answer with your understanding before acting when asked.
- Show anything audible: render offline with the engine; audible results go to `~/Downloads/`, where the user opens them.
- Never spend, push or delete user data without their word. They test by hand in announced testing windows.
- A separate project (the parents repo) has a birthday deadline on 2026-10-23; it takes priority when the user calls it.

## Environment note

The studio moved to the PC on 2026-10-11: Ubuntu 26.04 x86_64, Ryzen 7 5800XT, 15 GB RAM, RTX 3060 (details in `CLAUDE.md` Environment and `docs/reviews/implementation-plan-2026-10-11.md` §1). The phone heavy lock is retired. Workers use their own local clones (`../cs-<name>`, `docs/workers/clones.md`) and port (`STUDIO_PORT=519x`).

## Earlier (kept for reference)


**2026-10-02 phases.** The long-range plan is `docs/reviews/implementation-plan-2026-10-11.md` (superseding `docs/synth/plans/how-it-all-fits-2026-10-02.md`). For historical reference, the 2026-10-02 phases were:

| Phase | What | State |
|---|---|---|
| 1 | Sound path: new-song defaults (Rolling bass, kick −3, bass −6, drums −15 dB), a default level per track kind | Done (LABS §54) |
| 2 | Wiring mode (mark parameters, Marked list, tap-tap connect) | Done; checked in Chrome 2026-10-02 |
| 3 | The engine owns control and macro cables (`packages/synth/src/engine/nodes.ts`) | Done: page handover merged and pushed (`3a32e47`); listening check of `b21-xy-sweep.wav` re-render on PC remains (Q10) |
| 4 | Modulation blocks (a shape with clock `blocks`, placed by automation patterns on lanes) | Schema and engine done |
| 5 | The playlist (`apps/web/src/pages/Synth/parts/PlaylistView.tsx`) | Done; checked in Chrome 2026-10-02; lane mute in the schema, not yet in the page |
| 6 | Modulation recorder | Pure part done (`packages/synth/src/ride.ts` `recordedRide`); **page part not built** |
| 7 | Playing and recording notes (keys, record, note repeat, tap tempo, Web MIDI, pack MIDI patterns) | Engine parts done (A13: `host/record.ts`, `host/repeat.ts`, `midi/`); **page not built** |
| 8 | Patch view (nodes, cables, orbs) | Not started (`wire.ts` has the reusable tap logic) |
| 9 | Export | Engine, CLI and web route done (`node/export.ts`, `POST /api/songs/:id/export`, ExportSheet.tsx); **first full-song export yardstick remains** |

**Next, in order (2026-10-11):**
- **Done:**
  - **DK1 (the contracts):** reviews in `docs/reviews/dk1*-review.md`.
  - **DK2:** review in `docs/reviews/dk2-review.md`.
    - A: Phase 1 persistence (journal, render jobs, versions, `.csp`/`.cspz`, the Project window).
    - B: the desk shell behind `?desk=1`.
    - C: the session owns the engine; the graph engine (36/36 songs identical); bus latency compensation; Blend, Utility, Crossover and Mix; comp 2.0 with a key; pad outputs; shared live monitoring (LABS §68); the T22 analysis feed and the benchmark (LABS §69).
- **Next: DK3** (updated in `how-it-works-2026-10-11.md` §4): step 0 by the coordinator, then two waves of lanes; per `dk2-review.md` "Improvements carried into DK3":
  - `pluginbridge.ts` first;
  - Sol lane B: Playlist, Roll, Steps and Rack windows;
  - Sol lane A: the full mixer;
  - Sonnet: the PF3 kit and AutoFace;
  - Sol lane P: presets;
  - coordinator: the Pro EQ, Pro Filter, Acid, FM and Drum Kit faces.
- **Then:** DK4–DK5, the L track and Phase 3+.
- **The AL track (AI listening), added by the user 2026-10-11:** ears for Claude and the local model, plus Unsloth fine-tuning of a 4B model, only if it beats the untrained 9B. See `how-it-works-2026-10-11.md` §7.13. AL0 (the listening report, `studio listen`, MCP `listen_take`) runs in DK3 wave 2.

**The handover rule (phase 3):** `transport.setEngineControls(true)` makes the engine apply control and macro cables. In the same change the page must push only each knob's own base value through slots (never the cabled result from `paramValue`) and send controls and macros with `transport.setControl` / `setMacro`; otherwise a cable applies twice. Offline render and export already have it on.


### Active agenda (2026-10-11)

See `docs/reviews/implementation-plan-2026-10-11.md` §4 and §8 for the full plan.
1. **Completed 2026-10-11:** PC migration (Step 0), Export route and sheet (`POST /api/songs/:id/export`, `df471ea`), Pro Filter Stage A Clean+Ladder (`23d7fa8`; user listened to `~/Downloads/profilter-sweep.wav` and approved Stage A). 2,452 tests pass (130 test files, 25 skipped).
2. **Phase 0 done, bake-off done (2026-10-11):**
   - **Phase 0:** D1–D5 merged; latency is in LABS §64.
   - **Bake-off:** four designs (Sol, Grok, Gemini, Claude). The user chose the **Sol × patch-bay hybrid**, so Phase 2 builds `docs/design/workspace-spec.md`; the reference mockup is `docs/design/bakeoff/hybrid/index.html`.
   - **Next:** Phase 1 including `.csp`/`.cspz` (P1.4), then Phase 2 per the spec's build order.
   - **Plugin family (PF track, 2026-10-11):** the plugins get their own design for future VSTs, with one web editor in the studio and in a CLAP/VST3 webview. Bake-off done: the spec is `docs/design/plugin-spec.md` (Claude base, Sol's band strip, number entry and state matrix, bezel-only tint). **The replan is done:** `docs/reviews/how-it-works-2026-10-11.md`. Every surface's design home is in `docs/design/coverage.md`.
   - **Workers:** one local clone each (`docs/workers/clones.md`). Codex cannot commit, so the coordinator commits for it.
3. **Decisions answered by the user:**
   - Q1: Beside FL Studio.
   - Q2: Phone later, as a light version.
   - Q3: Direction A now (measured in P0.6), Direction E after Phase 3.
   - Desktop workspace layout: FL-style floating windows (decided by design bake-off).
   - Q4 and the replan (2026-10-11): full graph for live monitoring; full modular routing; an auto face plus custom glass for every module; the desk replaces the desktop Synth page (the phone keeps it); Sol 6.1 at `high` builds the big UI lanes.
4. **Re-renders for user's ear (Q10):** Re-render `b21-xy-sweep.wav` and `proeq-daw-sweep.wav` to `~/Downloads/`.
5. **Outside the studio:** `~/projects/parents` (birthday celebration 2026-10-23) takes priority whenever the user calls it.

### Sol design preview refinement (2026-10-11)

The user approved six refinements to `docs/design/bakeoff/sol/index.html`: bounded/compact mixer controls, an enlarged Edit notes layout, linked track selection separate from window focus, scoped library search, editable illustrative EQ controls with one bypass state, and calmer chrome with collapsible history. Implemented in this design checkout; not integrated into the DAW. Chromium checks passed at 1920×1080, 2560×1440 and 1280×800 for all five layouts and the new interactions, with no page errors. See `docs/design/bakeoff/sol/DESIGN.md` for verification and remaining mockup boundaries. The proposed kick/bass comparison remains deferred pending engine data.

### In progress

- **2026-10-11, DK2 merged on master (not pushed yet):**
  - **Gates:** 165 test files and 2,747 tests pass; typecheck, build and the sellable audit pass.
  - **Browser checks:** they use one song, "Browser checks" (`~/pw/check-song.mjs`, id in `~/pw/.check-song`); never the user's songs.
  - **Open:**
    - the user's ear on live monitoring on real hardware;
    - the comp meter reading 0.99 on silence;
    - the Project window's styling;
    - see `docs/reviews/dk2-review.md`.

- **2026-10-11 on the PC:** the Export key and route (`sonnet/export`, library samples resolved) and Pro Filter Stage A (Clean + Ladder, `codex/filter`, LABS §63, CPU est. 1.64 % of a phone core) merged into master (`23d7fa8`); 2,452 tests pass. **The user heard `~/Downloads/profilter-sweep.wav` and approved Stage A**, so Stage B (Comb, Formant, Phaser) is unblocked; its order waits for the consolidated plan (Astra review `docs/reviews/full-report-astra.md` + the docs inventory `docs/reviews/docs-inventory.md`).

- **Sonnet's two branches merged and pushed (2026-10-10), heard and approved by the user:** `sonnet/sounds` (twelve Lite Synth Sounds, each one note at −8 dBFS; `apps/web/scripts/lite-level.ts`) and `sonnet/fm` the FM synth `fm` (DSP, nine Sounds, 33 DSP tests, panel tests, Flow plate with the live routing map). 1.80 % of a core per voice, full suite 125 files / 2,370 passed (25 skipped) on the merged tree, typecheck, build and the sellable licence audit pass. Demo WAVs: `Download/lite-sounds-demo.wav`, `Download/fm-sounds-demo.wav`. Not done: faint ghosts of the other two envelopes behind the tabbed graph. Unverified: the unison-off cost (the copy always runs), real-song use.

- **Pro EQ integration delivered (2026-10-04):** the separate player remains in `tools/proeq/` (port 5180); the DAW now has the FX editor, channel/return/master inserts, wiring chips and XY-band recipe. DAW CPU **4.335% per instance**, zero added latency, 58 ports; bands 2–7 cut at 6/12 dB, 1/8 up to 48 dB. Full suite, standalone DSP tests, typecheck, build and licence audit pass. Three-instance 412 px starter-song check passed with zero underruns after graph settling; an earlier immediate-start run had one. Spectrum is final master output only; handles show engine-applied values (B21 merged). See `tools/proeq/completion-report.md` and the verification commands in its README. The staged brief `docs/synth/eq-completion-refinements.md` is implemented with those explicit limits; native VST3 and insert taps remain deferred. **Next: B21**, as above. **Parallel work (2026-10-04):** two agents on two devices, rules in `docs/archive/parallel-work.md`; Codex brief `codex-b21-filter-export.md` (B21, Pro Filter, export button), Sonnet brief `sonnet-sounds-fm.md` (Lite Synth Sounds, FM synth).

- **B21 verified on `codex/b21` (2026-10-09):** merged the existing `1adf8a3` WIP and finished base-only parameter slots, control/macro/hold writes, engine read-back for knob rings, XY/control displays and Pro EQ handles, and the dev bridge's `engine.applied {key,param} → {value|null}`. Saved node values are tracked separately from live writes so an unrelated song edit does not reset a drag. Typecheck/build and sellable audit pass. Final full regression: **124 files, 2,329 passed, 25 existing skips**; focused synchronization run: 66 passed. Extended 412 × 900 check: Acid slider/undo/redo, base-knob editing under a cable and XY → EQ handle pass, zero underruns, no page errors. `Download/b21-xy-sweep.wav` rendered through the offline engine (10.431 s, 24-bit/48 kHz, no export warnings) and opened; user listening remains. Repeatable scripts and ignored evidence are in `tools/b21/`; detailed report: `tools/b21/completion-report.md`. Implementation commit `5ac07bf`. No schema/command/validator changes, no DSP changes or new CPU measurement; merged into master and pushed on 2026-10-10 (`3a32e47`).
- **Checked in Chrome 2026-10-02:** wiring mode (sockets, drag does nothing, marks, Marked list, Connect to new slider) and the playlist (paint, inspector, Open to the roll, playback with 0 underruns).
- **Pushed** to GitHub at `3a32e47` (2026-10-10). **Backup:** the parents repo's private files verified (145 files, 0 differences); the studio data and SAG-synth pass did not finish before the session ended: run `~/projects/parents/scripts/backup-private.sh` again (in the background, two-hour limit; it resumes).
- **Codex cold-start test** passed 15 of 15 (`docs/handoff/codex-coldstart-2026-10-02.md`); the user will run `/init` in Codex themselves, then the quiz (`docs/handoff/codex/quiz.md`) can be asked again.

### Unverified right now

Pro EQ integration delivered (2026-10-04): FX owner/insert operations, React editor, wiring chips and atomic XY-band recipe. Typecheck/build/audit and full suite pass (2,323 tests, 25 existing skips), plus 14 standalone tests. Chrome 412 × 900 passes drag/one-step undo/marking/XY sound/no overflow and three EQs with zero underruns after graph settling; an earlier immediate-start run had one underrun. Spectrum is final master output only; handles show engine-applied values (B21 merged). `Downloads/proeq-daw-sweep.wav` was rendered through the engine and opened; user listening confirmation remains. Repeatable checks/export scripts live in `tools/proeq/scripts/`; see its README.

B21's listed page/engine cases are verified on its branch. Still unverified: a modulation block heard from the page, touch takeover during a real recorded ride, export on a real song, Acid against the user's TD-3 (recordings after the move), and the user's original song/cable that made "no change in sound" (not reproduced, LABS §53).


### INV-044 Drive worker implementation (2026-10-12, codex/drive)

The worker clone contains `drive` 0.1.0, six character modes, a complete AutoFace layout, descriptor-driven effect catalogue registration and six factory presets. CPU calibration and all soloed preset renders are recorded in `docs/reviews/inv-044-drive-report.md`; read its quality and delivery status before admission. Evidence WAVs are in this clone's ignored `auditions/drive/`. The detailed lane report is the source for outstanding work.
