# Task: SG2, retrieval and packing for the Copilot: only relevant, receipted facts go into its prompt. Sol `high`, clone `../cs-sg2`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/workers/briefs/sg-plan.md` (Track SG), `packages/glassbox/README.md` + `INVARIANTS.md`, LABS §77 and `docs/design/glassbox/copilot.html` (the receipt you produce is drawn there: open it in your head, not a browser).
- **Where:** only `../cs-sg2` (branch `codex/sg2`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists (merged on master, use it)

- `@creation-studio/glassbox`: `rrf(sources: RankedSource[], k = 60): FusedHit[]` (`RankedSource = { label, weight, ids }`, hits carry per-signal ranks), `sanitiseFts`/`queryTerms`, the in-memory FTS5 index (`index-sqlite.ts`), `evidenceGate({ query, candidates, anchorIds, threshold = 0.7 })`, `citationGate(...)` (SG3 uses it; you don't), canonical JSON.
- `packages/synth/src/node/surface/`: `schema.ts`, `extract.ts` (`extractSurfaceGraph()`, `loadSurfaceGraph()`, `surfaceChecks`), `findings.json` (39 findings: **34 `admitted`**, 3 `candidate`, 2 `rejected`; shape in `findings.schema.json`), `packages/synth/surface-graph.json` (drift-gated, `UPDATE_SURFACE_GRAPH=1`).
- `packages/synth/src/node/copilot.ts`: `buildCopilotPrompt(song, request)` (line 97: word matching picks modules; whole catalogue fallback), `propose(song, request, chat)` (line 194; a 3800-character estimate and a 7,900-token limit), `validateProposal`, `sidechainProblem`. `packages/synth/test/copilot.test.ts` must stay green.

## The task

1. **Findings into the graph** (new `surface/findings.ts`, one call from `extract.ts`): every finding becomes a `finding::<id>` node (claim as summary, status, verified_here, admission in `extra`; source hash of its quote's lines); edges `about` (to each `about` id; an id that doesn't resolve is an integrity error), `sourced_from` (`labs::<section>` for LABS; for `packages/synth/src/node/copilot.ts` sources add a `file` node type `file::<path>` and allow it in `schema.ts` as a `sourced_from` target). Rejected findings stay in the graph (the record) but are never retrievable. Candidate findings are retrievable only with `{ includeCandidates: true }` (Glassbox), never by the Copilot. Add the DAW check `stale_evidence`: the quote is no longer on its lines.
2. **`surface/retrieve.ts`**: `retrieve(graph, request, { song?, includeCandidates? }) → { hits: Hit[], evidence: EvidenceResult }` where a `Hit` is `{ id, name, type, signals: { exact, text, graph }, rank, admitted }`. Three ranked sources fused by `rrf`: **exact** (ids, names and song track names that appear in the request; "bass" names the Bass track, whose modules then count), **text** (FTS5 over name, summary, tags, claims), **graph** (one hop over admitted, traversable edges from the exact and text seeds). Deterministic: ties by id; no clock, no randomness.
3. **`surface/overlay.ts`**: the song as nodes for this request only, never written to the artifact: tracks, their nodes as `instance_of` the module, using SAG's id format (`apps/web/src/desk/sag/ids.ts`, read it, do not import `apps/web` from `packages/synth`: copy the tiny format with a comment and a test that pins it to SAG's fixtures).
4. **`surface/pack.ts`**: `pack(hits, budget) → { text, packedIds, parts: { rules, song, modules, findings, ops, request } (token counts), dropped }`. Budget order: rules and the request always; then the song summary (only the tracks the request touches plus a one-line list of the rest); then modules (only their editable params: name, min, max, default, cablable); then findings (claim + status + `[[finding::id]]`); then op shapes. Token count = characters / 3 (the same estimate `propose` uses; SG5 measures the real one). Over budget → drop the lowest rank first and list it in `dropped`.
5. **`surface/gate.ts`** + the change to `buildCopilotPrompt`: before any model call, `evidenceGate` on the request against retrieved candidates. No exact anchor and coverage < 0.7 → return a **clarify** result `{ problem, kind: "clarify", candidates: Hit[] (top 3) }` and never call the model. Otherwise build the prompt from `pack` and return the receipt `{ hits, parts, packedIds, dropped }` with the proposal (add `receipt?` to `CopilotResult`; keep every existing field). `propose` keeps its budget check, now on the packed size.
6. **Tests** (fixtures on `psyTemplate()`, structural, no pinned counts): "sidechain the bass from the kick" retrieves `module::comp`, `port::comp/key` and `finding::sidechain-backwards-passes-validator` and packs them; "make the wobble faster" gives clarify with candidates and no model call (a chat stub that throws); a two-part request fits the budget; prompt and receipt byte-identical across two runs; rejected findings are never retrieved; candidates only with the flag; `copilot.test.ts` green.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never import `apps/web` from `packages/*`; the model writes no cites (SG3 derives them); no network, no model, no spend. Regenerate the artifact with `UPDATE_SURFACE_GRAPH=1` once at the end and say so.

## Gates

`npm run typecheck`; `npx vitest run packages/glassbox packages/synth/test/surface-graph.test.ts packages/synth/test/findings.test.ts packages/synth/test/copilot.test.ts packages/cli/test`; your new tests; `node --import tsx packages/cli/src/index.ts surface check` (0 errors). Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–6: Done, Blocked or Cancelled; the commits; one receipt printed for the sidechain request (parts and packed ids); `path:line` cites.
