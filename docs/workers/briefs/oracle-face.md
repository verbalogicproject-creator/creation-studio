# Task: Oracle C2, lane G1 (the face). Sonnet, clone `../cs-oracle-face`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-face` (branch `sonnet/oracle-face`). Commit after every finished step (subject ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## Read first (all Oracle lanes)
- CLAUDE.md, HANDOFF.md, and `docs/synth/plans/oracle-2026-10-13.md` (the user's binding decisions, "Architecture", "Cycle 2").
- The C2 foundation (coordinator, 2026-10-14): `packages/synth/src/schema/oracle.ts` (the grid: rows, cells, scenes, quantize, keys), `song.oracle`, the collections `oracle`, `oracle/<id>/cells|rows|scenes` and the command `commit_oracle_take` in `commands.ts`, the Oracle rules in `validate.ts`, `engine/oracle.ts` (a silent stub unit), `apps/web/public/wam/oracle/descriptor.json` (parameter IDs are final: never rename), tests `packages/synth/test/oracle-schema.test.ts`.
- Never change `schema/**`, `commands.ts`, `validate.ts` or the descriptor's parameter IDs: if you need a schema change, report it.
- The plugin family: `packages/plugin-ui/src/` (the kit in `kit/`, ParamBridge v1 and its contract, `manifest.ts`, the hand-made faces in `instruments/<id>/`, e.g. the Drum Kit and the Wavetable), layouts in `packages/plugin-ui/src/layouts/` and the no-loose-ends gates.

## The task
A hand-made face `packages/plugin-ui/src/instruments/oracle/`, registered in the manifest with its layout entry (every descriptor parameter placed: `gain`, `energy`, `darkness`, `density`, `xfade`, `chance`, `row1_level`…`row8_level`).
- **The grid view:** up to 8 rows × 16 columns (default 6 × 8). Row headers (name, level, stop); column headers launch a scene. Cell states: empty, queued, generating (animated), ready, playing (bar-progress arc), failed (the error on hover). The stem-switch segment per cell (full, drums, bass, other, vocals, no drums). The quantise menu, record arm, the Warm up button, the keys strip.
- **The eye monitor:** one ring per row, arcs showing bar progress, the iris lit while the GPU generates.
- **The eye-centred view** as a toggle (the user picks one in Chrome).
- The face receives the grid and the play state as props and calls actions (launch, stop, scene, view, quantize, warm up, arm, keys) through the bridge's action contract: it never reads the song or the engine itself. Use a fixture for the grid in tests and the faces gallery.
- **SAG ids on every control**, plain wording (the wording gate).

## Tests
Rendering each cell state from fixtures, actions fired with the right ids, the layout gate (no parameter on a "More" plate), the manifest gates, keyboard reachability of every control.

## Rules
- **Files you own:** `packages/plugin-ui/src/instruments/oracle/**`, its layout entry, the manifest and face registration lines, tests, `docs/workers/reports/oracle-face.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, the engine, `apps/web/src/pages/Synth/**` (the web lane). No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; `npx vitest run packages/plugin-ui apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG then the surface graph, last. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/oracle-face.md`: Done or Blocked per part, the commits, gate numbers.
