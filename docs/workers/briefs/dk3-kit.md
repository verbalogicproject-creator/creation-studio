# Task: DK3 Kit lane: the PF3 plugin kit with state-matrix tests, then AutoFace and the face registry for all 24 modules

You are a Sonnet implementation worker on Creation Studio. Work only in `../cs-dk3-kit`, a local clone on branch `claude/dk3-kit`. Commit after every finished step, with a descriptive subject ending in "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push.
Two Sol lanes work at the same time in the web app's desk (lane A, the Mixer; lane B, the editors). The coordinator owns the Plugin and Instrument windows and `PluginFrame`. You work in `packages/plugin-ui/` only.

## Read first

- `CLAUDE.md`, `HANDOFF.md`.
- `docs/design/plugin-spec.md`: all of it; §1 (look), §3 (the kit) and §4 (behaviour) are your spec.
- `docs/design/plugins/sol/kit.html` (Sol's state matrix: the acceptance format) and `docs/design/plugins/claude/kit.html`.
- `docs/reviews/how-it-works-2026-10-11.md` §2.1 (the no-loose-ends tests) and §7.6–§7.7.
- `packages/plugin-ui/src/`:
  - `bridge.ts`: ParamBridge, the mock and `bridgeContract`;
  - `layouts/`: the layout maps, as pure data;
  - `manifest.ts`: `FACES`, the custom/auto list and the tints;
  - `gates.ts`: `STATE_MATRIX_NOT_YET`;
  - `test/gates.test.ts`.
- `apps/web/src/pages/Synth/pluginbridge.ts`, the studio adapter. Read it only; it shows how a face is driven.

## The task

**K1. The kit** (`packages/plugin-ui/src/kit/`, React 19 components, plugin-spec §3):
- `Knob`, `Segments`, `Latch`, `BandKey`, `PresetStrip`, `Glass` (bezel, engraved scales, layered children), `Meter` and `Port`.
- `kit.css`, scoped under `.pf`, with the plugin-spec §1 tokens (bezel tint as a CSS variable per face).
- Every control is driven by a `ParamBridge` and a parameter name, or by plain props for the parts that are not parameters (`PresetStrip` takes the bridge's `presets`).
- Gestures:
  - a drag is `begin`, then `set` while moving, then `commit` on release; Esc cancels;
  - a double-click resets to the default (one step);
  - wheel and arrow keys are one step each, with Shift for fine.
- Amber shows the set value (`gesture ?? base`). Patina shows `applied` and the cable range (`modulation`).
- The Knob's number entry: typed values like "3.24k" and "−6" are parsed with the unit. Write a pure parser and test it.
- `Port` carries `data-port={portAnchor(address, param)}`.
- Accessibility:
  - every control is focusable with a 2 px amber outline offset 2 px;
  - `role="slider"` with `aria-valuetext` in the parameter's unit for knobs;
  - radio semantics for `Segments`.
- Reduced motion is respected.
- Add `react` and `react-dom` as `peerDependencies` of `packages/plugin-ui` (they are already installed at the root; no new dependency in the tree).
- **The boundary holds:** `plugin-ui` never imports `apps/web` or a store.

**K2. The state matrix:**
- every kit component renders in rest, hover, focus, active, modulated and disabled, forced through a `state` prop or data attribute that only tests and the mockups use;
- a test renders each with `react-dom/server` and checks:
  - the right attributes and classes;
  - `aria-disabled` on disabled controls;
  - the legends still present;
  - no native `<select>`, no "·", no all-caps text, no `→`;
- drive the gestures against `mockBridge` and check the undo steps: one per drag, none for a cancel, and a double-click reset is one.

**K3. AutoFace and the face registry** (`packages/plugin-ui/src/faces.tsx`):
- `faceFor(spec)` returns the custom face component when one is registered (`registerFace(module, Component)`; the coordinator registers Pro EQ, Pro Filter, Acid, FM and the Drum Kit later), else `AutoFace`.
- `AutoFace({ bridge })`:
  - lays out the module's plates from its layout map (`layouts/`: instruments, `fx-items` and `mod-items` per `FACES[].layout`) using the kit;
  - uses the module's tint from `FACES`;
  - shows a generic glass: an output `Meter` for effects, a trace area for modulators, and the module name plate for instruments;
  - has a `PresetStrip` on top;
  - never places a parameter the layout marks hidden;
  - never shows a control without a parameter.
- **Tests:**
  - `faceFor` resolves for all 24 modules (read every `apps/web/public/wam/*/descriptor.json` through `moduleSpec`);
  - AutoFace renders for each of the 19 auto modules with `mockBridge`, with every placed parameter reachable by its `data-port`;
  - remove each auto module that passes the state matrix through AutoFace from `STATE_MATRIX_NOT_YET`. The custom five (proeq, profilter, acid, fm, drumkit) stay on it, because the coordinator builds them.
- `FACES[].notYet` must not grow.

## Files you own

- `packages/plugin-ui/**`: new files, `package.json` (peer dependencies only), `src/index.ts` exports, `src/gates.ts` (shrinking the list only) and tests.
- Don't edit `bridge.ts`'s exported types (`ParamBridge`, `ParamValue`, `Gesture`): they are the contract. If you need a change, stop and say why.
- Nothing in `apps/**` or `packages/synth/**`.

## Rules

Read `docs/workers/rules.txt` (non-negotiable). Also:
- No new dependency in the tree.
- No native `<select>`.
- No middle dots as separators, no all-caps labels, no `→` on buttons, no monospace numbers (use tabular figures).
- Sentence case.

## Gates

- `npm run typecheck`, `npm run build`, and the focused tests: `npx vitest run packages/plugin-ui apps/web/src/pages/Synth/pluginbridge.test.ts apps/web/src/desk/registry.test.ts`.
- Never the whole suite, never `flock`.
- Don't open a browser.
- Leave no process running.

## Report

- For K1–K3: Done, Blocked (the reason and one question) or Cancelled.
- Then:
  - the commits (hashes and subjects);
  - the files;
  - the gate results with numbers;
  - which modules left `STATE_MATRIX_NOT_YET`;
  - anything the coordinator must do to mount AutoFace in `PluginFrame`.
- Cite `path:line`.
