# Brief: a full documentation update (Sonnet, 2026-10-16)

You work in the clone `~/Desktop/codex/my_project/cs-docs` (branch `sonnet/docs-update`). Infer scope and act without asking; stop only on a real blocker. **Documentation only: change no code, test, config or generated JSON.**

## Goal

Every doc in `docs/**` and the project root (`README.md`, `index.md`, `HANDOFF.md`, `CLAUDE.md`, `LABS.md`, `architecture.mmd` with its `.svg`/`.png`) is **true of the code today, current, and consistent** with the others. A cold-started AI or an outside reviewer reading them must get an accurate picture. `CLAUDE.md` is updated **last**, from the updated docs.

## Where the project stands (from the coordinator, 2026-10-16; verify in git and code)

- DAW Wave 1 pushed (`6fe214f`, 2026-10-14). **DAW Wave 2 merged locally, not pushed**: plan `docs/synth/plans/daw-wave2-2026-10-15.md`; lanes A arranging (time ranges, `slice_range`/`clear_range`/`duplicate_range`/`insert_time`/`delete_time`), B audio onto the playlist (`place_audio`, `apps/server/src/conform.ts`, `desk/editors/bake.ts`), C hum into the roll (`desk/performance/voice*.ts`), D quality loop and templates (refusal counts, `pages/Synth/templates.ts`, `apps/server/src/templates.ts`); task L2 (`monitorAheadMs`, the Dev panel's Key to ear, LABS §126). Merge-gate fixes and the Grok review: `git log --oneline 6fe214f..HEAD`, `docs/reviews/grok-wave2-2026-10-16.md`.
- Open decision (do not resolve; record it as open in HANDOFF): sustained notes across a range cut are cut off (FL-like), against the "what plays is unchanged" claim. Deferred to Wave 2b: the slice tool also cuts an overlapping neighbour clip; Ctrl+B could grow the range over its copy (16 bars in 5 gestures instead of 10); the playlist does not scroll to a new track's lane; the loop start handle covers the ruler's first 11 px; an added instrument's face opens over the roll.
- Browser checks added in `~/pw`: `desk-wave2.mjs` (19/19), `desk-hum.mjs` (fake mic, 5/5), `desk-gestures.mjs` (journey gesture counts: J1 add Kick+Psy Bass 2, J2 draw 4 notes 5, J3 arrange 16 bars 18 the Wave 1 way and 10 with ranges); `~/pw/lib/glassbox.mjs` gained a gesture counter (`gesture`, `click`, `press`, `gestures`, `resetGestures`).
- Psy Bass VST: a separate local repo `../psy-bass` (Apache-2.0, no remote): Linux and Windows VST3/CLAP via clap-wrapper, bit-identical parity with EngineCore on 5 patterns, VST3 validator under Wine 46/47, loads in FL Studio; the face is the studio's own React face bundled by `packages/plugin-ui` (`npm run build:vst`, `vst/`, `src/vst/webview.ts`) over the protocol `docs/design/plugin-webview-protocol.md`, shown in choc's WebView2. Under Wine WebView2 starts and runs JS but never paints (tested 2026-10-16); a Windows 11 VM is being set up for the real check. Next milestone after the DAW waves: the Psy Bass VST (memory note).
- Wave 2b, then G06 ("Back to Insanity" by hand) are next.

## How

1. **Inventory** (no edits): list every doc, what it claims, and what is stale, wrong, duplicated or missing. Check claims against the code (`git ls-files`, grep, reading the files). Things often stale: file paths that moved, counts (tests, findings, LABS sections), phase or wave status, model ids, commands, "next" lists. Write the inventory to `docs/reviews/docs-audit-2026-10-16.md` and commit it.
2. **Fix, one doc or one family per commit**, highest-traffic first: `HANDOFF.md` (phase table, Next, Unverified, Decisions), `index.md`, `README.md` (setup, commands, CLI/MCP), `docs/synth/PLAN.md` and the plans index, `docs/workers/**` (guides, run logs: add rows only where a run happened; the Grok guide gets the 2026-10-16 Wave 2 review row: grok-4.7 medium, read-only plan mode, `--no-subagents --rules`, json, end_turn, 2 Major + 4 Minor, all confirmed in code, 4 fixed), `docs/co-planner/**`, `docs/glassbox/**`, `docs/design/**`, the rest.
3. **`architecture.mmd`**: add what is missing (the conform and template routes, the plugin-ui VST build and the webview protocol to the separate psy-bass plugin, the hum capture path) and remove what no longer exists; render with `node ~/pw/mermaid-render.mjs architecture.mmd` (writes `.svg` and `.png`); check the PNG renders (open it with the image reader).
4. **`LABS.md`**: it is a findings history: **never rewrite a finding**. Only fix broken cross-references and make sure its own index or section list (if any) reaches §126.
5. **`CLAUDE.md` last**: the "Read these" table (new docs: `docs/design/plugin-webview-protocol.md`, the Wave 2 plan, `docs/reviews/`), the LABS section list (through §126: §124 task L latency, §125 GPU smoke and Demucs rate, §126 task L2), the Layout paragraph (new files and folders: `apps/server/src/conform.ts`, `templates.ts`, `packages/plugin-ui/vst/` and `src/vst/`, `desk/editors/bake.ts`, `desk/performance/voice*.ts`, `pages/Synth/templates.ts`), the Environment section if anything changed (the Wine FL setup: `~/wine-fl` patched Wine 11.19, `~/wine-fl/fl-studio.sh`; the Windows 11 VM in progress). **Do not change the Rules section's meaning**; fix only facts, paths and names in it. Keep CLAUDE.md's length about the same: replace, don't pile on.

## Style (the user's house style; match the existing docs)

Plain, short sentences. Concrete names, paths, numbers. No marketing words, no "comprehensive/robust/seamless". Keep each doc's own structure unless it is broken. Dates absolute (2026-10-16).

## Non-negotiables

- Write only in `../cs-docs`, only documentation files (`*.md`, `architecture.*`). No code, no tests, no `surface-graph.json`, no `findings.json`.
- Never read or print `.env`, `~/.codex/auth.json`, `~/.ssh` or any key. No network. No sudo. No push. Never run generation scripts (they spend money).
- Commit after every finished step (author: the repo's git config; end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`).
- Report only what you checked. Mark anything you could not verify as "unverified" instead of guessing.

## Report (print at the end)

The commits; per doc, what changed in one line; what you found wrong but left (and why); claims you could not verify; anything that looks like a code bug (do not fix it). If you notice an emergent insight or third knowledge, list it for `docs/future/future-upgrades-emergent-insights.md` (do not add it yourself).
