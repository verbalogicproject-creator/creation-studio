# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

> **2026-10-11: start with `docs/reviews/implementation-plan-2026-10-11.md`.** It joins Astra's review and the verified docs inventory into one ordered plan (Phases 0–6), lists the user's open decisions and the stale docs below. Status lines further down are partly out of date until P0.7.

*Updated 2026-10-10 (Sonnet's Sounds and FM synth and Codex's B21 merged; master pushed at `3a32e47`). Update this file whenever a phase lands; it is the one place that says where things stand.*

## Where the work is

The current plan is `docs/synth/plans/how-it-all-fits-2026-10-02.md` (approved by the user). Its phases:

| Phase | What | State |
|---|---|---|
| 1 | Sound path: new-song defaults (Rolling bass, kick −3, bass −6, drums −15 dB), a default level per track kind | Done (LABS §54) |
| 2 | Wiring mode (mark parameters, Marked list, tap-tap connect) | Done; checked in Chrome 2026-10-02 |
| 3 | The engine owns control and macro cables (`packages/synth/src/engine/nodes.ts`) | Done: page handover merged and pushed (`3a32e47`); the user's listening check of `Download/b21-xy-sweep.wav` remains; see `tools/b21/README.md` |
| 4 | Modulation blocks (a shape with clock `blocks`, placed by automation patterns on lanes) | Schema and engine done |
| 5 | The playlist (`apps/web/src/pages/Synth/parts/PlaylistView.tsx`) | Done; checked in Chrome 2026-10-02; lane mute in the schema, not yet in the page |
| 6 | Modulation recorder | Pure part done (`packages/synth/src/ride.ts` `recordedRide`); **page part not built** |
| 7 | Playing and recording notes (keys, record, note repeat, tap tempo, Web MIDI, pack MIDI patterns) | Engine parts done (A13: `host/record.ts`, `host/repeat.ts`, `midi/`); **page not built** |
| 8 | Patch view (nodes, cables, orbs) | Not started (`wire.ts` has the reusable tap logic) |
| 9 | Export | Engine and CLI done (`node/export.ts`, `midi/export.ts`, `studio song export`); **no export button in the app; never run on a real song** |

**Next, in order:** (1) Codex commits the Pro Filter on `codex/filter`, merges `master` (see the agenda below for the one known conflict), pushes, and Claude reviews and merges; (2) Codex's export button (brief `codex-b21-filter-export.md` §3); (3) Sonnet's next brief, to be chosen with the user (candidates below). The broader page roadmap still includes phase 6 (a record key in the Macros tab → `recordedRide` → shape + automation pattern + block + cable to the control, one envelope), phase 7, and phase 8.

**The handover rule (phase 3):** `transport.setEngineControls(true)` makes the engine apply control and macro cables. In the same change the page must push only each knob's own base value through slots (never the cabled result from `paramValue`) and send controls and macros with `transport.setControl` / `setMacro`; otherwise a cable applies twice. Offline render and export already have it on.

## Next session agenda (2026-10-10)

1. **Codex: Pro Filter.** The work is uncommitted in the main checkout on `codex/filter` (`profilter.dsp`, `wam/profilter/`, `facts.ts`, `profilter-source.mjs`, `packages/synth-dsp/src/`, a changed `wam/_runtime/wam-sdk.js`). Commit it, then `git merge origin/master`. Known conflict: `packages/synth-dsp/scripts/facts.ts` `IMPORT_ALLOW` gains `fm` from master and `profilter` from the branch: keep both. Also arriving from master: `build.ts` now inlines our own `dsp/<name>.lib` files (LABS §61), so the Formant mode can share code with `vowel.dsp` through a `.lib` instead of a copy. Brief: `codex-b21-filter-export.md` §2 (Stage A < 2 %, with Stage B modes < 3.5 %).
2. **Codex: export button** (same brief §3); export has never run on a real song.
3. **Sonnet: next brief, the user's choice.** Candidates: the FM panel's ghost curves (the other two envelopes faint behind the tabbed graph; needs a change inside `EnvelopeEditor`); lane mute in the playlist page (phase 5); the phase 6 record key; phase 7 keys/record page. Wob steps 3–6 wait until after 2026-10-23 (the FM voice in `fm.lib` is its growl source; the `fm-test` Sound is the starting point). Sonnet works in a worktree (`/root/projects/cs-sonnet` on this phone): the shared `node_modules` symlink makes the studio server serve the MAIN checkout's `dist` and `wam`, so a browser check of a worktree build needs its own static server: serve its `apps/web/dist` with COOP same-origin and COEP credentialless and forward `/api` to the studio server (used for `~/pw/synth-fm-panel.mjs`, port 5190).
4. **The user's ear:** `Download/b21-xy-sweep.wav` (B21) and `Download/proeq-daw-sweep.wav` (Pro EQ). The Lite Synth and FM Sounds were heard and approved on 2026-10-10.
5. **Open decision:** Pro EQ steep slopes only on bands 1 and 8 (CPU) or on all bands.
6. **Outside the studio:** the old phone's rescue (`docs/handoff/rescue-prompt.md`), then this phone's backup (`~/projects/parents/scripts/backup-private.sh`, in the background); the move to the PC (Ryzen, RTX 3060): rewrite the environment section there; the father's book (`~/projects/parents/book/feasibility-2026-10-04.md`). The parents repo has priority when the user calls it (deadline 2026-10-23).

## In progress

- **2026-10-11 on the PC:** the Export key and route (`sonnet/export`, library samples resolved) and Pro Filter Stage A (Clean + Ladder, `codex/filter`, LABS §63, CPU est. 1.64 % of a phone core) merged into master (`23d7fa8`); 2,452 tests pass. **The user heard `~/Downloads/profilter-sweep.wav` and approved Stage A**, so Stage B (Comb, Formant, Phaser) is unblocked; its order waits for the consolidated plan (Astra review `docs/reviews/full-report-astra.md` + the docs inventory `docs/reviews/docs-inventory.md`).

- **Sonnet's two branches merged and pushed (2026-10-10), heard and approved by the user:** `sonnet/sounds` (twelve Lite Synth Sounds, each one note at −8 dBFS; `apps/web/scripts/lite-level.ts`) and `sonnet/fm` the FM synth `fm` (DSP, nine Sounds, 33 DSP tests, panel tests, Flow plate with the live routing map). 1.80 % of a core per voice, full suite 125 files / 2,370 passed (25 skipped) on the merged tree, typecheck, build and the sellable licence audit pass. Demo WAVs: `Download/lite-sounds-demo.wav`, `Download/fm-sounds-demo.wav`. Not done: faint ghosts of the other two envelopes behind the tabbed graph. Unverified: the unison-off cost (the copy always runs), real-song use.

- **Pro EQ integration delivered (2026-10-04):** the separate player remains in `tools/proeq/` (port 5180); the DAW now has the FX editor, channel/return/master inserts, wiring chips and XY-band recipe. DAW CPU **4.335% per instance**, zero added latency, 58 ports; bands 2–7 cut at 6/12 dB, 1/8 up to 48 dB. Full suite, standalone DSP tests, typecheck, build and licence audit pass. Three-instance 412 px starter-song check passed with zero underruns after graph settling; an earlier immediate-start run had one. Spectrum is final master output only and handles show base values until B21. See `tools/proeq/completion-report.md` and the verification commands in its README. The staged brief `docs/synth/eq-completion-refinements.md` is implemented with those explicit limits; native VST3 and insert taps remain deferred. **Next: B21**, as above. **Parallel work (2026-10-04):** two agents on two devices, rules in `docs/synth/briefs/parallel-work.md`; Codex brief `codex-b21-filter-export.md` (B21, Pro Filter, export button), Sonnet brief `sonnet-sounds-fm.md` (Lite Synth Sounds, FM synth).

- **B21 verified on `codex/b21` (2026-10-09):** merged the existing `1adf8a3` WIP and finished base-only parameter slots, control/macro/hold writes, engine read-back for knob rings, XY/control displays and Pro EQ handles, and the dev bridge's `engine.applied {key,param} → {value|null}`. Saved node values are tracked separately from live writes so an unrelated song edit does not reset a drag. Typecheck/build and sellable audit pass. Final full regression: **124 files, 2,329 passed, 25 existing skips**; focused synchronization run: 66 passed. Extended 412 × 900 check: Acid slider/undo/redo, base-knob editing under a cable and XY → EQ handle pass, zero underruns, no page errors. `Download/b21-xy-sweep.wav` rendered through the offline engine (10.431 s, 24-bit/48 kHz, no export warnings) and opened; user listening remains. Repeatable scripts and ignored evidence are in `tools/b21/`; detailed report: `tools/b21/completion-report.md`. Implementation commit `5ac07bf`. No schema/command/validator changes, no DSP changes or new CPU measurement; merged into master and pushed on 2026-10-10 (`3a32e47`).
- **Checked in Chrome 2026-10-02:** wiring mode (sockets, drag does nothing, marks, Marked list, Connect to new slider) and the playlist (paint, inspector, Open to the roll, playback with 0 underruns).
- **Pushed** to GitHub at `3a32e47` (2026-10-10). **Backup:** the parents repo's private files verified (145 files, 0 differences); the studio data and SAG-synth pass did not finish before the session ended: run `~/projects/parents/scripts/backup-private.sh` again (in the background, two-hour limit; it resumes).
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
