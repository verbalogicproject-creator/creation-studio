# Track SG: the glassbox surface graph and the grounded Copilot (added 2026-10-12)

## Context

The local Copilot (`packages/synth/src/node/copilot.ts`, Qwen3.5-9B, 8k context) guesses which modules matter by word matching, sends a catalogue of all 31 modules, and already uses about 7,000 of its 7,900-token budget on a two-part request. It is validated after the fact (`validateProposal`, `sidechainProblem`), but nothing grounds it in declared facts, cites them, or refuses when the evidence is thin. The user has built exactly that machinery before, as "glassbox architecture": the deterministic KG-RAG pipeline (`kg-rag-cookbook` with `NLKE_kg_toolkit`, `NLKE-declared_core`, `NLKE-kg-rag-pipeline`, `glassbox-os`), `hybrid-graph-memory`, `reasoning-graph` and the GraphAgent-v1 envelope. Reviews: `docs/reviews/kg-rag-cookbook-2026-10-12.md`, memory `kg-rag-pipeline`. None of the user's repos has a working custom MoE or learned router, so there is nothing to integrate on that front; intent routing stays model-free.

**Outcome:** a deterministic graph of the DAW's declared facts, built with no model and no clock and drift-gated. It (1) packs only relevant, receipted facts into the Copilot's prompt, (2) refuses or asks before the model runs when the request names nothing that exists, and (3) withholds proposals that name things not in the graph. SAG (merging from `../cs-sag`) later feeds live identity. This is the next step of the **L track** (how-it-works §7.12), integrated into the existing order of work. It needs no change to `schema/**`, `commands.ts` or `validate.ts`, and it works when the local model is off.

## Architecture

- **`packages/glassbox`** (`@creation-studio/glassbox`): a new reusable, dependency-free package on the `packages/director` pattern. It holds the generic core:
  - a self-validating `KGSchema` (node and edge types, endpoint rules, directed, acyclic, traversable);
  - `declare()`: strict; refuses dangling edges and self-loops; dedupes on (type, src, tgt), with the higher confidence winning and a tie keeping the existing edge;
  - integrity checks in a fixed order (errors: dangling, undeclared types, endpoint types, cycles; warnings: orphans, self-loops) plus caller checks;
  - a canonical sorted dump with no clock;
  - FTS5 query sanitising and an in-memory `node:sqlite` FTS5 index (verified to work on Node 22);
  - weighted RRF (k=60, labelled sources, reallocation of an empty list's weight, `(-score, id)` tie-break);
  - the evidence gate (exact anchor, or lexical coverage of at least 0.7, otherwise fail closed with candidates);
  - the citation gate (`ok | unresolved_citations | insufficient_evidence`);
  - a README with credits and `INVARIANTS.md` (each invariant mapped to its test).
- **The DAW layer, `packages/synth/src/node/surface/`:** `schema.ts`, `extract.ts`, `findings.json`, `retrieve.ts`, `pack.ts`, `gate.ts`, `overlay.ts`. synth depends on glassbox, never the reverse.
- **The artifact:** `packages/synth/surface-graph.json`, committed and drift-gated with `UPDATE_SURFACE_GRAPH=1`. The SQLite index is rebuilt in memory at load and never committed.

**Nodes** have ids of the form `type::qualname` and carry `{name, file_path, lines, summary, tags, extra}` plus a source hash. There is no timestamp, and no measured `cpu`, which changes with every DSP build.

| Node type | Source (reused loader) |
|---|---|
| module, param, port, category | `listModules` / `moduleInfo` (`packages/synth/src/node/agent.ts`) |
| op | `commandCatalog()`, flagged by `COPILOT_OPS` |
| preset, sound | `factoryPresets` / `factorySounds` (`node/presets.ts`); id and name only |
| labs, finding | LABS.md split on `## N.` headings, plus the curated `findings.json` |
| window, command, plate | `apps/web/public/sag-surface.json`, read as data (SG4). Never import `desk/catalog.ts` (Vite-only) or `faces.tsx` (React) |

**Edges:**
- Structure: `has_param`, `has_port`, `has_plate`, `on_plate`, `in_category`, `preset_for`, `sound_uses`.
- `accepts`: op → category or port role. A hand-declared mirror of the `validateProposal` rules, with a test that the two agree.
- Findings: `about`; `sourced_from` (required: no source, no node); `supersedes` (acyclic); `contradicts` (not traversable).
- Live and SAG: `instance_of` (overlay), `opens` (SG4).
- Declared edges are confidence 1.0 and `admitted`. Regex-found edges are 0.6 and `candidate`. Reads default to admitted edges only.
- DAW-specific checks: `unsourced_finding`; `stale_evidence` (the LABS section hash changed); `unresolved_anchor`; `copilot_op_coverage`.

## Design first, then rapid parallel build (the user, 2026-10-12: "design using frontend-design plugin, then use workers for rapid implementation")

**SGD, the design (coordinator, the frontend-design skill), runs at once and in parallel with SG0 and SG1, which have no UI.** It produces interactive mockups in `docs/design/glassbox/`, in the desk's family (desk tokens, IBM Plex, the plugin family's glass for any face-like part, the wording rules). Real content comes from the graph's actual node and edge types, real module and parameter names, and real LABS findings (for example §71 sidechain direction). The user looks before any UI lane starts:
1. **`copilot.html`, the grounded Copilot window.** The request field; a "Grounded on" row of chips (module, parameter, port, finding with its status mark; a click opens it in the graph view); the proposal list with each command's derived cites; the three outcomes drawn distinctly: call (Apply, Discard), clarify (the candidate list, one click to pick and re-ask), and noop (its reason code in plain words); the receipt behind a fold (retrieved ids, signals, the packed budget bar against the 7,900-token limit); and the refusal that cites a finding ("LABS §71: the key goes on the ducked track's compressor").
2. **`graph.html`, the Glassbox window,** a new desk window for seeing the surface graph:
   - search (the same FTS and anchors as the Copilot), with a result list showing receipts;
   - a node page (its edges grouped by type, admitted vs candidate, source file and lines, hash);
   - a small one-hop neighbourhood drawing (SVG, calm, not a hairball);
   - the integrity report (errors and warnings with subjects).
3. **`findings.html`, the admission review.** Candidate findings next to their LABS excerpt, with status (ESTABLISHED, DIRECTIONAL, NOT_ESTABLISHED, REFUTED, CONVENTION), `verified_here`, and Admit / Keep as candidate / Reject (coordinator use; the user reviews the admitted list here).
4. A one-page `NOTES.md`: the idea of each, the accessory removed, and which kit and desk parts each reuses.

After the user's look, **the UI lanes run in parallel** with the backend lanes. SG2's backend and the Glassbox window share no files, so they can go on separate Sol slots, with the Sonnet slot on the findings review.

| Wave | Codex slot 1 | Codex slot 2 | Codex slot 3 | Sonnet | Coordinator |
|---|---|---|---|---|---|
| **W1 (now)** | SG0 glassbox core + DAW graph (Sol `high`) | SAG (already running) | — | SG1 findings drafts | SGD designs; the licence commits; gap-checked briefs for W2 |
| **W2 (after SG0 merge + the user's look)** | SG2 retrieval and packing (Sol `high`) | SG-UI-a: the Glassbox window from `graph.html` (Sol `high`) | SG4 SAG feed, if SAG merged (Sol `medium`) | SG-UI-b: the findings review from `findings.html` | Admission of SG1 findings; merges; Chrome |
| **W3** | SG3 citation gate and envelope (Sol `high`) | — | — | SG-UI-c: the grounded Copilot window from `copilot.html` (needs SG3's result shape: frozen in the SG3 brief first) | SG5 harness brief; the user writes queries |
| **W4** | — | — | — | SG5 harness | Live eval on the GPU (no workers); LABS; Grok review; full suite |

The new windows (`glassbox`, plus the review as a tab or window) register like every desk window: `registry.ts`, a body file under `apps/web/src/desk/windows/`, SAG ids on their controls, and director journeys for their actions (a Copilot ask is a `command` journey with stages `retrieve`, `gate`, `model`, `cite`, `validate`).

## Phases (lanes per the worker rules: gap-checked briefs, focused tests in clones, coordinator merges)

| Phase | Lane | What | Gate |
|---|---|---|---|
| **SG0** Schema, builder, check | Sol `high`, `../cs-glassbox` (the coordinator writes the type tables into the brief) | `packages/glassbox/**`; `surface/{schema,extract}.ts`; `surface-graph.json`; `studio surface check \| show <id>` (new `packages/cli/src/surface-tools.ts`) | The rebuild matches byte for byte; 0 integrity errors; no `cpu`, `timestamp` or `generatedAt`; two builds identical; structural tests only, no pinned counts |
| **SG1** LABS findings | Sonnet (parallel with SG0) | `findings.json` with `{id, section, claim, status (ESTABLISHED, DIRECTIONAL, NOT_ESTABLISHED, REFUTED, CONVENTION), verified_here, evidence: {source "LABS.md#71", lines}, about[], admission}`. About 20 routing, cable, sidechain and module sections, §71 first. The `COPILOT_SYSTEM` rules become CONVENTION findings. Drafted as `candidate`; the coordinator admits after checking each against its LABS section, and the user reviews the admitted list | Every finding is sourced and resolves; unadmitted findings never reach the Copilot |
| **SG2** Retrieval and packing | Sol `high`, after SG0 merges | `retrieve.ts`, `pack.ts`, `overlay.ts` (song ids in SAG's id format), `gate.ts`; the change to `buildCopilotPrompt` | Fixtures on `psyTemplate()`: the sidechain request retrieves comp, the key port and §71; an unknown name gives clarify with candidates; two-part requests fit the budget; prompt and receipt byte-identical across runs; `copilot.test.ts` stays green |
| **SG3** Citation gate and envelope | Sol `high` backend, after SG2 (same file); Sonnet for the UI | Cites derived deterministically from the commands' id-bearing fields (the model emits no cites); each must resolve and have been packed, else `unresolved_citations` with a deterministic repair. The envelope gains `{noop: code}` with fixed codes (`already_done`, `unsupported`, `out_of_scope`, `insufficient_evidence`), mapped to `{problem, kind: "noop"}`. Copilot window: a "Grounded on" chip row and a clarify candidate list. Optional, decided by SG5: `copilotSchemaFor(context)` narrows `module.id` to an enum | An invented module, param or bus is withheld before `validateProposal`; refusals cite findings ("LABS §71"); the wording gate passes; the user looks at the UI |
| **SG4** SAG live identity | Sol `medium`, after `cs-sag` merges | Window, command and plate nodes plus `words` as aliases from `sag-surface.json`; the `CopilotBody` (`apps/server/src/local.ts:12`, `.strict()`) gains an optional `context {focusedWindow, openWindows, selection}`, sent by the desk Copilot | The graph's resolver agrees with SAG's `knownIdentity` on SAG's fixtures; a stale SAG surface fails the graph drift test, naming both env vars |
| **SG5** Evaluation | Sonnet harness; the user writes the queries; coordinator runs it live (GPU, no workers) | `packages/synth/test/surface-eval/queries.json` `{request, fixture, author:"user", independent, expect{outcome, must_retrieve, forbidden}}`. Retrieval-only mode runs in tests and asserts no numbers; live `studio copilot eval` A/Bs the naive prompt against SG2+SG3, numbers to LABS | ESTABLISHED only with 20 or more user-written queries and no degraded component (a model that is off counts as degraded); otherwise NOT_ESTABLISHED |

**Order** (the waves above schedule it; this is the dependency view):
1. SGD (the designs) and SG0 and SG1 run in parallel, beside SAG.
2. Then SG2, then SG3 (backend, then UI).
3. SG4 starts after SAG merges.
4. SG5's harness can start after SG2, and its live runs come after SG3.
5. A Grok review after the SG2+SG3 wave.
6. **This sits in how-it-works §4 after WM/P4/WT/FX/RV1 and the Journey console, alongside SAG,** as the L track's next step.

## Reused, with credit

| Source repo | Licence | What we take |
|---|---|---|
| `NLKE_kg_toolkit` | Apache-2.0 | Schema, ids, merge rule, integrity checks, sorted traversal |
| `NLKE-declared_core` | Apache-2.0 | RRF and FTS5 sanitising |
| `NLKE-kg-rag-pipeline` | Apache-2.0 | Strict `declare()` |
| `reasoning-graph` | Apache-2.0 | Declared confidence bases, invariants table |
| `hybrid-graph-memory` | MIT, TypeScript | Admission states, evidence gate, FTS5 column weights |
| `kg-rag-cookbook`, GraphAgent-v1 | No licence | Ideas only: doctrine, findings format, anchors, `check`, citation gate, `call/noop/clarify` |

- Credits go in the glassbox README and in comments in each file that uses a design.
- **Licence step, first (the user, 2026-10-12: "add apache 2.0 to the 2 please"):**
  - add the standard Apache-2.0 `LICENSE` file (copyright Eyal Nof) to `verbalogicproject-creator/kg-rag-cookbook` (its `pyproject.toml` already says Apache-2.0) and to `verbalogicproject-creator/NLKE-model-research` (where GraphAgent-v1 lives);
  - one commit per repo through `gh api` (create the file contents on the default branch), with no other change;
  - check with `gh api repos/.../license`.
  - After that, all six source repos are permissive and lanes may port code with attribution (NOTICE lines in `packages/glassbox`).
- **Finding admission (the user's choice):** the coordinator admits findings after checking each against its LABS section. The stage review lists every admitted finding so the user can reject any, and a rejected one goes back to `candidate`.
- New `rules.txt` line: a worker whose change alters modules or presets runs `UPDATE_SURFACE_GRAPH=1` (after the SAG surface update); the coordinator regenerates on merge.

## Verification

- Focused tests and typecheck in each clone; the full suite under `flock` on merge; `studio surface check` exits 0; a double rebuild gives the same bytes.
- After SG2 and SG3, one live run of `studio song copilot` on the check song (GPU, no workers):
  - inspect the receipt;
  - measure the real prompt tokens through llama.cpp `/tokenize` and log them in LABS, replacing the 3800 estimate;
  - Chrome check of the Copilot window's grounding chips and clarify list (journey `command` and the director report).
- Risks to watch:
  - graph churn from new presets and modules (mitigated by the regeneration rule and slim preset nodes);
  - an over-strict gate (clarify always offers candidates; SG5 compares refusal rates);
  - two rankers, SAG `find.ts` and glassbox (share fixtures, and later delegate `desk_find`);
  - the song summary still dominating the budget (relevance trimming only after SG5).

---

