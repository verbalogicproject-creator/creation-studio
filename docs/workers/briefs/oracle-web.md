# Task: Oracle C2, lane G2 (web: session, warm-up, refill, recorder). Sol `high`, clone `../cs-oracle-web`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-web` (branch `codex/oracle-web`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first (all Oracle lanes)
- CLAUDE.md, HANDOFF.md, and `docs/synth/plans/oracle-2026-10-13.md` (the user's binding decisions, "Architecture", "Cycle 2").
- The C2 foundation (coordinator, 2026-10-14): `packages/synth/src/schema/oracle.ts` (the grid: rows, cells, scenes, quantize, keys), `song.oracle`, the collections `oracle`, `oracle/<id>/cells|rows|scenes` and the command `commit_oracle_take` in `commands.ts`, the Oracle rules in `validate.ts`, `engine/oracle.ts` (a silent stub unit), `apps/web/public/wam/oracle/descriptor.json` (parameter IDs are final: never rename), tests `packages/synth/test/oracle-schema.test.ts`.
- Never change `schema/**`, `commands.ts`, `validate.ts` or the descriptor's parameter IDs: if you need a schema change, report it.
- The engine lane's report `docs/workers/reports/oracle-engine.md` and the server lane's `oracle-server.md` (the message and route contracts), `apps/web/src/pages/Synth/{session,store,freezeApi,addtrack}.ts`, `apps/web/src/desk/Browser.tsx`, `desk/plugin/PluginFrame.tsx`, `desk/performance/controller.ts`, `apps/web/src/desk/gpu/**`.

## The task
1. **`commitQuiet`** in `store.ts`: a command batch with no undo step, source `agent` (for cells arriving in the background).
2. **`oracleApi.ts`**: the server routes; poll a job every 250 ms (as `freezeApi.ts`) or listen on `/api/gpu/events`; on arrival, commit the cell quietly.
3. **The session block** in `session.ts` (the only seam windows use): launch, stop, scene, key, view, quantize, the Oracle state for lights.
4. **Warm-up planner** (`oracle.ts`, pure, free engines only): the "Warm up" button fills the grid row by row. **Refill** (`oraclerefill.ts`): ACE `cover` variations of the playing cell, ordered by priority, at most a set number queued; `chance` decides when a refill swaps in.
5. **Recorder** (`oraclerec.ts`): with record armed, fold `oracle-state` launches through `songPosition`, split at the loop end, and write one `commit_oracle_take` at stop.
6. **Adding an Oracle track:** `addtrack.ts` and the `Browser.tsx` entry create the channel and its grid (`ORACLE_DEFAULT_ROWS`) in one envelope; the `PluginFrame.tsx` interim line; `controller.ts` sends keys to `oracle.key` on an armed Oracle track.

## Tests
The planner and refill policy (pure), the recorder's envelope from a scripted state stream (loop split, new lane on overlap via the command), `commitQuiet` leaves the undo stack alone, the API with an injected fetch.

## Rules
- **Files you own:** `apps/web/src/pages/Synth/{oracle,oracleApi,oraclerec,oraclerefill}.ts`, the oracle block of `session.ts`, `commitQuiet` in `store.ts`, `addtrack.ts`, the `Browser.tsx` entry, the `PluginFrame.tsx` interim line, `desk/performance/controller.ts` (the keys route only), tests, `docs/workers/reports/oracle-web.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `packages/synth/src/engine/**`, `packages/plugin-ui/src/instruments/oracle/**` (the face lane). zustand selectors return primitives or are memoised. No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG then the surface graph, last. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/oracle-web.md`: Done or Blocked per part, the commits, gate numbers.
