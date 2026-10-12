# Task: bring the docs up to today's merges (2026-10-12). Sonnet, clone `../cs-docs`

You are a documentation worker on Creation Studio, a private psytrance DAW and media studio. The code moved fast today; the docs lag. Read `git log --oneline 13397e3..HEAD` and each merge's report (`docs/workers/reports/*.md`, `docs/reviews/*-report.md`, LABS §76 to §87) before writing. Plain, direct English: short sentences, no middle dots, no marketing words.
- **Where:** only `../cs-docs` (branch `claude/docs`). **Commit** after each file ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## What changed (verify each against the code before writing it)

- **Track SG, the glassbox surface graph:** `packages/glassbox` (the generic core), `packages/synth/src/node/surface/**` (schema, extract, findings, retrieve, pack, gate, cite, overlay, strip, words, eval), the drift-gated `packages/synth/surface-graph.json`, `studio surface check | show | find | relocate`, `studio copilot eval`.
- **The grounded Copilot:** packed, receipted prompts; clarify before any model call; derived cites and the citation gate; the noop envelope; the provider choice: local Qwen or Claude Haiku 5.5 (`packages/core/src/anthropic.ts`, paid per ask, recorded in the ledger).
- **New desk windows:** Glassbox, Findings (admission review; writes only with `STUDIO_DEV_BRIDGE=1`), the grounded Copilot window, Journeys (the director); SAG (`window.__sag`, bridge `ui.*`, MCP `desk_*`, `studio desk`), the geometry sweep and the keys gate (`apps/web/scripts/{sag-geometry,keys-gate}.ts`).
- **Synth:** FX2 the Psy FX step sequencer; WT3 the Wavetable face with the kit's Tabs and Rail; WT4 the Wavetable Sounds; the compact face designs.

## Files you update

1. `README.md`: the new CLI commands (with one example each), MCP tools, the Copilot providers and what Haiku costs, the new windows in one short list.
2. `docs/reviews/how-it-works-2026-10-11.md`: §4 (status of the tracks: mark done what is done, add Track SG's phases with their state) and §7.12 (the L track's next step is now done: describe the grounded Copilot in a short paragraph).
3. `architecture.mmd`: add `packages/glassbox`, the surface graph and its consumers (Copilot, Glassbox window, eval), the Anthropic API beside Gemini as a cloud service (with "paid, per click"), the director and SAG; then render `architecture.svg` and `.png` with `node ~/pw/mermaid-render.mjs architecture.mmd` (it uses Playwright's Chromium headless; if your environment cannot launch it, leave the `.mmd` updated and say so).
4. `index.md`: the status and file map lines for the above.
5. `CLAUDE.md`'s **Layout** paragraph only: add `glassbox` to packages and the new desk folders (`glassbox/`, `findings/`, `sag/`), and the surface folder under synth's `src/node`. Do not change its rules.

## Rules

Docs only: never source code, never `HANDOFF.md` (the coordinator's), never `LABS.md`. Every claim checked against the code or a report (cite nothing you did not read). No network beyond what the Mermaid render needs locally.

## Report

Each file: Done or Blocked; anything you found in the code that contradicts a report; the commits.
