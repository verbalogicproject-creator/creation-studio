# Task: DAW Wave 3, lane B (budgets and doc facts). Sonnet, clone `../cs-budgets`

You are an implementation worker on Creation Studio. Infer the scope and do the whole job without asking. Today is 2026-10-18. Work in `../cs-budgets` (branch `sonnet/wave3-budgets`) and, for part 1, in `~/pw` (the coordinator's browser-check folder, outside git: write new files, edit only `desk-gestures.mjs`). Commit repo work after each finished step (end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`); never push. **Never run a browser or Playwright**: the coordinator runs the scripts at the merge. No network.

## 1. Budgets in `~/pw` (T36 + T39)
- `~/pw/budgets.json`: per journey of `~/pw/desk-gestures.mjs` a gesture `budget` (must not rise) and a `target`; today's counts: J1 2, J2 4, J3 18 (Wave 1 route) / 7 (Wave 2 route). Plus a `frames` section: `fpsFloor` 50 and `commitsCeiling` 15 per second while playing (today 28 fps and ~40 commits/s; Wave 3 aims at ~60 fps).
- `desk-gestures.mjs`: after measuring, compare each journey with `budgets.json`, print a table, exit 1 when a count exceeds its budget.
- New `~/pw/desk-frames.mjs` (reuse `~/pw/lib/glassbox.mjs` and the existing scripts' launch/open-song code; open only the Browser checks song, id in `~/pw/.check-song`, never another song): open the desk on `http://127.0.0.1:${STUDIO_PORT ?? 5174}/?desk=1`, open the playlist, the mixer and one instrument window, measure 5 s idle and 5 s playing: fps from a `requestAnimationFrame` counter, long tasks (`PerformanceObserver` "longtask"), and React commits/s through a `__REACT_DEVTOOLS_GLOBAL_HOOK__` stub injected with `addInitScript` (count `onCommitFiberRoot`). Print the numbers, compare with `budgets.json` `frames`, exit 1 when below the floor or above the ceiling; stop the transport at the end.

## 2. Doc facts (T37), in the repo
- `scripts/docs-facts.ts` generates a committed `docs-facts.json`: window types (desk registry), factory Sounds (`apps/web/public/sounds/`), wavetables (`apps/web/public/wavetables/`), kits, modules (`apps/web/public/wam/`), LABS sections (highest `§`), test files. Read the sources; no hard-coded numbers.
- `test/docs-facts.test.ts`: fails when `docs-facts.json` is stale (regenerate with `npx tsx scripts/docs-facts.ts`), and when a number written in `README.md`, `CLAUDE.md`, `index.md` or `HANDOFF.md` next to one of these facts (e.g. "N factory Sounds", "§1–§N") disagrees. Keep the matchers few and exact; list in your report each doc number that disagrees today instead of editing those docs.
- An npm script `docs:facts`.

## Files you own
`~/pw/budgets.json`, `~/pw/desk-frames.mjs`, `~/pw/desk-gestures.mjs` (the comparison only), `scripts/docs-facts.ts`, `docs-facts.json`, `test/docs-facts.test.ts`, the `docs:facts` line in `package.json`, `docs/workers/reports/wave3-budgets.md`. **Never:** app code, docs other than your report, the coordinator files.

## Report
`docs/workers/reports/wave3-budgets.md`: what was built, how to run it, the doc numbers that disagree today, gates (typecheck, `npx vitest run test/docs-facts.test.ts --maxWorkers=2`), any insight.
