# Coordinator follow-up (2026-10-13): unblocked. Continue the MIDI controllers brief in full

**1. The schema now has strip targets** (commit 6192fad, merged into your clone): `MidiLink.target` gains `{kind: "strip", owner, param: "volDb"|"pan"|"sendLevel", bus?}`, validated like strip cables (the owner exists; a send names its bus), with tests in `packages/synth/test/midi-links.test.ts`. Mixer faders are link targets now.

**2. The user authorizes these extra files,** each only for the hook named:
- `apps/web/src/pages/Synth/pluginbridge.ts`: record the last-touched target in `ParamBridge.begin`; the MIDI menu items.
- `apps/web/src/pages/Synth/parts/MacroRow.tsx`, `apps/web/src/pages/Synth/live.ts`: macro and surface-control gestures update last-touched.
- `apps/web/src/desk/windows/mixer.tsx`: mixer fader, pan and send gestures update last-touched (strip targets).
- `apps/web/src/desk/commands.ts`: the "Link to controller…" handler (`Ctrl+L`) and Escape cancelling an armed learn.
- `apps/web/src/desk/StatusBar.tsx`: the armed-learn state.
- `apps/web/src/desk/windows/index.ts`: registering the MIDI devices window.
- `apps/web/src/pages/Synth/session.ts` and `audio.ts`: the seam that sends live CC values to the transport.
- The wiring-mode source list (`apps/web/src/desk/cables/` and `apps/web/src/pages/Synth/bay.ts`): MIDI controls as sources. The `midi` kind is already in the bay's source tables.
- `packages/plugin-ui/src/chaincanvas/` (the macro knobs only): Chain Canvas macro gestures update last-touched.

Keep each edit minimal and in its own commit-sized change. If you find another seam you need, use it narrowly and list it in your report.

**3. Still yours** as in the brief: `desk/performance/**`, `midilearn.ts`, `lasttouched.ts`, `desk/midi/**`, `ParamMenu.tsx` (the menu item), `apps/server/src/midi.ts`, the `midi` source in `engine/{compile,bay}.ts`, the transport message, tests and the report.

**Note:** the Chain Canvas hybrid is merged. A canvas's inner effects are engine units `<owner>/<canvas>:<node>`. Their live values go through `engineTargetOf` → `canvasTarget`, and `params.ts` `targetExists` now finds them.

Continue all six parts; update `docs/workers/reports/midi-controllers.md`.
