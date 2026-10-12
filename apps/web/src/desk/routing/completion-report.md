DK4 lane A, 2026-10-12. Work is uncommitted in `cs-dk4-a`. No push, dependency, DSP, schema or routing-command changes.

**A1: Done.** Routing is a registered, built desk window (`apps/web/src/desk/windows/routing.tsx:5`, `apps/web/src/desk/registry.ts:35`). The custom SVG shows channel instruments and insert chains, bus chains and master in columns, with curved patch wires, owner outputs, sends, key sources and pad sources. Ports come from the catalog specs, including DSP input counts. Audio dots, key notches, event squares and modulation hexagons have distinct shapes (`apps/web/src/desk/routing/RoutingContent.tsx:145`, `apps/web/src/desk/routing/RoutingContent.tsx:167`). Fit on open, Fit, Reset layout, wheel/Shift-wheel pan, Ctrl-wheel pointer-centred zoom and empty-space drag are implemented. Wide-song fit is covered with 64 channels.

The desk ContextMenu offers effect insertion, a parallel branch and deletion on patch audio wires, plus wire delay/gain settings. Module browser drops use readDrag and add_insert on the target edge. A stationary module click opens its Plugin window; dragging its box only changes local layout. Node menus bypass, remove or move an effect to a wire in the same patch. Key notches open the shared Mixer choices. Output and send choices are also imported from the Mixer (`apps/web/src/desk/routing/RoutingContent.tsx:112`, `apps/web/src/desk/routing/RoutingContent.tsx:188`). Each edit uses one store edit and one undo step, including materialising an implicit wire before adding a branch.

**A2: Done.** The DOM-free model builds nodes, spec ports, patch edges, owner wires and view geometry, and plans every gesture's command batch (`apps/web/src/desk/routing/model.ts:21`, `apps/web/src/desk/routing/model.ts:79`, `apps/web/src/desk/routing/model.ts:126`). checkedCommands and planAction from the Mixer provide envelope validation and mixed output/send/key cycle refusals. The model checks the actual catalog port kind and direction before connect_audio, since descriptor-free envelope validation cannot check a module's real ports. Instrument roots cannot be removed through remove_insert; Routing also refuses moving a root so it cannot turn an effect into the instrument.

Tests apply actions to psyTemplate through applyEnvelope, exercise inverse envelopes, delayed feedback, wrong kinds, duplicates, mixed owner cycles, exact branch structure, instrument effect ordering, implicit branches and layout isolation (`apps/web/src/desk/routing/model.test.ts:77`, `apps/web/src/desk/routing/model.test.ts:144`, `apps/web/src/desk/routing/model.test.ts:171`). Actual handler tests verify browser drops, one-step undo, Plugin opening, box movement, connection/cycle refusal, branch selection and key selection without a DOM. Server rendering covers the window, empty patches and all pickers (`apps/web/src/desk/routing/handlers.test.tsx:18`, `apps/web/src/desk/routing/window.test.tsx:16`).

The brief's “Blend and two edges” differs from the existing add_branch contract: it adds the requested effect and exactly one Blend, removes the original wire and adds four wires, a net increase of three. Two wires feed the Blend. The test pins that existing contract (`packages/synth/src/routing.ts:182`, `apps/web/src/desk/routing/model.test.ts:104`). No command was changed.

The permitted layout fallback is local React state because WindowRef has no layout field. Box positions survive song edits while the Routing body remains mounted, and reset on closing or switching songs; they do not travel in .csp files (`packages/synth/src/schema/workspace.ts:17`, `apps/web/src/desk/routing/RoutingContent.tsx:29`). Implicit pass-through signals and instrument/pad transfer wires have no disconnect_audio edge, so deleting/editing those shows a plain hint; effects can still be inserted or branched on implicit patch signals. Audio port drags stay inside one patch; routing between owners uses the output, send and key pickers. Event and modulation ports are visible, but audio gestures refuse their kinds.

Final gates:

- `npx tsc -p apps/web --noEmit`: passed, 0 diagnostics.
- `npm run typecheck`: passed, 0 diagnostics.
- `npx vitest run apps/web/src/desk/routing`: 39/39 tests passed in 3 files.
- `npx vitest run apps/web/src/desk`: 213/213 tests passed in 25 files, including built-body registration.
- `npm run build`: passed, 409 modules transformed. Vite warned about the 779.62 kB Synth chunk exceeding 500 kB; the Desk chunk is 379.70 kB. The build was refreshed once after fixing the large-song minimum zoom issue.
- `git diff --check`: passed. No test or server process remains running.

Files: `apps/web/src/desk/routing/model.ts`, `model.test.ts`, `RoutingContent.tsx`, `routing.css`, `window.test.tsx`, `handlers.test.tsx` and this `completion-report.md`; `apps/web/src/desk/windows/routing.tsx`; only the Routing entry's status in `apps/web/src/desk/registry.ts`.

Proposed commits for the coordinator:

1. `DK4 A2: Add the song audio routing model and envelope contract tests`

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

2. `DK4 A1: Build the SVG Routing window, gestures and shared pickers`

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

Chrome checks for the coordinator, after starting their built server and opening `?desk=1`:

1. Open Windows / Routing on the template. Check channel, bus and master columns, automatic fit, wheel pan, Shift-wheel horizontal pan, Ctrl-wheel zoom without browser zoom, empty-space drag and window resize. Check Fit on a song with many channels.
2. Click Bass Comp to open its Plugin. Drag its box and verify it does not open the Plugin or create an undo step. Check Bypass, Remove and Move to, undo each, and check wire endpoints follow moved boxes. Close/reopen Routing to verify the documented local-layout reset.
3. Right-click a Bass audio wire. Search and insert an effect, then undo. Add a parallel branch and verify one effect and one Blend, two inputs to Blend, and one undo restores the original graph. Drop a browser effect on that wire. Try an instrument drop and read the refusal.
4. Drag an audio output to an unused input to add a wire. Try Comp output to EQ input with no delay and read the cycle refusal. Set an existing wire's delay to 128 samples, retry the feedback connection, then undo. Check deletion and its undo.
5. Click Comp's key notch, choose Kick before/after fader and verify the key wire. Try prohibited self/cycle sources and read the disabled-choice hint. Route outputs to a group; add a bus send and try its reverse to confirm a mixed owner cycle is refused. Check visible disabled sends and pad sources.
6. Listen while inserting, bypassing, moving and undoing effects; compare the graph with Mixer slots and Plugin values. Confirm a parallel blend and a Kick key change the expected audio. Pointer capture, SVG drop hit-testing, wheel interception, popup placement, keyboard focus, visual quality and audible results remain unverified here: no browser or audio engine was run.

The production assets are built. Live testing requires the coordinator to start their server; this worker left no server running.
