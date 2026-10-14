# Task: Oracle web part B, lane O2 (the take recorder and the keys). Terra `xhigh`, clone `../cs-oracle-b-rec`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-b-rec` (branch `codex/oracle-b-rec`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"; never push.

## Read first
CLAUDE.md, HANDOFF.md, `docs/synth/plans/oracle-2026-10-13.md` (the user's binding Oracle decisions), the original lane brief `docs/workers/briefs/oracle-web.md` (part A of it is merged: `commitQuiet` in `apps/web/src/pages/Synth/store.ts`, the host and seam in `pages/Synth/oracle.ts` (`OracleSession`, `setOracleSession`, `oraclePlay`), `pages/Synth/oracleplan.ts` (`planWarmUp`, `planCommands`, `planRefill`), adding an Oracle track in `addtrack.ts`), the engine lane's report `docs/workers/reports/oracle-engine.md` (messages: `transport.oracle(msg)`, `transport.onOracleState`, `transport.monitorOracle`, `OracleState` in `packages/synth/src/engine/oracle.ts`), the server lane's report `docs/workers/reports/oracle-server.md` (`POST /api/oracle/:song/cells` → 202 `{jobs:[{id,cell}]}`; `GET /api/oracle/jobs/:id` returns a ready `OracleCell` as `result`; Lyria, `ace-base` and `continue` are refused there).

## Why
Recording is the Oracle's bridge into the song: every launch while record is armed must land on the playlist as audio blocks at its bar, in one undo step per take (`commit_oracle_take`, `packages/synth/src/commands.ts`, already merged and tested in `packages/synth/test/oracle-*.test.ts`). This is the trickiest logic of part B, so it has its own lane. Lane O1 (Sol) builds the session and calls your start/stop API.

## The task
1. **`apps/web/src/pages/Synth/oraclerec.ts`:** export `startOracleTake(channel)`, `stopOracleTake(channel)` and a pure core `foldOracleTake(states, ctx) → launches[]` that lane O1's session calls. While armed, collect `OracleState` events from `transport.onOracleState` for that Oracle. Diff consecutive snapshots per row (cell, view, `fromFrame`), as `docs/workers/reports/oracle-engine.md` describes (around line 64): a row whose cell or view changes ends its previous launch at the change frame and starts a new one; `ended` and `stop` end it; `reset` (a seek or rebuild) ends every open launch at the last known frame. Convert frames to song beats with the tempo map (`beatAt` from `packages/synth/src/time.ts`) and through the loop with `songPosition`; **split a launch at the loop end** into two launches (the second starts at the loop start, its `offset` advanced by what already played). `offset` is where in the cell's loop playback began; `semitones` comes from the keys mode. At stop, write **one** `commit_oracle_take` envelope through the store (one undo step) with a fresh `idPrefix`; nothing when no launch happened. Overlaps with existing blocks are handled by the command itself (it picks a free lane or adds one): do not reimplement that.
2. **Keys from the controller** (`apps/web/src/desk/performance/controller.ts`, the note route only): when the armed track is an Oracle channel, note on and off go to `transport.oracle({oracle, kind:"key", note, on, velocity})` through `session.ts` instead of `pressNote`, and are recorded by the take when armed. Touch nothing else in that file: the coordinator changes it next for the latency work.

## Tests (one per done-when)
- `apps/web/src/pages/Synth/oraclerec.test.ts` with a scripted state stream: two rows launching and switching cells → the exact launches; a launch crossing the loop end → split in two with the right offset; a `reset` mid-take closes open launches; a tempo change inside the take converts through the tempo map; stop with no launch writes nothing; one envelope per take (the store's undo grows by exactly one).
- Extend `desk/performance/controller.test.tsx`: an armed Oracle track sends a key message, not a note.

## Rules
- **Files you own:** `apps/web/src/pages/Synth/oraclerec.ts` (new) and its test, the Oracle note route in `desk/performance/controller.ts` and its test, `docs/workers/reports/oracle-b-rec.md`.
- **Never:** `session.ts`, `oracleApi.ts`, `oraclerefill.ts` (lane O1), anything else in `apps/web/src/desk/**`.
- Never spend money (Lyria is never automatic); no browser, no network, no GPU (tests inject fetch). Never print or read .env or ~/.codex/auth.json.
- Never change `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `packages/synth/src/engine/**`, the Oracle face (`packages/plugin-ui/src/instruments/oracle/**`) or the descriptor's parameter IDs: report any change you need.
- zustand selectors return primitives or are memoised. Desk windows reach the engine only through `session.ts`. Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Never revert changes you did not make.
- **Log any insight or 3rd knowledge** that comes up while building, in your report.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`. Never the whole suite, never `flock`. No browser: list the checks that need one.

## Report
`docs/workers/reports/oracle-b-rec.md`: Done or Blocked per numbered task, the commits, gate numbers, browser checks needed, any insight.
