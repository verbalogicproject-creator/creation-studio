# Task: Oracle C2, lane G2a (web, the parts that need no engine or server). Sonnet, clone `../cs-oracle-web-a`

You are an implementation worker on Creation Studio. Infer the scope from this brief and do the whole job without asking questions.
Today is 2026-10-14. Claim only what you read in the repo. Work only in `../cs-oracle-web-a` (branch `sonnet/oracle-web-a`; it already
contains the merged Oracle face). Commit after every finished step (subject ending "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## Read first
- CLAUDE.md, HANDOFF.md, `docs/synth/plans/oracle-2026-10-13.md`, `docs/workers/briefs/oracle-web.md` (the full G2 lane; you take part of it).
- The foundation: `packages/synth/src/schema/oracle.ts`, `song.oracle`, the collections `oracle`, `oracle/<id>/cells|rows|scenes`, `commit_oracle_take`.
- The face and its contract: `packages/plugin-ui/src/instruments/oracle/model.ts` (`OracleGridView`, `OraclePlayView`, the host `{grid, play, subscribe}`), `docs/workers/reports/oracle-face.md` (the eight actions `oracle-launch` … `oracle-keys`).
- `apps/web/src/pages/Synth/{store,session,addtrack,pluginbridge}.ts`, `apps/web/src/desk/Browser.tsx`, `apps/web/src/desk/plugin/PluginFrame.tsx`.

## The task (your part)
1. **`commitQuiet`** in `store.ts`: apply a command batch with no undo step, source `agent` (cells arriving in the background). Test that the undo stack is untouched and a later undo skips it.
2. **Adding an Oracle track:** `addtrack.ts` and a `Browser.tsx` entry create the instrument channel (head module `oracle` 0.1.0) and its grid (`ORACLE_DEFAULT_ROWS`, 8 columns, quantize `bar`) in one envelope (one undo step).
3. **The face host** (`apps/web/src/pages/Synth/oracle.ts`): `grid()` derived from `song.oracle[channel]` (memoised per song revision: zustand selectors return primitives or are memoised), `play()` from an Oracle play-state store that the engine lane will feed later (start empty: nothing playing), `subscribe`.
4. **The action adapter** in `pluginbridge.ts`: accept the eight `oracle-*` actions. Those that edit the song commit through the store: `oracle-view` (update the cell's `view`), `oracle-quantize` (update the grid). Those that need the engine or server (`oracle-launch`, `oracle-stop`, `oracle-scene`, `oracle-keys`, `oracle-arm`, `oracle-warm-up`) call functions on a small `oracleSession` seam exported from `oracle.ts` with typed no-op defaults plus a `setOracleSession(impl)` the engine lane will call. Keys mode: `oracle-keys` also updates `keys` in the grid (a song edit).
5. **Pure planners:** `oracleplan.ts`, with a warm-up plan (which empty cells to fill first, row by row, free engines only, never `lyria`, recipes from the row's prompt and engine plus the song's tempo and key, bars from the cell default 8) and a refill policy (ACE `cover` variations of the playing cell, priority order, at most N queued). Pure functions with tests; no network.
6. The `PluginFrame.tsx` interim line, if Oracle needs one to mount the face with its host.

## Rules
- **Files you own:** `apps/web/src/pages/Synth/{oracle,oracleplan}.ts`, `commitQuiet` in `store.ts`, `addtrack.ts`, the `Browser.tsx` entry, the oracle actions in `pluginbridge.ts`, the `PluginFrame.tsx` Oracle line, tests, `docs/workers/reports/oracle-web-a.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `packages/synth/src/engine/**`, `host/**`, the face package, `session.ts` (the engine lane's), server code. No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; focused tests of your files plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph last (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`). Never the whole suite, never `flock`; `--testTimeout=30000`.

## Report
`docs/workers/reports/oracle-web-a.md`: Done or Blocked per part, the `oracleSession` seam (names and types) for the engine lane, commits, gate numbers.
