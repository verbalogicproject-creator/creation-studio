# Wave 3 lane B report: budgets and doc facts (Sonnet, 2026-10-18)

## Built
- `~/pw/budgets.json` (outside git): gesture `budget` and `target` per journey (J1 2/2, J2 4/4, J3wave1 18/7, J3wave2 7/5) and `frames` (`fpsFloor` 50, `commitsCeiling` 15).
- `~/pw/desk-gestures.mjs`: after the measure it prints a table (count, budget, target) and adds a failure when a count is above its budget or was not measured. Nothing else changed.
- `~/pw/desk-frames.mjs`: opens the Browser checks song, installs a `__REACT_DEVTOOLS_GLOBAL_HOOK__` stub with `addInitScript` and reloads, opens the playlist (F5), the mixer (F9) and an instrument (via the rack's Open instrument), measures 5 s idle and 5 s playing (rAF fps, longtask count and ms, commits/s), compares the playing numbers with the budget, stops the transport in `finally`. Run: `STUDIO_PORT=5174 node ~/pw/desk-frames.mjs`. Never run by this worker (no browser).
- `scripts/docs-facts.ts` -> `docs-facts.json` (`npm run docs:facts`): window types (and hidden), factory Sounds, wavetables, kits, modules, highest LABS section, test files; all counted from sources. `test/docs-facts.test.ts`: stale-JSON gate and doc-number gate (8 exact matchers in `MATCHERS`).

## Doc numbers that disagree today (not edited; the doc test fails until the coordinator fixes them)
- README.md:18 and index.md:35 say "188 factory Sounds"; `sounds/index.json` has 186.
- index.md:29 "LABS §18–§126", index.md:110 "126 findings" and "(§18–§126)": LABS.md now goes to §128.
- Agree: 32 window types (README, index, HANDOFF). Not checked (per-instrument or history counts): "14 factory Sounds", "30 Sounds", "40 Sounds", "83 findings", "about 4,000 tests".

## Gates
- `npm run typecheck`: clean.
- `npx vitest run test/docs-facts.test.ts --maxWorkers=2`: the stale-JSON test passes; the doc-number test fails on the five lines above, as designed.

## Notes and insight
- `testFiles` is in `docs-facts.json`, so any lane that adds a test file makes the JSON stale at the merge: regenerate (`npm run docs:facts`) after merging. If that proves noisy, drop it from the stale comparison.
- The doc-number test is red on master until the docs are fixed, so fix them in the merge commit.
- Insight: one `MATCHERS` list is both the gate and a "which docs state facts" index; the same shape could guard LABS section references in HANDOFF.
