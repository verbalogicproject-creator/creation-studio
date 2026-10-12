# Task: the "every key on every instrument" gate: SAG presses, the director judges, Playwright drives. Sol `medium`, clone `../cs-keys`

You are an implementation worker on Creation Studio, a private psytrance DAW. The user asked for this gate: it joins three of their tools, **SAG** (identity on every control: `apps/web/src/desk/sag/`, `window.__sag` with `?dev=1`), **the console director** (`apps/web/src/debug/director.ts`, `reporters.ts`: every note is a journey with stages `input`, `router`, `track`, `engine`, `transport`, `worklet`, `output`) and **Playwright** (the coordinator runs browsers; you never do).
- **Where:** only `../cs-keys` (branch `codex/keys`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## Model to copy

`apps/web/scripts/sag-geometry.ts` (read it whole): it runs against a server URL, opens only the "Browser checks" song (id in `~/pw/.check-song`, refuses any other), adds missing modules as fixtures through the dev bridge and removes them after, and writes a git-ignored report.

## The task

1. **`apps/web/scripts/keys-gate.ts`** (`npx tsx apps/web/scripts/keys-gate.ts <url>`): for every instrument module in the declared surface (`public/sag-surface.json`, category instrument): ensure a track with it on the check song (fixture, cleaned up after), open its face (`__sag.open`), start the sound engine inside a click (the page's own engine-start control), arm the track, then for **every key of the face's key strip and every computer-keyboard note key** (`KEY_NOTES` in `apps/web/src/desk/performance/model.ts`) press and release it through `__sag.act(id, { type: "press" | "release" })`, both with the transport stopped (light live engine) and playing (shared monitoring).
2. **Judge by journeys, not by ear:** read `window.__director` (expose it in dev builds only, beside `__sag`, if it is not already) after each press: the note journey must exist and have no broken stage up to `worklet`; `output` is informational (a quiet sound is not a failure) but record its level. A key whose journey breaks is a failure with the stage, detail and module.
3. **Report:** `.sag/keys-gate.json` (git-ignored) and a printed table per instrument (keys pressed, journeys complete, first broken stage if any, output level range), the director's collaborative report text on any failure, and exit 1 on any failure. Bounded time: a per-instrument timeout, a total under ten minutes.
4. **Tests (no browser):** the pure parts: the key list per instrument from the surface, the journey judgement (fixtures of complete, broken-at-worklet and missing journeys), the report shape.

## Rules

Never `packages/**`; never `apps/web/src/desk/{copilot,glassbox,findings}/**`, `apps/web/src/desk/sag/live.ts` (another lane is fixing `open` there: if you need `__sag.open` to report a drawn window, wait for it in your script with a bounded poll); no network, no spend; never a song other than Browser checks. Do not run the script.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/debug apps/web/src/desk/sag` plus your new tests. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–4: Done, Blocked or Cancelled; how to run it; the commits; `path:line` cites.
