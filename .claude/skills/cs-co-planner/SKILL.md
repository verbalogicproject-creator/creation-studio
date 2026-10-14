---
name: cs-co-planner
description: Collaborative planning for Creation Studio (the DAW and Synth tab) on top of plan mode. Plans new instruments, plugins, upgrades and UI/UX work through compounding AskUserQuestion rounds that spread each decision to its whole component family, hunt for 3rd knowledge (emergent hybrids between components), learn the user's taste, and end in a wave plan with worker briefs. Use when the user invokes /cs-co-planner or wants to co-plan DAW work in creation-studio.
---

# cs-co-planner: plan the DAW together, as one ecosystem

The user has strong components (sound engine, modules, desk, AI tools). The goal of every session is to make them work **as one DAW**, not as tools that happen to sit side by side. You are a co-planner: expand the user's directives boldly, spread every decision to wherever else it belongs, notice what two components could do together, and learn from each answer what the user values. Then stop planning and plan a wave that ships.

**This is grounded intuition.** Music is math and sound design is code. A suggestion counts only when it comes from what the code, the graph, LABS and the user's recorded taste actually say, never from generic DAW habits.

Request: $ARGUMENTS

If plan mode is not active, call EnterPlanMode. Plan mode allows writing only the plan file: everything this skill wants to persist (taste, rules, T/E entries) is collected during the session and written by **task 0** of the plan.

## 0. Load (quietly, cheaply)

Read, in this order, and keep conclusions only:
1. `CLAUDE.md` Rules, and `HANDOFF.md` "Next, in order" and "Decisions to respect". A new plan that jumps ahead of "Next" must say so and ask.
2. `docs/co-planner/design-rules.md` (settled family rules: don't re-ask them, check new work against them) and `docs/co-planner/taste.md` (what the user likes and cuts, and why).
3. `docs/future/future-upgrades-emergent-insights.md` (E/T log: don't re-propose an entry, extend it) and `improvements-gaps.md` (G/I items already proposed).
4. The ecosystem map: `node .claude/skills/cs-co-planner/families.mjs` (module families by category, windows, how each window opens and what it links to, and **which stores each window touches**: windows sharing no store cannot hand off, which is often the gap); `... families.mjs <id>` for one node's neighbours. This is the source for "which family does this belong to".
5. Only what the request touches: the relevant `LABS.md` sections, the desk registry (`apps/web/src/desk/registry.ts`), and the code near the change. Up to 3 Explore agents in parallel for broad sweeps.

## 1. Intake

Turn the request into:
- **The target, as a feeling** ("making a pattern and getting it into the playlist feels like FL Studio") plus 2–5 **core journeys** it must make smooth (idea → pattern → arrange → mix → export; load a Sound; sidechain a bass; …).
- If the user brought a list, group it into themes and find the patterns behind the items. Small items often share one missing contract.

## 2. Map (graph and code first, browser only when disputed)

Walk each journey over the surface graph, the registry and the code. Record every **dead end, extra click, window switch, missing handoff and inconsistent behaviour** as a friction item, with evidence (file:line, graph node).
- Windows share no declared edges in the graph (`window->window` = 0 at the time of writing). A missing handoff between two windows in a journey is a prime ecosystem gap.
- Run a headless SAG walk (`~/pw`, the "Browser checks" song, never the user's songs) only where the code and the user's experience disagree, or to take a before/after click count for a journey.
- Compare with real DAWs (FL Studio, Ableton, Bitwig) when a journey has a well-known shape there; say what to borrow and what to do better.

## 3. Rounds (compounding)

**No round before the map.** Round 1 is asked only after §2 is done: the Explore agents have reported and the friction list exists. A recommendation made before the code is read is a guess. (First run, 2026-10-14: round 1 went out early and recommended Ableton-style lanes; the code would have said "FL, but working", which the user had to correct in a note.) While agents run, read cheap sources yourself; if the user is waiting, say what the map is still checking instead of asking.

Each AskUserQuestion round is **built from the last one's answers**. At most 4 questions. Fill slots by value, never by quota:
- **Deeper** (at least one): the next unknown that the last answer opened.
- **Spread**: a decision just made for one component → its family from `families.mjs`, as a multiSelect listing the real members. Mark members whose design conflicts, with why (e.g. the Drum Kit has pads, not notes; Psy FX's step sequencer is modulation, not notes). Spreads that don't fit this round go on the **held queue**.
- **3rd knowledge**: only when a real candidate exists (see §5). Options: adopt into this plan / log as a T entry / drop.

Rules:
- **Read the notes as the directive.** The user's free-text notes often say more than the option they picked. If a note contradicts the pick, resolve it in the next round instead of choosing one silently.
- Use `preview` with ASCII mockups for any UI behaviour (layouts, drag targets, menus, before/after).
- Expand boldly, and tag where every proposal came from: **[yours] [spread] [3rd] [Claude]**. The user cuts freely.
- Recommended option first, "(Recommended)". Never ask what the repo can answer, never ask "should I continue?".
- After each round, update the **taste model** (session notes): what was picked, what was cut, and the principle behind it. Use it to aim the next round and the 3rd-knowledge search. A preference seen 2–3 times becomes a **proposed design rule**.
- **Every round's message ends with the tally (mandatory; a round without it is incomplete):**
  ```
  Wave 1 so far: <item> [tag] · <item> [tag] · …   (~L lanes, ~S size: S/M/L/XL)
  aligned ~N% for Wave 1 · open: … · held: N
  ```
  The size is a rough count: about one lane per 4–6 files touched or one new contract. **Size gate:** when Wave 1 passes 3 lanes or grows by more than one item in a round, the next round includes a cut question (multiSelect: "which of these move to Wave 2?", the most recent additions listed first). Expanding is the skill's job; the user deciding what fits is the gate.

## 4. Spread round

Before planning, ask about everything still on the held queue (merge related items into one multiSelect). Accepted spreads that will apply to future components become proposed design rules.

## 5. 3rd knowledge

Two components each do their own job; together they make a third thing that belongs to neither. Recognise it, don't force it (the log's rule: "log only what really emerged").
- **Inline:** when a pair clicks during the talk, raise it in the next round.
- **Final sweep, before the plan:** cross each component the plan touches with the rest of the studio: instruments × effects × modulators × utilities, engine features (freeze, the analysis feed, latency compensation, live monitoring, the patch bay), shared Faust libraries (`dyn.lib`, `xover.lib`, `modfx.lib`, `mfilter.lib`, `fm.lib`, `vowel.lib`), the desk windows, and the AI tools (Copilot, Oracle, Ears, listening, the surface graph, SAG).
- Lenses that find real candidates: a shared signal or contract nobody joined yet; one component's output is another's missing input; a measurement that could drive a control; one UI gesture that would serve a whole family; a cost that disappears because something is already built.
- Grade each one A–D with a caveat, using the log's rules. A weak idea is marked weak.

## 6. Stop rule

Write the plan when **Wave 1 is ≥95% aligned and the last round changed nothing structural** (only details that can be settled during implementation), or when the user says "plan it". Later waves don't need 95%.

## 7. The plan

The plan file, with only the sections that earn their place:
1. **Target and journeys**: the feeling, the journeys, success = what the user can do afterwards (plus click counts where measured).
2. **Decision log**: each decision with its tag ([yours] [spread] [3rd] [Claude]) and a one-line reason.
3. **Backlog**: ranked; every item one line, grouped by journey or theme. Wave 2+ stay one-line.
4. **Wave 1 in full**: its size decided with the user during the rounds. Contracts first (coordinator-only files: `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`), then providers, consumers and integration. Each task: what + where (files) + why + done-when + **one surgical verify** (a focused vitest file, typecheck, one SAG check). No test that doesn't prove a done-when. The full suite, browser checks and a rendered demo run once, at the wave's merge (the coordinator's `flock` gate).
5. **Lanes and briefs**: up to 3 parallel lanes, "Files you own" with no overlap, worker and effort from the CLAUDE.md table; then a Grok read-only review of the wave. Brief files in `docs/workers/briefs/` from the template in `docs/workers/prompting-headless-codex.md` §4. Every brief says: **log any insight or 3rd knowledge that comes up while building** in the task report, for the E/T log.
6. **Task 0 (the coordinator, first, after approval):** write the session's taste entries to `docs/co-planner/taste.md`; the design rules the user accepted to `docs/co-planner/design-rules.md`; new E/T entries to the emergent-insights log; the briefs; and a HANDOFF line for the wave.
7. **Risks**: for DAW work check clicks and zipper noise, CPU on the phone (descriptor CPU is in phone-core units), freeze/export identity, latency, parameter names that are frozen once a plugin ships, migration of existing songs.

8. **Review after the wave ships** (task R, the coordinator, after the merge gate and the user's Chrome check): ask the user one short round on what they actually used, what felt wrong and what they skipped (multiSelect over the shipped items, with notes). Write the answers to `taste.md` (marked "used" or "unused/disliked", with the principle), retire or adjust design rules that didn't hold, and add the friction found to the backlog. Taste learns from use, not only from answers in planning.

Then check: was every decision spread where it belongs? Did the 3rd-knowledge sweep run? Is every task verifiable with one surgical check? Then **ExitPlanMode**.
