# kg-rag-cookbook review, 2026-10-12

Read-only review. The repo was shallow-read through a clone in /tmp (deleted afterwards). Nothing was run that calls a paid API; the builder and the pipeline were read, not executed. Line numbers refer to the master head (last commit 2026-09-09).

## What it is and where it lives

`kg-rag-cookbook` is two things in one repo. First, a framework of five authored `*.ngf.md` documents (manifest, boot, specs, methodology, cookbook) that formalise "KG-RAG specialist" building, plus a builder (`TS-kg-rag-of-kg-rag.py`, 1,590 lines) that turns about 30 of the user's other repos into a queryable graph and generates a handbook and a release spec from it. Second, `src/nlke_hybrid/`, a small Python package (about 1,400 lines) that runs hybrid retrieval over that graph and the repo's own text: BM25 + a bounded one-hop graph walk + dense vectors, fused with RRF, reranked, then optionally answered by a local model with checked citations.

- URL: https://github.com/verbalogicproject-creator/kg-rag-cookbook
- Visibility: public. Default branch master. No licence file; `pyproject.toml` says Apache-2.0 but GitHub reports none.
- Language: Python only (about 183 KB). 43 tracked files, 486 KB on disk.
- History: 11 commits, first 2026-08-01 ("Initial commit"), last 2026-09-09. GitHub created 2026-09-08, last push 2026-09-09. The commit dates and the GitHub dates differ because the repo was imported with history.
- Note on the name: the exact name exists. Siblings with overlapping purpose: `openai-cookbook-kg-rag`, `gemini-KG-RAG-coding-expert`, `kg-rag-development-design-harness`, `atlas-suite-plugin`, plus private `NLKE-kg-rag-pipeline` and `deterministic-kg-rag-framework`. I did not read those.

## How the pipeline works

### 1. Ingest and chunking (`src/nlke_hybrid/ingest.py`)

- Only the sources listed in `hybrid-rag.json` are read (`iter_source_files`, ingest.py:90-100). Only `.md .markdown .py .rst .txt`; secret-looking names are skipped (`is_secret_path`, config.py:73).
- Markdown is split at headings (ingest.py:36-55). Python is split by `ast` into top-level functions and classes, with a "module" remainder (ingest.py:58-76). Anything else is split by paragraph (ingest.py:79-87). Each piece is cut into windows of 512 whitespace-words with 64 overlap (`_bounded`, ingest.py:21-33; values from `hybrid-rag.json` retrieval block).
- Chunk identity: `sha256(document_id:ordinal:sha256(text))` (ingest.py:117-118). Every chunk keeps path, line range, title and symbol, so each result can point back to a file and lines.
- `cloud_eligible` is a per-source flag copied onto each chunk (ingest.py:123). The second declared source (a Termux download path) is `cloud_eligible: false`.

### 2. Fit to model budgets (`pipeline.py:53-108`)

Chunks are halved repeatedly until every configured embedding provider accepts the formatted text under its token limit. The docstring explains why it fits against all providers and not just the selected one: an earlier version made chunk ids depend on the command line, which deleted the other model's vectors and broke two evaluation ground-truth ids (commit "chunk identity was a function of the command line, not the corpus"). Ids are then re-minted per document in order (pipeline.py:100-107). Tested in `tests/test_chunk_identity_is_stable.py`.

### 3. Graph construction (two separate graphs)

- Estate graph, built by `TS-kg-rag-of-kg-rag.py build`. It imports an external engine, `kg_toolkit`, from a sibling repo (`import_engine`, builder:117-141) and builds nodes and edges into SQLite. The committed result `TS-kg-rag-of-kg-rag.db` has 1,260 nodes and 1,298 edges (I counted by SQL): 635 module, 529 card, 61 finding, 21 system, 7 dimension, 7 fusion_method, 6 doctrine_rule, 5 eval_harness, 5 ts_target; edges 1,205 contains, 61 governed_by, 18 depends_on, 9 translates_to, 8 contradicts, 6 measures, 5 supersedes, 2 implements. The count matches the release report.
- Schema/ontology: `build_schema` (builder:144-206) declares 11 node types and 10 edge types with allowed endpoint types, `acyclic` flags (depends_on, supersedes) and an undirected `contradicts`. Contradictions between fusion formulas are first-class nodes and edges on purpose (comment at builder:146-150).
- Doctrine: six fixed rules (`DOCTRINE`, builder:63ff: declaration, retrieval, measurement, authority, provenance, absence-is-not-a-result). Findings hang off them through `governed_by`.
- Curated layer: `curated/findings.yaml`, `nodes.yaml`, `doctrine-map.yaml`. Each finding has a claim, a status (ESTABLISHED / DIRECTIONAL / NOT_ESTABLISHED), `verified_here` true/false and an `evidence.source`; the loader enforces the source (README).
- The retrieval store loads this graph read-only through a `mode=ro` URI (`graph.py:9-30` in the file; the load in `EstateGraphAdapter.load`), flags dangling edges, and copies it into `graph_nodes` / `graph_edges` tables (`store.sync_graph`, store.py:142; schema store.py:14-58).

### 4. Index (`pipeline.py:110-144`, `store.py`)

SQLite holds sources, documents, chunks, an FTS5 table, embedding profiles, per-chunk vectors keyed by (chunk, profile) and index jobs. A profile's identity is its provider, model, dimensions, normalisation and prompt formatting (`models.py` `EmbeddingProfile.identity`), so vectors from different models or formats cannot be mixed. Indexing is resumable (`pending_chunks`, `index_jobs`); a failed provider returns an `incomplete` receipt instead of raising (pipeline.py:141-143).

### 5. Retrieval (`pipeline.py:158-244`)

1. Exact match on chunk id, symbol or path (`store.exact_rows`, store.py:214).
2. Lexical BM25 through the external `declared_core` package (`declared_core.py:81-88`).
3. Dense search per chosen provider: query embedded, brute-force cosine over all stored vectors for that profile with a tie-break on id (`store.dense_rows`, store.py:224-250). No ANN index.
4. Graph expansion: take the top seed chunks (max 10), find graph nodes whose name, qualname or file_path match, take every edge touching them, add the neighbour (or its chunk) as a candidate, capped at 50 (`graph.expand_one_hop`, graph.py:33-91 in the file). Output is ordered by edge id; `hop` is always 1.
5. Fusion: RRF with k=60 and weights lexical 1.0, graph 0.5, semantic 1.0 divided by the number of providers (pipeline.py:196-202, config in `hybrid-rag.json`), sorted by score then id (`declared_core.py:90-93`).
6. Rerank with a local BGE cross-encoder over the top 30 (pipeline.py:216-225). If it fails, the pipeline records the degradation and continues.
7. For an explicit path, symbol or chunk id query, exact hits are pinned first (pipeline.py:226-229).
8. At most 2 passages per document, 8 passages total, labelled P001... (pipeline.py:230-240).

Each result carries a receipt: ids, content hash, path, line range, per-signal scores, the graph edge that brought it in (`SearchResult.receipt`, models.py:62).

### 6. Generation (`pipeline.py:246-278`)

Passages are packed into a prompt only while the generator's token count plus the output reserve stays under the context limit; skipped ones are listed (pipeline.py:252-263). The system prompt says "answer only from supplied passages" with bracketed ids. The answer is parsed with a regex for `[P001, P002]`; if there are no citations or any cited id was not in the context, the status is `unresolved_citations` and the answer is withheld (pipeline.py:273-276). No passages means `insufficient_evidence`, not a guess (pipeline.py:267-268). Generator is a local Qwen 2.5 3B (temperature 0.2, top_p 0.8, top_k 20), with the settings echoed back in the receipt (providers.py:295).

### 7. Evaluation (`evaluation.py`)

Computes Recall@5/10, MRR@10, nDCG@10 and p50/p95 latency per mode (lexical, local, cloud, both), with graph and rerank switchable for ablations (evaluation.py:21-63). Result is `qualified` only if there are at least 20 queries marked `independent: true`, no failures, and no degraded component (evaluation.py:78-85); otherwise `NOT_ESTABLISHED` with a reason. Degradation entries from search are carried into the report (evaluation.py:55-56) after a bug where a dead reranker produced numbers that looked valid.

## What makes it deterministic and glassbox

Deterministic (observed in code):
- The graph builder uses `ast`, `re` and arithmetic, no model, no clock (docstring, builder:1-45). All traversals are sorted.
- `check` rebuilds the graph into a temp file and compares a canonical dump that leaves out the storage engine's `created_at` column (`dump`, builder:813-840; `check` branch from builder:1535). Then it verifies every `[[node:...]]` anchor in the generated handbook and release spec resolves, authored-card content hashes match (`stamp_card_hashes`, builder:1410) and the generated documents are current. `assert_positive` (builder:789) fails a build that finds zero nodes, edges, systems or modules ("absence is not a result").
- Retrieval ordering is stable: sorted by score then id at fusion, dense scoring, graph expansion and rerank (pipeline.py:223, store.py:250, graph.py).
- The external BM25/RRF library is pinned by git revision and a tree hash of its `.py` files, and the adapter refuses a copy that differs (`declared_core.py:30-46`, pins in `hybrid-rag.json`).
- Chunk ids are content-derived, not run-derived.

Not fully deterministic: embeddings, rerank scores and generation come from local HTTP models; temperature 0.2 is not zero and no seed is set. Reproducibility of those depends on the model builds, which the profile identity records but does not pin by hash.

Inspectable and traceable:
- Every result has path and line range, content hash, per-signal scores and the graph edge (type, confidence, seed rank) behind it.
- Every claim in the generated handbook carries a node anchor checked against the database.
- Degradation is reported, never hidden (`degraded`, `degradation`); `check` reports `vacuous` for a check it could not run (pipeline.py:310).
- Findings are labelled by evidence level and say whether this builder re-ran them (`verified_here`).

## Connections to the user's other work

Shown in the repo:
- `glassbox-os` is named as the "upstream authority": a source-of-truth document `eyals-complete-rag-source-of-truth-20260702.ngf.md` and the "named-attribute invariant" (MANIFEST.ngf.md:20, 121-122; BOOT.ngf.md:118). The Manifest's law L3 "interpretability over opacity" and L4 "honest hedges are load-bearing" are the glassbox idea in doctrine form.
- The user's declaration style (`.ngf.md` cards with content hashes, `ai_card` frontmatter, "declare before you emit" L1) is the same family as SAG's declared surface. The `provenance` and `absence-is-not-a-result` doctrine rules mirror what the Creation Studio rules say about gates that must assert something positive.
- `AGENTS.md` ends with an "In the Loop" native Codex team block, so it was edited with the user's Codex workflow.

Inferences (not shown in the repo):
- A grep for "memory log", "console director", "journey", "SAG", "Creation Studio" and "Background Studio" in the repo found no mention except the glassbox-os references above and "SAG" substrings in generated text from other repos. I could not find the Manual Memory Log, Console Director/journeys, SAG-synth or Creation Studio in this code. The link is by idea only: this repo is the retrieval side (what to read), SAG and the journey console are the runtime side (what the live system declares and reports).
- The `NLKE-sqlite3-sag` repo description in the user's list ("append-only, tamper-evident journal... SHA-256 hash chain") suggests SAG's name was used earlier for a different thing than the current minted-identity/live-geometry SAG. Inference only; not read.

## Strengths

- Every non-trivial design choice has a logged failure behind it (commit messages and docstrings: chunk identity, degraded evaluation, non-portable install). The history is short but honest.
- The qualification gate really says `NOT_ESTABLISHED`: `eval-queries.json` holds 20 queries drafted by Claude with `independent: false` on all of them, and its `_note` says so. The release report states retrieval quality is not qualified.
- Clean separation: the retrieval graph is read-only to the retriever; models are behind small abstract interfaces (`models.py:72-101`); a failing provider degrades instead of silently emptying results.
- Tests are meaningful for structure (six test files, 43 to 135 lines each) including one that fails if an absolute machine path returns to the config.

## Gaps and unfinished parts

- Not portable as shipped. `hybrid-rag.json` points one source at `/storage/emulated/0/Download/...` (a Termux path), and the estate builder needs a private sibling `kg_toolkit` and `declared_core`, and `sources.json` roots include another Termux path. Without those, `build` exits at `import_engine` (builder:117-141) and the pipeline's `doctor` and `check` raise `IdentityError`. I did not run either.
- No licence file despite `Apache-2.0` in `pyproject.toml`; some estate packages in `sources.json` are `NONE` or `PROPRIETARY`.
- Retrieval quality is unmeasured: no independent blind queries, so no reported Recall/MRR/nDCG. The Gemini cloud index is incomplete (429 after 90 chunks, release report).
- Graph use is shallow: one hop only, no edge-type weighting, no path explanation beyond the single edge; matching graph nodes to chunks is by name/path string equality or `LIKE` (graph.py:36-41 in the file), which can miss or over-match.
- Dense search is a full scan with numpy; fine at about 1,000 chunks, not beyond a few tens of thousands.
- The node-type "module" graph is about files, not behaviours: the estate graph describes repositories and cards, not a running system.
- Generation is a 3B model with a 4,096 token context; the citation check proves a cited id existed in context, not that the sentence is supported by it.
- Generated and authored docs are heavy (about 1,900 lines of Markdown); `declarations-clarification-correction.md` and the .ngf.md set are read-first for AI sessions, which costs tokens.

## Concrete ways it could serve Creation Studio

Creation Studio already has what this repo has to build by hand: a declared surface (module specs, ports, `spec.ts`), content-addressed parts, a command log and LABS.md findings.

1. Declared-surface graph for the local Copilot. Nodes: modules, parameters (ports), Sounds, presets, commands, windows (from `registry.ts`), LABS sections. Edges: `has_port`, `can_connect` (from the converter rules), `governed_by` (LABS finding), `supersedes`. Needed: an extractor in `packages/synth` or a script that reads `spec.ts`, `layouts`, module descriptors and `command_schema`, and emits the same SQLite shape (nodes, edges with types and confidence). Fully deterministic, no model; a `check` that rebuilds and compares fits the existing gates.
2. LABS findings as cards. LABS.md §1-§69 are already falsifiable claims with sources. A `finding` node per section with `status` (OBSERVED / DIRECTIONAL / NOT_ESTABLISHED) and `verified_here` would let the Copilot answer "why does X behave like this" and refuse unestablished claims. Needed: a pass that splits LABS.md by heading (the repo's `_markdown_chunks` approach works as is) and a hand-written status for each.
3. Retrieval for the Copilot's prompt. `copilot_propose` could be fed passages with citation ids and line ranges rather than whole files. Needed: port `ingest.py`, `store.py` (FTS5 plus vectors) and the RRF/graph step to TypeScript or call the Python package as a helper process; BM25 alone (lexical mode) already works with no embedding server and costs nothing.
4. Citation gate on proposals. The "answer withheld if it cites an id not in context" rule maps onto Copilot commands: reject a proposed command whose target address is not in the declared surface. Creation Studio already validates commands (`validate.ts`); the missing piece is requiring each proposal to name the surface nodes it relied on.
5. Evaluation that can say NOT_ESTABLISHED. Use `evaluate` as a template for Copilot quality: queries with expected node ids, an independence flag, degradation counted as failure. Needed: 20 or more queries authored by the user, not by Claude, otherwise the gate stays unmet, as it does here.
6. Journey console as a retrieval signal. Journey reports (note, cc, gesture, cable, ...) could become `event` nodes linked to the modules they touched, so "what happened to this cable" retrieves the journey plus its module spec. Inference: depends on journey report format, which this repo does not know.

Costs and cautions: embeddings need a local server (EmbeddingGemma on port 8145 in this repo's config) or a Gemini key; cloud embedding spends and must follow the "never spend without the user's click" rule. Start with lexical + graph, which need neither. Licence: this repo has none, so copy ideas, not code, unless the user adds Apache-2.0.

## Verified vs not verified

Verified by reading or counting:
- Repo exists, public, 11 commits from 2026-08-01 to 2026-09-09, Python only, no GitHub-detected licence.
- Pipeline stages and line cites above, from the source.
- Node and edge counts of the committed graph, by SQL query of `TS-kg-rag-of-kg-rag.db`.
- All 20 eval queries are `independent: false`; the release report says retrieval quality is not qualified.

Not verified:
- That `build`, `check`, `index`, `search`, `ask` or the tests run; they need private sibling repos, Termux paths and local model servers, and were not executed.
- That the committed graph rebuilds byte-identically (the `check` claim).
- Claims in the release report about live services and the 1,260/1,298 import beyond the SQL counts.
- Any retrieval quality number (none exist).
- Contents of `curated/*.yaml` beyond the header, the other `*.ngf.md` documents beyond the manifest, and the sibling repos.
- Any real link to the Memory Log, Console Director, SAG-synth or Creation Studio (none found in the code or docs).
