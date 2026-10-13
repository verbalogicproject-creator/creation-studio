# W3: matrix and drag-to-knob handoff — 2026-10-13

Work is **uncommitted** in `../cs-wt-w3`, branch `codex/wt-w3`. No push, network, browser, spending, schema/commands/validate/events edit, or server start. The checkout was clean initially. The task-specific owned-file list takes precedence over the generic HANDOFF/commit instructions: coordinator updates HANDOFF after review. Generated runtime bundles, SAG and the surface graph are included because the task requires the live engine and refreshed artifacts.

## Parts and evidence

| Part | Status | Implementation and limits |
|---|---|---|
| 1. Matrix members | **Done** | `packages/synth/src/engine/wavetable.ts:118`: slots 9–16; all sixteen curve, bipolar, aux source/amount and bypass members; Macro 5–8; appended random, aftertouch and bend sources. Version 0.4.0, 282 descriptor parameters. The W2 parameter prefix and all saved source/target IDs stay fixed. Continuous destinations append, including route amounts/curves. All editable additions are placed in `packages/plugin-ui/src/layouts/instruments.ts`; source readouts are hidden read-only meters. |
| 2. Source chips | **Done; Chrome pending** | Reusable `packages/plugin-ui/src/kit/ModChip.tsx:8`, source colours/read-only meters and keyboard selection. The Wavetable strip presents Env 2–4, LFO 1–4, Rand, Macro 1–8, Vel, Key, Wheel, AT and Bend. Applied read-back selects the first sounding voice (`wavetable.ts:396`). Unused-source preview has separate state so observing cannot change later audio. |
| 3. Drag to knobs / menu | **Done; Chrome pending** | `packages/plugin-ui/src/instruments/wavetable/matrix-model.ts:50` allocates the next free slot with a single multi-port gesture and resets all stale slot controls. Default amount 0.5, signed LFO/bend polarity retained, envelopes unipolar. `kit/Knob.tsx:109` implements drop/ghost, coloured per-source rings (duplicates aggregate, stronger sources drawn last), Alt-drag amount, Shift+Alt polarity, Escape cancellation, and keyboard equivalents. `kit/ParamMenu.tsx:56` adds the native-source submenu, route amount/polarity/remove. Aux affects both aggregate and coloured range previews. |
| 4. Matrix | **Done; Chrome pending** | `WavetableFace.tsx:186`: table with source, amount, destination, aux source, aux amount, draggable curve, polarity, bypass and applied destination value. Source filtering, destination sorting, cosmetic row reordering and its Alt+Up/Down path. Eight initial rows; extras mount hidden for discovery, become visible when used, or through Add row. Badge counts populated routes, including bypassed ones. The persisted tab id remains `routes`; its displayed title is Matrix. |
| 5. ParamBridge / desk adapter | **Done** | **No new bridge method needed**: `begin([...])` already makes one envelope. Existing `tableModulation` now covers all sixteen slots and aux/bypass/polarity. The desk change is deliberately small (`apps/web/src/pages/Synth/pluginbridge.ts:218`, `:551`): change fan-out recognizes slots 9–16; long multi-port gestures use a compact history label. The old detailed label overflowed the command envelope's 120-character limit and refused real route creation. Own regression at `pluginbridge.test.ts:431` passes creation, exactly one undo step, undo/redo, cancellation, target polling and read-only chip polling. |
| 6. Acceptance / auditions | **Done for local checks; coordinator gates pending** | Evidence below. Chrome/real playback, the full benchmark and the user's ear remain unverified. |

**Raw MIDI limitation:** aftertouch and pitch bend are working numeric source ports, usable through parameter events, automation and cables. Hardware delivery is **not found** in the current native dispatch: `packages/synth/src/engine/core.ts:522` forwards note messages, panic and CC1 only. Raw channel pressure/poly pressure/bend forwarding needs a coordinator edit there, outside this lane. No hardware MIDI claim is made. Bipolar 1 deliberately preserves the old native polarity: it does not convert old envelope/velocity/macro values to −1..1.

“Newest route” follows creation order within the mounted bridge, including reuse of an earlier free slot; when loaded from saved data it falls back to slot order, since the existing numeric route format stores no creation timestamp. Row ordering and source selection are local view state and make no song edit. The Matrix Live column explicitly shows the applied **destination**, not a fabricated UI modulation oscillator. Unused chip curves begin their display preview when watched, without advancing dormant audio state.

## Acceptance results

- **Bit-identity:** fourteen source-specific SHA-256 fixtures were captured from the unchanged W2 engine before editing, using 12,000 stereo frames at 48 kHz. All fourteen match with explicit curve 0 / bipolar 1. Fixtures: `packages/synth/test/fixtures/wavetable-w3-legacy.json`; tests: `packages/synth/test/wavetable-matrix.test.ts:19`. These are compatibility waveform fixtures, not pinned CPU/level measurements.
- **Curve / aux:** exact identity at curve 0; signed/unipolar mapping; endpoint/sign checks; aux value × aux amount scales the shaped route, and aux Off is identity. Aux-only LFO/envelope sources advance. An internal route to another route's depth works on both legacy and subblock paths.
- **Outer patch bay:** a real compiled song cables a surface slider into `mod16_depth`; the depth and destination settle to the direct-setting result. Saved values remain distinct from applied read-back.
- **Offline/live:** prequeued offline events equal streamed 128-frame live events sample-for-sample with slot 16, velocity curve, aux aftertouch, parameter moves and note-off. Arbitrary chunk parity remains covered by the existing compiler test. Browser audio scheduling remains unverified.
- **Observation:** watched/unwatched audio is sample-exact, including activating an envelope/LFO route after previewing unused sources.
- **Extremes:** 60 s = **2,880,000 stereo frames** at 48 kHz, sixteen routes, both oscillators at eight copies, extreme curves/depth/aux, ladder filters, resonance/drive and highest note. **Zero nonfinite samples.** This is a bounded-state acceptance, not a sonic-quality or clipping claim for that extreme patch.
- **Factory Sounds:** all **38** apply without rewriting their saved params or table/shape data. Old Sounds files are unchanged. New Sounds: `wt-w3-macro-bright` (Macro 5 drives cutoff and position), `wt-w3-velocity-curve` (velocity → cutoff, curve 0.6).

## Short same-session CPU

Existing `packages/synth/scripts/bench-wt.ts`, Node v22.23.3, Ryzen 7 5800XT, 48 kHz / 128 frames, **3 × 1 s**, existing 2 s audio warm-up, active minus idle, median. Old build measured before edits; final implementation measured in the same worker session. Pro EQ 0.1.0 reference medians old/new **2.156 / 2.185 % PC**, pooled **2.1705**. Phone estimate uses PC × 4.335 / pooled reference for both builds.

| Scenario | Old % PC | New % PC | Change | Old → new estimated phone units |
|---|---:|---:|---:|---:|
| Two oscillators, eight voices × one copy, LP | 13.173 | 13.446 | +2.07% | 26.310 → 26.855 |
| Two oscillators, eight voices × four copies, bend + ladder + old LFO route | 31.655 | 34.102 | +7.73% | 63.222 → 68.110 |

An intermediate short run ranged as high as +11.60% in the heavy scenario before limiting legacy offset clearing to the old parameter prefix. Final raw logs: `/tmp/wt-w3-before.log`, `/tmp/wt-w3-after-offsets.log`. Short timings are noisy; **the full 20 s × 5 run was not run in this sandbox**. Coordinator must qualify old/new back-to-back with `node --import tsx packages/synth/scripts/bench-wt.ts --seconds 20 --reps 5 --json`. The committed descriptor's **3.260 qualified phone units per voice** remain unchanged; no PC timing was written into `descriptor.cpu`.

## Gates

- `npm run typecheck`: **pass**.
- Broad focused gate: **40 files / 605 tests passed** (Wavetable engine/read-back/matrix/voice feed; all `packages/plugin-ui`; Wavetable table/Add track; Wavetable Sounds, general Sounds, Sound module helpers; real adapter; `apps/web/src/desk/wording.test.ts`). No whole-suite run.
- After the final legacy-offset optimization: **6 files / 74 tests passed**, covering all Wavetable engine contracts, voice feed, regenerated runtime freshness and the additional Psy FX Sounds tests. Earlier face/adapter code is unchanged from the broad gate.
- `npm run bundle -w packages/synth`: regenerated all four committed runtime bundles; freshness check passes.
- `npm run build`: **pass** after the final engine and artifact changes. Existing chunk-size/dynamic-import warnings remain.
- Sellable licence audit: **pass**, **38 modules / 158 production dependencies**, no GPL/AGPL or non-permissive production dependencies. No Vital source read, no new dependency.
- SAG deliberately regenerated first: **7 tests passed**. Surface graph regenerated second, after LABS §110: **12 tests passed**. Final read-only drift/integrity check: **2 files / 19 tests passed**.
- `git diff --check`: **pass**. No server, browser, worker benchmark, or test runner left running.

The `tsx` CLI was denied opening its Unix IPC socket (`EPERM`). The single alternative, `node --import tsx …`, worked; that blocked launcher was not retried.

## Chrome checks and keyboard paths

**Not yet safe to test in a browser here: no server is running.** The coordinator should serve this built checkout on its throwaway port/data and use only the **Browser checks** song. Run the usual geometry and keys gates at 100% and 200%, then a new `~/pw/desk-wt-matrix.mjs`. That script is **not created in `~/pw`** by this worker (outside writable roots); the assertions below are a concrete helper to put into the coordinator's harness, which already opens the dedicated song and a fresh Wavetable face.

| Pointer action | Keyboard equivalent | Chrome assertion |
|---|---|---|
| Drag LFO 1 chip onto cutoff | Select chip with Enter/Space; focus cutoff dial and Enter | One route/envelope, amount 0.5, polarity Bipolar; coloured ring; Ctrl+Z removes both. |
| Chip approaches knob | Select chip and focus knob | Ghost ring previews the default range and disappears on Escape/drop. |
| Alt-drag cutoff | Alt+Up/Down on cutoff | Newest route amount changes; saved cutoff stays fixed; one undo per drag; Escape cancels. |
| Shift+Alt on cutoff | Shift+Alt+Up/Down on cutoff | Newest route toggles polarity once; one undo. |
| Right-click knob | Shift+F10, Enter on Modulate with… | Source choices and existing amount/remove controls work; return focus to knob. |
| Drag curve | Arrows/Shift+arrows on curve; Home resets | Curve changes with one gesture/undo, Escape restores. |
| Drag row number | Alt+Up/Down on row number | Cosmetic order changes; slot IDs and song revision do not. |
| Use slot 9–16 | Add row; keyboard source/destination pickers | Off slots remain undisplayed; used slot appears and its port can be revealed. |

Suggested helper for a coordinator Playwright script (**not executed here**):

```js
// The harness must first verify Browser checks is loaded and initialize a fresh Wavetable.
// Pass the already-open face locator; never initialize/replace a song inside this helper.
export async function checkW3(page, face, expect) {
  await face.getByRole("tab", { name: "Sub and filter", exact: true }).click();
  const cutoff = face.getByRole("slider", { name: "Cutoff", exact: true });
  const knob = face.locator('.pf-knob[data-param="filter_cutoff"]');
  const chip = face.getByRole("button", { name: "Modulate with LFO 1", exact: true });
  await expect(knob).toHaveAttribute("data-mod-route-count", "0");
  await chip.dragTo(cutoff);
  await expect(knob).toHaveAttribute("data-mod-route-count", "1");
  await expect(knob.locator('.pf-source-ring[data-mod-source="2"]')).toHaveCount(1);
  await cutoff.focus();
  await page.keyboard.press("Control+z");
  await expect(knob).toHaveAttribute("data-mod-route-count", "0");
  await chip.press("Enter");
  await cutoff.focus();
  await expect(knob.locator(".pf-ghost-ring")).toHaveCount(1);
  await cutoff.press("Enter");
  await expect(knob).toHaveAttribute("data-mod-route-count", "1");
  const base = await cutoff.getAttribute("aria-valuenow");
  await cutoff.press("Alt+ArrowUp");
  await expect(cutoff).toHaveAttribute("aria-valuenow", base);
  await face.getByRole("tab", { name: "Matrix", exact: true }).click();
  await expect(face.getByRole("slider", { name: "Route 1 depth", exact: true }))
    .toHaveAttribute("aria-valuenow", "0.52");
  const curve = face.getByRole("slider", { name: "Route 1 curve", exact: true });
  await curve.press("ArrowUp");
  await expect(curve).toHaveAttribute("aria-valuenow", "0.020000000000000018");
  await curve.press("Home");
  await expect(curve).toHaveAttribute("aria-valuenow", "0");
  await face.getByRole("tab", { name: "Sub and filter", exact: true }).click();
  await cutoff.press("Shift+Alt+ArrowUp");
  await cutoff.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "filter_cutoff actions", exact: true });
  await menu.getByText("Modulate with…", { exact: true }).first().press("Enter");
  await expect(menu.getByRole("menuitem", { name: "Remove route 1", exact: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Remove route 1", exact: true }).click();
  await expect(knob).toHaveAttribute("data-mod-route-count", "0");
}
```

Also inspect native pointer capture/cancellation, the ghost while actually dragging, menu sliders, destination horizontal scrolling, coloured-ring clarity with multiple sources, extra-row reveal, audition/read-back, and detached face document behavior. Source-specific action IDs are minted by the kit; new custom face action names are not individually listed in the older generic SAG face-action catalog (`apps/web/src/desk/sag/surface.ts:28`). Coordinator should extend that catalog if these need Copilot `ui.act` discovery; numeric ports are already present in regenerated SAG/graph.

## What needs the user's ear

`node --import tsx packages/synth/scripts/audition-wt-w3.ts /tmp/wt-w3-audition` rendered four solo float32 WAVs, with matching song JSON and `measurements.json`. No normalization.

| Audition | Peak dBFS | RMS dBFS |
|---|---:|---:|
| Macro 5 opens filter and moves position together | −17.09 | −27.92 |
| Velocity → cutoff, curve 0.6 | −15.84 | −27.53 |
| Velocity → level, curve 0 | −16.06 | −29.69 |
| Velocity → level, curve 0.6 | −16.06 | −30.40 |

Each render is **182,897 frames / 3.810 s** at 48 kHz, finite, below full scale. Paired curve comparison: RMS change **−0.713 dB**, peak change **0 dB**, difference RMS **−42.934 dBFS**. Full-velocity notes share the endpoint; the curve changes the quieter notes. Listen for that touch response, the linked filter/position brightness, and zippering/clicks while amounts and polarity move. None has been heard by the worker or user.

Downloads delivery is outside this sandbox's writable roots. Coordinator can copy `/tmp/wt-w3-audition` into `~/Downloads/`, or regenerate directly there. Do not commit WAVs, sample packs or `artifacts/`.

## Proposed commits (coordinator only)

Each subject ends with the user-requested attribution; no commit was made:

1. `W3 append matrix controls and source read-back with exact W2 compatibility — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>` — engine, descriptor, compatibility fixtures/tests and generated runtime bundles.
2. `W3 keep desk multi-port route gestures undoable within history label limits — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>` — **separate small host commit:** only `pluginbridge.ts` and its own test; coordinator reviews the adapter behavior. No new optional bridge call.
3. `W3 add source chips, knob rings and keyboard-accessible Matrix controls — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>` — plugin-ui bridge range update, kit, Wavetable face/model/layout/tests.
4. `W3 add modulation Sounds, paired auditions and refreshed evidence — Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>` — two Sounds/index/tests, audition script, LABS §110, worker report, SAG then surface graph.
