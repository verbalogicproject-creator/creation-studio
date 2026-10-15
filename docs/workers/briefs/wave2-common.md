## Rules (all Wave 2 lanes)
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- Never spend money; no browser, no network (unless your brief says otherwise). Never read or print `.env`, `~/.codex/auth.json`, keys.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Design rules R1–R7 in `docs/co-planner/design-rules.md` are binding (R5 saved means saved, R6 the desk never takes an editor's keys, R7 two clocks).
- Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Follow the codebase's patterns; search for an existing helper first. Every song change is one command envelope (one undo step) unless the brief says "quiet".
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** (two components together making something neither does alone) that comes up while building, in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`.

## The contracts already on master (2026-10-15)
- Commands `slice_range`, `clear_range {channel?}`, `duplicate_range {to?}`, `insert_time`, `delete_time`, `place_audio` in `packages/synth/src/commands.ts` (all take an `idPrefix`; tests `packages/synth/test/range-verbs.test.ts`).
- `workspace.selection.range?: {start, end}` (beats) in `packages/synth/src/schema/workspace.ts`.
- Desk verbs in `apps/web/src/desk/verbs.ts`: object kind `range`, `range.duplicate|clear|clear-track|slice|insert-time|delete-time`, `clip.bake-tempo`, `file.new-template`, and `VerbTarget.range`. Their handlers are stubs that say "is being built (DAW Wave 2)" in `desk/editors/verbs.ts` and `desk/menu/files.ts`; replace the ones your lane owns.
- The plan: `docs/synth/plans/daw-wave2-2026-10-15.md`.
