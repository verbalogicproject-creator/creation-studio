# Pro EQ: completion refinements (CPU fix + full DAW integration)

> **Status (2026-10-11): Delivered 2026-10-04 (LABS §55–59).**
> - Pro EQ CPU fix (single bank, frozen smoother) and full DAW integration delivered.
> - Registered `wam/proeq` has 58 ports, zero latency, 4.335% phone core per instance.
> - High-quality FX tab (`HqFxView.tsx`), response curve, wiring chips, and XY macro recipe landed.
> - B21 engine-owned controls handover merged 2026-10-11 (LABS §62).
> - Slopes: 6/12 dB on bands 2–7, 6–48 dB on bands 1/8. Steep slopes on all bands remains an open user decision (INV-135).

## Decisions taken (2026-10-04 / 2026-10-11)

| Topic | Decision | Status |
|---|---|---|
| Architecture | Ported to DAW as `wam/proeq` with 58 ports; 4.335% phone core per instance. | Delivered (2026-10-04, LABS §55–59) |
| FX Tab | High-quality FX tab (`HqFxView.tsx`) with target strip and insert manager. | Delivered |
| Slopes | 6/12 dB on bands 2–7; 6–48 dB on bands 1 and 8. | Built (open decision for all bands, INV-135) |
| Wiring & Macros | Handles open Freq / Gain / Q chips; atomic XY frequency/gain recipe. | Delivered |
| Page Handover (B21) | Engine owns control and macro cables; live curve read-back. | Merged (2026-10-11, LABS §62) |

Brief for the next Codex session, 2026-10-03. Read `AGENTS.md`, `HANDOFF.md`, then this file. The host contracts with file and line are in `docs/synth/parametric-eq-SOT.md` §2. Do not repeat its research; it is right.

**The goal:** the Pro EQ from `tools/proeq/` becomes a real DAW effect. You can insert it on any channel, return or master; it plays in the engine live and offline; you edit it in a new **High-quality FX** tab with its draggable curve and spectrum; and every band parameter is a patch-bay port reachable by cables, macros, painted shapes and wiring mode. The Pro EQ is the first module of that tab; the tab is built for more (a pro compressor, a saturator, a limiter later).

Work in stages, commit after each one, and do not start a stage before the previous one passes its check.

---

## Stage 1: the CPU fix (required before anything enters the DAW)

**Why it costs 27–29% of a core:** `src/proeq.dsp` always runs the worst case. There are 8 bands × Mid and Side × 4 cascade stages × **2 crossfade banks** = 128 SVFs every sample, each with 5 one-pole coefficient smoothers (640 smoothers) plus a `hold` loop per coefficient. Faust has no real branching, so bands that are off and unused stages cost the same as active ones; that is why the neutral setting costs as much as eight active bands, and why `enable` gating changed nothing.

Change `scripts/faust-source.mjs` and `src/equations.mjs` (keep the single equation source), not the generated `.dsp` by hand:

1. **Drop the second bank.** On a type or slope change, fade that band's additive delta to 0 over about 10 ms, switch the coefficients while it is silent, then fade back in. The band is additive (`x + delta`), so the dip only makes that band neutral briefly; nothing clicks. This halves the work and removes the `fade`/`hold` state machines.
2. **Give the full slope cascade only to the bands that need it.** Bands 1 and 8 keep 4 stages (6 to 48 dB/oct). Bands 2–7 get one stage: bell, shelves, notch and 6/12 dB cuts. That is 14 stages instead of 32. The UI limits slopes per band to match (show the steeper slopes only on bands 1 and 8). This is a product decision: tell the user in your report.
3. **Smooth less.** The fewest per-sample smoothers that still give no zipper noise. For example, smooth `g` and `r` plus one mix gain per band, and derive the rest. Prove "no zipper" with the existing extreme-transition and no-step tests.
4. Keep everything that passes today: exact neutrality, M/S isolation, block-size determinism, the response within 0.15 dB of the model (44.1/48/96 kHz), control-rate math imports.

**Measure** with the DAW's method (`packages/synth-dsp/scripts/measure.ts`, after Stage 2 step 1 puts it in the build) and with `tools/proeq/scripts/benchmark.mjs` for before and after.

**Pass line:** under 5% of a phone core with eight active bands, with all of today's tests green.

**If it misses:** report the number and stop. Do not start a hand-written kernel; that is engine work (a native effect unit beside `engine/sampler.ts`) and needs the user's decision. The stretch target stays about 2%.

---

## Stage 2: the module in the DAW build

Follow SOT §2.1–2.2 exactly:

1. Generate the Faust file into `packages/synth-dsp/dsp/proeq.dsp`, keeping the generator in `tools/proeq`, or moving it to `packages/synth-dsp/scripts/` if it is cleaner. The header comment explains the design.
2. Give the parameters honest tags so `engine/convert.ts specOf` maps cables correctly: `b<n>_freq` `[unit:Hz][scale:log]`, `b<n>_gain` `[unit:dB]`, `b<n>_q` `[scale:log]`, `b<n>_on` a 0/1 switch. Add `[label:...]` tags ("Band 3 · Freq").
3. Make three registrations:
   - `IMPORT_ALLOW["proeq"]` in `packages/synth-dsp/scripts/facts.ts`, each import with its control-rate reason;
   - `LICENCE_EXTRAS["proeq"]` with the Signalsmith MIT notice;
   - `proeq` in both hard-coded lists in `packages/synth-dsp/test/facts.test.ts`.
4. Build with `flock /root/projects/.heavy.lock npm run build -w packages/synth-dsp -- proeq`, which writes `apps/web/public/wam/proeq/`. Run `measure.ts` and `studio licence-audit --profile sellable`; both must pass.
5. Engine tests in `packages/synth/test/`:
   - a song with a `proeq` insert renders bit-identically live and offline, and for any chunk size;
   - a parameter event lands on its frame;
   - neutral equals the input.
   
   Never pin CPU or levels.

**No schema change is needed.** An insert node is `{id, module:{id:"proeq", version}, state:{params}, bypass}` (`schema/patch.ts`). If you believe the schema must change, stop and ask: only the coordinator edits `schema/**`, `commands.ts` and `validate.ts`.

---

## Stage 3: the High-quality FX tab

A new view in `apps/web/src/pages/Synth/parts/ViewNav.tsx` (`VIEWS`), label **"FX"**, with its own icon in `controls/icons.tsx`. Update `shell.test.tsx` for the new view, and check that the nav still fits at 412 px with the Wire key.

The view, as `parts/HqFxView.tsx` plus a pure model `hqfx.ts`:

- **The target strip:** pick the owner (each channel by name, each return, Master). It shows that owner's HQ inserts in order, with on/off, bypass, remove and reorder, all through command envelopes.
- **"Add effect":** a list of HQ modules. Today it holds Pro EQ only; it is driven by one constant `HQ_FX = ["proeq"]`, so the next module is one line plus its editor.
- **The editor area:** the selected insert's full editor. The Pro EQ editor is a port of the standalone page into React: graph, band handles, inspector, band chips, Add band. Leave out the player, presets file I/O and A/B for now; those can follow.
- **The pure parts move in, tested with vitest:**
  - geometry (`freqAt`, `xAt`, `gainAt`, `yAt`, `pinchQ`);
  - the band model (`addBand`, `sectionPlan`);
  - the response (`response.mjs` plus generated `design.mjs`);
  
  as `apps/web/src/pages/Synth/proeq/*.ts`, generated from the same equation source. **The curve the page draws must be the module's real response**, not EQ3's RBJ approximation.
- **The gesture:** follow the house pattern (SOT §2.5, `rollgesture.ts` as the model):
  - a DOM-free gesture machine;
  - `setPointerCapture`;
  - live values through `liveParam` while dragging, with no song edit;
  - **one command per gesture** on release, restore on cancel;
  - tap opens number entry, pinch sets Q, a second finger makes the drag fine.
- **The quick path stays:** in `parts/TrackFxSheet.tsx` add `proeq` to `FX_MODULES`, with a compact row (on/off, a small curve, "Open in FX" jumping to the tab with that insert selected). Add a layout map in `layouts.ts` (every visible parameter placed: CLAUDE.md rule) and `FX_MAIN.proeq` in `bay.ts` (suggest freq/gain/q of enabled bands; never type, slope or stereo).
- **The spectrum:** the engine has no tap today (SOT §2.3).
  - **First version:** pre/post spectrum on the **master** insert only, from the existing `AnalyserNode` (`audio.ts`), drawn behind the curve; label it so.
  - **Per-insert spectrum** is engine work: the render Worker copies an insert's input and output blocks into a ring aligned with what is heard, and the page FFTs them in the Worker you already have (`spectrum-worker.mjs`). Plan it in your report and build it only if the user approves.

---

## Stage 4: wiring mode, macros, cables (the integration that makes it ours)

- **Cables work by themselves:** `bay.ts targetCatalog` already lists every slider parameter of every insert. Check that the picker shows "Pro EQ · Band 3 · Freq" with the labels from Stage 2.
- **Wiring mode:** every inspector knob uses `FxKnob` (`parts/FxControls.tsx`), so it is wrapped in `<Wire target>` (`parts/Wire.tsx`) and gets a socket.
  - **Band handles on the curve:** in wiring mode a tap on a handle opens three chips, Freq / Gain / Q. Each chip marks that `{kind:"insert", owner, node, param}`. A drag does nothing in wiring mode (the `WireHost` capture handler).
  - Marked handles show the filled socket ring, never colour alone.
- **Macros:**
  - **"Connect XY to band"** in the Marked sheet or band menu: one envelope, two cables, XY x → `b<n>_freq` and XY y → `b<n>_gain`. This is the natural mapping of a curve handle to an XY pad. Build it against the song that already has the control, as `newControlAndCable` does.
  - A cable-driven band's handle **moves on the curve** while the song plays. Read `appliedValue` / `transport` read-back the way engine-owned controls do. This depends on B21, the handover in `HANDOFF.md`. If B21 is not finished, show the base value and say so in the report.
- **Modulation blocks:** a painted shape targeting `b<n>_freq` plays where its blocks are on the playlist. Add an offline render test: a filter sweep on a Pro EQ band, rendered through `node/export.ts`, with the sweep present in the output (compare spectra in two windows, no pinned numbers).
- **Type, slope and stereo** stay ports in the schema but are left out of suggestions. Switching type under a cable is click-free by Stage 1's fade; test it.

---

## Definition of done

1. Stage 1 passes under 5% with the old tests green; the number is measured with `measure.ts` and recorded in `descriptor.cpu`.
2. `npm run typecheck`, `npm run build` and `npm test` pass, each run alone under the heavy lock (the full suite takes about 10 min, so run it in the background).
3. A Chrome check at 412 px with nothing else running:
   - the FX tab opens;
   - Add Pro EQ on a channel;
   - drag a band and hear it;
   - undo is one step per drag;
   - wiring mode marks a handle chip;
   - "Connect XY to band" moves the sound;
   - 0 underruns with three Pro EQs on the starter song.
4. Offline export of a song with a modulated Pro EQ band: copy it to `/storage/emulated/0/Download/`, then `termux-open` it.
5. Update `HANDOFF.md` and `LABS.md`: a new numbered section with the measured numbers and what is unverified. Update the SOT's §0 note to say the integration has landed.
6. Then tell the user it is **safe to test**: what to open, what to drag, what to listen for.

## Not in scope (ask first)

- a native or hand-written kernel;
- per-insert spectrum taps;
- schema changes;
- VST3 packaging;
- linear phase, dynamic bands, oversampling;
- factory Sounds for the EQ.
