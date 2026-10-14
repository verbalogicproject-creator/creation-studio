# Task: Oracle web part B, lane O1 (the session and the API). Sol `high`, clone `../cs-oracle-b-session`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-b-session` (branch `codex/oracle-b-session`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
CLAUDE.md, HANDOFF.md, `docs/synth/plans/oracle-2026-10-13.md` (the user's binding Oracle decisions), the original lane brief `docs/workers/briefs/oracle-web.md` (part A of it is merged: `commitQuiet` in `apps/web/src/pages/Synth/store.ts`, the host and seam in `pages/Synth/oracle.ts` (`OracleSession`, `setOracleSession`, `oraclePlay`), `pages/Synth/oracleplan.ts` (`planWarmUp`, `planCommands`, `planRefill`), adding an Oracle track in `addtrack.ts`), the engine lane's report `docs/workers/reports/oracle-engine.md` (messages: `transport.oracle(msg)`, `transport.onOracleState`, `transport.monitorOracle`, `OracleState` in `packages/synth/src/engine/oracle.ts`), the server lane's report `docs/workers/reports/oracle-server.md` (`POST /api/oracle/:song/cells` → 202 `{jobs:[{id,cell}]}`; `GET /api/oracle/jobs/:id` returns a ready `OracleCell` as `result`; Lyria, `ace-base` and `continue` are refused there).

## Why
The Oracle face is merged but every action answers "not accepted": nothing implements the seam. A parallel lane (O2, Terra) builds the recorder (`oraclerec.ts`) and the controller keys; you build everything else.

## The task
1. **`apps/web/src/pages/Synth/oracleApi.ts`:** submit cells (`POST /api/oracle/:song/cells` with `{oracle, priority?, cells:[{id,row,col,oneShot,recipe}]}`), poll each job at `GET /api/oracle/jobs/:id` every 250 ms the way `freezeApi.ts` polls (not `/api/gpu/jobs`: different ids), and on a finished job write the returned cell with `synthStore.getState().commitQuiet(label, commands)` (no undo step). A failed job marks its cell failed with the server's reason, quietly. Cancel stops polling. Fetch is injectable for tests.
2. **The Oracle block of `session.ts`** (only between the markers `// ---------- Oracle …` and `// ---------- end Oracle ----------`): call `setOracleSession` with an implementation mapped onto the transport: `launch` → `transport.oracle({oracle, kind:"launch", cell})`, `stop`, `scene`, `keys` (the keys cell), `arm` (record arm: hand off to the recorder's start/stop API that lane O2 exports from `pages/Synth/oraclerec.ts`; import it lazily by name `startOracleTake(channel)` / `stopOracleTake(channel)` and treat a missing export as a named blocker in the report, not a silent no-op), `warmUp` (`planWarmUp` → `planCommands` → `commitQuiet` the queued cells → `oracleApi` submit). Feed `transport.onOracleState` into `oraclePlay.set(channel, view)` so the lights follow the audible frame; call `transport.monitorOracle(channel)` while an Oracle window is open and `null` when it closes (find where the face host knows that, in `oracle.ts`).
3. **`apps/web/src/pages/Synth/oraclerefill.ts`:** run `planRefill` while a row plays: ACE `cover` variations of the playing cell, at most the planner's queue size, swapped in on the next boundary with the `chance` parameter's probability. Stop refilling when the window closes or the transport stops.
4. **Fix:** the planner offers `ace-base`, which the server refuses with a 422. Restrict the free engines the planner uses to `ace-turbo` and `minimax` (`oracleplan.ts`), with a comment pointing at the server rule.

## Tests (one per done-when)
- `pages/Synth/oracleApi.test.ts` (an injected fetch): submit → poll → `commitQuiet` called once with the ready cell, and the undo stack unchanged; a failed job marks the cell failed; cancel stops polling.
- `pages/Synth/oraclerefill.test.ts`: the queue limit, no refill after stop, `chance` 0 never swaps and 1 always does (a seeded random).
- Extend `pages/Synth/oracle.test.ts`: after the session module loads, `launch` posts the transport message (a fake transport) instead of answering false.

## Rules
- **Files you own:** `apps/web/src/pages/Synth/{oracleApi,oraclerefill}.ts` (new), the Oracle block of `session.ts`, `oracleplan.ts` (the engine list only), `oracle.ts` (the window-open hook only, if needed), their tests, `docs/workers/reports/oracle-b-session.md`.
- **Never:** `oraclerec.ts` and `desk/performance/controller.ts` (lane O2), anything in `apps/web/src/desk/**` (DAW lanes), outside the session markers.
- Never spend money (Lyria is never automatic); no browser, no network, no GPU (tests inject fetch). Never print or read .env or ~/.codex/auth.json.
- Never change `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `packages/synth/src/engine/**`, the Oracle face (`packages/plugin-ui/src/instruments/oracle/**`) or the descriptor's parameter IDs: report any change you need.
- zustand selectors return primitives or are memoised. Desk windows reach the engine only through `session.ts`. Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Never revert changes you did not make.
- **Log any insight or 3rd knowledge** that comes up while building, in your report.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`. Never the whole suite, never `flock`. No browser: list the checks that need one.

## Report
`docs/workers/reports/oracle-b-session.md`: Done or Blocked per numbered task, the commits, gate numbers, browser and GPU checks needed, any insight.
