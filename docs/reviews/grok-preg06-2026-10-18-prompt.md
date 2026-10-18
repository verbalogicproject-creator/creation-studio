# Read-only review: the pre-G06 wave (pushed 2026-10-18)

You are reviewing merged work in the Creation Studio repository (this directory). Infer scope and act without asking. Do not edit any file. **Do not run any shell command**; use the file reading tools only, and no skill, plan tool or subagent. The diff (tests and generated files excluded) and the commits are written for you: `docs/reviews/grok-preg06-2026-10-18.diff` and `docs/reviews/grok-preg06-2026-10-18.log`.

## Read first
`CLAUDE.md` (Rules), `docs/co-planner/design-rules.md` (R1–R9), the plan `docs/synth/plans/pre-g06-2026-10-16.md`, the worker reports `docs/workers/reports/pre-g06-*.md`, LABS §127, §128.

## What was built
- The unset (`commands.ts` `applyPrimitive`: undo records `null` for an absent key; `null` deletes except `NULLABLE_FIELDS`).
- Clip gain and fades: `Block.gainDb`, `fadeIn`, `fadeOut`; `set_clip_fades`; slices drop the fades at the cut (`sliceAt`); the player's block-relative envelopes (`unroll.ts`, `engine/events.ts`, `engine/audioplayer.ts`); the playlist handles, gain line, crossfades and the properties popover (`PlaylistView.tsx`, `playlistgesture.ts`, `parts/ClipPopover.tsx`, `playlist.ts`).
- Export = what you hear: the output guard always on and true-peak (`engine/output.ts`, `engine/compile.ts` `outputGuard`, `node/render.ts`), its reduction to the master strip's light (`transport-player.ts`, `desk/windows/mixer.tsx`) and the export report.
- Stem modes (`node/export.ts`, `node/render.ts`): tracks + `routing.json`, groups (master inputs, summed against the master input), reference; the return double-count warning; web, server, CLI, MCP options.
- The Grok Wave 2b fixes (carried-tail ids, offline-start song, face placement, strip-tap allocation, Make unique with a full surface); the Punchy Sounds removed; an audio drop opens no window.

## Look for (Major first)
1. Undo and JSON: every new command and gesture, and `NULLABLE_FIELDS`: a field that needs `null` as a value but is not in the set (it would now be deleted), or the reverse.
2. Fades in the player: block-relative envelopes across loop repeats, slices and chunk sizes; the 5 ms minimum; gain-only updates in place; live vs offline identity; allocation or per-sample `pow`/`sin` on the render path.
3. The guard: live and offline identical; latency compensation and the audible clock unchanged; the reduction meter's cost and correctness; exports of songs that already had a master limiter.
4. Stems: the groups tap set (every master input exactly once; returns; buses into buses), the sum check's alignment with latency, keys staying live, `routing.json` completeness, the double-count warning.
5. The clip UI: hit-testing (fades vs gain vs body vs end grip), one envelope per gesture, crossfade semantics, the popover's exact values and clamping.
6. Missing tests for the above.

## Report
Begin with the `#` heading. Concise. A table: severity (Major, Minor, Nit), file:line, the problem, a concrete failure scenario, the fix. Then at most 5 lines of "improvements for Wave 3". Report only what you verified; mark anything unsure as "unverified".
