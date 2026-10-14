# LFO bar sync (Sonnet clone `../cs-lfo-bars`, branch `sonnet/lfo-bars`, 2026-10-13)

## Parts
1. **Bar divisions: Done.** LFO `sync` 11..14 = 1, 2, 4, 8 bars, appended (max 14). The phase counts in bars from the meter map (`barsAt` in `packages/synth/src/time.ts`), so phase 0 is a bar line in 4/4, in 7/8 and across tempo and meter changes. Free-running reads the loop-folded position (a seek or loop agrees with continuous play); retrigger counts playback bars from the note.
2. **Anchor: Done.** `anchor` (appended, default 0): 1 restarts a synced note value on each bar line. Ignored with retrigger and for free Hz. An edit keeps its phase until the next bar line. 0 is bit-identical: golden `modulators-anchor0-fixture` was recorded on the pre-edit engine (via `git stash`) and passes unchanged.
3. **Face, layout, descriptor: Done.** `LFO_SYNC_NAMES` (11 note values, then "1 bar", "2 bars", "4 bars", "8 bars") and a "Bar anchor" switch in `MOD_ITEMS.lfo`; descriptor regenerated with `writeModulatorDescriptors(..., false)` (only the LFO changed). The Random source and `MOD_SYNC_NAMES` (11, used by the Wavetable LFO and Random) are untouched.

## Files outside the brief's list (needed)
- `packages/synth/src/time.ts` (new `barsAt` helper), `packages/synth/src/engine/bay.ts` (`clock()` fills the new `ModClock` fields from `song.meter`; the `motion()` bar code is left as is), `apps/web/src/pages/Synth/mods.test.tsx` (the LFO item list now ends with `anchor`), the bundled runtime in `apps/web/public/wam/_runtime/`, `sag-surface.json`, `surface-graph.json`.
- LABS section is numbered 115 because 110 was taken; another lane may also take 115, renumber on merge.

## Gates
- `npm run typecheck`: clean. `npm run build`: ok. `npm run bundle -w @creation-studio/synth`: ok (runtime files changed).
- `npx vitest run packages/synth/test/modulators* packages/synth/test/bay* packages/plugin-ui test/boundaries.test.ts apps/web/src/pages/Synth/mods.test.tsx`: 37 files, 599 tests pass (modulators.test.ts: 38, 7 new in "LFO bar sync").
- SAG then surface graph regenerated last; surface drift tests (7 + 12 + 7 + 11 in mods) pass.
