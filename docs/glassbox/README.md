# Glassbox: building software with an AI that reads instead of guessing

*The method behind SAG, the journeys and the Playwright gates, written down 2026-10-12. It is Eyal Nof's design, built up from June 2025 over five projects; Creation Studio is the fullest instance so far. This document explains what it is, why it works, and how it maps onto a modular synthesizer. The reusable recipe is [`workflow.md`](workflow.md), and the exact formats are in [`contracts.md`](contracts.md).*

---

## 1. The problem it solves

An AI that works on a program without seeing it **guesses**:
- It guesses which button a sentence means.
- It guesses that the button it changed is drawn and big enough to press.
- It guesses that a note played from a key reached the speaker.
- It guesses that a design document still describes the code.

Each guess is cheap and usually right. Over a big project, the wrong ones pile up, and nobody can see where.

The two usual fixes fail for the same reason: they hand the AI a picture, not knowledge.
- **More context** means pasting files, screenshots and logs. Files describe intent, not what the running app did. Screenshots need a vision model to estimate what a pixel is. Logs are scattered and nobody joins them.
- **Better tests** prove what their author thought of. They cannot answer a question nobody asked.

**Glassbox** fixes it by making the system itself declare what it is, where it is, what happened, and how to touch it. The AI then reads facts that the system guarantees. The user's name for this: *transparency is what gives an AI architectural awareness.* A declared, inspectable system lets the model read instead of guess. Its laws, from `glassbox-os`:

> **Declare before you emit. Interpretability over opacity. Honest hedges are load-bearing.**

## 2. Four questions, four layers

Each layer answers one question the AI cannot answer alone. Each layer on its own is weak, and the strength comes from the joins between them.

| Layer | The question | In Creation Studio | Alone, it is blind to… |
|---|---|---|---|
| **Declare** (identity and surface) | *What exists?* | `data-sag-id` on every interactive element; the declared surface `apps/web/public/sag-surface.json`, built from the window registry, the module catalogue and the face plates (`apps/web/src/desk/sag/surface.ts`) and checked for drift | …whether anything is drawn, how big it is, or whether it works |
| **Locate** (geometry) | *Where is it drawn, and can a person hit it?* | Playwright opens the real running app, reads every `[data-sag-id]` rect after layout and joins them to the declaration (`apps/web/scripts/sag-geometry.ts`, the pure gate `desk/sag/geometry.ts`) | …what a rectangle *means*: rects without identity are a picture |
| **Act** (the seam) | *How do I touch it without guessing a pixel?* | `window.__sag.find / open / act` through the same gesture path a hand uses (one undo step), the agent bridge's fixed verb list (`@creation-studio/synth/bridge`), MCP `desk_find`, `desk_open`, `desk_act` | …whether the act did what it should downstream |
| **Trace** (journeys) | *What happened along the signal path, and where did it break?* | The director (`packages/director`): each event is a journey of named stages; the first failing stage is the break; one key copies a **collaborative report** to paste to the AI (`desk_report`) | …which control or which declared thing a stage belongs to |

On top of these sits a **reasoning layer**: the glassbox surface graph (`packages/glassbox` plus `packages/synth/src/node/surface/`). It joins the declarations, the module specs, the commands and the findings in `LABS.md` into one graph. Retrieval comes with receipts, and the gates refuse an answer that cites something not in the graph. That is how the Copilot can say "this knob" and be checked.

### The joins are the product

The SAG-synth card [`arch/sag-playwright.ngf.md`](../../../SAG-synth/arch/sag-playwright.ngf.md) states it best:

> **A declaration cannot be wrong about a rect; it can only be silent.** Rects without identity are a picture. Identity without rects is a claim. The join is the artifact: a rect keyed by an id that means something.

The same holds one level up for every pair of layers:

| Join | What it knows that neither half knows |
|---|---|
| Declare × Locate | "Declared but never drawn", "drawn but never declared", "drawn at half its declared touch size" |
| Declare × Act | The agent can act on a *meaning* (`p:channel:bass/instrument/inst#cutoff`), and the act survives every redesign, because the id carries no layout |
| Act × Trace | Every agent act leaves a journey, so "did my change work?" is answered by the system, not by the agent's hope |
| Trace × Declare | A broken stage names the declared thing it belongs to, so a break report points at a control, not at a log line |
| Declare × Reason | The Copilot cites what the screen really draws: the id that Playwright measures is the node that the graph cites (insight T24) |

## 3. The gates: closing the loop without a person

A layer is only trusted if a gate can fail on it. The gates are pure functions (they can be tested, and shown to fail, without a browser) wrapped by small runners:

| Gate | Fails when | Where |
|---|---|---|
| **Drift** | The code would declare a different surface from the committed one | `desk/sag/surface.test.ts` (regenerate on purpose with `UPDATE_SAG_SURFACE=1`); the surface graph's own drift test |
| **Geometry** | A drawn id is unknown to the declaration, has zero size, is off-screen, or its hit box is under 20 px | `desk/sag/geometry.ts`, run by `scripts/sag-geometry.ts` |
| **Keys** | A played key's journey does not reach the worklet and output for every instrument | `desk/sag/keys-gate.ts` (545 keys over 9 instruments pass) |
| **Faces** | A face clips a control, or its heights are unequal | `scripts/faces-check.ts` |
| **Evidence and citation** | The Copilot proposes something with no evidence in the graph, or cites an id not in its context | `packages/glassbox` evidence gate, `node/surface/cite.ts` |
| **Boundaries** | Code reaches another module by a back door | `test/boundaries.test.ts` (see §5) |

Runners exit **0** when clean, **1** when a gate failed, and **2** when nothing answered. A "nothing answered" is never read as a pass.

**What the gates have caught** (evidence, not claims):
- **SAG-synth, the first run (2026-07-31):** every slider shipped at **22 px** against a declared 44 px touch minimum. The comment above the code said the opposite. The harness's own first reading was also wrong (41 px), because the ids sat on wrapper `<div>`s. That produced a contract rule: *geometry is only as honest as the element the identity sits on.*
- **Creation Studio, LABS §85:** "open" must observe the rendered identity, not trust that a window opened.
- **LABS §87:** the transport accepting a note does not prove the worklet heard it. The keys gate checks the worklet and the output, not the call.

## 4. Two layers of SAG: the developer's and the deployed

The user's other projects show that SAG works at two depths:

1. **The UI layer** (SAG-synth, the Creation Studio desk): ids on drawn elements, geometry, act through the real gesture path. It is exact, and it is **dev-only**, behind locks. In Creation Studio those are three:
   - the routes exist only with `STUDIO_DEV_BRIDGE=1`;
   - an Origin/Host guard;
   - the user's "Allow agent control" switch.

   No verb spends money.
2. **The semantic layer** (`codex-aware`, `codex-command-center`): stable semantic ids for **declared commands**, never DOM selectors, so it works on a **deployed** app.
   - **codex-aware** gives each app an `aware.yaml` adapter. A command carries a safety class (safe, protected, browser-only, forbidden, unclassified) and a confirmation policy; unknown commands fail closed. A directive stays pending until the live page reports the effect it observed ("dispatch is not effect"). Pairing codes become scoped, hashed, revocable tokens.
   - **command-center** keeps declared-architecture "AI cards" (`main_files`, `public_interfaces`, `safe_edit_points`, `risk_areas`), checked for drift by hash, served over MCP.

The two layers share one idea: **the system declares, the AI reads, a gate checks**. They differ in what is exposed. A production surface exposes only declared, classified commands behind real auth. The selector and geometry layer stays in development, where it belongs.

## 5. The modular synthesizer is the design principle, not a metaphor

The user learned software architecture through one connection: microservices, React and Node work like a modular synth's CV/MIDI patching. Their first architecture, Background Studio (Aug 2025), was literally a synth: every control had 4 inputs and 4 outputs (raw, scaled, inverted, change trigger), with FL-style channel numbers, LFOs and step sequencers. It was designed with pen and paper. Creation Studio completes the circle: the same thinking builds a real modular DAW, and the same thinking organises its code and its AI tooling.

| Modular synth | Software, as built here |
|---|---|
| **Module** (a panel with a circuit inside) | A package or component with a single job |
| **Jack** (a labelled socket on the panel) | A declared port: a package's name and `exports`; a parameter's port; a `data-sag-id` on a control |
| **Cable** | A row in `song.connections`; an import edge; a bridge verb |
| **Patch bay** (one place where every connection is visible and legal) | `song.connections` with `validate.ts` (no cycles, no structural targets); the bridge's fixed verb list; `test/boundaries.test.ts` for the code |
| **Behind the panel** (the circuit board) | A package's `src/` internals. You never solder a cable onto someone else's board |
| **CV** (a continuous control voltage) | Parameter modulation through `convert.ts`, the one converter from any source to any target's spec |
| **Gate and trigger** | Events: a note-on; a journey's stage firing ✓ or ✗ |
| **Normalled connection** (wired by default until you patch over it) | Defaults: a new song's routing, a factory Sound |
| **Scope and meter** (you see the signal; you don't assume it) | Playwright geometry, the analysis feed, the director's journeys |
| **Patch sheet** (the written record of a patch, so it can be rebuilt) | The declared surface JSON and the surface graph, checked for drift |
| **Signal-flow chart on the panel** | The journey's stage names: input → router → track → engine → transport → worklet → output |

The project's first rule is "**the song is the bus; the connections table is the patch bay**": views never talk to each other, they read the song and send commands. The code rule is the same idea: desk windows reach the engine only through `session.ts`, and packages are reached only through their jacks. The separation-of-concerns pass (`docs/workers/briefs/soc-plan.md`) is that rule applied to the code, and the boundaries test is its patch bay. A cable soldered behind a panel works on the day, but nobody can see it, re-patch it or reason about it, and that is exactly what an AI needs to do.

**Why the synth model suits AI collaboration in particular:** a patch can be read. Every module has labelled jacks, every cable is visible, and the signal path can be traced with a finger. A system built that way can be *declared*, so an AI can *read* it. Glassbox is the modular synth's legibility, made a requirement of software.

## 6. Two ways to mint an id

| | Opaque (`ctl-041`, SAG-synth) | Meaningful (`p:channel:bass/instrument/inst#cutoff`, the desk) |
|---|---|---|
| Carries | Nothing but identity: minted flat, append-only | The address and the parameter name, which are already stable plugin parameter IDs |
| Survives a redesign | Always | Always: the meaning is the song's address, never the layout |
| Readable by a person or an AI without a lookup | No | Yes |
| Best when | The things have no stable name of their own | The domain already has stable names (ports, commands, windows) |

The rule both keep: **an id never encodes layout**. If identity is ever derived from position, every conclusion drawn from it rots on the next redesign.

## 7. What it is not

These limits are taken from SAG-synth's own card, which lists them so the claim can lose:
- **It does not replace the ear or the eye.** It narrows the human check from *correctness plus taste* down to *taste*. In SAG-synth's words, the point is "to stop spending the player's attention on whether a knob is wired, so all of it goes to whether the sound is right."
- **It is not free coverage.** A sweep reaches what it is told to reach. A gate that cannot tell "legitimately absent" from "broken" gets disabled, so the runners report the breakdown and fail only on unambiguous conditions.
- **The ids are a dependency, not a win.** They carry everything, so they are minted with care and never renamed.
- **The citation gate proves an id exists, not that a sentence about it is true.** The Copilot's quality is NOT_ESTABLISHED until 20 queries the user writes are evaluated.
- **A card can lie too.** SAG-synth recorded a card that asserted something the code didn't do, and a cold reader planned against it. The fix is the same as everywhere: a gate, or a dated correction kept in place.

## 8. The lineage (all the user's)

| When | Step | What it added |
|---|---|---|
| June 2025 | **The Manual Memory Log Method** (OpenAI community post, "How I simulated memory in free ChatGPT using logic alone") | A plain-text log read at every session start; only facts in the log may influence reasoning; logic-gated progress |
| Aug 2025 | **Background Studio** | Explicit routing: every control with 4 ins and 4 outs; the translation from any control to any parameter (today's `convert.ts`) |
| 2025 | **The debug console** (`3.html`): sensors → Console Director → console with Clear / Copy / Report | Journeys, the break, and the **collaborative report** pasted to the AI (today's `packages/director`) |
| 2026 | **Deterministic KG-RAG** (`kg-rag-cookbook` and its sibling repos) | An estate graph built with no model and no clock; retrieval with receipts; answers withheld without evidence |
| Jul 2026 | **SAG** (`SAG-synth`, started 2026-07-29) | Flat ids on the interactive element, a declared surface checked for drift, a live geometry harvest, act and observe seams over MCP |
| By Sep 2026 | **codex-aware, codex-command-center, NLKE-sqlite3-sag** | SAG for deployed apps: semantic ids, safety classes, hash drift, a hash-chained journal |
| Oct 2026 | **Creation Studio** | All of it in one app: SAG on every control, the journeys, the gates, the surface graph and the grounded Copilot, and the boundaries test that keeps the code itself patchable |

The common thread: someone who could not build in early 2025 asked what a builder who cannot see the whole would need. The answer was always the same: **make the system tell you**. Each step made the system tell a little more, and each made the next project faster.

## 9. Where to go next

- **Start a new project with it:** [`workflow.md`](workflow.md), a day-by-day recipe.
- **The exact formats** (id grammar, report schema, stage names, exit codes): [`contracts.md`](contracts.md).
- **A browser with SAG built in?** Research on whether it is doable (yes: start with an extension, not a fork): [`../chromium-SAG-browser-research.md`](../chromium-SAG-browser-research.md).
- **The code to copy:** `packages/director` and `packages/glassbox` are generic and dependency-free; the standalone kit is `~/Desktop/codex/my_project/glassbox-kit/`.
