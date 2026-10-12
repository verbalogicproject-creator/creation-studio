# DK4 C completion

Work is in `/home/eyaln/Desktop/codex/my_project/cs-cables`, branch `codex/cables`. No commit or push was made. No dependencies, DSP, schemas, commands or validation files were changed.

C1 — Done. `CableLayer.tsx:24` draws the song's connections; `Desk.tsx:132` mounts the layer once. It implements the four specified visibility modes, cable/port hover, source colours and socket shapes, named stubs, pointer dragging through `addCable`, keyboard-accessible cable selection, and the popover through the phone's `setCable`/`removeCable` helpers (`model.ts:9`). Numeric fields commit on blur or Enter; each completed field, select, checkbox and Delete calls `edit` once. Invalid targets report the bay's refusal in the desk notice line. Output jacks are in Modulators, Macros and Shape; note/song/meter outputs are also in Cables. Mixer volume, pan and existing sends have target anchors; its meter has a source anchor.

Routing uses nested SVG clips, one subtraction per non-endpoint window. This hides cables beneath those windows, including overlapping rectangles, while preserving the cable above its two endpoint windows. A single even-odd path containing all holes would expose the overlap between holes; an SVG mask would leave invisible cable hit areas. Nested clips avoid both problems. This is clipping under windows, not a path detour around them.

Measurement queues one animation frame after song/descriptor changes, window geometry/visibility changes, scrolling, resizing or port layout changes; there is no perpetual frame loop. Meter bar styles, displayed value text and the overlay's own mutations do not invalidate measurements. Detached endpoints are treated as absent from this bench. The first visible anchor is used when the same parameter has more than one view.

C2 — Done. `packages/plugin-ui/src/bridge.ts:79` defines additive `MenuItem` and optional `menu`; the mock has fixed actions. `kit/ParamMenu.tsx:6` opens the bridge's menu on right-click or Shift+F10, in the opener's document, with arrow-key navigation, Escape, outside-click dismissal and focus restoration. Knob, bound Segments and bound Latch use it. `apps/web/src/pages/Synth/pluginbridge.ts:107` builds new LFO/Random, existing channel modulator, four macro, automation and per-cable removal actions; `pluginbridge.ts:313` submits each action once. Bus/master modulator creation is explicitly disabled; channel sources can still connect across owners through the bay. Automation uses selected playlist blocks' span, otherwise the current loop. Its curve starts flat at the current base value, with return/master reach caps retained. Connection-only changes notify face subscribers, and Knob displays the updated count and converter-derived patina sweep.

C3 — Done. `geometry.test.ts:4`, `cables.test.tsx:23` and `apps/web/src/pages/Synth/pluginbridge.menu.test.ts:25` cover geometry, every visibility/focus/hover combination, both stub directions, two anchored server-rendered cables, overlapping-window clips, every popover edit and undo, instrument/channel insert/bus/master menu cases, valid envelopes, existing modulator/removal notifications, selection/loop automation placement and a channel-to-master modulator cable. The old bridge count assertion now permits and requires the new range field.

## Anchor formats

- Module parameter: `<addressKey>#<param>`, e.g. `channel:acid/instrument/voice#cutoff` or `master/inserts/fx1#gain`.
- Strip parameter: `<ownerKey>/strip#<param>`, e.g. `channel:acid/strip#pan`. Sends append `/<bus>` to `sendLevel`.
- Source: `source:<kind>:<channel-or-_>:<ref>`. Shape refs append `/<layer>/<axis>`; an XY control's Y source appends `/y`.
- Macro/control target: its corresponding source key, so the same jack supports chaining. Source resolution compares keys against song sources, avoiding ambiguous colon splitting.

These contracts are documented in `anchors.ts:5`. Output jacks are small labelled ports separate from the source's existing editor controls.

## Gates

- `npm run typecheck`: passed.
- `npx tsc -p apps/web --noEmit`: passed.
- `npx vitest run apps/web/src/desk packages/plugin-ui apps/web/src/pages/Synth/{pluginbridge,bay,wire,mods,macros,shapes}*`: passed, 52 files / 718 tests. Includes `bodies.test.ts` and the plugin-ui gates. The initial full focused run found one old exact-count assertion; it was updated for the additive range field and the final run is green.
- `npm run build`: passed, 460 modules. Vite reports its large-chunk advisory; it is not a build failure.
- `git diff --check`: passed.

No full suite, browser, live/offline audio rendering, paid calls or licence-affecting additions were performed. No server/test process is left running. Build output is ready; the coordinator must start its studio server before manual testing.

## Proposed commits

1. `DK4 C1: draw and edit patch-bay cables across the desk` — cable layer, geometry, anchors, clipping, drag creation, popover, panel/mixer anchors and Desk mount.
2. `DK4 C2: expose parameter cable and automation actions through ParamBridge` — optional bridge menu, mock, kit menu and control hooks, studio action batches and modulation notifications/range/count.
3. `DK4 C3: verify desk cable geometry, menus and single-step edits` — new tests, updated bridge assertion and this report.

Each would carry:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```

## Files

New: `apps/web/src/desk/cables/{CableLayer.tsx,CablePopover.tsx,SourcePorts.tsx,anchors.ts,geometry.ts,model.ts,cables.css,geometry.test.ts,cables.test.tsx,completion-report.md}`; `apps/web/src/pages/Synth/pluginbridge.menu.test.ts`; `packages/plugin-ui/src/kit/ParamMenu.tsx`.

Changed: `apps/web/src/desk/Desk.tsx`; `apps/web/src/desk/windows/{mixer.tsx,panels.tsx}`; `apps/web/src/pages/Synth/{pluginbridge.ts,pluginbridge.test.ts}`; `packages/plugin-ui/src/bridge.ts`; `packages/plugin-ui/src/kit/{Knob.tsx,Segments.tsx,Latch.tsx}`.

## Chrome checks (unverified)

Use the designated Browser checks song on the coordinator's built server at `?desk=1`.

1. At 1280×800, 1920×1080 and 2560×1440, open a source panel and its target plugin/Mixer. Check socket positions, source colours, labels, 100/125/150/200% face scaling, window move/resize/maximise, body scrolling, and small-screen popover/menu placement.
2. Cycle C: Full 100%, Dim 45%, Focused 100% touching focus / 45% others, Off no cables. Hover either a cable or its underlying port; verify all cables touching that port brighten, and Off stays hidden.
3. Put two overlapping non-endpoint windows over a cable. Confirm the cable disappears under their union and cannot intercept clicks there. Minimise, close or detach either endpoint and confirm the visible end becomes a named stub; restore and confirm the full cable returns.
4. Drag LFO/Random, macro, shape and XY Y output jacks to plugin, pan, fader and existing send targets. Check duplicate/self/cycle refusals in the notice line, drag cancellation on Escape/Off/song switch, and exactly one undo/redo per accepted connection.
5. Click or keyboard-activate a cable. Change depth, both reach ends, mode, invert, smoothing and on/off; Delete; undo each once. Verify caps on returns/master, focus restoration, and that disabled cables show dashed paths.
6. Right-click and Shift+F10 on Knob, Segments and Latch. Check menu keyboard navigation and native right-click does not start a knob drag. Run new/existing modulators, every macro, removal and automation. Verify bus/master disabled explanations and channel-to-other-owner drag support.
7. Select playlist blocks, then Automate; repeat with no selection and a nonzero loop start. Confirm block placement, flat initial automation, audible parameter motion after painting, patina/count updates on cable creation/removal/undo, and one undo restores node/macro/shape/pattern/lane/block/cable additions together.
8. While idle and during meter/value updates, inspect performance: no continuous cable measurement frames. Verify no retained RAF/observer/menu listeners after leaving the desk, and detached-face menus use that face's document.
