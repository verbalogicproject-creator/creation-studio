# Docs inventory: every planned, promised, deferred, open or future item, with its status checked against the code

*Written 2026-10-11 on the PC, master at `60450f0`. Read-only pass: no server, no tests, no spend, no commits. `141` items.*

**What this is.** One list for planning without loose ends. Each row merges every doc that mentions the item. Status comes from searching the code (`rg` over `packages/`, `apps/`, `tools/`), not from a doc's own claim. Where I could not verify something it says INFERRED. I did not run the test suite, so no test count here is mine (HANDOFF's newest line says 2,452 pass).

**Status words.** **Done** = in code and reachable. **Partly** = something exists (file named) and something is missing (said). **Not started** = no code found. **Superseded** = replaced by a different design (by what). **Blocked** = cannot start until a user decision, a date, hardware or another item.

**Size.** S = under a day, M = a few days, L = a week or more (my estimate, not a doc's).

**Source abbreviations.** HO = `HANDOFF.md`; IDX = `index.md`; PLAN = `docs/synth/PLAN.md`; HIAF = `docs/synth/plans/how-it-all-fits-2026-10-02.md`; NFF = `docs/future/notes-for-future.md`; INS = `docs/future/future-upgrades-emergent-insights.md`; WOB = `docs/future/wob-synth-draft.md`; WGR = `docs/synth/research/wob-gap-report-2026-10-02.md`; MPG = `docs/future/multi-provider-music-generators.md`; PCS = `docs/handoff/pc-start-prompt.md`; EQSOT = `docs/synth/parametric-eq-SOT.md`; EQREF = `docs/synth/eq-completion-refinements.md`; B21F = `docs/synth/briefs/codex-b21-filter-export.md`; SFM = `docs/synth/briefs/sonnet-sounds-fm.md`; ACID = `docs/synth/acid-synth-design.md`; DSN = `docs/synth/design/**`; STI = `docs/synth/design/stitch-ideas.md`; ASTRA = `docs/synth/reviews/astra-2026-09-29.md`; WFN = `docs/future/workflow-notes.md`; SKILL = `docs/synth/reviews/skill-definition-2026-09-30.md`; RESC = `docs/handoff/rescue-prompt.md`; CS = `docs/handoff/codex-coldstart-2026-10-02.md`; LABS §n = `LABS.md` section n.

**Docs read.** All `.md` under `docs/` (50 files) plus `HANDOFF.md`, `index.md`, `README.md`, and the "next/open/unverified/later" lines and section titles of `LABS.md`. Skipped `docs/reviews/astra-prompt.md` as asked. Purely historical material (the two Astra reviews, the five research reports, the two audition write-ups, the two Stitch DESIGN files, the Claude design specs) was read for open items; their findings were already folded into PLAN's checklist (F01-F29) and produce rows only where something is still undone.

## Inventory


### engine/DSP

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-001 | Engine owns control and macro cables (the page handover, "B21") | HIAF ph3; HO ph3; LABS §62; B21F §1 | **Done** | `apps/web/src/pages/Synth/audio.ts:287` creates the transport with `engineControls: true`; engine side `packages/synth/src/engine/nodes.ts`, `engine/bay.ts`; bridge verb `engine.applied`; LABS §62. HO's phase-3 row still asks for the user's ear on `b21-xy-sweep.wav` (see Loose ends) | none | S |
| INV-002 | Modulation blocks (a shape placed by blocks) | HIAF ph4; HO ph4 | **Done** | Schema `schema/song.ts` AutomationPattern.shape + `schema/bay.ts:119` clock `blocks`; engine `engine/bay.ts`; page side "Place on the playlist" `apps/web/src/pages/Synth/playlist.ts:283` (`placeShapeCommands`), `surfacemenu.ts:30`. HO says "Schema and engine done" and omits the page action. Not verified: a block heard from the page | none | S |
| INV-003 | Retire the two unused automation models | HIAF decisions; PLAN R11/R12 rows | **Done** | `schema/song.ts:195-196` accepts and drops `song.automation`. DOCS DISAGREE: PLAN roadmap R11 (draw automation) and the phase table still list `AutomationLane`/automation clips as scheduled (A4, B10) | none | S |
| INV-004 | Modulation recorder, pure core | HIAF ph6; HO ph6; NFF 2026-10-02 | **Done** | `packages/synth/src/ride.ts` `recordedRide`, test `packages/synth/test/ride.test.ts`; no page code imports it | none | S |
| INV-005 | Touch takes over a control during a recorded ride | HIAF ph4; HO Unverified | **Partly** | Hold/takeover exists for live control gestures (LABS §62, `holdControl`), but there is no recorded ride on the page to take over from; never exercised | needs INV-051 | S |
| INV-006 | Eco/HQ quality modes | PLAN (Audio, risks, F27); IDX §5 | **Partly** | `compileSong(song, modules, INV-006)` is accepted (`engine/compile.ts:226`) but the option is ignored (kickbass doc: `void opts`); modules declare latency and `HQ_FX` is only a list of effects in the FX tab. IDX §5 still calls it "to do" | none | M |
| INV-007 | Live == offline bit-identity test | IDX §5; PLAN verification | **Done** | LABS §62/§63 and tests `packages/synth/test/nodes-live.test.ts`, `profilter.test.ts` assert live chunks equal the offline float WAV. IDX §5 ("still to do") is stale | none | S |
| INV-008 | Pitch-keeping time-stretch for audio blocks | PLAN P3 A5 (signalsmith-stretch); LABS §39 | **Not started** | The audio player stretches by rate only ("tape"); no `signalsmith` dependency in any package.json; ffmpeg rubberband is used only by the Edit tab and the forge | none | M |
| INV-009 | Tempo map editing (more than one tempo) | PLAN Song model; DSN open-questions | **Partly** | Schema holds a list and `time.ts`/`unroll.ts` honour it; the page edits one constant tempo (`TransportBar.tsx:45`) | none | M |
| INV-010 | Loopback latency calibration | PLAN Transport (G); DSN | **Not started** | Only the field `clockOrigin.calibrationMs` (`schema/song.ts:148`); no measuring code | should precede accurate MIDI-keyboard recording (INV-052) | M |
| INV-011 | Freeze / auto-freeze a track | PLAN P3 A5, F; DSN lite.md; IDX | **Not started** | `apps/web/src/pages/Synth/contextmenus.ts:226` Freeze item is disabled with an "On PC" chip; no render-channel-to-asset path. The "On PC" gating is stale now that the PC is the main machine | INV-065 | M |
| INV-012 | Android Worker-pause policy (bigger buffer, audio-lost, Wake Lock) | IDX §5; PLAN risks | **Partly** | LOST key (`TransportBar.tsx:36`), adaptive buffer floor (LABS §23) and Wake Lock (`audio.ts`) exist; the "bigger ahead buffer" and Freeze do not. Only matters if the phone/APK is a target again | INV-065 | S |
| INV-013 | Per-insert audio tap and spectrum (Pro EQ pre/post) | EQSOT §4.3; EQREF st3; HO | **Not started** | Spectrum is the master output only (`parts/ProEqEditor.tsx:27`); needs a render-Worker ring plus an FFT worker | none | L |
| INV-014 | Split one instance across Workers | IDX §5; PLAN M11 | **Not started** | No code; urgency fell with the 16-thread PC | none | L |
| INV-015 | Return-bus insert latency compensation | EQSOT §2.2 | **Done (worker, pending integration)** | Impulse-verified channel/return/group/master/nested/send paths; existing bus PDC confirmed. External keys and per-strip stem/freeze skips fixed; zero-latency programs preserved. LABS §96; `docs/workers/reports/inv015-latency.md` | none | S |
| INV-016 | Modulators as cable targets / modulators in insert, bus, master patches | LABS §33 | **Not started** | Listed as "not supported" in LABS §33 | none | M |
| INV-017 | Un-cablable ports (`ParamSpec.automatable` enforced, descriptor flag) | WGR #4; EQSOT §2.4; WOB | **Not started** | `schema/module.ts` has the field; nothing reads it; `validate.ts` has no descriptor lookup. Needed for the Wob sub/crossover | coordinator; INV-028 | S |
| INV-018 | Per-step parameter locks | INS E9 | **Not started** | No per-note parameter field in `Note` | schema (coordinator) | M |
| INV-019 | Shared `.lib` DSP libraries instead of copies | INS T19; HO agenda 1 | **Partly** | `packages/synth-dsp/dsp/fm.lib` exists and the build inlines it; litesynth/psybass/vowel still hold their own oscillator, envelope and TPT code | INV-042 (Formant was to share vowel) | M |
| INV-020 | Early CPU warning from the buffer floor | INS E11; PLAN B | **Partly** | Rack budget line from descriptor costs (`apps/web/src/pages/Synth/budget.ts`); the floor-based hint was not found | none | S |
| INV-021 | Native engine (JACK/PipeWire, ASIO) | PCS direction D | **Blocked** | Needs the user's explicit go; ASIO SDK is GPLv3-or-proprietary (clashes with the permissive-licence rule) | user go; INV-134 | L |

### instruments

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-022 | Core instruments: Kick v2, Psy Bass v2, Drum Kit, Sample Synth, audio player, Lite Synth, Acid, FM synth | PLAN done table; IDX §2 | **Done** | Modules in `packages/synth-dsp/dsp/` and `apps/web/public/wam/{kick,psybass,drumkit,samplesynth,litesynth,acid,fm}`; panels from descriptors | none | S |
| INV-023 | Lite Synth Sounds (12 new, 14 total) and FM synth with 9 Sounds | SFM; HO | **Done** | `apps/web/public/sounds/litesynth/` (14 files), `sounds/fm/` (9); FM 1.80 % of a core per voice (HO); heard and approved 2026-10-10. Unverified: FM unison-off cost, use in a real song | none | S |
| INV-024 | Acid rebuild (circuit research), panel, Sounds, lead-range riff, sends on, Psy Bass "Acid" Sound renamed | ACID; PLAN A12/A14/B17; LABS §52 | **Done** | `wam/acid/descriptor.json` v0.2.0 (dist_type, fenv ADSR, slide_time, decay_sync); `addtrack.ts:20,38-40`; `sounds/psybass/bass-acid.json` is named "Accent bass" | none | S |
| INV-025 | Acid tuned against the user's TD-3 | ACID Method and Recording guide; HO Unverified | **Blocked** | Needs the user's TD-3 recordings (the 14-take table); the user said recordings come after the move, now done | user recording session | M |
| INV-026 | Acid 303-style step view | ACID Not now; PLAN | **Not started** | User chose the piano roll; "idea for later, not scheduled" | none | M |
| INV-027 | Wob steps 1-2: Vowel effect and the syllable picker | WOB plan; PLAN A15/B15; LABS §52 | **Done** | `dsp/vowel.dsp`, `packages/synth/src/vowels.ts` (bass and tenor tables), `apps/web/src/pages/Synth/{syllable,vowel,vowelseam}.ts`, `parts/VowelSection.tsx`. WGR ear questions 1-3 (which table, start letter, glide) are still open | none | S |
| INV-028 | Wob step 3: Wob module v0 (sub, growl, formants inside, mid layer, fixed crossover, mono legato) and contract tests | WOB plan; WGR | **Blocked** | No `wob` module. Gate: not before 2026-10-23 (user) | date 2026-10-23; INV-017 | L |
| INV-029 | Wob step 4: FM growl (two operators, whole-number ratios locked to the sub) | WOB plan | **Blocked** | FM synth and `fm-test` Sound exist (`dsp/fm.lib`); the Wob wiring does not. Gate: after 2026-10-23 | date 2026-10-23; INV-028 | M |
| INV-030 | Wob step 5: `Note.syllable`, a per-voice note source, note length reaches the module, letters in the roll | WOB plan; WGR #5, #7, #8 | **Blocked** | `Note` in `schema/song.ts` has no `syllable`. Schema change is the coordinator's. Gate: after 2026-10-23 | date; coordinator schema; INV-028 | L |
| INV-031 | Wob step 6: shared distortion kinds, in-module multiband (Squash), Wob Sound with macros and mouth pad (`Sound.surface?`) | WOB plan; WGR | **Blocked** | `Sound` schema carries macros and cables but no surface controls. Gate: after 2026-10-23 | date; INV-028 | L |
| INV-032 | Wob later: consonants (R, noise bursts, M/N), wavetable and sample growl sources, resample path | WOB; WGR | **Not started** | Waits for the PC and listening rounds | INV-028 | L |
| INV-033 | Wavetable synth (Serum-table importer or editor) | PLAN yardstick Synths; NFF; WOB | **Not started** | No wavetable code anywhere | user decision: importer only or editor too (INV-136) | L |
| INV-034 | FM panel ghost curves (other two envelopes faint behind the tabbed graph) | HO agenda 3; SFM | **Not started** | No ghost drawing in `parts/FmFlow.tsx` or `parts/EnvelopeEditor.tsx`; needs a change inside EnvelopeEditor | none | S |
| INV-035 | M11 expansion instruments: Poly Synth, Hats/Perc synth, Step Sequencer/Drum Machine, MSEG | PLAN Modules; M11 | **Not started** | No such modules; the Lite Synth, FM synth, Drum Kit and Sample Synth cover part of the ground | profile-driven | L |
| INV-036 | Kick/bass fit indicator (kick tail against the first bass note) | INS E4; LABS §21 | **Not started** | Only the offline fixture exists (`packages/synth-dsp/auditions/`) | none | M |
| INV-037 | Pad-code easter egg that opens the Dev panel | NFF 2026-09-30 | **Not started** | No code; about 30 lines | none | S |
| INV-038 | Phone motion and tilt as a bay source (and tilt velocity in the drum roll) | NFF 2026-10-01 (two rows); HIAF ph7 | **Not started** | No DeviceOrientation code; a bay source needs a schema change; mostly relevant to the phone | INV-065; schema | M |

### effects

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-039 | Pro EQ in the DAW (FX tab, inserts, wiring chips, XY recipe) | EQSOT; EQREF; LABS §55-59; HO | **Done** | `dsp/proeq.dsp`, `wam/proeq` (58 ports, 4.335 % per phone core), `parts/ProEqEditor.tsx`, `parts/HqFxView.tsx`. User listening to `proeq-daw-sweep.wav` still pending (HO). PLAN yardstick note says DAW integration "remains pending" (stale) | none | S |
| INV-040 | Pro EQ later list: linear phase, dynamic bands, oversampling, per-band solo/listen, spectrum match, factory Sounds, native kernel | EQSOT §6 and "not in scope"; EQREF | **Not started** | None in code (the standalone `tools/proeq/` has per-band M/S and momentary listen) | user go for each | L |
| INV-041 | Pro Filter Stage A (Clean + Ladder, editor, Track FX row, XY recipe) | B21F §2; LABS §63; INS T20 | **Done** | Merged today (`23d7fa8`): `dsp/profilter.dsp`, `profilter-equations.mjs`, `parts/ProFilterEditor.tsx`; HO now records that the user heard the demo and approved. Phone CPU 1.64 % is an estimate, not measured on a phone | none | S |
| INV-042 | Pro Filter Stage B: Comb, Formant, Phaser modes | B21F §2 Stage B; HO | **Not started** | `profilter.dsp` has no comb, formant or phaser; `character` has two values. Unblocked (Stage A approved). Pass line under 3.5 % per instance; Formant should share `vowel` through a `.lib` | INV-019 | L |
| INV-043 | More High-quality FX: pro compressor, saturator, limiter | EQREF "the tab is built for more"; PLAN yardstick Effects rack | **Not started** | `HQ_FX` holds only proeq and profilter | none | L |
| INV-044 | Drive/overdrive insert, chorus/flanger, plate reverb, delay extras (tape wow, ducking) | PLAN Modules/M11; yardstick | **Not started** | No dsp files for them (drive exists only inside Acid and Psy Bass) | none | M |

### views/page UI

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-045 | The playlist (paint, move, resize, duplicate, make unique, open in rolls, Lyria takes as audio blocks) | HIAF ph5; PLAN B5; HO | **Done** | `parts/PlaylistView.tsx`, `playlist.ts`, `playlistgesture.ts`; Chrome-checked 2026-10-02 (HO) | none | S |
| INV-046 | Playlist lane mute (and lane reorder) | HO ph5; HIAF ph5 | **Partly** | `Lane.muted` is in `schema/song.ts:101` and honoured by the engine; the lane menu only has rename and delete (`PlaylistView.tsx:548-563`); no reorder | none | S |
| INV-047 | Playlist extras: sections row, song-length handles, pattern search, adaptive snap | HIAF ph5; STI; DSN | **Not started** | Pattern strip has kind filter only (`PlaylistView.tsx:520-527`); no sections row in the page | none | M |
| INV-048 | Wiring mode (Wire key, sockets, marks per song, Marked sheet, tap-tap connect) | HIAF ph2; PLAN | **Done** | `wire.ts`, `parts/Wire.tsx`, `parts/MarkedSheet.tsx`; Chrome-checked 2026-10-02 | none | S |
| INV-049 | Macros tab, cable editor, Sound sheet, Quick plates, rings, shape editor, modulator panels | PLAN B6, B9, B10 | **Done** | `parts/MacrosView.tsx`, `CableSheet.tsx`, `ShapeEditor.tsx`, `ModulatorPanel.tsx`, `SoundSheet.tsx` | none | S |
| INV-050 | Patch view (phase 8): nodes, cables as edges, on/off/solo, orbs on live cables | HIAF ph8; PLAN cycle step 4; HO | **Not started** | `parts/EmptyView.tsx` shows "not built yet" for `patch`; `wire.ts` has the reusable tap logic; `@xyflow/react` is not installed; orbs need `engine.applied` read-back (exists) | INV-001; decision: xyflow or custom | L |
| INV-051 | Modulation recorder page (phase 6): a record key in the Macros tab, one envelope on stop | HIAF ph6; HO | **Not started** | `TransportBar.tsx:77` Record key is disabled ("arrives with the recording phase"); `MacrosView.tsx` has no record; the shape editor records one control only (`shapes.ts:470 createRecorder`) | INV-004, INV-001, INV-002 | M |
| INV-052 | Keys strip and recording notes into the block being edited (phase 7) | HIAF ph7; HO; PLAN cycle step 3 | **Not started** | No on-screen keys view; engine `host/record.ts` + `host/live.ts` ready; Record key disabled | INV-010 for accuracy | M |
| INV-053 | Finger drumming into the drum roll and tap tempo (phase 7) | PLAN T13; HIAF ph7 | **Not started** | Engine: `tapTempo`, `Recorder` (`packages/synth/test/record.test.ts`); no page wiring or tap pad | INV-052 | M |
| INV-054 | Note repeat on pads (page) | PLAN A3d; HIAF ph7 | **Not started** | Engine and transport surface exist (`host/repeat.ts`, `transport.repeat`); not bound to any page control; Node cost measured (LABS §51) | INV-052 | S |
| INV-055 | Pack MIDI patterns into the drum roll | LABS §50-51; HO ph7; PLAN B12-pack | **Partly** | Engine `midi/drums.ts midiToDrumPattern` + parser tested; page seam `patternFromHits` (`apps/web/src/pages/Synth/droll.ts:172`); server lists pack MIDI files (`packs.ts`); no route/UI joins them (`packs.ts:61` comment says "waiting for the MIDI reader", which now exists) | none | S |
| INV-056 | Sing an idea, page: record, trace, review, use as | PLAN M8b, B8, P3; DSN | **Partly** | Core done (`packages/synth/src/sing/*`, ABC golden); page is a placeholder (`parts/SingSheet.tsx` says "arrives in phase P3"); no `host/mic-capture.ts` | INV-010 | L |
| INV-057 | Full mixer: groups, 8 insert slots, landscape/desktop layouts (B4b) | PLAN P4 B4b; DSN | **Partly** | `parts/MixerView.tsx` has strips, returns, reverb type; inserts live in Track FX sheet and FX tab; no groups UI | none | M |
| INV-058 | Morph pad (four sounds on corners, glide, Ride) | PLAN R12; DSN | **Not started** | No morph code (macros/XY exist as the ingredients) | INV-051 | M |
| INV-059 | Draw-automation editor with clips (R11) | PLAN R11, B10 | **Superseded** | Replaced by painted shapes + modulation blocks (HIAF); shape stamps exist (`shapes.ts STAMPS`) | none | S |
| INV-060 | Versions list and restore in the page | PLAN Persistence; DSN | **Not started** | Server `GET /api/songs/:id/versions` and `POST .../restore` exist (`apps/server/src/synth.ts:79-92`); no page UI | none | S |
| INV-061 | Crash draft in IndexedDB with branch-on-conflict | PLAN Persistence (F02) | **Not started** | No IndexedDB use in the Synth page; autosave to the server is done (`sync.ts`, save badge) | none | M |
| INV-062 | Autosave, save badge, command envelopes with base revision | PLAN Persistence | **Done** | `apps/web/src/pages/Synth/sync.ts`, `store.ts saveBadge` | none | S |
| INV-063 | Accessibility pass (screen reader, focus order, reduced motion) | ASTRA F03; DSN rules | **Partly** | INFERRED: aria labels and 44 px targets are built in; no audit or test pass found for focus order/reduced motion | none | M |
| INV-064 | Desktop "Studio view", tablet and landscape layouts | DSN open-questions; STI §4.6; PCS | **Partly** | Phone landscape rail exists (`synth.css:310`); desktop/tablet not designed. Now that the PC is the main device this is a priority question | INV-065 | L |
| INV-065 | Lite/Full profile concept ("On PC" chips, frozen states, FromFull sheet) | PLAN Two profiles; DSN lite.md | **Partly** | Chips exist (`contextmenus.ts:226`, `TrackFxSheet.tsx:249`); no profile switch or FromFull sheet. The premise (phone = Lite) changed when the PC became the studio | user decision INV-133 | M |
| INV-066 | Duck curve and gain-reduction readout | STI; LABS §29 | **Partly** | Compressor reduction is live (`TrackFxSheet.tsx:159`); the duck "Reduction" readout has no source and shows a dash (`TrackFxSheet.tsx:139`) | none | S |
| INV-067 | Stitch ideas adopted (mono/dim, note name beside Hz, A/B, per-note slide, shape stamps, sub oscillator) | STI; DSN HANDOFF | **Done** | `monitor.ts`, `controls/note.ts`, `ab.ts`, `Note.slide`, `STAMPS`, psybass `sub`. Not adopted yet: cable-type filter (needs INV-050), release report card (INV-098) | none | S |
| INV-068 | Placeholder strings for built views | EmptyView text | **Partly** | `parts/EmptyView.tsx` still says the playlist and mixer are "not built yet" (unreachable text, misleading) | none | S |

### workflow/content-aware

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-069 | Claude drives the studio (bridge, MCP `synth_live_*`, song tools) | PLAN R18; HO | **Done** | `apps/server/src/bridge.ts`, `packages/mcp/src/index.ts` (27 tools); the MCP is registered on this PC (`claude mcp list` shows creation-studio connected) | none | S |
| INV-070 | One-shot forge (take, recipe, 1/16 grab, playable note) | INS E12; PLAN B6-forge; LABS §40 | **Done** | `parts/ForgeView.tsx`, `forge.ts` | none | S |
| INV-071 | Guided Lyria prompt designer | PLAN B6-designer; LABS §37 | **Done** | `parts/PromptDesigner.tsx`, `packages/prompt/src/designer.ts` | none | S |
| INV-072 | Harmony lane and Pattern Players (bass, arp, chords) | PLAN R13, A7, B9 | **Not started** | No `packages/synth/src/events/` directory, no harmony schema use in the page | none | L |
| INV-073 | PC analysis service: beats/downbeats, stems, chords; Lyria stems and grid fit | PLAN A6, R17; LABS §7 | **Not started** | `packages/analysis/src/python.ts` only wraps PyMusicLooper and Basic Pitch; no beat_this, stem separation or SwiftF0; PC and RTX 3060 now exist | Python stack on the PC | L |
| INV-074 | Fit-and-audition takes in the arrangement (R5), downbeat correction | PLAN R5, B7 | **Not started** | No code | INV-073 | M |
| INV-075 | Mix assistant (R1) | PLAN R1; ASTRA F20 | **Not started** | No code | none | L |
| INV-076 | AI producer over sections and roles (R2) | PLAN R2; ASTRA F19 | **Not started** | No section roles in the page; schema has sections | INV-075 | L |
| INV-077 | Linked versions of an idea (R3) | PLAN R3 | **Not started** | No code | none | L |
| INV-078 | Lyria takes to one-shots and exact fills (R4) | PLAN R4 | **Partly** | The Forge covers one-shot extraction (see INV-070); exact fills from fragments are not built | none | M |
| INV-079 | Call-and-response with Lyria (R6) | PLAN R6; ASTRA F24 | **Not started** | No code; costs about $0.08 per two clips | user click per spend | M |
| INV-080 | RealTime conducted by sections (R7) | PLAN R7; LABS §8 | **Not started** | `render_realtime` exists in CLI/MCP; RealTime price still unverified (LABS §8) | verify price; user click | L |
| INV-081 | Reference-track compare (R8) | PLAN R8; ASTRA F29 | **Not started** | Release-report DSP exists in `packages/analysis/src/report.ts`; no compare view | INV-098 | M |
| INV-082 | Sing extensions: harmonise, beatbox to drums, sing to automation, second transcription | PLAN R9; INS T9 | **Not started** | Basic Pitch runs only as a server helper (`/api/labs/midi`); not in the Synth page | INV-056 | M |
| INV-083 | More music generators behind one gate (ElevenLabs first, Stable Audio): inpainting, real stems, exact length | MPG; PLAN R10 | **Not started** | No `providers/` layer for music; asset fields `provider`, `licence`, `parentAsset` are reserved (`schema/common.ts:28-33`); provenance still hard-codes "SynthID (Google)" (`packages/core/src/library.ts:106`, `export.ts:22`). MPG phase 0 (legal check) not done | user answers INV-138; about $2 PoC needs a click | L |
| INV-084 | Sound match (search over a patch against a reference), PC only | PLAN R14, A10 (go/no-go) | **Not started** | No code | PC; INV-073 | L |
| INV-085 | Local generator on the PC (Stable Audio Small, ACE-Step) with go/no-go | PLAN R16, A11; research-lyria-hybrid §7 | **Not started** | No code; RTX 3060 now present, weights licences unchecked | user go | L |
| INV-086 | Blind-test and "hear what one edit did" (T1, T4, T8 merged into one feature) | INS T1, T4, T8 | **Not started** | Only the offline audition scripts (`packages/synth-dsp/scripts/audition-*.ts`) | none | M |
| INV-087 | Pump a Lyria texture on the kick (E1) | INS E1 | **Partly** | INFERRED: `Channel.duckFrom` is in the schema (`song.ts:123`) for any channel; no explicit audio-block helper or UI shown | none | S |
| INV-088 | Tempo map follows a take (T3), stale-freeze keys (T10), cost per track (T5), undo the agent's edits (T12) | INS T3, T5, T10, T12 | **Not started** | No code; the INS log grades them C and low priority | INV-009, INV-011 | M |
| INV-089 | Agent self-check by listening (T11) | INS T11 | **Partly** | Bridge verbs `engine.observe` and `engine.applied` exist; no quality-judging verbs on the bridge (INS caveat) | none | S |
| INV-090 | Music written as text (a pattern notation compiling to command envelopes) | INS T18; LABS §52 | **Not started** | "A parser waits until the shorthand has settled over more examples" (LABS §52) | user examples | M |
| INV-091 | Phone and PC share a song by exchanging commands (E2); PC as the phone's engine room (E5) | INS E2, E5; PLAN Devices | **Not started** | No sync code; E5 needs HTTPS off localhost and a token; moot until the phone is a target again | INV-065 | L |
| INV-092 | LABS "upgrade" items: log blocked prompts, judge-found loop defect triggers loop export, Demucs, RealTime beds | LABS §2, §6, §7, §8 | **Not started** | `packages/prompt/src/index.ts` rewrites blocked prompts but does not log them; no auto-loop rule; no Demucs; RealTime beds untested for price | none | M |
| INV-093 | Pictures to music via embeddings (LABS §9) | LABS §9 | **Done** | `packages/labs/src/index.ts semanticSearch({image})` | none | S |
| INV-094 | Studio S0-S8 (Create, Judge, RealTime, Voice, Images, Edit, Library, Costs) | IDX §2; PLAN | **Done** | `apps/web/src/pages/{Create,Studio,Voice,Edit,Library,Projects,Costs}.tsx`; `billedCall` in `packages/core/src/ledger.ts` | none | S |

### export/IO

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-095 | Export key, route and sheet (WAV 24 bit, MP3 320, stems, MIDI, from/to bar, tail) | HIAF ph9; B21F §3; HO ph9 | **Done** | Merged today (`df471ea`): `apps/server/src/synth.ts:142` `POST /:id/export` (no GET spend), `parts/ExportSheet.tsx`, `exportApi.ts`, `packages/synth/src/node/export.ts`, CLI `studio song export`. HO's phase-9 row ("no export button") is stale | none | S |
| INV-096 | The yardstick: one full song exported from the app and played elsewhere | PLAN yardstick; B21F §3 | **Partly** | Route, sheet and tests exist; nobody has exported a real arranged song and listened (HO: "never run on a real song") | a full song must exist (INV-045); user ears | S |
| INV-097 | Export options promised: WAV 16/24/32f at 44.1/48 kHz, MP3 CBR/VBR | PLAN Render and export 4 | **Partly** | Only WAV 24 bit 48 kHz and MP3 320 are offered (`exportApi.ts`, `ExportSheet.tsx FORMATS`) | none | S |
| INV-098 | Release report in the export result and sheet (LUFS, true peak, mono check) | PLAN Render 5, R8; STI | **Partly** | `packages/analysis/src/report.ts releaseReport` and tests exist but no code imports it outside tests; export sidecar reports sample/true peak only (`node/export.ts` header) | none | S |
| INV-099 | FL hand-off pack and project .json/.zip (stems + MIDI + tempo map + key + report) | PLAN R15, B6; IDX §1 | **Not started** | No zip/fflate dependency, no `export.json` or `export.zip` route; stems, MIDI and a sidecar JSON are the ingredients | INV-098 | M |
| INV-100 | Round trip with FL Studio (edit a part in FL, bring it back as one command) | INS T2 | **Not started** | No import-back path for edited MIDI (parser exists) | INV-052 optional | M |
| INV-101 | Provenance and licence check on export, consent per use | PLAN Render/Privacy | **Not started** | INFERRED: not found in `node/export.ts` or the route | none | M |

### MIDI/recording

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-102 | Recorder, note repeat, tap tempo, MIDI message parser (engine side) | HIAF ph7; LABS §51 | **Done** | `packages/synth/src/host/{record,repeat,live}.ts`, `midi/{input,parse,drums,export}.ts`, tests `record.test.ts`, `midi-import.test.ts` | none | S |
| INV-103 | Live input path (armed track on the audio thread) | PLAN A3d; LABS §46, §48 | **Done** | `host/live.ts`; browser run recorded in LABS §48 | none | S |
| INV-104 | Web MIDI keyboard input and MIDI learn (generic control mapping T6) | PLAN B11b; INS E3, T6 | **Not started** | No `requestMIDIAccess` anywhere; unverified over USB on any device (research-engine-stack §9 item 7). The user has a MIDI keyboard and sound card on the PC | INV-052 | M |
| INV-105 | Arpeggiator and Event Router | PLAN M9, B11b | **Not started** | No code | none | M |

### plugins (VST3/CLAP)

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-106 | Pro EQ as CLAP then VST3, tested in FL Studio | PCS direction E; PLAN A9 | **Not started** | No faust2clap or clap-wrapper use; Windows side not installed; standalone `tools/proeq/` is browser-only | Windows install; user direction pick INV-134 | L |
| INV-107 | Kick and Psy Bass as CLAP/VST3 (A9) | PLAN P5 A9 | **Not started** | No code | INV-106 | L |
| INV-108 | One-shot forge as a standalone VST3 | NFF 2026-09-29 | **Not started** | Open question: generation must go through the studio, the plugin loads finished samples | INV-106 | L |
| INV-109 | FL Studio MCP side experiment and FL bridge | PLAN PC day B-PC, B12; PCS | **Not started** | No code; Windows not installed (memory note) | Windows install; FL Studio | M |

### desktop/Electron

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-110 | Direction A: measure web audio latency and underruns on PipeWire | PCS A | **Not started** | No measurement recorded in LABS (last LABS is §63) | none | S |
| INV-111 | Direction B: Electron desktop app spike (COOP/COEP, zero underruns, server in-process) | PCS B | **Not started** | No Electron dependency or folder | user pick INV-134 | M |

### Android/APK

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-112 | Direction C1-C2: installed PWA over LAN with `STUDIO_TOKEN`, TWA via Bubblewrap (test `crossOriginIsolated` first) | PCS C | **Not started** | Android SDK, platform-tools and JDK are installed on the PC (CLAUDE.md Environment); no TWA project; no LAN/token test | user pick INV-134 | M |
| INV-113 | Direction C4: native Android DAW (Oboe, C++ engine) | PCS C | **Blocked** | Separate product; "do not start without the user's explicit go" | user go | L |

### infra/tests/tooling

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-114 | Full suite on the PC: recheck the six non-ffmpeg-looking failures | memory pc-migration-state; PCS Step 0 | **Partly** | HO (new bullet) records 2,452 tests passing on 2026-10-11; the earlier six-failure note is not re-confirmed here. I did not run the suite | none | S |
| INV-115 | Headless Chrome checks in `~/pw` re-run on the PC, numbers recorded | PCS Step 0.6 | **Not started** | INFERRED: `~/pw` has 85 files; no recorded PC run in HO/LABS | none | S |
| INV-116 | Register the MCP server | PCS Step 0.4 | **Done** | `claude mcp list` shows creation-studio connected | none | S |
| INV-117 | Rewrite CLAUDE.md environment section for the PC | PCS Step 0.5; HO env note | **Done** | `CLAUDE.md` Environment section rewritten (`c342ee3`). HO and index.md still describe the phone | none | S |
| INV-118 | PC system installs (NVIDIA driver, ffmpeg 8, JDK, Chrome, KVM) | memory; PCS | **Done** | `nvidia-smi` reports RTX 3060 / 595.99.02; ffmpeg has rubberband and ebur128; Android SDK present. Windows 11 not installed | Windows for FL Studio | S |
| INV-119 | Retire merged worktrees `../cs-export`, `../cs-filter` and their branches | git worktree list | **Not started** | Both branches are merged into master and still checked out | user OK to delete | S |
| INV-120 | Master pushed to GitHub | CLAUDE.md ("the user runs pushes") | **Done** | Local master equals origin/master at `60450f0` at the time of this pass | none | S |
| INV-121 | Rescue the old phone, then its backup (studio data, SAG-synth pass) | HO agenda 6; RESC | **Blocked** | Outside the repo; the old phone's state is unknown to the docs; HO says the studio-data/SAG-synth backup pass did not finish | user (hardware) | M |
| INV-122 | Parents repo: phone commit `4f9016d` missing on the PC, father's book feasibility file absent, deadline 2026-10-23 | HO agenda 6; PCS; memory | **Blocked** | `git cat-file` cannot find `4f9016d` in the PC clone; `parents/book/` does not exist here; birthday deadline 2026-10-23 outranks studio work | date 2026-10-23; user | M |
| INV-123 | appfactory repo missing `pyproject.toml` and `scripts/repo-check.sh` | memory pc-migration-state | **Not started** | Outside this repo; recorded in memory only | user | S |
| INV-124 | Docs/code drift guard (the docs are the harness) | WFN; CS | **Not started** | No automatic check that HANDOFF/PLAN/index match the code; this inventory found many drifts | none | M |
| INV-125 | Re-ask the Codex quiz against `AGENTS.md` | CS Still to do; PRE §7 | **Not started** | `AGENTS.md` exists (48 lines); no record of the quiz being re-run | none | S |

### docs

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-126 | Refresh HANDOFF.md (phase table, agenda, environment note, paths) | HO | **Partly** | A 2026-10-11 bullet was added; the phase table, "Next, in order", agenda and environment note are still the phone-era text | none | S |
| INV-127 | Refresh PLAN.md status claims | PLAN | **Not started** | See Stale docs | none | M |
| INV-128 | Refresh index.md (device, status, next, LABS count) | IDX | **Not started** | See Stale docs | none | S |
| INV-129 | Refresh README.md "phone-first" and the Synth row | README | **Not started** | First line still says the Synth runs "on the phone" | none | S |
| INV-130 | Workflow DSL conversation (after a second project) | WFN | **Blocked** | Gate: a second project beside this one; the PC move was named as the first chance | a second project | S |
| INV-131 | Abstraction-design portfolio entries (3 design docs) and the 30-day plan | SKILL | **Not started** | The user's own writing exercise; no entries exist in the repo | user | M |
| INV-132 | Design: tablet widths, landscape Rack/Patch/Mod, portrait automation editor, loop-region editing, project list, Lite Synth preset list | DSN open-questions "Not designed yet" | **Not started** | Lite Synth presets now exist as Sounds; the rest is undesigned | INV-064 | M |

### user decisions

| ID | Item | Sources | Status | Evidence (code) and what is missing | Depends on / gate | Size |
|---|---|---|---|---|---|---|
| INV-133 | Is the phone still a target (Lite profile, Freeze, "On PC" gating) now that the PC is the studio? | PLAN Two profiles; PCS C; IDX §3 | **Blocked** | No doc answers it; many items hang on it (freeze, layouts, share-song, APK) | user | S |
| INV-134 | Pick the optional directions A-E (web latency, Electron, APK tiers, native engine, plugins) | PCS Step 2 | **Blocked** | PCS: "the user picks; ask before starting any" | user | S |
| INV-135 | Pro EQ steep slopes only on bands 1 and 8, or on all bands | HO agenda 5; EQREF | **Blocked** | Code currently allows 48 dB only on bands 1 and 8 (`proeq/model.ts maxSlope`); the CPU rule behind it was phone-driven | user | S |
| INV-136 | Wavetables: importer for the user's Serum tables only, or an editor too; and the licence of imported tables | WOB open questions; WGR | **Blocked** | Waits with INV-028 | user | S |
| INV-137 | Wob ear choices: bass vs tenor vowel table, fast vs scaled start letter, glide in Hz vs pitch; what fills the rest of the user's 2-bar example | WGR Q1-3; WOB open questions | **Blocked** | Both tables are in `vowels.ts`; the choice needs the user's ears on the Vowel effect | user ears | S |
| INV-138 | Multi-provider music: vocal songs vs stems/repair, release plans, own audio in the cloud, budget (about $2 PoC), which pain first | MPG §7 | **Blocked** | Five questions asked 2026-09-29, none answered in any doc | user | S |
| INV-139 | Sonnet's next brief (FM ghosts, lane mute, record key, keys page) and Stage B timing | HO agenda 3; HO 2026-10-11 | **Blocked** | HO: stage B order "waits for the consolidated plan" | user | S |
| INV-140 | User listening checks pending: `b21-xy-sweep.wav`, `proeq-daw-sweep.wav` | HO | **Blocked** | Files were written to the phone's Download folder on 2026-10-09/04; on the PC they may need re-rendering (`tools/b21/`, `tools/proeq/scripts/daw-audition.ts`) | user ears | S |
| INV-141 | Windows install timing and FL Studio plugin goals | PLAN decisions; memory | **Blocked** | Windows 11 not installed; needed for ASIO, FL Studio, plugins | user | S |

## 1. Stale or contradictory docs

| Doc | What it says | What is true now | Fix |
|---|---|---|---|
| `HANDOFF.md` phase table, row 9 | Export: "no export button in the app; never run on a real song" | The Export key, route and sheet merged today (INV-095). Still never run on a real arranged song (INV-096) | Row 9: Done, with "yardstick not yet played" |
| `HANDOFF.md` "Next, in order" and "Next session agenda (2026-10-10)" items 1-2 | Codex must commit and merge the Pro Filter, then build the export button | Both merged (`23d7fa8`, `df471ea`); the agenda is a day old; item 3 still names `/root/projects/cs-sonnet "on this phone"`; item 6 is phone-era (rescue, backup, "the move next week") | Replace the agenda with one for the PC; point to this inventory |
| `HANDOFF.md` header and body | "Updated 2026-10-10", "Environment note: CLAUDE.md describes the phone", "Show anything audible: `/storage/emulated/0/Download`, `termux-open`" | CLAUDE.md Environment was rewritten for the PC (`c342ee3`); audible results go to `~/Downloads/` | Delete the environment note; fix the "how to work with the user" path |
| `HANDOFF.md` Pro EQ bullet | "handles show base values until B21"; "Next: B21" | B21 merged; handles read the engine (LABS §62) | Past tense |
| `HANDOFF.md` phase 3 row | User's listening check of `b21-xy-sweep.wav` "remains" | The file lives on the old phone's Download folder; on the PC it must be re-rendered (`tools/b21/README.md`) | Say where the file is, or re-render |
| `LABS.md` §63 | "Not verified: how it sounds" | HO (newest bullet) says the user heard the demo and approved Stage A | Add the approval |
| `CLAUDE.md` | LABS "§18-§61"; "two Sonnet workers" | LABS now runs to §63; HO shows Codex and Sonnet as the two workers | Update both |
| `AGENTS.md` line 40 | Copy audible files to `/storage/emulated/0/Download/...` | Phone path; CLAUDE.md says `~/Downloads/` | Fix |
| `index.md` | Phone-first device, 3.5 GB, "do not start servers or Chrome (the phone's memory can't take it)"; "Next: the Pro Filter and the export button"; "61 findings"; §5 lists Eco/HQ and the live-vs-offline golden as "still to do"; "2,370 tests" | PC now; both items done (INV-095, INV-041); LABS has 63 sections; live==offline is tested (INV-007); Eco/HQ is still open (INV-006); 2,452 per HO | Rewrite §1-§3 and §5 for the PC; keep the review brief but tell reviewers the device changed |
| `README.md` line 3 | The Synth "runs on the phone", "phone-first" | PC is the main device | One-line fix |
| `docs/synth/PLAN.md` "User decisions" | PC environment "Windows + WSL2" | PCS: Ubuntu dual-boots with Windows 11, Windows not installed yet (memory note); PCS asks that this row be updated | Edit the row |
| `docs/synth/PLAN.md` yardstick note (Pro EQ) | "DAW integration remains pending ... 2% target unmet" | Integrated 2026-10-04, 4.335 % per phone core (EQSOT section 0, LABS §55-§59, HO); the 2 % target is still unmet | Update; keep the 2 % note |
| `docs/synth/PLAN.md` R11, R12, phase P4 (B10) | Draw automation clips and `AutomationLane` are scheduled | Retired 2026-10-02 (HIAF); shapes + modulation blocks replace them (INV-059, INV-003) | Mark R11 superseded; reword R12 (Morph) on top of shapes |
| `docs/synth/PLAN.md` P4 B11 | Patch canvas with `@xyflow/react` | HIAF phase 8 describes a Patch view with orbs and tap-tap connect; library not chosen; `@xyflow` not installed (INV-050) | Decide the library, edit one of the two |
| `docs/synth/PLAN.md` phase table and "Done so far" | Playlist (B5), Export sheet (B6) shown as tasks; "Done so far" ends at 2026-09-30; piano roll "Chrome and finger checks pending" | Playlist done; export done; roll confirmed by fingers (LABS §48, §50); FM, B21, Pro EQ, Pro Filter and Export are missing from the done table | Add a "Done 2026-10-02 to 2026-10-11" table |
| `docs/synth/PLAN.md` "Dependencies" row | zustand, fflate, signalsmith-stretch, @xyflow installed when needed | Only zustand is installed; fflate, signalsmith, xyflow absent (INV-099, INV-008, INV-050) | Keep as plan, but mark which are pending |
| `docs/synth/PLAN.md` persistence and server | `/api/songs`: `export.mid`, `export.json`, `export.zip` | Only `POST /api/songs/:id/export` (wav, mp3, stems, midi); no json or zip (INV-099) | Edit or build |
| `docs/synth/briefs/codex-b21-filter-export.md` | Route `POST /api/synth/songs/:id/export`; copy to `/storage/...`; phone heavy lock; Stage B next | Real route is `/api/songs/:id/export`; PC paths; Stage B is the open part (INV-042) | Add a "status" header: sections 1, 2A, 3 done; 2B open |
| `docs/synth/briefs/codex-implementation.md`, `sonnet-implementation-prompt.md`, `parallel-work.md` | Phone commands (`flock`, Termux), tasks that are finished | One-shot prompts for tasks now merged | Move to an `archive/` folder or add a "used, finished" line |
| `docs/handoff/pc-start-prompt.md` | Step 0 migration list; "codex/filter unfinished at `87b9216`" | Steps 0.1-0.5 done (INV-116, INV-117, INV-118), 0.6 half done; the filter is finished and merged; directions A-E untouched | Add status per step |
| `docs/handoff/pre-init.md` | Read order lists LABS "§1-§54", phone lock and `/storage` path | `/init` has been run (`AGENTS.md`, 48 lines) | Archive |
| `docs/handoff/codex-coldstart-2026-10-02.md` | "Still to do: user runs /init; rewrite env section" | Both done; the quiz was not re-asked (INV-125) | Strike the two lines |
| `docs/handoff/rescue-prompt.md` | Rescue of the failing phone | Outside the repo; no status anywhere (INV-121) | Keep or archive once the phone is safe |
| `docs/future/wob-synth-draft.md` | Top says "Not scheduled"; the Decisions table says wobs are written "both" in a lane and on the note | "The plan" (approved 2026-10-02) says on the note, no lane; steps 1-2 are done | Mark the Decisions table rows superseded; mark steps 1-2 done |
| `docs/future/notes-for-future.md` | FM synth "to be decided"; Pro EQ "no date"; modulation recorder "missing" | FM done 2026-10-10; Pro EQ done 2026-10-04; recorder pure core done (INV-004) | Add a status column |
| `docs/future/future-upgrades-emergent-insights.md` | Statuses `idea` or `scheduled` for items now built | E7 (note names in fields: `controls/note.ts`), E12 (Forge), T14 (page and engine), T15 (shapes), T17 (drum roll) are done; E8 targeted the retired automation editor; E1 may be partly there | Refresh the Status column |
| `docs/synth/acid-synth-design.md` | "Draft, not scheduled"; open questions (rework or build beside?); "after the move" reference recording | Rebuilt (A14, LABS §52), panel and Sounds done; the TD-3 session is now possible (INV-025) | Header: "built; remaining: TD-3 tuning" |
| `docs/synth/parametric-eq-SOT.md`, `eq-completion-refinements.md` | Written as a to-do brief for a cold-started engineer; section 5 star questions open; handles "show saved base values until B21" | Delivered with explicit limits (EQSOT section 0); the star questions were answered by what was built but never recorded; B21 is merged | Add a "decisions taken" table; keep one open (slopes, INV-135) |
| `docs/synth/design/HANDOFF.md` | "Google Stitch is making a second design; M4 starts with a comparison" | Compared the same day; Claude's design is the base | Delete the sentence |
| `docs/synth/research/research-engine-stack.md` | Recommends WAM2 per module; section 9 lists eight unverified items | Replaced by the own shared-memory engine (LABS §18); the items never closed (most are moot) | Add "superseded by LABS §18" to the header |
| `apps/web/src/pages/Synth/parts/EmptyView.tsx` (code, but user-visible doc text) | Playlist and Mixer "not built yet" | Both built; text unreachable but misleading (INV-068) | Delete the two entries |
| HO vs LABS vs index, test counts | 2,329 (LABS §62), 2,370 (HO/index, 10-10), 2,452 (HO, 10-11) | Different dates, not a contradiction | Quote the date next to each number |

## 2. Loose ends

### 2a. Started and never finished

- **The recording stack stops at the engine.** The modulation recorder core (INV-004), note recorder, repeat, tap tempo, MIDI parse and import (LABS §51) and the live input path (INV-102, INV-103) are done, tested and not wired: the transport's Record key is disabled (`TransportBar.tsx:77`) and there is no keys view. Pages missing: INV-051, INV-052, INV-053, INV-054, INV-104.
- **Pack MIDI patterns:** parser, drum mapping and a page seam exist, the join does not (INV-055).
- **Sing an idea:** a finished, tested core and a placeholder sheet (INV-056).
- **Pro Filter Stage B** is the open half of the brief (INV-042); **FM ghost curves** (INV-034); **Wob steps 3-6** (INV-028-INV-031); **Pro EQ later list** (INV-040).
- **Playlist:** lane mute is in the schema and engine, not in the lane menu (INV-046).
- **Release report** exists with tests and is called by nothing (INV-098).
- **Eco/HQ:** the `quality` option is passed down and dropped (INV-006).
- **Reserved fields with no consumer:** `ParamSpec.automatable` (INV-017), `clockOrigin.calibrationMs` (INV-010), asset `provider/licence/parentAsset` (INV-083), the tempo map (INV-009), `Lane.muted` (INV-046).
- **Server without a page:** song versions list and restore (INV-060).
- **Duck "Reduction" readout** shows a dash (INV-066).
- **Freeze** is a disabled menu item (INV-011).
- **Two Pro EQ builds** coexist: the DAW module and the standalone `tools/proeq/` player (port 5180). Not wrong, but nothing says when to retire the standalone.

### 2b. Verified but never heard, or heard only by band levels

- `b21-xy-sweep.wav` and `proeq-daw-sweep.wav`: rendered and opened on the old phone; the user's listening is still listed as pending in HO. They were written to the phone's Download folder; on this PC they have to be re-rendered (INV-140).
- Pro Filter Stage A: heard and approved (HO newest bullet). Not heard: the Ladder at reso above 0.9, which is loud by design (LABS §63); the page was checked headless at 412 px, never on a phone.
- A modulation block heard from the page; touch takeover during a real recorded ride; export of a real song; Acid against the user's TD-3 (INV-002, INV-005, INV-096, INV-025).
- The user's original "I connect but no change in sound" song and cable (LABS §53): never reproduced.
- Lite Synth Sounds and FM Sounds: heard and approved 2026-10-10 (HO).

### 2c. Decisions asked and never answered

See section 3. The oldest are the five multi-provider questions of 2026-09-29 (INV-138), the Pro EQ slope question (INV-135) and the three Wob ear questions (INV-137).

### 2d. Unverified claims collected

- **HO "Unverified right now":** a modulation block heard from the page; touch takeover during a real recorded ride; export on a real song; Acid against the TD-3; the user's original cable (LABS §53); `proeq-daw-sweep.wav` listening; Pro EQ three-instance check had one underrun on an immediate start, "retained as a limitation".
- **FM synth:** the unison-off cost (the copy always runs); real-song use (HO).
- **Pro Filter:** phone CPU 1.64 % is an estimate from PC numbers, "measure again on the phone when it is next in hand" (LABS §63); the descriptor `cpu` stays in phone-core units (CLAUDE.md), so every new PC measurement needs the same conversion.
- **Early LABS items never closed:** whether the start-up dropouts were the `addSamples` rebuild (LABS §30); painting along a drum-roll row by finger (LABS §51); why pack WAV lengths do not show (LABS §51); whether the phone's output runs at 48 kHz (kickbass parity, "could not tell"); speaker/Chrome processing.
- **Prices and terms:** RealTime price unverified (LABS §8); every provider price and term in MPG is marked UNVERIFIED; Flow Music stems and BPM claims, Stable Audio Open Small in proot, ACE-Step on Colab (research-lyria-hybrid §7).
- **Research reports' own unverified lists:** acid-303 report (pedal figures are snippets), wob-gap report (only five pages opened; licences not read), research-engine-stack §9 (eight items, now mostly moot).
- **INFERRED rows in this inventory:** INV-115, INV-063, INV-087, INV-101.

### 2e. Housekeeping

- Merged worktrees `../cs-export` and `../cs-filter` are still attached (INV-119).
- `parents` repo is missing the phone's commit `4f9016d` and has no `book/`; `appfactory` lacks `pyproject.toml` and `scripts/repo-check.sh` (INV-122, INV-123). Birthday deadline 2026-10-23.
- Backup state of `~/creation-studio-data` (HO: the studio-data and SAG-synth pass "did not finish") is not confirmed; the folder is present on the PC (INV-121).
- HO says the Astra review will be at `docs/reviews/full-report-astra.md`; it does not exist yet. This inventory is its companion.

## 3. Open user decisions

1. INV-133: Is the phone still a target (Lite profile, Freeze, "On PC" gating), or is the PC the only studio? Decides INV-011, INV-064, INV-065, INV-091, INV-038, INV-012.
2. INV-134: Which of the optional directions A-E (web latency, Electron, APK tiers, native engine, plugins) to start. Decides INV-110, INV-111, INV-112, INV-021, INV-106.
3. INV-135: Pro EQ steep slopes on bands 1 and 8 only, or all bands.
4. INV-139: Sonnet's next brief and when Pro Filter Stage B (INV-042) starts. HO says the order waits for the consolidated plan (this inventory plus the Astra review).
5. INV-137: Wob ear choices (bass or tenor vowel table, start letter fast or scaled, glide in Hz or pitch) and what fills the rest of the 2-bar example. Wob steps wait for 2026-10-23 anyway (INV-028).
6. INV-136: Wavetables: Serum-table importer only, or an editor; licence of imported tables.
7. INV-138: Multi-provider music: vocals versus stems/repair, release plans, own audio to a cloud, budget (about $2 for the proof of concept), which pain first.
8. INV-141: When to install Windows 11 (gates FL Studio, ASIO, INV-106, INV-109).
9. INV-140: Hear the two pending renders, or drop them.
10. INV-025: Schedule the TD-3 recording session.
11. INV-119, INV-121: Delete the merged worktrees and branches; the old phone's rescue and backup.
12. Gate dates: Wob steps 3-6 after 2026-10-23; the parents birthday project by 2026-10-23 takes priority when the user calls it.

## 4. Summary: counts by category and status

| Category | Done | Partly | Not started | Superseded | Blocked | Total |
|---|---|---|---|---|---|---|
| engine/DSP | 5 | 6 | 9 | 0 | 1 | 21 |
| instruments | 4 | 0 | 8 | 0 | 5 | 17 |
| effects | 2 | 0 | 4 | 0 | 0 | 6 |
| views/page UI | 5 | 9 | 9 | 1 | 0 | 24 |
| workflow/content-aware | 5 | 3 | 18 | 0 | 0 | 26 |
| export/IO | 1 | 3 | 3 | 0 | 0 | 7 |
| MIDI/recording | 2 | 0 | 2 | 0 | 0 | 4 |
| plugins (VST3/CLAP) | 0 | 0 | 4 | 0 | 0 | 4 |
| desktop/Electron | 0 | 0 | 2 | 0 | 0 | 2 |
| Android/APK | 0 | 0 | 1 | 0 | 1 | 2 |
| infra/tests/tooling | 4 | 1 | 5 | 0 | 2 | 12 |
| docs | 0 | 1 | 5 | 0 | 1 | 7 |
| user decisions | 0 | 0 | 0 | 0 | 9 | 9 |
| **All** | **28** | **23** | **70** | **1** | **19** | **141** |

**Reading the table.**

- The **critical path to "one full song exported from the app"** (the yardstick, INV-096) is: arrangement works (INV-045, Done), so the missing pieces are playing and recording notes (INV-052, INV-053, INV-104), the modulation recorder page (INV-051), then the first real export and listen.
- **Date-gated block:** Wob steps 3-6 (INV-028 to INV-031) wait for 2026-10-23.
- **User-gated block:** everything under "Blocked" in user decisions, the plugins and the optional directions.
- **Nothing is waiting on money.** The only paid items are the multi-provider proof of concept (INV-083) and the Lyria call-and-response and RealTime ideas (INV-079, INV-080); each needs the user's click.
