# DK1e review, and DK1 as a whole, with improvements for DK2 (2026-10-11)

*A concise stage review by the coordinator.*

## What DK1e built

**`packages/plugin-ui`** (new workspace package, linked into `apps/web`):
- **`layouts/`:** every module's layout map, moved out of the web app as pure data:
  - the instrument and plugin maps and `padLayout`;
  - the effect item lists, the reverb tables and `DELAY_SYNC_NAMES`;
  - the modulators' `MOD_ITEMS`.

  `layouts.ts`, `fxlayouts.ts`, `fx.ts` and `mods.ts` re-export them, so no page import changed. Panel building (`buildPanel`, `padFacts`) stays in the web app.
- **`bridge.ts`: ParamBridge v1:**
  - `ParamValue`: base, gesture, applied, frame, available, voice policy, modulation;
  - gestures over several parameters (preview, commit, cancel);
  - typed data actions; batched subscribe; presets and A/B per address; capabilities;
  - `portAnchor` (`<address>#<param>`);
  - a mock adapter, and `bridgeContract`, the checks every adapter must pass.
- **`manifest.ts`:** the face of all 20 modules (auto or custom glass, tint, layout source, data actions) with exact "not yet" lists.
- **`gates.ts`:** the not-yet lists for the state matrix and for presets (at least 4 per module).

**The tests:**
- **Gate 1:** every module has a face, and every cablable parameter is placed or listed.
- **The bridge contract** on the mock.
- **The package boundary:** no web app, store or browser-engine import.
- **Gates 4 and 5:** the state matrix and presets, with exact lists.

**`apps/web/src/desk/`:**
- **`registry.ts`:**
  - the 22 window types: what each wraps, its size, its stage, its status;
  - the pinned parts;
  - the command registry: menus and keys, unique, no key bound twice;
  - the `OpenPlugin` contract;
  - the drag payload types and their MIME type.
- **`deferred.ts`:** approved deferrals with plan ids, and the phone-only parts.
- **`registry.test.ts`, gates 2 and 3:** every component in `parts/` and `controls/` has a home, every named file exists, and every window has a command.

**The cable picker:** the page's picker now leaves out a descriptor's `hidden` (host-written) parameters, matching the spec. That closes the DK1a note about the kick's `accent_on`.

## What DK1 leaves for DK2 and later (the honest count)

| Gate | Not yet |
|---|---|
| Windows | 21 of 22 are planned (Sing is hidden until W5) |
| Face parameters | 13 not yet placed: delay `sync`; reverb `wet` ×3; Drum Kit pad mutes ×8 and `accent_gain` |
| State matrix | 20 faces (no face exists before DK3) |
| Presets | 16 modules have fewer than 4 |

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| 1 | Major | Gate 2 counts a component as homed once a window *lists* it; it does not prove the window renders it | DK2–DK4: each lane's Chrome script (`~/pw/desk-reach.mjs`) opens every built window and its dialogs. The coordinator checks it at each merge |
| 2 | Minor | The bridge has no studio adapter yet; only the mock passes the contract | DK3 Faces: `pluginbridge.ts` must pass `bridgeContract` with the real store and engine applied values |
| 3 | Minor | The root typecheck does not cover `apps/web` (only `npm run build` does, through `tsc -b`) | Fine for now: build is a gate. Note it in the lane briefs |

## Improvements carried into DK2

1. **Lane B (Sol)** builds the window manager on `WINDOWS`, `COMMANDS`, `PINNED` and `Workspace` (`schema/workspace.ts`). Placeholder windows show their title and their stage until built.
2. **Lane A (Sol)** builds P1.1–P1.4 on `schema/persist.ts` and `project.ts`, and persists the recent idempotency keys (DK1d finding 4).
3. **Lane C (Claude):**
   - the session API first: a narrow interface the other lanes call;
   - `graph()` on `engine/graph.ts` plans, with mix and delay units, keys, `RingDelay` and bus latency;
   - live parity (option A);
   - per-pad outputs and `route_pad`;
   - the utility modules (Blend, Utility, Crossover, Mix) with explicit ports;
   - the T22 feed;
   - the whole-song benchmark.
4. **Briefs** name "Files you own" exactly. The coordinator owns `App.tsx`, `Synth/index.tsx`, `desk/registry.ts` and the package exports.

## Gates

- 148 test files and 2,621 tests passed (25 skipped).
- Typecheck, build and the sellable audit passed.
