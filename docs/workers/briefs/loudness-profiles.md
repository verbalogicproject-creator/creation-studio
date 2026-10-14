# Task: loudness profiles for the release report. Sonnet, clone `../cs-loudness`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-loudness` (branch `sonnet/loudness`). Commit after every finished step (subject ending with
"Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## Why (`improvements-gaps.md` G12)
`STREAMING_TARGETS = { lufs: -14, truePeakDb: -1 }` (`packages/synth/src/node/export.ts:59`) is the only target. -14 LUFS is what streaming
services normalise to; a psytrance club master is far louder, so every master is judged against the wrong goal. Measurement stays the
same; only the comparison target becomes the producer's choice. The user approved (2026-10-14).

## The task
1. **Profiles** in `export.ts`: `LOUDNESS_PROFILES` with ids `streaming` (-14 LUFS, -1 dBTP, the default, unchanged behaviour) and `club` (-8 LUFS, -0.5 dBTP; a starting point the user will confirm by ear, say so in its description), plus `custom` (any LUFS between -24 and -4, true peak between -3 and 0). Keep `STREAMING_TARGETS` exported as an alias so existing callers compile. The summary records which profile it used; rename nothing in the saved report shape, only add fields (`profile`).
2. **The export sheet** (`apps/web/src/pages/Synth/exportApi.ts` and the sheet it renders, `apps/web/src/pages/Synth/parts/ExportSheet.tsx`): a profile picker, the custom fields, and the note text using the profile ("club target -8 LUFS"). Remember the viewer's last choice in `localStorage` (wrapped in try/catch).
3. **CLI and MCP:** `packages/cli/src/export-report.ts` and the MCP `export_song` tool gain an optional `target` (profile id or `{lufs, truePeakDb}`).
4. **Wording:** the report says "louder than the club target by 1.2 LU", never "too loud": it measures, it does not judge.

## Tests
Update `packages/synth/test/export.test.ts`, `packages/cli/test/export-report.test.ts`, `packages/mcp/test/synth-tools.test.ts`, `apps/web/src/pages/Synth/exportsheet.test.tsx`: default is unchanged; club and custom compute `lufsOverTarget` from injected measurements (never a real render's number); custom bounds are refused.

## Rules
- **Files you own:** `packages/synth/src/node/export.ts` (the targets and summary only), `exportApi.ts`, `parts/ExportSheet.tsx`, `packages/cli/src/export-report.ts`, the MCP `export_song` input, their tests, `docs/workers/reports/loudness-profiles.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, the engine, `node/render.ts` (another lane).
- No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; the four test files above plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG then the surface graph, last. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/loudness-profiles.md`: Done or Blocked per part, the commits, gate numbers.
