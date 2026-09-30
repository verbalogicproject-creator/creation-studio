# The universal I/O connection model: a technical review with references (2026-09-30)

Requested by the user as an outside, fact-based opinion on their connection architecture: the "universal component connectivity" prototype (`background-studio.html`, designed on paper from the modular-synth patch bay, then built by AI as specified), now the studio's patch bay (insight T14, schema `packages/synth/src/schema/bay.ts`). Written by the coordinator; references gathered by a research agent on 2026-09-30 (marked [fetched] where the page was read, [search] where only search text was seen; check before quoting numbers).

## 1. The design, in neutral terms

A **connection table**: rows of `source → target`, both addressed by name; a **converter** per row (range, curve; now also add-vs-set, depth, invert); sources and targets may be the same kind of thing (control → control); a **middleware** applies the table when a source changes; components never reference each other.

## 2. Prior art: the same shape, found several times

| Lineage | Reference | What it establishes |
|---|---|---|
| **Mapping as a first-class layer** (academic) | Hunt, Wanderley, Paradis, *The importance of parameter mapping in electronic instrument design*, NIME 2002 / JNMR 2003. https://www.nime.org/proc/nime2002_hunt/index.html [search] | The mapping between inputs and synthesis parameters is a separate design object that defines much of an instrument's character. |
| One-to-one, divergent (one-to-many), convergent (many-to-one) mappings | Rovan, Wanderley, Dubnov, Depalle, KANSEI 1997. https://dumas.ccsd.cnrs.fr/AO-MUSICOLOGIE/hal-01105514v1 [search]; Wanderley & Depalle, *Gestural control of sound synthesis*, Proc. IEEE 92(4), 2004 | The vocabulary for "one source, many targets" and "many sources summed into one target". |
| **libmapper** (the closest prior art) | Malloch, Sinclair, Wanderley, *libmapper: (a library for connecting things)*, CHI EA 2013, https://dl.acm.org/doi/10.1145/2468356.2479617 [search]; repo https://github.com/libmapper/libmapper [fetched], LGPL 2.1+ | Signals declared by name on a network; arbitrary maps between them with per-map **expressions** for "conditioning, combining and transforming" values; convergent maps with add / multiply / average presets; an expression that reads `dst` is relative (the user's "add"), one that does not is a "set". A GUI for maps exists (webmapper). |
| A sparse modulation matrix for hundreds of parameters | Brandtsegg, Saue, Johansen, *A modulation matrix for complex parameter sets*, NIME 2011. https://www.nime.org/proc/nime2011_brandtsegg/index.html [search] | A many-to-many table applied efficiently through its sparsity (4 expression parameters driving ~200 synthesis parameters). |
| **Hardware modulation matrix** | Oberheim Matrix-12, 1985; review in Electronics & Music Maker, June 1985, https://www.muzines.co.uk/articles/oberheim-matrix-12/9052 [search] | Up to 20 connections per patch, and mods "modulating the sources of other mods": chaining existed in 1985. |
| **Bitwig, the Unified Modulation System** | https://www.bitwig.com/userguide/latest/the_unified_modulation_system/ [fetched] | "All modulator parameters … can themselves be targets of modulations." A ring on the target knob shows the reach; the knob stays usable under modulation (add, not set). Cycle refusal is not documented. |
| **Ableton Live Macro mapping** | Live 12 manual, Instrument, Drum and Effect Racks, https://www.ableton.com/en/manual/instrument-drum-and-effect-racks/ [fetched] | Map mode; per mapping Min and Max; Min above Max inverts ("Invert Range"); macro variations. No per-mapping curve, no add mode: a macro sets the target within [min, max]. Macro-to-macro through nested racks is possible (forum sources), hierarchical only. |
| **FL Studio "Link to controller"** | https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/automation_linking.htm [search] | Per-link **mapping formulas** (transfer functions on Input 0..1, e.g. `Sin(Input*Pi)`), presets in `Formulas.txt`: a per-row converter as an expression. |
| **Two rates under one patching model** | Max/MSP, *How MSP works*, https://docs.cycling74.com/max7/tutorials/03_msphowmspworks [search] | Control-rate messages and signal-rate connections in one patcher, with `sig~`/`line~` as the bridge: the precedent for page-rate and block-rate application of one table. |
| **Named addressing** | Open Sound Control 1.0, Wright & Freed, CNMAT, https://opensoundcontrol.stanford.edu/spec-1_0.html [search] | Hierarchical address patterns for any parameter; no converters. |
| **Converters from parameter metadata** (plugin standards) | CLAP `clap_param_info` https://github.com/free-audio/clap/blob/main/include/clap/ext/params.h [fetched]; VST3 `ParameterInfo` https://steinbergmedia.github.io/vst3_doc/vstinterfaces/structSteinberg_1_1Vst_1_1ParameterInfo.html [search]; Apple `AudioUnitParameterUnit` [search] | CLAP: min, max, default, `IS_STEPPED`, `IS_MODULATABLE`, and the advice to express modulation "in plain value delta" (additive). VST3: `stepCount`, `units`, flags `kIsBypass`, `kIsProgramChange`, `kIsReadOnly`, `kIsHidden` (the structural-target exclusions). AudioUnit: a unit enumeration (Hertz, Decibels, Cents…). None of the three carries a taper/curve. |
| **Software patterns** | Gamma et al., *Design Patterns*, 1994 (Mediator, Observer); Hohpe & Woolf, *Enterprise Integration Patterns*, 2003 (Publish-Subscribe Channel, Message Router, Message Translator); react.dev *Thinking in React*; TC39 Signals proposal https://github.com/tc39/proposal-signals [search]; Kahn, *Topological sorting of large networks*, CACM 5(11), 1962 | The table is a declarative Mediator with a routing table and per-route translators. React's one-way flow is tree-shaped with no converters, so the closer software precedent for chained controls is a dependency-ordered signal graph; Kahn's algorithm is the standard cycle check. |
| **Modular CV conventions** | Intellijel, *Eurorack 101*, https://intellijel.com/support/eurorack-101/ [search]; Doepfer A-100 manual | 1 V/octave; normalling ("a connection that can be overridden when a cable is inserted"). Attenuverter = per-cable depth with sign; mult = fan-out. |

arXiv: no paper on modulation matrices or "everything to everything" modulation was found; the venue for this topic is NIME (nime.org/proc) and Organised Sound, not arXiv.

## 3. Verdict, claim by claim

| Claim | Verdict |
|---|---|
| The pattern is widely practised | **Confirmed.** Mapping layers (NIME since 1997), modulation matrices (1985 onward), DAW macro mapping (Ableton, FL, Bitwig), libmapper, plugin parameter metadata, the Mediator pattern. |
| Control → control chaining is unusual | **Not novel.** Matrix-12 (1985), Bitwig (documented), Ableton (nested racks). |
| Cycle refusal is a distinguishing feature | **Softened:** cycle refusal is *undocumented* in Bitwig and Ableton, not shown absent. Kahn's algorithm is the textbook check; libmapper does not appear to enforce it. Our table enforces it explicitly, which is good practice rather than invention. |
| Converters derived from the target's spec | **Standard in the plugin world** (CLAP, VST3, AU give range, step, flags, units). The thinner part everywhere is the **taper/curve**, which none of the three standards carries and which our specs do. |
| Additive modulation around the knob | **The industry convention** (Bitwig's behaviour; CLAP's "plain value delta"). The prototype replaced values; the studio version follows the convention. |
| Named addressing of any parameter | **Weak as novelty** (OSC 1997, libmapper 2013). |
| The React / microservices analogy | **Explanatory, not structural.** React's flow has no converters and no chaining; the closer software precedent is a signal graph (TC39 Signals) or a message router with translators. |
| Two clock rates under one model | **Precedented** by Max/MSP; still the right design. |

## 4. What is the user's own, on the evidence

1. **Independent rediscovery of a correct, mature pattern from first principles**, on paper, without a reference: the mapping layer, the sparse table, one-to-many, control → control. Researchers and three DAW vendors arrived at the same shape; the user arrived at it from a patch bay and a React mental model. That is a strong signal about the designer, and it is why the design survives contact with the field.
2. **The unification across a whole studio**, not one synth: every component's parameters are ports, sources include meters, notes, song motion and a playable surface, and the same table serves the page and the engine. Bitwig is the closest commercial analogue for breadth; libmapper for the academic one.
3. **Stating the missing piece before seeing the comparison**: "custom converters, content-aware" was the user's own diagnosis of the prototype's weakest layer, and it is exactly where the field's answer (parameter metadata) lives.

## 5. Where it is thinner than the field, plainly

- **Expressions.** libmapper and FL Studio allow an arbitrary expression per connection; ours has range, curve, mode, depth, invert. That covers most musical cases and is easier to read; it cannot express, say, `max(a, b)` of two sources without a new curve kind. A later "expression" converter is possible; not needed now.
- **Discoverability at scale.** Matrix systems get hard to read past a few dozen rows. The mitigations we chose are the ones Bitwig uses (rings, "what moves this", scope chips) plus suggestions; they must be built well or the tab becomes a spreadsheet.
- **Audio-rate patching** (audio into audio, feedback with delay compensation) is a different problem: the Patch canvas on the PC, not this table. "A modulation matrix with a universal address space" is the accurate description; "a modular synth" would overstate it.
- **Performance at block rate:** evaluate only rows whose source changed (Brandtsegg's sparsity note). The engine side must do this on the phone.

## 6. One-line summary

A correct, conventional modulation-and-mapping architecture in the best sense, independently derived, applied more broadly than usual, with its remaining weak spot (converter richness and readability at scale) already identified by its author.
