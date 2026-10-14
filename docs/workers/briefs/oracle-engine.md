# Task: Oracle C2, lane E (engine). Sol `high`, clone `../cs-oracle-engine`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-14. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-engine` (branch `codex/oracle-engine`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first (all Oracle lanes)
- CLAUDE.md, HANDOFF.md, and `docs/synth/plans/oracle-2026-10-13.md` (the user's binding decisions, "Architecture", "Cycle 2").
- The C2 foundation (coordinator, 2026-10-14): `packages/synth/src/schema/oracle.ts` (the grid: rows, cells, scenes, quantize, keys), `song.oracle`, the collections `oracle`, `oracle/<id>/cells|rows|scenes` and the command `commit_oracle_take` in `commands.ts`, the Oracle rules in `validate.ts`, `engine/oracle.ts` (a silent stub unit), `apps/web/public/wam/oracle/descriptor.json` (parameter IDs are final: never rename), tests `packages/synth/test/oracle-schema.test.ts`.
- Never change `schema/**`, `commands.ts`, `validate.ts` or the descriptor's parameter IDs: if you need a schema change, report it.
- Engine: `engine/core.ts` (units, `updateSequencers`), `engine/audioplayer.ts` (start-frame-earlier-than-event handling ~lines 83–97, the cut), `engine/stretch.ts`, `time.ts` (`bpmAt`, `beatAt`, `songPosition`), `host/render-ahead.ts` (`updateSequencers` ~358, `addSamples` ~443, the step loop), `host/browser/{transport-worker,transport}.ts`.

## The task
1. **`engine/launch.ts`** (pure): `nextBoundary(quantize, audibleFrame, tempo map, meter, loop, sampleRate)` for immediate, beat, bar, 2 bars, 4 bars, with meter changes, loop wrap and tempo changes.
2. **`engine/oracle.ts` `OracleUnit`**: one `AudioPlayer` sharing `program.samples` (read lazily), one current cell per row, row levels (`row1_level`…`row8_level`), `gain`, an equal-power crossfade of `xfade` ms on a launch. Operations: `launch`, `stop` (add `AudioPlayer.stop(id, frame)` using the existing cut), `scene` (a column), `key` (keys mode: a stretch voice, semitones = note − cell.root, ±24, pool-aware), `view` (the stem switch, re-launched phase-continuously). A late press still enters in phase.
3. **No rebuild when cells arrive:** `compile.ts` keeps emitting the unit without cells (`structureKey` stable); cells reach it through a value-only `core.updateOracle(key, plan)` like `updateSequencers`; `addSamples` never requests a seek for Oracle assets.
4. **Host:** `render-ahead.ts` gains `oracle(msg)` (launch, stop, scene, key, view), computes the boundary from the audible frame, and posts `oracle-state` (what plays where, from which frame) back for the lights and the recorder; an open Oracle window turns on `monitor()` (20 ms ahead). Plumb the messages through `transport-worker.ts` and `transport.ts`.
5. **Offline render:** the unit renders silent offline (recorded takes are ordinary audio blocks).
6. A LABS section: launch accuracy, the late-press rule, the tempo-ramp limit (rate fixed per region).

## Tests
`launch.test.ts`: every quantise setting, 7/8, loop wrap, a tempo change, phase on a late press. Engine: the first non-silent frame lands on the boundary frame; a new cell causes no rebuild (`structureKey` unchanged, no seek); stop, scene, the stem switch, keys transposition; finite output.

## Rules
- **Files you own:** `engine/{oracle,launch}.ts`, the oracle sections of `engine/core.ts` and `engine/compile.ts`, `engine/audioplayer.ts` (`stop()` only), `host/render-ahead.ts`, `host/browser/{transport-worker,transport}.ts` (the oracle messages), tests, a LABS section, `docs/workers/reports/oracle-engine.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `apps/**`, the Wavetable files. No browser, no network, no spend.

## Gates
`npm run typecheck`; `npm run build`; `npx vitest run packages/synth/test/oracle* packages/synth/test/launch* packages/synth/test/audio* packages/synth/test/render* test/boundaries.test.ts`; `npm run bundle -w @creation-studio/synth`; regenerate SAG then the surface graph, last. Never the whole suite, never `flock`.

## Report
`docs/workers/reports/oracle-engine.md`: Done or Blocked per part, the commits, gate numbers, the message contract (what `oracle(msg)` takes and `oracle-state` sends) for the web lane.
