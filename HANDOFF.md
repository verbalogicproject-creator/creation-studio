# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

> **Start with `docs/reviews/how-it-works-2026-10-11.md`** (how the desk is built and the order of work, §4), then `docs/synth/plans/wavetable-psyfx-2026-10-12.md` (the WT, FX and RV engine tracks, now done through WT4, FX4 and RV1) and `docs/reviews/implementation-plan-2026-10-11.md` (Phases 0–6).

*Updated 2026-10-12, night (after the Track SG wave, the synth faces and Sounds, Phase 3, the inventory lanes; reviews `docs/reviews/terra-review-2026-10-12.md`, `grok-wave-oct12.md`). Update this file whenever a stage lands; it is the one place that says where things stand.*

## Where the work is

*Gates on master (2026-10-12, night): the synth, DSP, plugin-ui, page, desk, server, CLI and MCP suites pass (about 4,000 tests in the last combined runs; 30 skipped); typecheck, build and the sellable licence audit pass. Last pushed: `16271f6` (2026-10-12, night).*

| Track | State |
|---|---|
| **DK, WM, P4** | Done (the desk, wiring mode, play and record). 28 window types (Glassbox, Findings, Copilot, Journeys, Ears added today) |
| **SG (glassbox surface graph)** | **Done through SG5:** `packages/glassbox`; the drift-gated `surface-graph.json`; 83 findings (73 admitted, 8 candidates, 2 rejected; one REFUTED by INV-016); retrieval, packing and receipts; the evidence gate (surface identity only); derived cites and the citation gate; the noop envelope; SAG feed and workspace context; the Glassbox, Findings and grounded Copilot windows; `studio surface`, `studio copilot eval`. Quality NOT_ESTABLISHED until 20 user-written queries |
| **Copilot providers** | Local Qwen (free) or Claude Haiku 5.5 (paid, about $0.001 an ask) in the window, CLI and MCP; two-round pricing confirmed before a call; the ledger settles to real usage |
| **SAG and checks** | SAG on every control (`window.__sag`, bridge `ui.*`, MCP `desk_*`); geometry sweep, keys gate (545 keys pass), faces check (`apps/web/scripts/{sag-geometry,keys-gate,faces-check}.ts`) |
| **WT (Wavetable)** | WT0 to WT4 done: engine, tables, the compact face with tabs (WT3), 30 Sounds, the live post-FM cycle in the face (voice feed) |
| **FX (Psy FX)** | FX0 to FX4 done: effects, engine, step sequencer (FX2), the compact face (FX3), 40 Sounds (level-matched); CPU 8.4 to 7.3 % of a phone core per voice |
| **RV (Space 3D)** | RV0, RV1 done; RV2 to RV4 wait for the user's ear on RV1 |
| **Effects** | Pro Filter Stage B+ (0.2.0); Pro EQ per-band listen (0.2.0, zero cost when off); `procomp` the Pro Compressor; Drive (`drive`, six characters, Eco/HQ: HQ meets −60 dBc in every shaping mode at 6.1–7.2 % of a phone core, Eco 2.2 %; LABS §102) |
| **Instruments** | `perc` the Hats and Perc synth (8 models, 16 Sounds; 4.5 % of a phone core for four voices, above its 2 % target: open) |
| **Engine** | The final output guard (LABS §91); track freeze (INV-011); modulators in any patch and as cable targets (INV-016, validation in `validate.ts`); bus latency compensation (INV-015); per-insert taps (INV-013); pitch-keeping time-stretch for audio patterns (INV-008, `stretch.mode`); the real CPU readout (P3.6) |
| **Arrange and mix** | Sections row, song-end handle (`lengthBeats`), lane mute and reorder, pattern search, adaptive snap, the modulation recorder, the kick and bass fit lamp, export bit depth and rate with the release report, MIDI patterns from packs |
| **AL (listening)** | AL0 to AL3 done: fingerprints and `studio identify`, the Ears window (tuner, loudness, tempo, live identify), `listen_live` |
| **Director** | The Journey console and `@creation-studio/director` |

## Next, in order

1. The user's ear: `~/Downloads/{wt4-wavetable-sounds,fx4-psyfx-sounds,fx2-sequencer-audition}/` and the RV1 renders (unlocks RV2 to RV4).
2. 20 user-written Copilot queries (`packages/synth/test/surface-eval/README.md`), then a live eval on the GPU (no workers running).
3. Perc's CPU (4.5 % for four voices), Psy FX's (7.3 % per voice) and Drive HQ's (7.2 %): optimisation lanes.
4. Chrome checks of today's UI: the faces check and keys gate on a bridge-on throwaway server; the Copilot's priced Ask; the end handle; the modulation recorder; freeze from the menu; time-stretch from the take sheet.
5. The yardstick: one full song made, exported and opened in FL Studio; the §1 ear gate. Wob stays parked until after 2026-10-23.

## Open for the user

- **Ear:** the WT4, FX4 and FX2 renders above; RV1; the Pro Filter B+ and procomp presets (the lane renders are in `~/Desktop/codex/my_project/clone-archive-2026-10-12/<clone>/`).
- **Look:** the Glassbox, Findings and grounded Copilot windows; the Wavetable and Psy FX faces; the Ears window.
- **Queries:** 20 Copilot test requests in your own words.
- **Machine:** a zram or swap setup in `../setup-sudo.sh` (needs your sudo).

## Unverified right now

- Most of today's UI in a browser (listed in Next, 4).
- Live playback stopping at the song's end handle (export and offline render do).
- Time-stretch in the browser's Worker (it runs the library's WASM through a scope wrapper; Node is verified).
- Count-in and metronome alignment by ear; touch takeover clicks by ear.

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

## Earlier

The 2026-10-02 phases, the 2026-10-11 agenda and the earlier progress notes (DK2, B21, Pro EQ, the FM and Sounds merges, the Drive lane) are now in `docs/archive/handoff-earlier-2026-10.md`.
