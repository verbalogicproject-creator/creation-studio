# Handoff: the current state of the Synth tab (read this second, after CLAUDE.md / AGENTS.md)

*Updated 2026-10-02 at the end of the day's work. Update this file whenever a phase lands; it is the one place that says where things stand.*

## Where the work is

The current plan is `docs/synth/plans/how-it-all-fits-2026-10-02.md` (approved by the user). Its phases:

| Phase | What | State |
|---|---|---|
| 1 | Sound path: new-song defaults (Rolling bass, kick −3, bass −6, drums −15 dB), a default level per track kind | Done (LABS §54) |
| 2 | Wiring mode (mark parameters, Marked list, tap-tap connect) | Done; **not yet seen in a browser** |
| 3 | The engine owns control and macro cables (`packages/synth/src/engine/nodes.ts`) | Engine done; **the page has not switched over** (`transport.setEngineControls`, see "handover" below) |
| 4 | Modulation blocks (a shape with clock `blocks`, placed by automation patterns on lanes) | Schema and engine done |
| 5 | The playlist (`apps/web/src/pages/Synth/parts/PlaylistView.tsx`) | Done; **not yet seen in a browser**; lane mute in the schema, not yet in the page |
| 6 | Modulation recorder | Pure part done (`packages/synth/src/ride.ts` `recordedRide`); **page part not built** |
| 7 | Playing and recording notes (keys, record, note repeat, tap tempo, Web MIDI, pack MIDI patterns) | Engine parts done (A13: `host/record.ts`, `host/repeat.ts`, `midi/`); **page not built** |
| 8 | Patch view (nodes, cables, orbs) | Not started (`wire.ts` has the reusable tap logic) |
| 9 | Export | Engine and CLI done (`node/export.ts`, `midi/export.ts`, `studio song export`); **no export button in the app; never run on a real song** |

**Next, in order:** (1) a browser check of wiring mode and the playlist; (2) the page's handover to engine-owned controls; (3) phase 6 page part (a record key in the Macros tab → `recordedRide` → shape + automation pattern + block + cable to the control, one envelope); (4) an export button; (5) phase 7; (6) phase 8.

**The handover rule (phase 3):** `transport.setEngineControls(true)` makes the engine apply control and macro cables. In the same change the page must push only each knob's own base value through slots (never the cabled result from `paramValue`) and send controls and macros with `transport.setControl` / `setMacro`; otherwise a cable applies twice. Offline render and export already have it on.

## Unverified right now

Wiring mode and the playlist in a browser; the page's switch to engine controls; a modulation block heard from the page; export on a real song; Acid against the user's TD-3 (recordings after the move); the user's report that a cable made "no change in sound" (not reproduced, LABS §53).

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
