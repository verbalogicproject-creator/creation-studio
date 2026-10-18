## Rules (all Wave 3 lanes)
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- Never spend money; no browser, no network. Never read or print `.env`, `~/.codex/auth.json`, keys.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Design rules R1–R9 in `docs/co-planner/design-rules.md` are binding (R7 two clocks, R8 tool letters, **R9 every on-object gesture also has an exact-value panel**).
- **Undo over JSON:** an edit travels to the server as JSON. To remove an optional field send `null` (`update` and `set_clip_fades` delete it; LABS §127); never rely on `undefined`.
- Tests never pin measured numbers; update a golden only on purpose (`UPDATE_GOLDENS=1`) and say why. No broad try/catch, no success-shaped fallbacks, no `as any`. Search for an existing helper first. Every song change is one command envelope (one undo step).
- Faust first for sound math (CLAUDE.md); no per-sample `pow`/`sin` in TypeScript DSP paths (tables).
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests (`--maxWorkers=2`) plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; after engine changes `npm run -w packages/synth bundle`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`.

## Earlier contracts still binding (pre-G06, `bdbac4c`)
- `Block.gainDb?` (−60..+12), `Block.fadeIn?` / `fadeOut?` `{beats, curve?: "lin" | "eq" | "exp"}` in `packages/synth/src/schema/song.ts` (optional, never defaulted).
- Command `set_clip_fades {lane, block, gainDb?, fadeIn?, fadeOut?}` (null removes; the fades fit the clip together). Slices keep the gain and the outer fades and drop the fades at the cut.
- `update` deletes a field set to `null` (except `frozen`, `channel`, `keys`, `bpm`, `key`); undo is exact over JSON.
- Desk verbs `clip.properties` and `clip.fades-reset` (kind `clip`; stubs "is being built (pre-G06 wave)" in `desk/editors/verbs.ts`).
- Tests: `packages/synth/test/clip-fades.test.ts`, `unset.test.ts`. The plan: `docs/synth/plans/pre-g06-2026-10-16.md`.

## The Wave 3 contracts on master (2026-10-18, `ca18459`)
- `split_pattern_by_channel` removes the source lane when it is left empty with no home track.
- Command `split_into_repeats {lane, block, idPrefix}`: one clip per repeat of its pattern (first keeps its id and fade-in, the last the fade-out, all the gain; ids `<idPrefix>-r<k>`).
- Desk verb `clip.split-repeats` (kind `clip`; stub "is being built (DAW Wave 3)" in `desk/editors/verbs.ts`).
- Tests: `packages/synth/test/wave3-contracts.test.ts`. The plan: `docs/synth/plans/daw-wave3-2026-10-18.md`.
- **The frame budget** (T39) is measured by the coordinator at the merge: playing with the mixer, playlist and an instrument open, today 28 fps and ~40 React commits/s; lanes S and P are done when it is near 60 fps. Keep per-tick work out of renders.
