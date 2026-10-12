# Pro EQ: source of truth for research, planning and building

*Written 2026-10-02 against commit `b22f730` of Creation Studio. Facts about the host come from reading the code on that day; re-check any line reference before relying on it. Where this document says "decided", the project's owner decided it; where it says "open", it is yours to research or propose.*

## 0. Read this first

**2026-10-03 scope update:** the owner requested a separately built plugin-style EQ with no DAW source changes and a standalone MP3 player, then authorized implementation. The browser build now lives in `tools/proeq/`; see its `completion-report.md`, `README.md`, and `research.md`. This overrides the installation steps below for this delivery. Eight stable slots, ±24 dB, Q 0.1–18, all six listed shapes, 6/12/18/24/36/48 cuts, per-band M/S, momentary listen, pre/post Worker spectrum, graph/inspector touch UI, A/B, local presets, one-shot level match, and float WAV passage export are implemented. Native VST3 and DAW integration are deferred. Existing-engine audio parity is verified, but the approximately 2% phone CPU target is unmet (about 27% for eight active bands); three-instance full-song headroom is not qualified. The original integrated definition of done in §9 remains a future checkpoint, not a claim of this standalone delivery.

**2026-10-04 integration update: integration has landed.** The authorized staged brief (`eq-completion-refinements.md`) delivers the FX tab, channel/return/master inserts, React response editor, wiring chips and atomic XY frequency/gain recipe. Single-bank/frozen-smoother DSP uses 6/12 dB cuts in bands 2–7 and up to 48 dB in 1/8; registered `wam/proeq` has 58 ports, zero added latency and DAW CPU 4.335% per instance. Full suite: 2,323 passes, 25 existing skips; typecheck, web build, sellable audit and 14 standalone tests pass. Actual export spectra verify a painted filter sweep. Chrome 412 px verifies drag/undo/wiring/XY sound and three EQs with zero underruns after graph settling. First immediate-start run had one underrun, retained as a limitation. Spectrum is final master output only, not pre/post; curve handles show saved base values until B21 (B21 engine-owned controls merged 2026-10-11, LABS §62). See `tools/proeq/completion-report.md` for evidence and the separately approved work needed for insert analysis taps.

You are a cold-started engineer (human or AI) asked to **research, plan and build a professional parametric EQ** for this DAW. This file is meant to be enough to start: what the host is, the exact contracts a new effect must meet to plug in, what is already decided, what is open, the rules that bind you, and what "done" means. You do not need to ask anyone how the studio works; you need to read the files this document points at.

**The one-sentence brief.** A separate **Pro EQ** insert effect, beside the simple three-band EQ3 that stays on every channel: six to eight bands with bell, shelves, low-pass, high-pass and notch, frequency, gain and width per band, a draggable response curve over a live spectrum, accurate shapes up to the top of the audio range, every band parameter a patch-bay port, cheap enough for a phone and exact enough for a PC.

**The reference** the owner named: FabFilter Pro-Q. **The honest target:** a good six-to-eight band parametric EQ in about a week of focused work. Pro-Q's own depth (dynamic bands, linear phase, mid/side per band, years of tuning) is long work and is listed as later (§6).

## 1. The host in brief

- **Creation Studio** is a private media studio; its **Synth tab** is a DAW for psytrance-first music production, running on an Android phone today (Termux, arm64, 3.5 GB RAM) and a Ryzen + RTX 3060 PC next.
- **Architecture rule: the song is the bus; the connections table is the patch bay.** Views, instruments and effects never talk to each other. Each reads the song (one JSON document, zod schemas in `packages/synth/src/schema/`) and edits it through command envelopes (`packages/synth/src/commands.ts`); the engine plays what the song says. Every parameter with a spec is a **port**; a cable is a row of `song.connections`.
- **Engine:** a shared-memory WASM engine (`packages/synth/src/engine/core.ts`) running Faust-compiled modules in a render-ahead Worker; the same engine renders offline (`packages/synth/src/node/render.ts`) **bit-identically**. Sample rate 48 000 Hz, block 128 frames (`core.ts:19`). The deadline per 128-frame quantum is 2.67 ms; on the phone the deadline, not the CPU, is the limit (LABS §19).
- **Read for context:** `CLAUDE.md` (rules), `LABS.md` §19, §21, §23, §25–§28, §44 (engine facts, click-free parameters, module costs and licences), `docs/synth/PLAN.md` (the yardstick table: "Effects rack: EQ, compressor, limiter, drive, delay, reverbs at production quality | PC week"), `docs/future/notes-for-future.md` (the Pro EQ row).

## 2. How an effect plugs in: the contracts

### 2.1 The DSP source

- **Language:** Faust, one file per module: `packages/synth-dsp/dsp/<id>.dsp`. Suggested id: `proeq` (name in the app: "Pro EQ").
- **There is no shared Faust library** in the repo: every `.dsp` does `import("stdfaust.lib");` and carries its own helpers (`eq3.dsp`, `vowel.dsp`, `acid.dsp`). Copy what you need.
- **Header:** `declare name "…"; declare version "0.1.0";`, then a comment block explaining the design (see `eq3.dsp:1–15`, `acid.dsp` for a long, good one).
- **Parameters** are Faust sliders whose names are the port names; metadata tags become descriptor fields:
  ```faust
  f1 = hslider("f1[unit:Hz][scale:log][plate:Formants][label:Formant_1]", 600, 200, 1000, 0.01);   // vowel.dsp:26
  bpm = hslider("bpm[unit:BPM][hidden:1][plate:Envelope]", 145, 20, 400, 1);                       // acid.dsp:100 (host-written, hidden)
  red = hbargraph("reduction", 0, 1);                                                                // comp.dsp:57 (a meter output)
  ```
  Tags used: `[unit:]` (Hz, dB, s, ms…), `[scale:log]`, `[plate:]`, `[label:]` (underscore = space), `[hidden:1]`.
- **Stereo in, stereo out:** `process = channel, channel;` (`eq3.dsp:59`) or a true stereo `process` with two inputs and two outputs. Engine buffers are stereo (`CH = 2`, `core.ts:20`).
- **Smoothing is your job inside the DSP.** The engine applies Faust parameter changes directly and ignores `rampFrames` for Faust units (`core.ts:342–349`). The house pattern is a one-pole glide that snaps on the first sample, about 10 ms (`eq3.dsp:20–25`):
  ```faust
  first = 1 - 1';
  tSm = 0.010;
  pole = ba.tau2pole(tSm) * (1 - first);
  glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };
  ```
  and coefficient warping computed per block, then glided (`eq3.dsp:47`): `warp(f) = glide(tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR));`
- **Bit-exact bypass at neutral:** EQ3 is "additive" (`y = x + k·band(x)`, `k = 10^(dB/20) − 1`), so all gains at 0 dB give the input bit for bit (`eq3.dsp:1–15`). A test holds that. The Pro EQ should keep this property for a band that is off or at 0 dB.
- **The Faust wasm trap:** any repeated multiplication (`x*x`) compiles to a JavaScript `powf` call per sample. Use the house helper `sq(x) = x * min(1e30, max(-1e30, x));` (`comp.dsp:30`). The build **fails** on any JavaScript math import that is not on the allow-list (§2.2).
- **Oversampling precedent:** `acid.dsp:237–248` has a 2× oversampler for its hard clips (cubic interpolation, a Hann-windowed half-band low-pass, 5 samples of delay). Reuse the idea if your filter design needs it.

### 2.2 The build and its checks

- **Command:** `flock /root/projects/.heavy.lock npm run build -w packages/synth-dsp -- proeq` (one heavy job at a time on the phone; `build.ts:13`). Every `dsp/*.dsp` is built; there is no module list; an unchanged source (sha256) is skipped.
- **Output** in `apps/web/public/wam/proeq/`: `dsp-module.wasm`, `dsp-module-shared.wasm` (imports `env.memory`: the engine uses this one), `dsp-meta.json`, `index.js`, `descriptor.json`.
- **The descriptor** (generated; never hand-edited). Top-level keys as in `apps/web/public/wam/eq3/descriptor.json`: `identifier`, `name`, `version`, `isInstrument: false`, `hasAudioInput/Output`, `sharedModule`, `faustMeta {poly:false, voices:0}`, `sourceHash`, `imports`, `importsAllowed`, `latency`, `latencyMethod`, `parameters`, `licence`, `licenceDetail`, `cpu`. One parameter entry:
  ```json
  {"address":"/EQ3/low_freq","name":"low_freq","type":"hslider","min":40,"max":400,"default":120,"step":1,"unit":"Hz","curve":"log","index":40}
  ```
  `label`, `plate`, `hidden`, `taper` appear only when tagged (`facts.ts:125–149`).
- **The build fails when:** a JS import is not in `IMPORT_ALLOW["proeq"]` in `packages/synth-dsp/scripts/facts.ts` (each import needs a reason saying it runs at control rate: e.g. `eq3: { _expf: …, _powf: …, _tanf: … }`); the metadata does not match the compiled module (min, max, default read back); no sound within 1024 frames of an impulse.
- **Latency** is measured automatically (first output frame above 1e-7 after an impulse). A design with latency (linear phase, oversampling) reports it; the engine compensates paths at each destination merge, including channel, return, nested group and master inserts and format-2 return sends. External keys align at the keyed node; stem/freeze export skips each strip's actual latency (INV-015, LABS §96).
- **CPU** is measured by `scripts/measure.ts` (EngineCore at 48 kHz, 128-frame chunks, behind one held Psy Bass note, five alternating 20 s runs, median) and written to `descriptor.cpu`.
- **Licence scan** (`scripts/licence.ts`): every Faust library function is traced to its declared licence; the module's licence is its most restrictive part (own code < MIT < Faust-LGPL-with-exception < STK-4.3 < LGPL < unknown < GPL < AGPL). Own code is `LicenseRef-Creation-Studio-Original`; anything adapted from outside goes in `LICENCE_EXTRAS["proeq"]` with its notice. `studio licence-audit --profile sellable` **must still pass**: no GPL or AGPL code in shipped modules. You may read GPL sources to understand them; never copy them.
- **Two hard-coded lists** in `packages/synth-dsp/test/facts.test.ts` ("covers every module", "is read by studio licence-audit") must gain `proeq`.

### 2.3 How the engine runs it

- An insert lives in `channel.inserts.nodes`, `bus.inserts.nodes` (returns) or `song.master.inserts.nodes`. Each node becomes a unit with key `<owner>/<node.id>` (owner = channel id, bus id or `master`) in `executionOrder` (`compile.ts:215–234`). `bypass: true` compiles the node out (and rebuilds the graph).
- **Parameter events:** `{frame, key: "<owner>/<node>", param, value}`; a change applies at its exact frame (the graph renders per event span); results are identical for any chunk size.
- **Host-written parameters** (`bpm` for tempo-synced modules: `TEMPO_SYNCED` in `engine/events.ts:18`) are skipped by the page by name (`layouts.ts:76`). The Pro EQ needs none.
- **Meters back to the page:** a Faust `hbargraph` is read by `EngineCore.readParam(key, name)`; the page watches it with `transport.watch(key, name)` (up to 32 watches, `ring.ts:123`) and reads `transport.meter(id)` aligned to what is heard. That is a **single number** per watch, not a block of samples.
- **There is no spectrum or audio tap from the engine to the page today.** The only analysers are a WebAudio `AnalyserNode` on the master output (`apps/web/src/pages/Synth/audio.ts:356`) and an FFT used in tests (`packages/analysis/src/dsp.ts`). A spectrum behind the curve is **new engine work** (§4.3).

### 2.4 The song contract and the patch bay

- **The node** (`schema/patch.ts:7–15`): `{ id, module: { id: "proeq", version: "0.1.0" }, state: { params: Record<string, number>, data: Record<string, unknown> }, bypass: false }`. All band settings are `params`; `data` is for anything non-numeric (avoid it unless needed: params are what cables and undo understand).
- **A cable to a band parameter** (`schema/bay.ts:33`): `{ kind: "insert", owner: "<channel|bus|master>", node: "<node id>", param: "b3_freq" }`. The validator checks the node exists in that owner (`validate.ts:97`).
- **How a parameter becomes a cable's range** (`engine/convert.ts` `specOf`, used by page and engine alike): a log track when `min > 0` and (`curve` log, or unit Hz or s); dB handling when unit is dB; a switch when min 0, max 1, step 1; bipolar when `min = −max` with no unit. So **declare units and log scales honestly**: they decide how a knob, a macro and a painted shape move the parameter.
- **What must not be a cable target:** structural things (the patch bay never targets tempo, loop, sample, module or routing). For the Pro EQ that means: a band's **type** and **on/off** are ports today (stepped parameters are legal targets), but switching a filter type under a cable mid-note can click; decide (§5, Q7) whether type changes are smoothed or the type is marked not automatable (`ParamSpec.automatable` exists in `schema/module.ts` but nothing enforces it yet).
- **Every band parameter will be reachable** by the page's cable picker automatically (`apps/web/src/pages/Synth/bay.ts` `targetCatalog` makes every slider parameter of every insert a target) and by **wiring mode** (mark a parameter, then cable it in two taps).

### 2.5 The page

- **Panels from descriptors.** A module's controls are laid out by a layout map in `apps/web/src/pages/Synth/layouts.ts` (`LayoutMap = { module, plates: PlateDef[], quick?: Item[] }`, registered in `LAYOUTS`). **Every visible parameter must be placed or tagged hidden**; an unplaced one lands on a "More" plate and the panel tests fail (CLAUDE.md rule).
- **The newest example of adding an effect** is the Vowel effect (2026-10-02): `vowel.ts` (pure commands: `addVowelCommand` appends the node in one envelope), `vowelseam.ts` (one seam for the contract, with a fixture descriptor so the page can be built before the module exists), `parts/VowelSection.tsx` (an "Add" key when absent; otherwise an on/off toggle and the plates), plus entries in `LAYOUTS`, `FX_MAIN` (`bay.ts:423`, which parameters the cable picker suggests) and `FX_MODULES` (`parts/TrackFxSheet.tsx:26`). Follow this pattern.
- **The EQ3 curve today** (`parts/TrackFxSheet.tsx` `EqSection`, `eqcurve.ts`): a small SVG drawn from the song's parameter values with RBJ cookbook biquads at 48 kHz, an **approximation** of the module's real response, not draggable. The Pro EQ's curve must match its DSP (§4.2).
- **The precedent for a draggable canvas:** `parts/EnvelopeEditor.tsx` with its DOM-free geometry in `envelope.ts`, and `parts/ShapeEditor.tsx`. The house pointer pattern: hit-test on pointer down, `setPointerCapture`, ignore movement within the tap slop, send live values through `liveParam` while dragging (no song edit), commit **one command per gesture** on release, restore on cancel; a tap opens number entry; a second finger makes the drag fine (one tenth). Gesture logic lives in a pure, tested machine (`rollgesture.ts` is the model).
- **Controls are wrapped for wiring mode** (`<Wire target>` in `parts/Wire.tsx`, used by `FxKnob` in `parts/FxControls.tsx`). Use `FxKnob` and the wiring wrapper for the Pro EQ's knobs, and give the curve's band handles a way to be marked too (open: §5, Q8).
- **State in zustand:** selectors return primitives or are memoised (a selector that builds a new object re-renders forever: React error 185).

## 3. Decided

| Topic | Decision |
|---|---|
| Separate or replace | **A separate Pro EQ** beside EQ3. EQ3 stays the cheap default on every channel; the Pro EQ is added where needed. |
| Reference | FabFilter Pro-Q, for the interaction and the sound target, not its feature count. |
| Scope now | Six to eight bands; bell, low shelf, high shelf, low-pass, high-pass, notch; frequency, gain, width per band; a draggable curve; a spectrum behind it; accurate high-frequency shapes. |
| Patch bay | Every band parameter is a port (cables, macros, painted shapes, wiring mode). |
| Licence | Shipped code permissive; the sellable licence audit must pass. |
| When | PC week (the owner moves to a new PC; the build must still run on the phone). |

## 4. What the Pro EQ needs (requirements, with what is known)

### 4.1 Bands
- **Count:** six to eight (open: §5, Q1). Fixed slots (`b1_*` … `b8_*`) are simplest for a Faust module and for cables: a cable addresses `b3_freq` forever.
- **Per band:** `bN_on` (0/1), `bN_type` (stepped: bell, low shelf, high shelf, low-pass, high-pass, notch; maybe band-pass and tilt), `bN_freq` (Hz, log, about 10 Hz – 22 kHz), `bN_gain` (dB, about ±24 or ±30), `bN_q` (width; a log scale; the unit convention is open: Q or bandwidth in octaves), and for the cut filters `bN_slope` (6 to 48 dB/oct or more: open, §5, Q3).
- **Global:** `output` (dB), maybe `auto_gain` (open), later `mix`.
- **Neutral is bit-exact:** a band off, or at 0 dB for gain types, contributes nothing (see EQ3's additive design).

### 4.2 The response curve
- The page draws the **true** response from the same equations the DSP uses (no cookbook approximation), computed in a pure TypeScript module that a test compares against the module's measured response (impulse → FFT).
- Drag a node: horizontal = frequency, vertical = gain; pinch or a second-finger drag = width; tap = select and show its values; double tap = new band or reset (open); long press = type and on/off. One envelope per gesture.

### 4.3 The spectrum behind the curve (new engine work)
- Nothing in the engine sends audio or spectra to the page today. Options to research (§5, Q4): an analysis tap in the engine that writes a short ring of post-EQ samples into shared memory for the page to FFT; a Faust-side band-energy output (many `hbargraph`s, coarse); or a WebAudio `AnalyserNode` on a per-channel output (the engine renders all channels inside one Worker, so per-channel audio is not exposed as nodes today). The owner's preference is unknown; propose with costs.
- Pre and post spectra (Pro-Q shows both) are a stretch goal.

### 4.4 Accuracy near the top of the range
- Bilinear-transform (and TPT/SVF) filters cramp near Nyquist: a bell at 16 kHz loses its shape at 48 kHz. Research (§5, Q2): matched or "decramped" designs (Orfanidis, Vicanek's matched second-order filters, Massberg), the SVF with corrected Q, or oversampling. Choose by accuracy, cost on the phone, and licence.

### 4.5 Cost and latency
- Reference costs (descriptors, per instance, % of one phone core): EQ3 0.41, compressor 0.54, delay 0.39, limiter 0.42 (latency 96 samples), Room reverb 1.42, Vowel 0.54. A typical Lite song costs about 9.4 % of one core (LABS §27).
- A target to propose and measure: an eight-band Pro EQ under about 2 % of a phone core with zero latency in its default mode. Report actual numbers; never pin them in tests.

## 5. Decisions taken and open questions

The ★ questions have been resolved through implementation (delivered 2026-10-04, LABS §55–59; B21 merged 2026-10-11, LABS §62), with the slopes decision remaining open for user choice:

| Question / Topic | Decision Taken | Status |
|---|---|---|
| 1. ★ Bands count | **Eight stable bands** (slots). | Decided & built |
| 2. Filter design | **Single-bank SVF with frozen smoother** (Signalsmith MIT) generated from `equations.mjs`. | Decided & built |
| 3. ★ Cut slopes | **6/12 dB on bands 2–7; 6–48 dB on bands 1 and 8.** User decision on steep slopes across all bands remains open (INV-135). | Built (slopes open, INV-135) |
| 4. ★ Spectrum | **Final master output only** via WebAudio `AnalyserNode`; per-insert spectrum deferred (INV-013). | Decided & built |
| 5. Width | **Q (0.1–18)**, log-tapered. | Decided & built |
| 6. ★ Gain range | **±24 dB**, no auto-gain. | Decided & built |
| 7. Band type changes | **Click-free via 10 ms delta fade** to neutral. | Decided & built |
| 8. ★ Wiring mode | **Curve handles open Freq / Gain / Q chips**; atomic "Connect XY to band" recipe (two cables). | Decided & built |
| 9. Stereo | **Linked stereo** in the DAW module (`proeq`); M/S in standalone tool only. | Decided & built |
| 10. Engine & B21 | **DAW integration delivered 2026-10-04** (58 ports, 4.335% phone core, zero latency). **B21 handover merged 2026-10-11** (LABS §62). | Built & merged |

### Original research questions (historical)

1. ★ Six or eight bands (or variable with a fixed maximum)?
2. Which filter design gives accurate shapes to 20 kHz at 48 kHz within the phone budget, with a permissive licence? Cite sources, tag each claim MEASURED / MODEL / FOLKLORE as `docs/synth/research/acid-303-research-2026-10-02.md` does, and check licences.
3. ★ Cut slopes: which set (6/12/18/24/36/48/96 dB/oct)? Brickwall?
4. ★ The spectrum: how to get audio or spectra from the engine to the page (§4.3); cost on the phone; refresh rate.
5. Width: Q, bandwidth in octaves, or Pro-Q-style; how width maps for shelves and cuts.
6. ★ Gain range (±24 or ±30 dB) and an output stage (auto gain or not).
7. Band type changes under a cable or a drag: crossfade between filter states, or mark `type` not automatable (needs a small engine rule, owner of the schema is the coordinator).
8. ★ How the curve's band handles take part in wiring mode (marking a handle marks its frequency and gain? both?).
9. Stereo: linked stereo now; is mid/side per band worth designing the parameter names for now (`bN_stereo`) so it can come later without a version break?
10. Dynamic bands and linear phase are later: does anything in the first version's design block them?

## 6. Later (deliberately out of the first version)

Dynamic EQ per band, linear-phase mode (reports latency; bus compensation verified in LABS §96), mid/side per band, a spectrum "match" or collision view, a piano-key display of band frequencies, per-band solo/listen, oversampling modes, presets beyond a few factory Sounds.

## 7. Rules that bind you

- **Ownership:** a Faust module and its build facts are engine work (`packages/synth-dsp/**`, the descriptor in `apps/web/public/wam/proeq/`); the panel, curve and section are page work (`apps/web/src/pages/Synth/**`). Schema, `commands.ts` and `validate.ts` changes go through the project's coordinator (none should be needed for a first version).
- **Heavy commands** (builds, tests, Faust compiles) one at a time under `flock /root/projects/.heavy.lock`.
- **Tests never pin measured numbers** (CPU, exact levels); goldens are updated only on purpose (`UPDATE_GOLDENS=1`) with a reason.
- **No per-sample JavaScript maths** (the `sq()` rule; the import allow-list).
- **Licences permissive; every module records its licence.**
- **Nothing spends money; no route that changes state answers a GET.**
- **A new parameter gets a place in its layout map.**

## 8. Tests the module must have (patterns in `packages/synth/test/a3b.test.ts`, `vowel.test.ts`)

- **Neutral is bit-exact:** all bands off or at 0 dB return the input bit for bit (`Buffer.equals`), whatever the frequencies (EQ3's test, a3b:72).
- **Response:** for each band type, the measured response (impulse → FFT, `packages/analysis/src/dsp.ts`) matches the page's curve maths within a tolerance you justify, including near 16–20 kHz.
- **No jump:** moving each continuous parameter during a signal does not step (a3b:103–129: jump over 64 frames below 2× the reference slope).
- **Determinism:** identical output for chunk sizes 64, 100, 128, 512, 1000.
- **Golden:** one engine golden (`golden("proeq-v1", …)`).
- **Licence recorded and permissive; cost recorded, not pinned** (vowel:204, :209).
- **Page:** the layout holds every descriptor parameter (nothing on "More"); the curve maths equals the module's response; one envelope per drag gesture; undo restores.

## 9. Definition of done

1. `proeq` builds, passes its tests and the facts tests; `studio licence-audit --profile sellable` passes.
2. It can be added to any channel, return or the master from the Track FX sheet, beside EQ3; it shows its curve with draggable bands over a live spectrum; every band parameter is reachable from the cable picker and wiring mode.
3. The curve the page draws equals what the module does (test).
4. Cost and latency measured and written in the descriptor and in a LABS section; the phone plays the starter song plus three Pro EQs without dropouts.
5. **Audition files for the owner's ears** (rendered offline with the engine, as `packages/synth-dsp/scripts/audition-*.ts` do): a sweep of each band type on pink noise and on a mix, a bell at 16 kHz against the same bell in EQ3, cuts at each slope; files copied to the phone's Download folder and opened for listening.
6. Docs updated: `LABS.md` (findings and numbers), `docs/synth/PLAN.md` (the task marked), this file (decisions taken, questions closed).

## 10. What this document does not know

- The owner's answers to the ★ questions.
- Whether a per-channel spectrum is affordable on the phone at a useful refresh rate.
- How the PC's browser and audio stack change the budget (the plan moves heavy work to the PC; nothing is measured there yet).
- Whether Pro-Q's specific behaviours (its width law, its "natural phase" mode) are documented anywhere citable.

Start with §5, Q2 and Q4: they decide the architecture. Then propose answers to the ★ questions with evidence, so the owner decides with real trade-offs in front of them.
