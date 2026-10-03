# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

*Updated 2026-10-03 (before a context compaction). Update this file whenever a phase lands; it is the one place that says where things stand.*

## Where the work is

The current plan is `docs/synth/plans/how-it-all-fits-2026-10-02.md` (approved by the user). Its phases:

| Phase | What | State |
|---|---|---|
| 1 | Sound path: new-song defaults (Rolling bass, kick −3, bass −6, drums −15 dB), a default level per track kind | Done (LABS §54) |
| 2 | Wiring mode (mark parameters, Marked list, tap-tap connect) | Done; checked in Chrome 2026-10-02 |
| 3 | The engine owns control and macro cables (`packages/synth/src/engine/nodes.ts`) | Engine done; **the page has not switched over** (`transport.setEngineControls`, see "handover" below) |
| 4 | Modulation blocks (a shape with clock `blocks`, placed by automation patterns on lanes) | Schema and engine done |
| 5 | The playlist (`apps/web/src/pages/Synth/parts/PlaylistView.tsx`) | Done; checked in Chrome 2026-10-02; lane mute in the schema, not yet in the page |
| 6 | Modulation recorder | Pure part done (`packages/synth/src/ride.ts` `recordedRide`); **page part not built** |
| 7 | Playing and recording notes (keys, record, note repeat, tap tempo, Web MIDI, pack MIDI patterns) | Engine parts done (A13: `host/record.ts`, `host/repeat.ts`, `midi/`); **page not built** |
| 8 | Patch view (nodes, cables, orbs) | Not started (`wire.ts` has the reusable tap logic) |
| 9 | Export | Engine and CLI done (`node/export.ts`, `midi/export.ts`, `studio song export`); **no export button in the app; never run on a real song** |

**Next, in order:** (1) finish B21, the page's handover to engine-owned controls; (3) phase 6 page part (a record key in the Macros tab → `recordedRide` → shape + automation pattern + block + cable to the control, one envelope); (4) an export button; (5) phase 7; (6) phase 8.

**The handover rule (phase 3):** `transport.setEngineControls(true)` makes the engine apply control and macro cables. In the same change the page must push only each knob's own base value through slots (never the cabled result from `paramValue`) and send controls and macros with `transport.setControl` / `setMacro`; otherwise a cable applies twice. Offline render and export already have it on.

## In progress

- **Pro EQ standalone build (2026-10-03):** delivered separately in `tools/proeq/`; no DAW code or installation changes. MP3/WAV player, eight M/S bands, true response graph, pre/post spectrum, presets/A-B, level match, and float WAV loop export. Audio/model tests and desktop/touch browser checks pass; existing EngineCore output matches standalone bit for bit. **Stage 1 now passes (follow-up authorized): coefficient smoothers freeze during the discrete dip, removing separate latches. Full standalone gate: eight bells 4.40%, eight cuts 4.43%; 14/14 tests, unchanged engine golden and attribution audit pass. Stage 2 registered the module: DAW CPU 4.335% per instance, zero added latency, 58 labelled band/control ports. Host parity/event tests, facts tests, typecheck, web build and sellable audit pass. Next is Stage 3 FX editor. Bands 2–7 support 6/12 dB cuts; 1/8 retain 48 dB. Three-instance DAW headroom is unqualified.** See `tools/proeq/completion-report.md` for evidence and remaining limits. **Next: `docs/synth/eq-completion-refinements.md`** (the CPU fix, then full DAW integration: High-quality FX tab, wiring mode, macros). Repeat stage 1 with `npm run check-stage1 --prefix tools/proeq` (locks each subprocess; do not wrap it in flock). Start separately with `npm start --prefix tools/proeq` on port 5180. Native VST3 and DAW UI integration remain future work.
- **B21, the page's switch to engine-owned controls** (Worker B's worktree `.claude/worktrees/agent-a4cf6e6861b128c95`, branch `worktree-agent-a4cf6e6861b128c95`, commit `1adf8a3` "B21 WIP"): the session ended mid-task; files touched: `audio.ts`, `bay.ts`, `live.ts`, `params.ts`, `parts/CableSheet.tsx`, `parts/MacroRow.tsx`, `parts/SurfaceControls.tsx`. Unfinished and untested: resume from that commit with the brief in this file ("The handover rule") plus a bridge verb `engine.applied {key, param} → {value|null}` in `apps/server/src/bridge.ts`.
- **Checked in Chrome 2026-10-02:** wiring mode (sockets, drag does nothing, marks, Marked list, Connect to new slider) and the playlist (paint, inspector, Open to the roll, playback with 0 underruns).
- **Pushed** to GitHub at `c2312db` (2026-10-02). **Backup:** the parents repo's private files verified (145 files, 0 differences); the studio data and SAG-synth pass did not finish before the session ended: run `~/projects/parents/scripts/backup-private.sh` again (in the background, two-hour limit; it resumes).
- **Codex cold-start test** passed 15 of 15 (`docs/handoff/codex-coldstart-2026-10-02.md`); the user will run `/init` in Codex themselves, then the quiz (`docs/handoff/codex/quiz.md`) can be asked again.

## Unverified right now

Pro EQ Stages 3–4 checkpoint: FX owner/insert operations, the React editor and atomic XY-band recipe are implemented. Typecheck and web build pass; 28 editor/owner/shell tests, 63 FX-sheet/bay/wiring/response regression tests and 9 XY/host/export tests pass. Chrome at 412 × 900 passed insertion, band drag, one-step undo, frequency marking and page overflow checks. Spectrum is final master output only (the host has no pre tap). Handles show saved base values until B21. Full suite is running; final live XY/three-instance qualification and listening export remain.

The page's switch to engine controls; a modulation block heard from the page; export on a real song; Acid against the user's TD-3 (recordings after the move); the user's report that a cable made "no change in sound" (not reproduced, LABS §53).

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
