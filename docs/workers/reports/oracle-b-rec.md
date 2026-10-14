# Oracle web part B, lane O2 — recorder and keys

2026-10-14. Work is uncommitted on `codex/oracle-b-rec`. No network, browser, GPU, spending, server start, commit or push occurred.

## Tasks

| Task | Status | Result |
|---|---|---|
| 1. Oracle take recorder | **Done** | Added `oraclerec.ts`. `foldOracleTake()` is pure and diffs applied `OracleState` snapshots by row/cell/view/fromFrame. It converts absolute frames through `beatAt`, folds playlist starts through `songPosition`, preserves a late entry's phase as the pattern offset, splits each loop crossing and advances that offset, closes rows on stop/ended/diff and on reset, and preserves keys-mode semitones. `startOracleTake()` subscribes to the supplied transport while armed; `stopOracleTake()` emits one `commit_oracle_take` through the store only when there are launches, with a fresh id prefix. The domain command remains responsible for existing-block overlap/lane selection. `recordOracleState()` is also exported for O1's existing shared state listener. |
| 2. Oracle controller keys | **Done** | Only the note route changed. An armed channel whose id has an Oracle grid sends key on/off messages through the session's Oracle method, including velocity on note on. It bypasses `pressNote`, `releaseNote`, and the ordinary MIDI-pattern recorder; Oracle state events are the source of the audio take. Non-Oracle routing and duplicate-key gate sharing remain unchanged. |

## O1 integration contract

The current `session.ts` Oracle marker has no method yet; that implementation is O1-owned. It must expose `session.oracle(message: OracleMessage)` for the controller, and, when arming a take, either call `startOracleTake(channel, { transport })` so the recorder subscribes to `transport.onOracleState`, or feed its shared `onOracleState` callback to `recordOracleState`. It calls `stopOracleTake(channel)` when disarming. No O1-owned file was edited here.

## Validation

| Gate | Result |
|---|---|
| Focused recorder/controller tests plus wording and boundaries | **Pass:** 4 files, 38 tests. |
| `npm run typecheck` | **Pass**, exit 0. |
| `git diff --check` | **Pass**, exit 0. |
| `npm run build` | **Blocked by existing unrelated desk test type errors:** `copilot.test.tsx` and `glassbox.test.tsx` construct old workspace values without `selection`/`keymap`; `playlist.test.ts` constructs a lane without its required `channel`. The recorder's initial import error was corrected; it no longer appears in the build output. |

## Browser checks still needed

- With O1 merged and an audio server running: arm Oracle recording, launch and switch two rows, stop recording, verify audio blocks and exactly one Undo.
- Enable keys on a ready Oracle cell, play and release a computer key and a MIDI key, and confirm the live phrase transposes and the recorded blocks preserve the expected pitch.
- Record across the loop end and verify the two visible playlist blocks join without a gap or wrong phase.

## Insight

No new third knowledge emerged. The recorder deliberately leaves collision/lane policy in `commit_oracle_take`; duplicating it on the page would make recorded launches diverge from the command's established overlap behavior.

## Proposed commits (not made)

1. `Oracle B: record applied grid launches as one playlist take — Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
2. `Oracle B: route armed Oracle keys through the session — Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
