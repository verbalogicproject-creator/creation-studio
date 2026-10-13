# Brief: fix two TypeScript bugs from the Grok FX-wave review (2026-10-13)

The review is `docs/reviews/grok-fx-wave-2026-10-13.md`; the coordinator verified both findings in the code. Rules: `docs/workers/rules.txt`. Commit after each finished fix (Sonnet commits; end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`).

## Files you own
`apps/web/src/desk/plugin/FxStrip.tsx` (+ its test file, create `FxStrip.test.ts(x)` beside it if none), `packages/synth/src/engine/wavetable.ts` (only the W1 sub-block block described below) and `packages/synth/test/wavetable.test.ts`. Read, do not edit: `packages/synth/src/routing.ts`, `commands.ts`, `apps/web/src/pages/Synth/hqfx.ts`.

## Fixes (each with a test that FAILS before and passes after)
1. **Effects-strip reorder targets a wire the node is already on (Major).** `FxStrip.tsx` ~lines 43-45: `before` is the edge INTO this chip and `after` is the edge into the next chip (= the edge leaving this chip). `move_insert` refuses both (`routing.ts` ~177, "already on that wire"), so both arrows throw on a serial chain, and so does dropping on the near half of a neighbour. Moving earlier must target the edge into the PREVIOUS node; moving later the edge LEAVING the next node — copy what `moveHqFx` does in `apps/web/src/pages/Synth/hqfx.ts` (~line 55). Also the drag-drop label (~line 93) names the drop target; the undo step must name the DRAGGED effect. Test: on a song with a 3-insert serial chain, "earlier" on the 2nd and "later" on the 2nd each produce the swapped order through the real command path (apply the command to the song and read the order back), the first chip's "earlier" and the last chip's "later" are disabled, and the drop label uses the dragged effect's name. Prefer testing the pure function that builds the items/commands (extract it if needed) over rendering.
2. **Wavetable sub-block ramp restarts from the unmodulated value (Major).** `wavetable.ts` ~lines 450-466 (the `else` branch used when any slot's source is env 3/4 or a target is filter2 cutoff): every 8 samples `q.set(p)` resets `q` to the dry values, and then `v.subblockFrom[i] = q[i]` takes the DRY value, so the heard value saws from dry to modulated at 6 kHz (a held env 3 on cutoff buzzes for the whole note). Ramp from the value last heard: `subblockFrom[i]` = the previous `subblockTo[i]` when `i` was already modulated, else the dry `q[i]`. One clean way: initialise `subblockTo` with NaN for new voices and when `i` leaves `modulated`, and use `Number.isNaN(to) ? q[i] : to`. Do not allocate in the per-sample loop. Test: env 3 with sustain 1 routed to a target on that path (e.g. filter cutoff or osc1_pos), held: after it settles, the applied value is constant over 64 consecutive samples (the bug shows an 8-sample sawtooth). Existing legacy bit-identity hashes must still pass.

## Gates in your clone
Focused tests (`npx vitest run <files>`), `npm run typecheck`, `npm run build`. No browser, no full suite, never inside flock.

## Report
Commits made, the before/after test evidence, what is not verified.
