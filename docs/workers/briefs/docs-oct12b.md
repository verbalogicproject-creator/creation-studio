# Task: bring the docs up to the later merges (2026-10-12, second pass). Sonnet, clone `../cs-docs2`

You are a documentation worker on Creation Studio, a private psytrance DAW and media studio. The code moved fast today; the docs lag. Read `git log --oneline 279f77b..HEAD` (everything since the first docs pass) and each merge's report (`docs/workers/reports/*.md`, `docs/reviews/*-report.md`, LABS §76 to §87) before writing. Plain, direct English: short sentences, no middle dots, no marketing words.
- **Where:** only `../cs-docs2` (branch `claude/docs2`). **Commit** after each file ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## What changed (verify each against the code before writing it)

- **Synth:** WT4 and FX4 Sounds (157 factory Sounds; the Psy FX level pass), FX3 the Psy FX face, the Psy FX optimisation, P3.4 Pro Filter Stage B+ (0.2.0), FM ghost curves, the Drive insert and track freeze if merged by then (check `git log`).
- **Engine and transport:** the final output guard (LABS §91), the real CPU readout (P3.6), the song's end (`lengthBeats`), playlist sections, lane mute and reorder, search and adaptive snap, the modulation recorder, the kick and bass fit lamp, export options and the release report (P3.3), pack MIDI patterns (P3.2).
- **Listening:** AL2 fingerprints and `studio identify`, AL3 the Ears window and `listen_live`.
- **Copilot:** the provider choice in the CLI and MCP with confirmation, two-round pricing, the desk's priced Ask key, the ledger's settle-to-usage fix.
- **Checks:** the keys gate and the faces check scripts.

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
