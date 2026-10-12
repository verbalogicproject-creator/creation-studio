# Invariants

Tests run with `npx vitest run packages/glassbox packages/synth/test/surface-graph.test.ts packages/cli/test/surface-tools.test.ts`.

| Invariant | Test (file / test name) |
|---|---|
| Schema validates itself before any graph exists | `test/graph.test.ts` / refuses duplicate, unknown, empty and undirected acyclic contracts |
| Absence, dangling edges, self-loops, unknown types, endpoint mismatch and cycles fail declaration | `test/graph.test.ts` / refuses absence, dangling, self-loop, undeclared types, bad endpoints and cycles |
| Runtime declaration validates every string, tags array, line tuple, finite confidence, admission and plain-object extra before use | `test/graph.test.ts` / validates every runtime node and edge field before use |
| Merge is type/src/tgt; higher confidence wins; ties keep existing provenance | `test/graph.test.ts` / dedupes by type/src/tgt, keeps higher confidence and preserves the first tie |
| Six checks in dangling/types/endpoints/cycles/orphans/loops order; caller checks appended | `test/graph.test.ts` / emits all six integrity checks in fixed order, then caller checks |
| Caller errors prevent declaration | `test/graph.test.ts` / runs caller checks and refuses their errors |
| Reads default to admitted; direction and traversability apply; sorted traversal | `test/graph.test.ts` / reads admitted edges only and traverses in sorted hops with direction and nontraversable rules |
| Canonical keys/nodes/edges/tags; no clock or lossy JSON; relative sorted file hashes | `test/graph.test.ts` / canonicalises keys, node/edge order and tags without a clock; hashes sorted relative files |
| FTS terms are literal, Unicode and possessive-normalised | `test/retrieval.test.ts` / quotes and OR-joins literal Unicode terms, strips possessives and rejects syntax as syntax |
| FTS index has column weights, stable ties and admission filtering | `test/retrieval.test.ts` / weights name over content, breaks ties by id and excludes candidates |
| RRF k=60, labels, six decimals, score/id order | `test/retrieval.test.ts` / uses k=60, source labels, six decimals and score/id ties |
| Empty ranker weights reallocated, duplicate ids cannot boost a source | `test/retrieval.test.ts` / reallocates empty weights proportionally, dedupes list ids, and tolerates all empty |
| Exact admitted anchor or lexical coverage >=0.7; no inferred success from absence | `test/gates.test.ts` / accepts exact admitted anchors…; fails closed on absence… |
| Every explicit anchor resolves and some exist | `test/gates.test.ts` / requires positive resolved anchors… |
| Citations known AND packed; failed evidence withheld | `test/gates.test.ts` / cites must be both known and packed… |
| Two DAW builds identical, committed bytes current, no volatile keys, zero integrity errors | `../synth/test/surface-graph.test.ts` / rebuilds byte-identically twice… |
| DAW nodes match shared loader facts, slim library entries and exact LABS ranges/hashes | `../synth/test/surface-graph.test.ts` / has positive structure…; keeps presets/Sounds slim…; splits LABS… |
| Static acceptance agrees with actual Copilot validation (runtime fixtures) | `../synth/test/surface-graph.test.ts` / accepts mirrors validateProposal via runtime command fixtures (five tests) |
| No web imports; findings schema handles LABS/Copilot and requires evidence/admission | `../synth/test/surface-graph.test.ts` / does not import web code…; the findings schema accepts LABS and named Copilot sections… |
| CLI check, show and find inspect facts locally; unknown/empty results explicit | `../cli/test/surface-tools.test.ts` (all tests) |
| Findings retain all admissions, resolve about/source edges, and reject stale quotes/hashes | `../synth/test/surface-findings.test.ts` (all tests) |
| Song overlay is ephemeral, resolves instance_of, and matches SAG's id fixtures | `../synth/test/surface-overlay.test.ts` (all tests) |
| Sidechain retrieval is grounded; rejected facts never retrieve, candidates require opt-in, absent names clarify | `../synth/test/surface-retrieve.test.ts` (all tests) |
| Only admitted editable contracts pack; priority/rank trimming, byte accounting and two-part context fit | `../synth/test/surface-pack.test.ts` (all tests) |
| Clarification never calls chat; prompt/receipt repeat byte-identically; valid previews carry receipts | `../synth/test/copilot-grounding.test.ts` (all tests) |
| Command cites are derived, sorted and reflect sequential song identities | `../synth/test/surface-cite.test.ts` (all tests) |
| Invented identities get one repair then withhold; known unpacked contracts withhold; noop codes and finding refusals are explicit | `../synth/test/copilot-grounding.test.ts` (all tests) |
| Finding relocation uses unique exact quotes and preserves absent/ambiguous evidence | `../cli/test/surface-tools.test.ts` / relocates exact single/multiline quotes… |
