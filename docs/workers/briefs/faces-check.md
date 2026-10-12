# Task: a repeatable Chrome check for every instrument face, effect face and new window. Sonnet, clone `../cs-faces`

You are an implementation worker on Creation Studio, a private psytrance DAW. The coordinator checks new faces and windows by hand in Chrome; make it one script, modelled on `apps/web/scripts/keys-gate.ts` and `sag-geometry.ts` (read both whole: the check song only, fixtures through the dev bridge and cleaned up after, `window.__sag`, a git-ignored report, exit 1 on failure). You write the script and its pure parts; you never run a browser (the coordinator runs it).
- **Where:** only `../cs-faces` (branch `claude/faces`). **Commit** after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **`apps/web/scripts/faces-check.ts <url>`:** for every module with a face (instruments and effects, from `public/sag-surface.json` and the face registry `apps/web/src/desk/windows/plugins.tsx`), ensure a node on the check song, open its face with `__sag.open`, then:
   - every tab of a tabbed face (the kit's `Tabs`: `[role="tab"]` inside the face): click it, wait a frame, record the face's height (it must not change between tabs), check no control is clipped or drawn at zero size (reuse the geometry gate's helpers), and take a screenshot at 100 % and at 200 % zoom (device scale 2) into `.sag/faces/<module>/<tab>@{1x,2x}.png`;
   - page errors and console errors: any is a failure;
   - one gesture per face: drag its first knob a little through `__sag.act(id, { type: "set" })` and check exactly one undo step (the director's command journey or the store's undo stack);
   - the windows added today (Glassbox, Findings, Copilot, Journeys, Ears if present): open each with `__sag.open`, screenshot, errors.
2. **The report:** `.sag/faces-check.json` and a printed table (module, tabs, heights equal, clipped controls, errors, one-gesture-one-undo), and a contact sheet `.sag/faces/index.html` that shows every screenshot in a grid with its module and tab (static HTML, desk tokens, no network).
3. **Tests (no browser):** the pure parts: the module list from the surface and registry, the height-equality and clipping judgements on fixtures, the contact sheet's HTML from a fixture list.

## Rules

Never `packages/**`; never app code beyond exposing what the script needs in dev builds only (say what and why); never a song other than Browser checks; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk/sag` plus your new tests. Never the whole suite, never `flock`, nothing left running.

## Report

Parts 1–3: Done, Blocked or Cancelled; how to run it; the commits; `path:line` cites.
