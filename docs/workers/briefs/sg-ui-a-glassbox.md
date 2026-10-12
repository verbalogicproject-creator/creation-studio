# Task: SG-UI-a, the Glassbox window from the approved design. Sol `high`, clone `../cs-sgui-a`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand, a desk of floating windows). **The design is approved by the user:** `docs/design/glassbox/graph.html` (+ `glassbox.css`, `glassbox.js`, `NOTES.md`). Build it as a real desk window, faithful to the mockup.
- **Where:** only `../cs-sgui-a` (branch `codex/sgui-a`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists

- The graph: `packages/synth/surface-graph.json` via `loadSurfaceGraph()`; retrieval `retrieve(graph, request, { song, includeCandidates, context })` → hits with signals (exact, text, graph, context) and rank; integrity `checkSurfaceGraph()`; LABS excerpts read lazily and hash-verified (`packages/synth/src/node/surface/evidence.ts`). These are Node-only (SQLite FTS): the page reads them **through the server**.
- Desk windows: `apps/web/src/desk/registry.ts` (window types, menus), bodies in `apps/web/src/desk/windows/*.tsx` registered with `registerBody`, SAG ids (`apps/web/src/desk/sag/ids.ts`; a new window joins `AGENT_SAFE_WINDOWS` in `sag/windows.ts` and the declared surface `public/sag-surface.json`, regenerated with `UPDATE_SAG_SURFACE=1`), director journeys (`apps/web/src/debug/director.ts`).

## The task

1. **Routes** (new `apps/server/src/surface.ts`, mounted under `/api` behind the existing guards, GET only, no spend, no network): `GET /api/surface/search?q=&candidates=0|1&song=<id>` (hits with receipts, the song overlay when `song` is given), `GET /api/surface/node/:id?candidates=0|1` (the node, its edges grouped by type and direction, admission and confidence, source path, lines and hash; a LABS or finding node includes its verified excerpt or `stale: true`), `GET /api/surface/integrity` (errors then warnings with subjects). zod-checked queries; ids ≤ 240 chars.
2. **The window `glassbox`** ("Glassbox", Windows menu; SAG id `w:glassbox`; agent-safe: it reads only local routes): the search field with results showing receipts (exact, text, one hop, context, rank); the node page (title with its status shape for findings, id, source and hash, summary, the one-hop drawing in arcs by edge type, edges grouped with admitted vs candidate dashed at 0.6); Admitted / With candidates; Node / Integrity views. Port the mockup's SVG layout and the status shapes; desk tokens only (no hard-coded colours: the wording and token gates in `apps/web/src/desk/wording.test.ts`), no native select, no middle dots.
3. **The fact chip and status shape as shared parts** in `apps/web/src/desk/glassbox/` (`FactChip.tsx`, `StatusMark.tsx`): the Copilot (SG-UI-c) and the findings review (SG-UI-b, a parallel Sonnet lane, which imports them from your files: create them **first** and keep their props as in the mockup: `FactChip({ id, name, status?, missing?, hideType?, onOpen? })`, `StatusMark({ status })`).
4. **Opening a node from anywhere:** `openGlassbox(nodeId)` (workspace opener) so a chip click elsewhere opens this window on that node.
5. **Journeys:** a search and a node open are `command` journeys with stages `query` and `render`.
6. **Tests** (react-dom/server renders and pure helpers, as in `apps/web/src/desk/**/*.test.tsx`): the routes' arguments and GET-only; the window renders results with receipts, the node page groups edges, candidates hidden by default, the integrity view lists errors first; the chip and mark render all five statuses; the wording gate passes.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `packages/synth/src/node/copilot.ts`, `surface/{gate,cite}.ts` (SG3 is working there); never import `apps/web` from `packages/*`; no network, no spend. Regenerate `sag-surface.json` once at the end.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk apps/server/test packages/synth/test/surface-*.test.ts`; `npm run build`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–6: Done, Blocked or Cancelled; where the build departs from the mockup and why; Chrome checks for the coordinator; the commits; `path:line` cites.
