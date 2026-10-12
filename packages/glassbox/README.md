# Glassbox

`@creation-studio/glassbox` is a dependency-free declared graph core. No model,
clock, network, filesystem store or spending route. Node 22 is required for the
optional in-memory FTS5 index. The core export never imports `node:sqlite`;
Node consumers import `@creation-studio/glassbox/sqlite` explicitly.

## Contracts

- `new KGSchema({name, nodeTypes, edgeTypes})` validates names, uniqueness and
  endpoint contracts. Edge defaults: directed, traversable, not acyclic.
- `declare(schema, nodes, edges, checks?)` requires positive node/edge content,
  refuses dangling edges, self-loops, unknown types, bad endpoint types, cycles
  in acyclic relations, malformed provenance and caller errors. Nodes use
  `type::qualname`. Identical repeated nodes dedupe; conflicting nodes fail.
  Edges dedupe on `(type, src, tgt)`; higher confidence wins, a tie preserves
  the first edge and all its provenance. Undirected pairs normalise first.
- Nodes carry `{id,type,qualname,name,file_path,lines,summary,tags,extra,
  source_hash,admission}`. Lines are inclusive and one-based. Edges carry
  `{type,src,tgt,confidence,origin,admission,extra}`. Declare callers explicitly
  choose admission; regex discoveries use 0.6 / candidate, declarations use
  1.0 / admitted. Rejected/quarantined facts are never retrieval evidence.
- `integrity(graph, schema, callerChecks?)` returns
  `Issue{check,severity,message,subject,detail}` in the fixed order dangling,
  undeclared_types, endpoint_types, cycles, orphans, self_loops, then caller
  checks in supplied order. The first four are errors; the last two warnings.
  Integrity inspects all facts, including candidates. Declare refuses loops
  even though the inspection reports them as warnings.
- `edgesOf(graph,id,includeCandidates=false)` reads admitted facts;
  `traverse(graph,schema,start,maxHops=1,includeCandidates=false)` is sorted
  breadth-first traversal, outward for directed relations and both ways for
  undirected ones. Nontraversable edges remain inspectable, never walked.
- `canonicalDump` sorts nodes, edge tuples, tags and nested object keys. Other
  payload arrays retain their meaningful order. `stableJson` refuses volatile
  keys (`cpu`, `timestamp`, `generatedAt`, `created_at`, `createdAt`, `updatedAt`)
  and non-JSON values. `contentHash` is SHA-256; `treeHash` hashes sorted unique
  relative-path/content-digest pairs. No upstream implementation was vendored.
- `sanitiseFts` normalises Unicode, strips possessives, quotes every term and
  OR-joins them. MATCH syntax from the caller cannot become query syntax.
  `SqliteIndex` uses name/summary/tags/content weights 8/3/5/1, explicit binary
  id ties and admitted documents only. Always close it with `try/finally`.
- `rrf([{label,weight,ids}], k=60)` preserves one-based rank, dedupes within
  lists, reallocates empty weights proportionally to nonempty positive weights,
  returns labelled signals and six-decimal scores, sorted by `(-score,id)`.
  All empty or zero-weight lists return no hits.

## SG2 / SG3 gate interfaces

`evidenceGate({query,candidates,anchorIds?,threshold?})` takes candidates
`{id,text,admission}` and explicit anchors resolved by the caller. A present
anchor must be in the admitted candidates. Otherwise the union of admitted
candidate tokens must cover at least 0.7 of the unique query terms. Empty
queries/evidence cannot pass. Missing anchors fail closed even when lexical
coverage is high. The result is `{ok,reason,coverage,anchors,missing,candidates}`;
candidate ids remain available for a clarification, never as evidence. SG2 can
preselect meaningful request terms before invoking this generic gate.

`verifyAnchors(text,knownIds)` checks `[[node:…]]` references; zero anchors is
not a successful verification.

`citationGate({cites,knownIds,packedIds,evidenceAccepted})` returns
`{status,cites,unresolved,unpacked}`. Both resolution and packing are required.
No packed evidence yields `insufficient_evidence`; absent/missing/unpacked
citations yield `unresolved_citations`; otherwise `ok`. SG3 derives `cites`
from the commands rather than trusting the model. Resolution/packing does not
prove a claim true or authorise applying an edit.

## DAW consumer

`@creation-studio/synth/surface` builds the graph from the shared Node loaders,
command catalogue, Copilot op flags and numbered LABS sections. It reads no web
implementation. Module/parameter/port hashes cover the projected semantic
loader facts; changing a measured descriptor CPU value does not change them.
LABS hashes cover exact section content, including authored dates and findings.
Preset/Sound nodes keep only id/name and their declared module edge; they do
not carry parameter values, samples, creation dates or inserted patch data.

`accepts` mirrors only the Copilot's category and key-port conditions. Removing
or moving in an instrument patch accepts effects/utilities; setting a non-null
key needs a key input, clearing it does not. Editable/cablable caps live on
parameter nodes. Cable `add` accepts a modulator category only when its source
kind is modulator; controls, notes and shapes carry no static module-category
requirement. Song owners, versions, ranges, structural data and graph
cycles remain the command validator's responsibility. `set_pad_output`, bus,
send and output operations have no static module/category acceptance rule.

Regenerate deliberately:

```sh
UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts
npm run studio -- surface check
npm run studio -- surface show module::comp
npm run studio -- surface find sidechain compressor
```

Reviewed findings are sourced nodes, including candidate and rejected records.
Quote ranges and hashes are checked as `stale_evidence`; Copilot sources join a
`file` node. Windows, commands and plates await SG4.

SG2's DAW `retrieve(graph, request, {song?, includeCandidates?})` returns small
receipted hits with one-based exact/text/graph ranks (0 means absent) and a
weighted RRF score in `rank`. It queries name/summary/tags/claims through FTS5,
resolves whole names and ids, and reads a single incident neighbourhood over
traversable relations. No section bodies or rejected facts enter retrieval.
Candidates are indexed only when explicitly requested for Glassbox inspection;
the evidence gate and Copilot packing still require admitted facts. A fallback
candidate list has zero signal ranks and cannot manufacture evidence.

The request's song overlay is ephemeral: track owners use the shared address
mint, module instances carry SAG plugin-window ids, and parameter instances
carry SAG parameter ids inside the graph's `type::qualname` wrapper. The mint
is pinned to SAG's fixtures without importing web code into a package.

`pack(hits, {tokens, graph, song?, request, rules})` receives explicit context
with its budget so each public Hit remains serialisable without graph payloads.
Rules/request are mandatory, followed by touched tracks (plus the rest's
identity list), modules with retrieved editable parameter contracts and ports,
admitted finding claims/status/anchors, then runtime-derived operation shapes.
Each part drops its lowest RRF ranks first. Token estimates are exactly
characters / 3, including separators. A budget smaller than mandatory context
is refused by `propose` before chat. Proposal receipts carry hits, part sizes,
packed ids and dropped ids. SG3 will derive command cites; the model emits none.

## Credits

Eyal Nof's Apache-2.0 **NLKE_kg_toolkit**, **NLKE-kg-rag-pipeline**,
**NLKE-declared_core** and **kg-rag-cookbook**, and MIT **hybrid-graph-memory**.
The cookbook and hybrid-memory files were read through the GitHub connector
after `gh api` failed with restricted network access. Toolkit, strict-declare
and declared-core reads were unavailable (connector 404); their specified
contracts were implemented from the SG0 brief. Exact upstream fidelity,
particularly the toolkit's six-check ordering, is unverified. See [NOTICE](NOTICE)
for files, changes, licences and the retained MIT text, and
[INVARIANTS.md](INVARIANTS.md) for each test contract.
