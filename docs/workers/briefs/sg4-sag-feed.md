# Task: SG4, the SAG feed: the desk's declared surface joins the graph, and the Copilot can be told what the user is looking at. Sol `medium`, clone `../cs-sg4`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/workers/briefs/sg-plan.md` (Track SG), LABS §76 (SAG) and §77 (SG0).
- **Where:** only `../cs-sg4` (branch `codex/sg4`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists (merged on master)

- SAG: `apps/web/public/sag-surface.json` (25 windows, 43 commands, 31 modules, 626 parameters; each entry has `id`, words, placement/plate), ids from `apps/web/src/desk/sag/ids.ts`, `knownIdentity` in `known.ts`, ranking in `find.ts` (`findControls`), fixtures in `geometry-fixtures.ts`.
- The surface graph: `packages/synth/src/node/surface/{schema,extract}.ts` (node types already include `window`, `command`, `plate`; edges `has_plate`, `on_plate`, `opens`), the artifact `packages/synth/surface-graph.json` (`UPDATE_SURFACE_GRAPH=1`).
- The server's Copilot route: `CopilotBody` in `apps/server/src/local.ts:12` (zod, `.strict()`).

## The task

1. **`surface/sag.ts`** (one call from `extract.ts`): read `apps/web/public/sag-surface.json` **as data** (`readFileSync`; never import `apps/web` code). Nodes `window::<type>`, `command::<id>`, `plate::<module>/<plate>`; edges `on_plate` (param → plate), `has_plate` (module → plate), `opens` (command → window where the surface says so). SAG `words` become the nodes' `tags` (aliases for retrieval). The node's `extra.sagId` holds the SAG id (or its pattern for song-dependent ids).
2. **Drift:** the graph's drift test fails when `sag-surface.json` changes without a regenerated graph, and its message names both `UPDATE_SAG_SURFACE=1` and `UPDATE_SURFACE_GRAPH=1`, in that order.
3. **Agreement test:** for every id in SAG's fixtures that `knownIdentity` accepts, the graph resolves a node (directly, or through the param/window pattern); for an id it refuses, the graph resolves none.
4. **Context, transport only:** `CopilotBody` gains optional `context: { focusedWindow?: string; openWindows?: string[]; selection?: string[] }` (SAG ids, each ≤ 240 chars, ≤ 40 entries; still `.strict()`). Export a `CopilotContext` type from a new `packages/synth/src/node/surface/context.ts` with a pure `contextSeeds(graph, context) → string[]` (the node ids those SAG ids name, for SG2's retrieval to seed). The route passes `context` along but **does not change `copilot.ts`** (SG2 owns it; the coordinator wires the seeds on merge). The desk Copilot window (`apps/web/src/desk/copilot/model.ts`, `windows/copilot.tsx`) sends `context` from the workspace's open and focused windows (`apps/web/src/desk/workspace.ts`), as SAG ids (`w:<type>`).
5. **Tests:** structural only (no pinned counts): SAG nodes and edges exist and resolve; the agreement test; the zod schema refuses unknown keys, long ids and >40 entries; `contextSeeds` maps a focused plugin window to its module.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `copilot.ts`, `surface/retrieve.ts|pack.ts|gate.ts|overlay.ts|findings.ts` (SG2's); never import `apps/web` from `packages/*`; no spend, no network. Regenerate the artifact with `UPDATE_SURFACE_GRAPH=1` once at the end.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/synth/test/surface-graph.test.ts apps/server/test apps/web/src/desk/sag packages/glassbox`; your new tests; `node --import tsx packages/cli/src/index.ts surface check` (0 errors). Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; the commits; node and edge counts by type for the SAG part; `path:line` cites.
