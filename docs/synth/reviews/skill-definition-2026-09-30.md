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
