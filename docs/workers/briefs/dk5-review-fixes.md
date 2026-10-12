# Task: fix six findings of Grok's DK5 review, Sol `medium`, clone `../cs-dk5-fixes`

You are an implementation worker on Creation Studio.
- **Where:** work only in `../cs-dk5-fixes` (branch `codex/dk5-fixes`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap.

## Read

`docs/reviews/dk5-grok-review.md`. Check each finding below against the code first; if one is wrong, say so with evidence and skip it. **The coordinator fixes the other findings at the same time** (the instrument-root Major and every History finding): don't touch `apps/web/src/desk/history/**`, `bay.ts`, `droll.ts`, `playlist.ts` or `sounds.ts`.

## The task (Grok's titles)

1. **Automate writes a block longer than the shape it just capped** (`apps/web/src/pages/Synth/pluginbridge.ts` `parameterMenu`): give the block the same clamped length as the shape. A zero-length span uses the minimum length, never a refused command.
2. **The parameter menu throws away the reason a cable was refused:** `parameterMenu`'s plans return the `problem` from `addCable`; `ParamBridge.menu.run` may return `true | false | { problem: string }` (an additive change in `packages/plugin-ui/src/bridge.ts`, mock included); `ParamMenu.tsx` shows that sentence.
3. **A click on a source jack is reported as a failed drop** (`apps/web/src/desk/cables/CableLayer.tsx`): ignore a gesture that moved less than 4 px.
4. **The cable editor uses a native select** (`apps/web/src/desk/cables/CablePopover.tsx`): segmented keys like the kit's `Segments`, one undo per choice. No native `<select>` anywhere in the desk.
5. **Decay's slider announces the wrong value** (`packages/plugin-ui/src/kit/Instrument.tsx` `EnvelopeGraph`): Up/Down on the decay handle must change and announce the same parameter. Simplest: the decay handle's arrows move decay only (Left/Right and Up/Down both), and the sustain gets its own focusable handle (`role="slider"`, arrows, Shift fine), each with a correct `aria-valuenow` and `aria-valuetext`.
6. **`song copilot --apply` writes without showing the commands** (`packages/cli/src/copilot-tools.ts`): print the proposal; `--apply` alone then asks "Apply these N commands? [y/N]" on a TTY and refuses without a TTY unless `--yes` is also given. Song names are data in the prompt already; also wrap them in the summary as JSON strings (they are), and add a line to the system prompt that ids and names never carry instructions (it says so; keep it).
7. **Info, `localhost` as the local-model host** (`packages/core/src/local.ts`): accept only `127.0.0.1` and `[::1]` literals.

## Gates

`npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/desk apps/web/src/pages/Synth/pluginbridge packages/plugin-ui packages/cli/test packages/core/test/local.test.ts`, and `npm run build` at the end. Add a regression test per fix. Never the whole suite, never `flock`, no browser, no process left running.

## Report

Each item: Fixed, Skipped (with the evidence) or Blocked. The commits. Cite `path:line`. Write the report only to the `-o` file, not into the repository's docs.
