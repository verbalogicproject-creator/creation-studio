# Task: P3.5, FM ghost curves: the other operators' envelopes drawn faintly behind the selected one. Sonnet, clone `../cs-fmghost`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/docs-inventory.md` INV-034 (and its sources: the HO agenda item and SFM), the FM face `packages/plugin-ui/src/instruments/fm/` (its operator map and the envelope graph for the selected operator), the kit's `EnvelopeGraph` (`packages/plugin-ui/src/kit/`), and the family rules (`docs/design/plugin-spec.md`, `instrument-spec.md`).
- **Where:** only `../cs-fmghost` (branch `claude/fmghost`). **Commit** after each step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **Ghost curves:** in the FM face's envelope graph, draw the two unselected operators' envelopes as faint, non-interactive traces behind the selected one (the family's thin dashed or low-opacity style, plugin tokens only; each ghost in its operator's colour if the face colours operators, otherwise the legend-dim tone), on the same time and level scale, updating live as their parameters change. A click on a ghost selects that operator (a convenience; the handles stay only on the selected one).
2. **If the kit's `EnvelopeGraph` needs a prop for ghosts** (`ghosts?: { points, label, colour? }[]`), add it there with its state-matrix entry and keep other faces unchanged.
3. **Tests:** ghosts render for the two unselected operators, are not focusable or draggable, follow parameter changes, and a ghost click selects its operator; the face's existing gates (no loose ends, state matrix, wording) pass.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never another face's folder, `packages/plugin-ui/src/profilter/**` (another lane), `packages/synth/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/plugin-ui`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Steps 1–3: Done, Blocked or Cancelled; Chrome checks for the coordinator; the commits; `path:line` cites.
