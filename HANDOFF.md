# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

*Updated 2026-10-09 (B21 merged locally into master). Update this file whenever a phase lands; it is the one place that says where things stand.*

## Where the work is

The current plan is `docs/synth/plans/how-it-all-fits-2026-10-02.md` (approved by the user). Its phases:

| Phase | What | State |
|---|---|---|
| 1 | Sound path: new-song defaults (Rolling bass, kick −3, bass −6, drums −15 dB), a default level per track kind | Done (LABS §54) |
| 2 | Wiring mode (mark parameters, Marked list, tap-tap connect) | Done; checked in Chrome 2026-10-02 |
| 3 | The engine owns control and macro cables (`packages/synth/src/engine/nodes.ts`) | Page handover implemented on **`codex/b21`**, merged locally; the user's listening check remains; see `tools/b21/README.md` |
| 4 | Modulation blocks (a shape with clock `blocks`, placed by automation patterns on lanes) | Schema and engine done |
| 5 | The playlist (`apps/web/src/pages/Synth/parts/PlaylistView.tsx`) | Done; checked in Chrome 2026-10-02; lane mute in the schema, not yet in the page |
| 6 | Modulation recorder | Pure part done (`packages/synth/src/ride.ts` `recordedRide`); **page part not built** |
| 7 | Playing and recording notes (keys, record, note repeat, tap tempo, Web MIDI, pack MIDI patterns) | Engine parts done (A13: `host/record.ts`, `host/repeat.ts`, `midi/`); **page not built** |
| 8 | Patch view (nodes, cables, orbs) | Not started (`wire.ts` has the reusable tap logic) |
| 9 | Export | Engine and CLI done (`node/export.ts`, `midi/export.ts`, `studio song export`); **no export button in the app; never run on a real song** |

**Next, in order:** B21 merged locally; Codex's remaining brief is Pro Filter, then export. The broader page roadmap still includes phase 6 (a record key in the Macros tab → `recordedRide` → shape + automation pattern + block + cable to the control, one envelope), phase 7, and phase 8.

**The handover rule (phase 3):** `transport.setEngineControls(true)` makes the engine apply control and macro cables. In the same change the page must push only each knob's own base value through slots (never the cabled result from `paramValue`) and send controls and macros with `transport.setControl` / `setMacro`; otherwise a cable applies twice. Offline render and export already have it on.

## Next session agenda (2026-10-05, after compaction)

1. **Codex starts** on this phone with `docs/synth/briefs/codex-implementation.md` (B21 → Pro Filter → export button), branch `codex/b21`. Claude reviews and merges its pushed branches.
2. **Pro Filter settled (2026-10-07):** Clean (TPT SVF) + Ladder (ZDF, saturated, bass compensation), 12/24 dB, four jobs: build-up HP, acid squelch, pad sweeps, BP breaks. Stage A core < 2%; Stage B adds Comb, Formant (reuses vowel.dsp), Phaser as modes in the same module (user's choice, every instance pays for all) < 3.5%. Brief: `codex-b21-filter-export.md` §2.
3. **FM synth settled (2026-10-07):** 3 operators + M2 feedback, OPL waves, routing by two M2 depth knobs (`m2_to_m1`, `m2_to_c`), per-modulator ADSR, pitch envelope, mono/legato, unison, key-scaling; voice in `fm.lib` shared with the future Wob; 8 Sounds (plucks, leads, bells/keys, pads) + a growl test; < 2.5% per voice. Brief: `sonnet-sounds-fm.md` §2. Sonnet's second device: not the old repaired phone until its data is rescued; possibly the PC.
4. Still open from earlier: Pro EQ steep slopes only on bands 1 and 8 (CPU) or on all bands; the user's ear check of `Download/proeq-daw-sweep.wav`.

**Also today:** the old phone is repaired and charging; when charged, run `docs/handoff/rescue-prompt.md` on it (inventory, push code, irreplaceable data to the 128 GB stick, encrypted secrets, checksums), then this phone's backup. The PC (Ryzen, RTX 3060) arrives Wednesday 2026-10-07; the father's book (Dutch) arrives 2026-10-06: analyse the manuscript first (`~/projects/parents/book/feasibility-2026-10-04.md`).

## In progress

- **Sonnet's two branches merged into master (2026-10-10), awaiting the user's ear:** `sonnet/sounds` (twelve Lite Synth Sounds, each one note at −8 dBFS; `apps/web/scripts/lite-level.ts`) and `sonnet/fm` the FM synth `fm` (DSP, nine Sounds, 33 DSP tests, panel tests, Flow plate with the live routing map). 1.80 % of a core per voice, full suite 125 files / 2,370 passed (25 skipped) on the merged tree, typecheck, build and the sellable licence audit pass. Not done: faint ghosts of the other two envelopes behind the tabbed graph, the user's listening check of both demo WAVs (`Download/lite-sounds-demo.wav`, `Download/fm-sounds-demo.wav`), Unverified: the unison-off cost (the copy always runs), real-song use.

- **Pro EQ integration delivered (2026-10-04):** the separate player remains in `tools/proeq/` (port 5180); the DAW now has the FX editor, channel/return/master inserts, wiring chips and XY-band recipe. DAW CPU **4.335% per instance**, zero added latency, 58 ports; bands 2–7 cut at 6/12 dB, 1/8 up to 48 dB. Full suite, standalone DSP tests, typecheck, build and licence audit pass. Three-instance 412 px starter-song check passed with zero underruns after graph settling; an earlier immediate-start run had one. Spectrum is final master output only and handles show base values until B21. See `tools/proeq/completion-report.md` and the verification commands in its README. The staged brief `docs/synth/eq-completion-refinements.md` is implemented with those explicit limits; native VST3 and insert taps remain deferred. **Next: B21**, as above. **Parallel work (2026-10-04):** two agents on two devices, rules in `docs/synth/briefs/parallel-work.md`; Codex brief `codex-b21-filter-export.md` (B21, Pro Filter, export button), Sonnet brief `sonnet-sounds-fm.md` (Lite Synth Sounds, FM synth).

- **B21 verified on `codex/b21` (2026-10-09):** merged the existing `1adf8a3` WIP and finished base-only parameter slots, control/macro/hold writes, engine read-back for knob rings, XY/control displays and Pro EQ handles, and the dev bridge's `engine.applied {key,param} → {value|null}`. Saved node values are tracked separately from live writes so an unrelated song edit does not reset a drag. Typecheck/build and sellable audit pass. Final full regression: **124 files, 2,329 passed, 25 existing skips**; focused synchronization run: 66 passed. Extended 412 × 900 check: Acid slider/undo/redo, base-knob editing under a cable and XY → EQ handle pass, zero underruns, no page errors. `Download/b21-xy-sweep.wav` rendered through the offline engine (10.431 s, 24-bit/48 kHz, no export warnings) and opened; user listening remains. Repeatable scripts and ignored evidence are in `tools/b21/`; detailed report: `tools/b21/completion-report.md`. Implementation commit `5ac07bf`. No schema/command/validator changes, no DSP changes or new CPU measurement, no push; merged locally into master on 2026-10-10.
- **Checked in Chrome 2026-10-02:** wiring mode (sockets, drag does nothing, marks, Marked list, Connect to new slider) and the playlist (paint, inspector, Open to the roll, playback with 0 underruns).
- **Pushed** to GitHub at `c2312db` (2026-10-02). **Backup:** the parents repo's private files verified (145 files, 0 differences); the studio data and SAG-synth pass did not finish before the session ended: run `~/projects/parents/scripts/backup-private.sh` again (in the background, two-hour limit; it resumes).
- **Codex cold-start test** passed 15 of 15 (`docs/handoff/codex-coldstart-2026-10-02.md`); the user will run `/init` in Codex themselves, then the quiz (`docs/handoff/codex/quiz.md`) can be asked again.

## Unverified right now

Pro EQ integration delivered (2026-10-04): FX owner/insert operations, React editor, wiring chips and atomic XY-band recipe. Typecheck/build/audit and full suite pass (2,323 tests, 25 existing skips), plus 14 standalone tests. Chrome 412 × 900 passes drag/one-step undo/marking/XY sound/no overflow and three EQs with zero underruns after graph settling; an earlier immediate-start run had one underrun. Spectrum is final master output only; handles show saved base values until B21. `Downloads/proeq-daw-sweep.wav` was rendered through the engine and opened; user listening confirmation remains. Repeatable checks/export scripts live in `tools/proeq/scripts/`; see its README.

B21's listed page/engine cases are verified on its branch. Still unverified: a modulation block heard from the page, touch takeover during a real recorded ride, export on a real song, Acid against the user's TD-3 (recordings after the move), and the user's original song/cable that made "no change in sound" (not reproduced, LABS §53).

## Decisions to respect

- Acid is a melody and pattern synth (the user's TD-3), **never a bass**; the bass is the Psy Bass with the tempo-locked 1/16 method (`docs/synth/acid-synth-design.md`).
- Wob: steps 1–2 merged (Vowel effect, syllable picker); steps 3–6 after 2026-10-23 (`docs/future/wob-synth-draft.md`).
- Pro EQ: a separate effect beside EQ3; brief in `docs/synth/parametric-eq-SOT.md`.
- Pace: rapid development; typecheck and build per merge; full tests, a browser check and a rendered demo at checkpoints.

## How to work with the user

- They say what they mean; their messages end with a question to check understanding: answer with your understanding before acting when asked.
- Show anything audible: render offline with the engine, copy to `/storage/emulated/0/Download/…`, and open it with `termux-open <file>` so they hear it at once.
- Never spend, push or delete user data without their word. They test by hand in announced testing windows.
- A separate project (the parents repo) has a birthday deadline on 2026-10-23; it takes priority when the user calls it.

## Environment note

`CLAUDE.md` describes the phone (Termux, 3.5 GB in the proot, the heavy lock). The user moves to a PC (Ryzen, RTX 3060) next week: rewrite the environment section there; the phone-only rules (one heavy job, Chrome only when no worker runs) can relax.
