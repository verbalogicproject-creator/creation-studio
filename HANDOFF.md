# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

> **Start with `docs/reviews/how-it-works-2026-10-11.md`** (how the desk is built and the order of work, §4), then `docs/synth/plans/wavetable-psyfx-2026-10-12.md` (the WT, FX and RV engine tracks, now done through WT4, FX4 and RV1) and `docs/reviews/implementation-plan-2026-10-11.md` (Phases 0–6).

*Updated 2026-10-16 (DAW Wave 2 merged locally, not pushed; the Grok review `docs/reviews/grok-wave2-2026-10-16.md` fixed in `4017106`; before that 2026-10-14, the trust wave approved; 2026-10-13: the FX wave, follow-ups B–G, Wavetable W1–W2 and the Grok FX-wave fixes; reviews `docs/reviews/grok-fx-wave-2026-10-13.md`, earlier `terra-review-2026-10-12.md`, `grok-wave-oct12.md`). Update this file whenever a stage lands; it is the one place that says where things stand.*

## Where the work is

**Production-readiness review (2026-10-14):** [`improvements-gaps.md`](improvements-gaps.md) reviews code at `764e5b5`, credits the newer W3/W4, Chain Canvas, Polish/guard and partial Oracle work beyond the table below, and proposes prioritized correctness, workflow, delivery and creative improvements. One new issue reproduced: MIDI source value changes do not change `channelFreezeHash` (LABS §118). This is a documentation review, not an implementation or browser/audio qualification; the proposed order does not replace the accepted agenda.

*Master is ahead of the last push (`6fe214f`, 2026-10-14, DAW Wave 1 with Oracle web part B and the GPU smoke) by the Wave 2 commits: `git log --oneline 6fe214f..HEAD`. The full suite and the push wait for the user's word.*

**Landed since the table below was written (2026-10-13/14):** Oracle C1 (`packages/gpu` the GPU broker, Split stems, Groove capture); the **Chain Canvas** container (hybrid engine: canvas nodes expand into the engine graph, tight loops compile through `packages/faust-compiler`, CPU fast path within noise); **Polish** (master character plugin, true-peak); the limiter's true-peak mode; LFO sync to the bar; **Wavetable W3** (matrix) and **W4** (ten warps, oscillator phase, bar-anchored LFOs with the host clock, `f334c56`); File/Edit/Help menus and the name **Fractal Creation Studio** with its SVG brand. **In progress:** MIDI controllers (link last tweaked, devices, global and per-song links), Codex in `../cs-midi`.

| Track | State |
|---|---|
| **DK, WM, P4** | Done (the desk, wiring mode, play and record; **a MIDI keyboard works on real hardware, confirmed by the user 2026-10-12**). 32 window types (31 in the menus; Sing stays hidden) |
| **SG (glassbox surface graph)** | **Done through SG5:** `packages/glassbox`; the drift-gated `surface-graph.json`; 83 findings (73 admitted, 8 candidates, 2 rejected; one REFUTED by INV-016); retrieval, packing and receipts; the evidence gate (surface identity only); derived cites and the citation gate; the noop envelope; SAG feed and workspace context; the Glassbox, Findings and grounded Copilot windows; `studio surface`, `studio copilot eval`. Quality NOT_ESTABLISHED until 20 user-written queries |
| **Copilot providers** | Local Qwen (free) or Claude Haiku 5.5 (paid, about $0.001 an ask) in the window, CLI and MCP; two-round pricing confirmed before a call; the ledger settles to real usage |
| **SAG and checks** | SAG on every control (`window.__sag`, bridge `ui.*`, MCP `desk_*`); geometry sweep, keys gate (545 keys pass), faces check (`apps/web/scripts/{sag-geometry,keys-gate,faces-check}.ts`) |
| **WT (Wavetable)** | WT0 to WT4 done: engine, tables, the compact face with tabs (WT3), 30 Sounds, the live post-FM cycle in the face (voice feed). **W1** (0.2.0: envelopes 3/4, a second filter with serial or parallel routing; LABS §108) and **W2** (four LFOs with modes, delay, rise, smooth, loop and drawn shapes, the face's LFO editor; an LFO no matrix slot reads costs nothing; 3.26 % of a phone core per voice; LABS §109) done. W3–W5 next |
| **FX (Psy FX)** | FX0 to FX4 done: effects, engine, step sequencer (FX2), the compact face (FX3), 40 Sounds (level-matched); CPU 8.4 to 7.3 % of a phone core per voice |
| **RV (Space 3D)** | RV0, RV1 done; RV2 to RV4 wait for the user's ear on RV1 |
| **FX wave (2026-10-12/13)** | Four new effects on shared `dyn.lib` and `xover.lib` and the host `beat` write: **3D Delay** `delay3d` (binaural from SADIE II KU100 HRIRs, keyed duck, orbit locked to the bar, compact face; §103), **Pro Gate** `progate` (§104; trance-chop attack raised to 1 ms after the user heard clicks, musical auditions with a calibrated click count), **Pro Multiband** `promb` (0.2.0 with per-band overdrive; §105), **Auto-Pan** `autopan` (§106). Grok's review (4 Major, 1 Minor) fixed: Auto-Pan pan law, Pro Gate starts gated after a seek, the effects-strip arrows, the Wavetable sub-block ramp, Psy Bass tail flush. Also: the effects-chain strip under every instrument face; Psy Bass 0.4.0 (super-saw, a second voice; §107); `studio song loudness` with the limiter's input drive |
| **Effects** | Pro Filter Stage B+ (0.2.0); Pro EQ per-band listen (0.2.0, zero cost when off); `procomp` the Pro Compressor; Drive (`drive`, six characters, Eco/HQ: HQ meets −60 dBc in every shaping mode at 6.1–7.2 % of a phone core, Eco 2.2 %; LABS §102) |
| **Instruments** | `perc` the Hats and Perc synth (8 models, 16 Sounds; 4.5 % of a phone core for four voices, above its 2 % target: open) |
| **Engine** | The final output guard (LABS §91); track freeze (INV-011); modulators in any patch and as cable targets (INV-016, validation in `validate.ts`); bus latency compensation (INV-015); per-insert taps (INV-013); pitch-keeping time-stretch for audio patterns (INV-008, `stretch.mode`); the real CPU readout (P3.6) |
| **DAW Wave 2 "arrange by hand" (merged 2026-10-15/16, not pushed)** | Plan `docs/synth/plans/daw-wave2-2026-10-15.md`. **A, ranges:** a time range from a ruler drag or a section click, mirrored to the loop without an undo step (`workspace.selection.range`); the commands `slice_range`, `clear_range` (all lanes or one track), `duplicate_range` (Ctrl+B), `insert_time`, `delete_time`, one envelope and one undo each, in the playlist and the piano roll. **B, audio onto the playlist:** a sample or pack-file drop is measured by DSP, stretched to the song tempo with pitch kept and placed with `place_audio`; **Bake to tempo** (`desk/editors/bake.ts`); POST-only `/api/conform` (`apps/server/src/conform.ts`, files over 5 minutes refused with 413); the Samples window can target a Sample Synth. **C, hum into the roll:** Record source Keys or Voice, mic on the engine's AudioContext with frame stamps (`desk/performance/voice*.ts`), one bar of count-in, then the click mutes, notes through the MIDI recorder into the selected clip as one undo step, an offer to set the key on a key-less song. **D, quality loop and templates:** refusal ids counted in a ring and shown in the Journeys window's Refusals tab and the pasted report; File, New from template (`pages/Synth/templates.ts`, `/api/templates`; Psy, Empty, Psy starter, From this song); right-click inside detached windows. **Task L2:** a 10 ms shared-monitor floor on the PC (`monitorAheadMs`) and the Dev panel's Key to ear readout (LABS §126). Browser checks: `~/pw/desk-wave2.mjs` 19/19, `~/pw/desk-hum.mjs` 5/5 (fake mic), `~/pw/desk-gestures.mjs` (arranging 16 bars takes 10 gestures with ranges against 18 the Wave 1 way; add Kick + Psy Bass 2; draw 4 notes 5). Grok's review: 2 Major + 4 Minor, all confirmed in code, four fixed (a slice in a one-shot's silent tail, insert/duplicate at the song end, Bake guards, the 5-minute cap) |
| **Arrange and mix** | Sections row, song-end handle (`lengthBeats`), lane mute and reorder, pattern search, adaptive snap, the modulation recorder, the kick and bass fit lamp, export bit depth and rate with the release report, MIDI patterns from packs |
| **AL (listening)** | AL0 to AL3 done: fingerprints and `studio identify`, the Ears window (tuner, loudness, tempo, live identify), `listen_live` |
| **Director** | The Journey console and `@creation-studio/director` |

## Next, in order

0. **Now (2026-10-16): Wave 2 is merged locally.** Left before the push: the user's real-Chrome check (a real microphone for the hum, the Key to ear number on the Launchkey, ranges and Bake by hand), the full suite on the merge under `flock`, then the push on the user's word behind the secret gate. Then the review round (task R) into `docs/co-planner/taste.md`, **Wave 2b**, **G06** ("Back to Insanity" made by hand, the real-use test), and **the Psy Bass VST** (below).
   - **Wave 2b:** note mute (`Note.muted`, the roll's T tool); modulation clips drawn inline (shape copy-on-write first, which also unlocks range verbs on automation); the compact Oracle face; Ears on the selected track; and the Wave 2 leftovers: the slice tool also cuts an overlapping neighbour clip on its lane; Ctrl+B could grow the range over its copy (16 bars would take 5 gestures instead of 10); the playlist does not scroll to a new track's lane; the loop start handle covers the ruler's first 11 px; an added instrument's face opens over the roll; `song.loop` does not shift with insert and delete time; hum takes per loop pass (T33).
   - **Wave 3 (the user, 2026-10-16):** a gesture budget per journey (T36, from `~/pw/desk-gestures.mjs`: arranging 16 bars is 18 gestures the Wave 1 way, 10 with ranges); doc facts that check themselves (T37, a drift-gated `docs-facts.json`).
   - **Psy Bass VST** (separate local repo `../psy-bass`, Apache-2.0, no remote): Linux and Windows VST3/CLAP via clap-wrapper, bit-identical with EngineCore on 5 patterns, the VST3 validator under Wine 46/47, loads in FL Studio. Its face is the studio's own React face: `packages/plugin-ui` builds one self-contained HTML (`npm run build:vst`, `vst/`, `src/vst/webview.ts` `createWebviewBridge`) over the protocol `docs/design/plugin-webview-protocol.md`, shown in choc's WebView2. Under Wine (`~/wine-fl`, `fl-studio.sh`) WebView2 starts and runs JS but never paints (tested 2026-10-16); a Windows 11 VM is being set up for the real check. The user's rule stands: pause at a stable point after the DAW waves, then plan the plugin.
0a. **Done (2026-10-14, the first `/cs-co-planner` session; plan `docs/synth/plans/daw-wave1-2026-10-14.md`):** DAW Wave 1 "FL, but working" beside Oracle web part B. Contracts on master: `Lane.channel` (a soft home track), the commands `new_clip`, `set_lane_channel`, `split_pattern_by_channel`, the workspace's `selection` and `keymap`, `apps/web/src/desk/verbs.ts` (verbs per object kind, the FL keymap). Lanes: D1 selection and editing (Sol high, `../cs-daw-selection`), D2 right-click, hotkeys and listeners (Sonnet, `../cs-daw-menus`), O1 Oracle session and API (Sol high, `../cs-oracle-b-session`), O2 Oracle recorder and keys (Terra xhigh, `../cs-oracle-b-rec`); then the coordinator's MIDI latency task (about 470 ms today: the 400 ms render-ahead plus Chrome's `playback` output). Design rules R1–R4 in `docs/co-planner/design-rules.md`. **After the DAW waves are done and working: pause at a stable point, then plan the Psy Bass VST for FL Studio on Windows 11** (the user, 2026-10-14).
1. **Done 2026-10-14 (the trust wave, approved from `improvements-gaps.md`):** G01 freeze identity includes cabled MIDI values (LABS §121); G02 the stretch guard (§119); G03 Wavetable W5 warm banks (§120; the stopped live path `host/live.ts` still builds banks synchronously); G12 loudness profiles (club −8 LUFS / −0.5 dBTP is a starting point for your ear). Grok reviewed the wave (`docs/reviews/grok-trust-wave-2026-10-14.md`); its Major (Oracle take pattern reuse) and Minors are fixed, except two left: the live stretch warning can miss a fallback shorter than the 250 ms telemetry tick, and an empty stretched slice is labelled "unavailable".
2. **MIDI controllers merged** (link last tweaked, devices, global and per-song links, move and modulate links, recording; report `docs/workers/reports/midi-controllers.md`). Needs your Launchkey and slider box in Chrome.
3. **Oracle C2 is done and pushed (`6fe214f`):** foundation, face, web part A, the server pipeline (`POST /api/oracle/:song/cells`, gate, conform, loop seams, stems, provenance; LABS §122), the engine lane (quantised launches, row levels, crossfade; §123), web part B (the session, `oracleApi.ts`, the recorder, keys from the controller) and the GPU smoke of the cell pipeline (§125; ACE base through the broker). Left: your pick of the face in Chrome, and the compact Oracle face (Wave 2b).
4. **Folded after C2 (approved 2026-10-14):** G04 stem modes with group processing, G07 audio clip editing (schema first), G09 audio onto the playlist (done in Wave 2 lane B). Proposed, not scheduled: resampling, the production inspector (I08), "why is this silent?" (I02), "Back to Insanity" as the qualification song (G06).
5. 20 user-written Copilot queries, then a live eval on the GPU (no workers running).
6. CPU lanes: Perc, Psy FX, Drive HQ. The yardstick: one full song made, exported and opened in FL Studio. Wob stays parked until after 2026-10-23.

## Open for the user

- **Ear and look:** approved 2026-10-12 (see Next, 1).
- **Queries:** 20 Copilot test requests in your own words.
- **Images:** FLUX.1 schnell (local, `../ai-image`) is preferred over SDXL (the user, 2026-10-14); "Back to Insanity" art rounds when the GPU is free.

## Unverified right now

- Most of the 2026-10-12 UI in a browser (listed in Next, 4). Checked in Chrome on 2026-10-13: the Wavetable LFO editor (draw, one Ctrl+Z, the LFO 1–4 selector; `~/pw/desk-wt-lfo.mjs`).
- The four FX-wave faces and the effects strip by hand in the desk.
- Live playback stopping at the song's end handle (export and offline render do).
- Time-stretch in the browser's Worker (it runs the library's WASM through a scope wrapper; Node is verified).
- Count-in and metronome alignment by ear; touch takeover clicks by ear.
- **Wave 2 by hand:** a real microphone for the hum (the check used a fake mic), the Key to ear number and the 10 ms floor on the Launchkey in real Chrome (headless Chromium on a loaded PC cannot show it), Bake to tempo and pack-loop drops on real loops, the range verbs on a real song, and the Psy Bass face in a real WebView2 on Windows 11 (the Wine run never paints).

## Decisions to respect

- **Decided (2026-10-16, the user picked A):** range edits keep FL's behaviour. A note that crosses a cut (slice, clear, insert or delete time) ends at the cut; this is the documented behaviour (code: `1c59175`, the `slice_range` description and a pinning test), against the plan's earlier "what plays is unchanged" claim. Wave 2b backlog: carry a cut note's tail as its own note on a copy of the pattern (copy-on-write), so pads survive slices.
- Acid is a melody and pattern synth (the user's TD-3), **never a bass**; the bass is the Psy Bass with the tempo-locked 1/16 method (`docs/synth/acid-synth-design.md`).
- Wob: steps 1–2 merged (Vowel effect, syllable picker); steps 3–6 after 2026-10-23 (`docs/future/wob-synth-draft.md`).
- Pro EQ: a separate effect beside EQ3; brief in `docs/synth/parametric-eq-SOT.md`.
- Pace: rapid development; typecheck and build per merge; full tests, a browser check and a rendered demo at checkpoints.
- The desk is the desktop's Synth tab; the phone keeps the page.
- The Copilot's model stays Qwen3.5-9B (LABS §71). Local models load on the GPU and never beside a worker wave.
- Grok reviews read-only after each merge wave and never writes code here (headless writing needs `--always-approve`).
- Oracle (2026-10-13): Lyria is never generated automatically (only on a press, after the price shows); warm-up is a button; the grid lives in `song.oracle`, not in node data; one GPU owner; GPU work only with no worker wave running (`studio gpu pause`).

## How to work with the user

- They say what they mean; their messages end with a question to check understanding: answer with your understanding before acting when asked.
- Show anything audible: render offline with the engine; audible results go to `~/Downloads/`, where the user opens them.
- Never spend, push or delete user data without their word. They test by hand in announced testing windows.
- A separate project (the parents repo) has a birthday deadline on 2026-10-23; it takes priority when the user calls it.

## Environment note

The studio moved to the PC on 2026-10-11: Ubuntu 26.04 x86_64, Ryzen 7 5800XT, 15 GB RAM, RTX 3060 (details in `CLAUDE.md` Environment and `docs/reviews/implementation-plan-2026-10-11.md` §1). The phone heavy lock is retired. Workers use their own local clones (`../cs-<name>`, `docs/workers/clones.md`) and port (`STUDIO_PORT=519x`).

## Earlier

The 2026-10-02 phases, the 2026-10-11 agenda and the earlier progress notes (DK2, B21, Pro EQ, the FM and Sounds merges, the Drive lane) are now in `docs/archive/handoff-earlier-2026-10.md`.
