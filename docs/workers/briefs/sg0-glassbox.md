# Task: SG0, the glassbox core and the DAW surface graph. Sol `high`, clone `../cs-glassbox`

Implementation worker on Creation Studio. Work only in `../cs-glassbox` (branch `codex/glassbox`). Codex can't commit: list commits ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push. Never stop for one gap. Report only to the `-o` file.

**The plan:** `docs/workers/briefs/sg-plan.md` (Architecture, node and edge tables, SG0 row). Read it first.

**Reuse the user's own designs (all Apache-2.0 or MIT now: port with attribution in a NOTICE and comments):** read with `gh api -H "Accept: application/vnd.github.raw" repos/verbalogicproject-creator/<repo>/contents/<path>`:
- `NLKE_kg_toolkit`: `kg_toolkit/schema.py` (NodeType, EdgeType with source/target types, directed, acyclic; KGSchema self-validation 323-350), `store.py` (merge: higher confidence wins, tie keeps existing), `integrity.py` (six checks in fixed order; Issue shape), `manager.py` (sorted traversal). Lessons: no `created_at` in content; hash copied files over sorted relative paths.
- `NLKE-kg-rag-pipeline/kg_rag_pipeline/declare.py:124-197` (strict declare: refuse no edges, dangling, self-loops; dedupe).
- `kg-rag-cookbook/TS-kg-rag-of-kg-rag.py` (`dump` 813-842 canonical sorted dump; `assert_positive` 789-810 "absence is not a result"; `verify_anchors` 1077-1092; `DOCTRINE` 63-97).
- `hybrid-graph-memory` (TypeScript, MIT): `src/core/database.ts` relations origin/admission columns (357-403) and admitted-only reads.

## Build

1. `packages/glassbox` (`@creation-studio/glassbox`, no dependencies, `node:sqlite` only where needed; package.json like `packages/director`): `schema.ts`, `graph.ts` (`declare()` strict), `integrity.ts` (six checks plus caller checks; fixed order; `Issue{check,severity,message,subject,detail}`), `canonical.ts` (sorted, stable JSON, no clock), `fts.ts` (sanitise: quote terms, OR-join, strip possessives; Unicode letters, not ASCII only), `index-sqlite.ts` (in-memory FTS5 with column weights), `rrf.ts` (weighted, k=60, labels, empty-list weight reallocation, `(-score,id)` tie-break, scores rounded to 6 decimals), `evidence.ts` and `citations.ts` (signatures and tests now; SG2/SG3 use them). `README.md` with Credits, `NOTICE`, `INVARIANTS.md` (invariant → test).
2. `packages/synth/src/node/surface/schema.ts` and `extract.ts`: the DAW node and edge types from the plan, built only from `packages/synth/src/node/agent.ts` (`listModules`, `moduleInfo`, `commandCatalog`), `node/presets.ts` (`factoryPresets`, `factorySounds`; id and name only), `COPILOT_OPS` (`node/copilot.ts`), LABS.md split on `## N.` (labs nodes with line range and content hash). Never import `apps/web` code, `desk/catalog.ts` or `faces.tsx`. Never store `cpu` or any timestamp. `accepts` edges mirror `validateProposal`'s rules; add a test that they agree on fixtures. Leave findings, window, command and plate nodes for SG1 and SG4 (empty `findings.json` with its schema).
3. `packages/synth/surface-graph.json` committed; a drift test (`UPDATE_SURFACE_GRAPH=1` rewrites; byte compare; no `cpu`/`timestamp`/`generatedAt`; two builds identical; 0 integrity errors). Structural tests only, never pinned counts.
4. CLI `studio surface check | show <id> | find <words>` in a new `packages/cli/src/surface-tools.ts`, one registration line.

Rules: never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never change `copilot.ts` behaviour (SG2 does).

Gates: `npm run typecheck`, `npx vitest run packages/glassbox packages/synth/test/surface-graph.test.ts packages/synth/test/copilot.test.ts packages/cli/test`, `npm run build`. Never the whole suite or `flock`; no process left running.

Report: parts 1-4 Done/Blocked; commits; node and edge counts by type; what you ported from which file; `path:line`.
