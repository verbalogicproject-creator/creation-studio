# DK1a review, with improvements for DK1b (2026-10-11)

*A concise stage review by the coordinator: the new review format the user chose on 2026-10-11, in place of a full Astra run.*

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major, fixed | `IdMap.nodes` remapped node ids alone. Node ids repeat across patches (every channel has an `inst`), so one remap could hit another channel's node | Fixed now: the map is keyed by the old node's `addressKey`, with a test that a same-named node elsewhere is untouched |
| 2 | Major | Deriving ports from the DSP's counts treats inputs 3–4 as a sidechain key. A Blend or Mix with 4 inputs would be read wrongly | DK1b: utility modules must declare explicit `ports`; a test checks that every utility descriptor has them |
| 3 | Major | `ModuleSpec` has no consumer yet: the loaders, `validate.ts` and the page still use their own facts, so they can drift | DK1b: build `ModuleInfo` from `moduleSpec` in both loaders (browser and Node). Buffers per port need the named ports anyway. The page switches in DK1e |
| 4 | Minor | `refs.ts` resolves a cable's owner as channel first, then bus; a channel and a bus sharing an id would be ambiguous | DK1c: `validate.ts` (song v2) refuses a channel and a bus with the same id |
| 5 | Minor | The walker skips the legacy `song.macros` (never compiled), takes (`sourceSpan`, `analyses`) and Sounds (outside the song) | Documented in `refs.ts`; the v2 migration drops `song.macros` if every one is empty, else keeps it read-only |
| 6 | Minor | The state test finds only exported stores | Acceptable: every store is exported today. Revisit if one is not |

## Improvements carried into DK1b

1. Explicit ports for utilities, and the ports test.
2. `ModuleInfo` built from the spec in both loaders.
3. The buffers-per-port prototype uses `PortSpec` names, so keys and extra outputs map by name, never by channel index.
4. Live-monitoring spike: measure with the real `host/live.ts` path and the main engine at a shortened render-ahead, on the §1-style song, and record the results in LABS.

## Gates

- 142 test files and 2,532 tests passed (25 skipped); `dk1a.test.ts` has 17.
- Typecheck, build and the sellable audit passed.
