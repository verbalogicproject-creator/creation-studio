# Task: fix the Minor findings of Grok's DK4 review (5 to 12), Sol `medium`, clone `../cs-review-fixes`

You are an implementation worker on Creation Studio.
- **Where:** work only in `../cs-review-fixes` (branch `codex/review-fixes`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap.

## Read

- `docs/reviews/dk4-grok-review.md`: findings 5 to 12, each with its `path:line`, failure scenario and suggested fix. **Majors 1 to 4 are already fixed:** see the commit "Fixes from Grok's DK4 review" with `git log`.
- Check each finding against the code before fixing. If one is wrong, say so with evidence and skip it.

## The task

- **5:** "Play the line" follows tempo changes (schedule each tick from inside the previous one).
- **6:** a failed A/B recall reports the fault and doesn't light the slot (`presets.ab` returns the result).
- **7:** steps past the pattern length are disabled with a hint, and a refused note action says why.
- **8 and 9:** the editors' playheads, the Shape beat loop and the modulator tiles stop while their desk window is minimised. Pass a `visible` or `active` signal from the window bodies (`apps/web/src/desk/windows/*.tsx` know `window.minimised`), and gate fast polling on transport playing.
- **10:** the key strip plays from the keyboard (Enter and Space keydown and keyup on a focused key) and keeps a set of held pitches, so every note gets its note-off.
- **11:** envelope handles are `role="slider"` with arrow keys (one step each through `bridge.set`, Shift for fine), as the Psy Bass handles are.
- **12:** resolve a channel's instrument with `instrumentRoot` (`packages/synth/src/schema/address.ts`), not `nodes[0]`: `PluginFrame.frameAddress`, `pluginbridge.engineTargetOf` and `cablesOn`, and the tool and rack checks Grok lists.
- **One test per finding** (pure functions or `react-dom/server`), each showing the fixed behaviour.

## Files

Only the files Grok names for findings 5 to 12, plus their tests. Not `schema/**`, `commands.ts` or `validate.ts`.

## Gates

- `npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run packages/plugin-ui apps/web/src/desk apps/web/src/pages/Synth/pluginbridge.test.ts` plus any test file you touch, and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser.
- Follow `docs/workers/rules.txt`.

## Report

- Per finding: Fixed, Skipped (with evidence) or Blocked.
- The commits.
- The gates.
