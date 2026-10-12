# Task: WT3, the Wavetable face from the approved compact design (and the kit's Tabs). Sol `high`, clone `../cs-wt3`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19; the plugin family in `packages/plugin-ui`). **The design is approved by the user (2026-10-12, compact with tabs):** `docs/design/instruments/claude/wavetable.html` with `family.css` and `family.js` (`PF.tabs`). Read `docs/design/plugin-spec.md` and `docs/design/instrument-spec.md` (the family rules), and one built face end to end: `packages/plugin-ui/src/instruments/acid/` and how it registers in `apps/web/src/desk/windows/plugins.tsx`.
- **Where:** only `../cs-wt3` (branch `codex/wt3`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists

- The engine and descriptor: `apps/web/public/wam/wavetable/descriptor.json`; its generic layout `WAVETABLE_LAYOUT` in `packages/plugin-ui/src/layouts/instruments.ts:474` (the comment there: table selection and editor belong to WT3).
- The bridge: `ParamBridge` (`packages/plugin-ui/src/bridge.ts`), the studio adapter `apps/web/src/pages/Synth/pluginbridge.ts` with `action("table", { osc, ref })` (`:279`, one undo step), tables served by `apps/server/src/wavetables.ts` (`/api/wavetables`, ids `wt:<pack>/<name>`), the desk's table browser `apps/web/src/desk/tools/Wavetables.tsx` (how frames are fetched and decoded today).
- The kit (`packages/plugin-ui/src/kit/`): Knob, Segments, Latch, Glass, Meter, PresetStrip, the key strip in `Instrument.tsx`, EnvelopeGraph, modulation arcs; `mockBridge` for tests.

## The task

1. **Kit `Tabs` and `Rail`** (`packages/plugin-ui/src/kit/Tabs.tsx`, exported from `kit/index.ts`): the mockup's tabbed deck (tab bar on the deck's lip, one panel visible, panels all one height so the keys never move, the WAI-ARIA tabs keyboard pattern, the chosen tab remembered per face in `localStorage` with try/catch), a patina dot on a tab whose panel holds a cabled control (from the bridge's modulation state, not the DOM), an optional count (routes on). `Rail` is the right column for performance controls. FX3 (Psy FX) reuses both: keep the props small and documented.
2. **Table frames for faces, read only:** `ParamBridge.table?: { frames(osc: 1 | 2): Float32Array[] | undefined; name(osc): string | undefined; list(): { ref: string; name: string; frames: number }[]; subscribe(f): () => void }` in the contract (optional, so other faces are untouched), implemented in the studio adapter from the existing wavetable fetch/decode (cache per ref), and in `mockBridge` with generated frames.
3. **The face** `packages/plugin-ui/src/instruments/wavetable/` (`WavetableFace.tsx`, `wavetable-face.css`, `index.ts`), registered in `plugins.tsx`, faithful to the mockup:
   - the glass: the frame stack drawn in 3D (SVG, frames as offset traces, the current frame bright, a patina band where a route moves Position, the live frame sweeping when it moves), drag up or down to move Position, the wheel bends the warp, double-click resets; the Oscillator 1/2 switch; the table name button opening a table list (the `table` action, one undo step); the right half "what you hear": the current frame after the warp, the raw frame dashed;
   - the deck in `Tabs`: Oscillator (the switch's oscillator only), Sub and filter, Envelopes (EnvelopeGraph), LFOs, Routes (the eight mod slots: source, target, depth), Voice; the `Rail` with Macros 1 to 4, Mod wheel and Output;
   - the key strip under the deck (audition through the bridge, as the other instrument faces do).
   Every placed control is a real descriptor parameter; the layout map gains the face's plates or marks parameters hidden, so the panel and no-loose-ends gates pass. Desk and plugin tokens only, no native select, no middle dots.
4. **The table editor is not in this lane** (not designed yet); leave a clear seam (the table button's list ends with "Edit tables" opening the desk's Wavetables tool through an `onOpenTool` prop, or nothing if absent).
5. **Tests:** Tabs (keyboard, remembered choice, one height, dots from modulation state, counts); the face renders on `mockBridge` with every tab, every control reachable by `data-port`, a drag on the stack is one gesture (one undo step), a table pick is one `table` action, the state-matrix and no-loose-ends gates; the wording gate.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `apps/web/src/desk/glassbox/**`, `apps/web/src/desk/copilot/**`, `apps/web/src/desk/findings/**`, `packages/synth/src/node/**` (other lanes); never import `apps/web` from `packages/plugin-ui`; no network, no spend. A new kit part gets its state-matrix entry. Regenerate `apps/web/public/sag-surface.json` (`UPDATE_SAG_SURFACE=1`) and the surface graph (`UPDATE_SURFACE_GRAPH=1`) once at the end.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run packages/plugin-ui apps/web/src/desk apps/web/src/pages/Synth/pluginbridge.test.ts packages/synth/test/surface-graph.test.ts`; `npm run build`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; where the build departs from the mockup and why; Chrome checks for the coordinator (100 % and 200 %); the commits; `path:line` cites.
