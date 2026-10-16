## Rules (all Wave 2b lanes)
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- Never spend money; no browser, no network. Never read or print `.env`, `~/.codex/auth.json`, keys.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Design rules R1–R8 in `docs/co-planner/design-rules.md` are binding (R5 saved means saved, R6 the desk never takes an editor's keys, R7 two clocks, **R8 the tool letters mean the same in every editor**: P paint/draw, E select/edit, D delete, C slice, T mute).
- **JSON loss (found twice this week):** an edit travels to the server as JSON, which drops `undefined`. Never patch a field to `undefined` to remove it, and never write a command whose undo would have to: replace the item in place (remove + add at its index), as `set_notes_muted` and Bake to tempo do.
- Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Follow the codebase's patterns; search for an existing helper first. Every song change is one command envelope (one undo step) unless the brief says "quiet".
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** (two components together making something neither does alone) in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`. Tests run with `--maxWorkers=2` (a Windows VM shares this PC's RAM).

## The contracts already on master (2026-10-16, `f3a9310`)
- `Note.muted?: boolean` (optional, never defaulted) in `packages/synth/src/schema/song.ts`; `unroll.ts` skips muted notes.
- Command `set_notes_muted {pattern, channel, ids, muted}` (notes replaced in place; undo exact).
- `slice_range` takes `blocks?: string[]` (cut only those clips) and `carryTails?: boolean` (the right piece gets a `carry-tail` copy of a MIDI pattern holding each cut note's tail). The playlist slice tool (`sliceClipCommand`, `pages/Synth/playlist.ts`) already sends both.
- `insert_time` / `delete_time` move `song.loop` like a section.
- `make_unique` on an automation clip copies the shape (`<newPattern>-shape`) and every cable it drives (`<newPattern>-c<n>`).
- Desk verb `note.mute` (object kind `note`; handler stub "is being built (DAW Wave 2b)" in `desk/editors/verbs.ts`); lane rows in the playlist carry `data-lane="<lane id>"`.
- Tests: `packages/synth/test/wave2b-contracts.test.ts`. The plan: `docs/synth/plans/daw-wave2b-2026-10-16.md`.
