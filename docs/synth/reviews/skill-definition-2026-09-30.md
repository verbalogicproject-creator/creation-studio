# The skill, named and taken apart (2026-09-30)

Written at the user's request: define the skill behind the connection architecture so it can be practised and repeated, say what makes it valuable, and place it against the job market. Companion to `patch-bay-review-2026-09-30.md`.

## Name
**Abstraction design**, the core of a systems architect: finding the one structure that makes a whole class of problems cheap. Coders implement; architects decide what the parts are and how they may talk.

## The method, reconstructed as steps
| Step | What was done | Professional name |
|---|---|---|
| 1 | State the meta-problem: "what can I build that lets me build what I can't build?" | Problem framing; leverage over labour |
| 2 | Assume it exists; ask how it must work | Design by wishful thinking (SICP); working backwards |
| 3 | Find the primitive: "signals and parameters" | Reduction to primitives; the invariant |
| 4 | Borrow a working model from another domain: the CV patch bay | Analogical transfer |
| 5 | Separate what changes (the table) from what stays (the components); components never know each other | Separation of concerns; Mediator; data over code |
| 6 | Write it down before building (pen, ruler, dataflow) | Specification; design doc |
| 7 | Verify with the hardest instance (the background studio) | Validation by a stress case |
| 8 | Notice what it unlocked (projects stopped breaking) | Recognising a load-bearing decision |
Steps 3–5 are the skill; 1, 2, 6, 7 are the discipline that makes it repeatable.

## Why it is valuable
- Architecture decisions are the expensive ones (months to undo); code decisions are cheap (minutes).
- It is the part AI does worst without guidance: the person who hands the model the right structure is the scarce half of the pair.
- It transfers across domains (control panel → background studio → game → music studio with one pattern), which is the test of a skill versus a trick.

## What it is not
- Not invention: the patterns exist; the value is choosing and applying them cleanly.
- Not verification: the studio has its tests because the design does not prove correctness.
- Not yet in the field's vocabulary: "signals, parameters, middleware" = "typed ports, message bus, mediator, modulation matrix, one-way data flow". The vocabulary is the cheapest upgrade.

## Practice
1. Name the pattern after each decision ("this is a Mediator because…"); read the catalogue chapters of *Design Patterns* (Gamma et al., 1994).
2. One-page design doc first, every time: problem, primitive, parts and what each may know, the contract between them, what would break it. Keep the pages: they are the portfolio.
3. Reverse-engineer existing software from the outside (draw its bus and ports), then check the docs.
4. Predict the failure mode before building (for the bay: readability past fifty rows).
5. Keep the emergent-insights log: recognising a third thing from two parts is the skill in motion.

## Jobs
| Title | What it is | Fit |
|---|---|---|
| Software / solutions architect | Structure, contracts, boundaries, design review | Natural, but usually asks for years of shipped code first |
| Technical product designer / design engineer | How a product's parts and interactions fit | Strong now, especially audio and creative tools |
| AI-native builder / AI engineering lead | Specifies systems and drives models to build them | Exactly this way of working; the market is forming |
| Audio software designer | Instruments, modulation systems, DAW features | Domain knowledge plus this skill |

What opens the door: three design docs with the built result beside each (the background studio and the studio's patch bay exist already), in the field's vocabulary, each with its "what would break this" section.

## The portfolio: from intuition to knowledge, in steps

The portfolio is not a showcase; it is the training. Writing each document forces the intuition into words, and the words are what can be repeated, taught and hired.

### The one-page design doc (the template; use it for every entry)

1. **Problem** (2 sentences): what could not be built or changed before, and why (name the coupling, the missing abstraction).
2. **The primitive** (1 sentence): the one thing everything reduces to ("signals in unit space and parameters with a spec").
3. **Parts and what each may know** (a table): component, its inputs (ports), its outputs, what it is forbidden to know.
4. **The contract** (a table or a schema): the shape of the message, row or document the parts share; who owns it; how it is edited (commands, undo).
5. **The borrowed model** (1 paragraph): where the idea came from (the patch bay, a bus, a spreadsheet), and where the analogy stops.
6. **Named patterns** (a list): "Mediator, table-driven design, one-way data flow, modulation matrix"; one line each on why it fits.
7. **What would break it** (3 bullets): the failure modes you predict (scale, readability, feedback, performance) and the guard for each.
8. **Evidence**: what was built on it, with numbers (tests, size, time, what changed without breaking).
9. **What I would do differently** (2 bullets): written after the build, not before.

### The first three entries (ordered, easiest first)

| # | Entry | Source material you already have | What it proves |
|---|---|---|---|
| 1 | **The Universal I/O middleware** (2025) | The WhatsApp notes (principle, Node Director, React architecture), `background-studio.html`, `3.html` | The original derivation; the transfer from CV to software; "it worked as specified on the first build" |
| 2 | **The background studio** (2025) | The "Background studio" folder: control panel, layers, grid, export, live preview | Scaling: the same table drove a much larger app; where it strained (hand-written converters) |
| 3 | **The Creation Studio patch bay** (2026) | `packages/synth/src/schema/bay.ts`, `engine/convert.ts`, `engine/bay.ts`, the Macros tab, LABS §31–§32, the review with references | The mature version: converters from specs, add/set, cycles refused, two clock rates, verified by 1,000+ tests and two workers building in parallel |

Write entry 1 first, from memory and the notes, in the field's vocabulary (use the review's table to translate). Then entry 3, because its evidence is the strongest. Entry 2 last: it is the honest one about limits.

### The 30-day practice plan

| Week | Do | Output |
|---|---|---|
| 1 | Write entry 1 with the template. Read the catalogue entries for Mediator, Observer, Strategy, Command in *Design Patterns* (Gamma et al.) and one page each on Publish-Subscribe and Message Translator (Hohpe & Woolf, online). | Entry 1; a vocabulary sheet: your word → the field's word |
| 2 | Write entry 3. Read the libmapper introduction (libmapper.github.io/tutorials) and the Bitwig "Unified Modulation System" page. Note two things they do that yours does not, and one thing yours does that they do not. | Entry 3; a comparison paragraph |
| 3 | Reverse-engineer two products from the outside (FL Studio's mixer routing; a chat app's message flow): draw the bus and the ports, then check the docs. | Two one-page diagrams with "what I got wrong" |
| 4 | Write entry 2. Then predict, in writing, the next failure mode of the studio's bay (readability past 50 rows) and design the guard before it is needed. | Entry 2; one prediction doc, dated, to check later |

### Habits that keep the skill sharp

- **One line after every design decision:** "this is a [pattern] because …". The studio's LABS file is this habit at project scale.
- **Predict before you build, check after.** The dated prediction is what turns intuition into calibrated judgment.
- **Keep the emergent-insights log going.** Seeing a third thing from two parts is the skill in its fastest form; grading the insights honestly is what makes it knowledge instead of enthusiasm.
- **Write for a reader who will frown.** A synth-engine developer, a senior engineer. If the doc survives their questions, it is done.

### Reading, in order (short list on purpose)

1. *Design Patterns* (Gamma, Helm, Johnson, Vlissides, 1994): the catalogue chapters, not the introduction.
2. *Enterprise Integration Patterns* (Hohpe & Woolf, 2003): the online pattern pages for Message Router, Message Translator, Publish-Subscribe Channel.
3. *A Philosophy of Software Design* (Ousterhout, 2018): short; it is about exactly this skill (deep modules, information hiding).
4. Hunt, Wanderley, Paradis, *The importance of parameter mapping in electronic instrument design* (NIME 2002): the mapping layer in your own domain.
5. *Structure and Interpretation of Computer Programs* (Abelson & Sussman), section 2.1 only: wishful thinking, named.

### How to know it is working

- You can explain the patch bay to a stranger in the field's words in two minutes, and they nod.
- A new design doc takes an evening, not a week, and its "what would break it" section is right more often than wrong.
- The three entries exist, with evidence, and you would send them to an employer without a covering apology.

## A second skill: specifying in the domain's own units (added 2026-10-01)

Separate from abstraction design, and visible all through the studio's build: the user states what a sound must do **as quantities the domain already uses**, learned by hand on hardware synths and plugins before any AI.

| Said as taste (cannot be built or checked) | Said in the domain's units (can be both) |
|---|---|
| "a punchy bass" | "hold 20–30 ms fully open, then a slope; the whole envelope ends before the next 1/16" |
| "locked to the tempo" | "one 1/16 in ms is 15000 / BPM" |
| "a clean low end" | "the sub is mono and untouched; bass and mids wobble, the sub does not, so nothing cancels" |
| "a talking wobble" | "wow, yoyo, yaw: start, vowel, ending; six 1/8 then four 1/16…" |

**Why it works:** each sentence is a requirement a test can be written from, so a builder (a person or a model) can measure its own work before the author hears it. In this project the workers' tests were written almost word for word from such sentences, and the results matched the author's ear on the first listen (LABS §35).

**The order that makes a brief efficient:** quantities first, the reason second, taste last. Most briefs run the other way.

**How to practise it:** before describing a sound or a behaviour, ask "what would I measure to know it is right?" and say that. Where no measurement exists (the character of a filter, whether a preset is good), say so plainly and plan listening rounds instead of a spec.

**For the portfolio:** each design doc gains a short "acceptance, in the domain's units" section: the three to five quantities that define done. It is the part employers rarely see and immediately recognise.

