# DK3 lane A completion report

2026-10-11. Local clone `cs-dk3-a`, branch `codex/dk3-a`. All changes are uncommitted. No commit, push, browser, server, paid call, new dependency or DSP change was made in this lane.

**A1: Done.** The Mixer body is registered and only the mixer's registry status changes (`apps/web/src/desk/windows/mixer.tsx:164`, `apps/web/src/desk/registry.ts:34`). Channels precede returns, groups and master (`apps/web/src/desk/mixer/model.ts:25`). Each strip has a named colour, peak meter, dB fader, pan and mute; only channel strips have solo (`apps/web/src/desk/windows/mixer.tsx:71`). The master stays at the right edge and overflow scrolls inside the strip area (`apps/web/src/desk/mixer/mixer.css:15`, `apps/web/src/desk/mixer/mixer.css:22`). The default size is 1280×560; actual Chrome fit remains unverified (`apps/web/src/desk/registry.ts:34`).

Slots open the coordinator's Plugin window, bypass, remove and reorder, with both drag and Earlier/Later buttons (`apps/web/src/desk/windows/mixer.tsx:86`). The searchable + menu uses the entire effect/utility catalog and its categories (`apps/web/src/desk/mixer/model.ts:48`, `apps/web/src/desk/windows/mixer.tsx:155`). Selected-strip wires accept drops, insert effects, or add a parallel branch with Blend (`apps/web/src/desk/windows/mixer.tsx:131`, `apps/web/src/desk/mixer/model.ts:114`). The send matrix includes channels and buses, levels, on/off, pre/post and removal (`apps/web/src/desk/windows/mixer.tsx:113`, `apps/web/src/desk/windows/mixer.tsx:124`). Output/key menus disable invalid choices and show the validator's words (`apps/web/src/desk/windows/mixer.tsx:156`, `apps/web/src/desk/mixer/model.ts:147`). Keys offer channels and buses, both fader taps and Own signal (`apps/web/src/desk/mixer/model.ts:164`).

Bus creation and deletion use routing commands; confirmation names the users rerouted to Master and the removed references (`apps/web/src/desk/mixer/model.ts:124`, `apps/web/src/desk/mixer/model.ts:185`). Drum Kit pad buttons cover pads 1–8, create instrument-free audio strips through one add + set_pad_output envelope, and allow returning a pad to its kit by deleting its child strip (`apps/web/src/desk/windows/mixer.tsx:135`, `apps/web/src/desk/mixer/model.ts:131`).

Every committed edit goes through one store edit; fader/knob gestures use the existing liveParam/setTouched controls and commit on release. Post-fader sends follow volume gestures immediately (`apps/web/src/desk/windows/mixer.tsx:42`, `apps/web/src/desk/windows/mixer.tsx:77`, `apps/web/src/desk/mixer/model.ts:171`). Module and node drops use readDrag; same-patch moves use move_insert, cross-strip moves/copies preserve state, bypass, key and incoming modulation, in one envelope. Ctrl or Alt copies (`apps/web/src/desk/windows/mixer.tsx:51`, `apps/web/src/desk/mixer/model.ts:192`, `apps/web/src/desk/mixer/model.test.ts:187`). Preset drops are refused in words until lane P supplies its loader (`apps/web/src/desk/mixer/model.ts:194`).

Meters use sampleMeter and the existing readingOf math on one requestAnimationFrame loop for the whole Mixer. It stops on minimise, close, hidden document, audio not ready or the matrix view; no meter timers exist per strip (`apps/web/src/desk/mixer/meters.ts:13`, `apps/web/src/desk/mixer/meters.ts:46`, `apps/web/src/desk/windows/mixer.tsx:41`). CSS is scoped under .desk and uses workspace tokens, tabular figures, visible focus and reduced motion (`apps/web/src/desk/mixer/mixer.css:1`, `apps/web/src/desk/mixer/mixer.css:10`, `apps/web/src/desk/mixer/mixer.css:82`).

**A2: Done.** The DOM-free model produces strips, inventory, output/send/key choices, live targets and commands (`apps/web/src/desk/mixer/model.ts:25`, `apps/web/src/desk/mixer/model.ts:88`, `apps/web/src/desk/mixer/model.ts:158`). Tests apply every action to psyTemplate through applyEnvelope and exercise inverses, branches, mixed cycles including disabled sends, bus rerouting, all eight pads, all four utilities, drops and live send values (`apps/web/src/desk/mixer/model.test.ts:51`, `apps/web/src/desk/mixer/model.test.ts:133`, `apps/web/src/desk/mixer/model.test.ts:167`, `apps/web/src/desk/mixer/model.test.ts:216`). Server rendering covers the template, groups, pad strips and an empty song; tests require no DOM environment (`apps/web/src/desk/mixer/window.test.tsx:15`). Injected scheduler tests cover the single loop, throttling, cancellation and restart (`apps/web/src/desk/mixer/meters.test.ts:16`). Port tests cover the compressor key and explicit utility inputs (`apps/web/src/desk/mixer/specs.test.ts:4`).

## Proposed commits

1. `DK3 A2: Add pure Mixer routing model and contract tests`

   Includes model.ts, model.test.ts, specs.ts and specs.test.ts.

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

2. `DK3 A1: Build the full Mixer desk window and shared meters`

   Includes windows/mixer.tsx, the mixer status in registry.ts, mixer.css, meters.ts, meters.test.ts, window.test.tsx and this report.

   Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>

## Files changed

- Edited `apps/web/src/desk/windows/mixer.tsx:1` and the single mixer entry at `apps/web/src/desk/registry.ts:34`.
- Added `apps/web/src/desk/mixer/model.ts:1`, `apps/web/src/desk/mixer/model.test.ts:1`, `apps/web/src/desk/mixer/specs.ts:1`, `apps/web/src/desk/mixer/specs.test.ts:1`.
- Added `apps/web/src/desk/mixer/meters.ts:1`, `apps/web/src/desk/mixer/meters.test.ts:1`, `apps/web/src/desk/mixer/mixer.css:1`, `apps/web/src/desk/mixer/window.test.tsx:1`, and this report.
- No shared phone mixer helper needed an edit: the model reuses hqPatch, ownerRefOf, channelCap, busCommand, masterVolumeCommand and sendGainDb (`apps/web/src/desk/mixer/model.ts:4`).

## Gate results

Final code gate run:

- `npm run typecheck`: pass, exit 0, 0 diagnostics. The root config excludes web sources (`tsconfig.json:13`).
- `npm run build`: pass, exit 0; includes the web `tsc -b` check. Vite transformed 356 modules. One chunk-size warning remains for the 761.92 kB Synth chunk; the Desk chunk is 317.59 kB. These are this build's output sizes, not CPU measurements.
- `npx tsc -p apps/web/tsconfig.json --noEmit`: also passed separately with 0 diagnostics before the final build.
- `npx vitest run apps/web/src/desk apps/web/src/pages/Synth/{fx,hqfx,meters,mixer,tracks}*`: **22 files passed, 187 tests passed, 0 failed**, 6.02 seconds. Includes bodies.test.ts and all four new test files (46 new Mixer tests).
- `git diff --check`: pass, exit 0. No full suite or browser run. All launched gate processes completed.

## Coordinator follow-up and limits

No routing-command change is required. The routing commands used here exist in `packages/synth/src/routing.ts:24`.

The catalog currently calls moduleSpec with descriptor JSON alone (`apps/web/src/desk/catalog.ts:4`). Comp's descriptor has no explicit key port, while its shipped DSP metadata declares four inputs (`apps/web/public/wam/comp/dsp-meta.json:21`). The owned specs.ts helper supplies descriptor + DSP counts to the same moduleSpec normalizer, making the key picker functional without changing another lane's file (`apps/web/src/desk/mixer/specs.ts:4`). The coordinator should fold that helper into catalog.ts so the Plugin and other windows share the complete ports. Named JSON imports ship only the counts (`apps/web/src/desk/mixer/specs.ts:8`).

The four utility descriptors do not declare a utility category; moduleSpec falls back to effect (`packages/synth/src/schema/spec.ts:114`). All four remain selectable in the + list, under the current catalog's Effects group (`apps/web/src/desk/mixer/model.test.ts:31`). The coordinator should set the utility category at the descriptor/build source. This is a classification gap, not a disabled effect.

The apply_preset routing command exists, but a desk preset-id loader for lane P was not found. Preset drops therefore show the requested temporary refusal (`packages/synth/src/routing.ts:52`, `apps/web/src/desk/mixer/model.ts:194`). Wire the loader to apply_preset once lane P lands. HANDOFF.md and LABS.md were not edited because they are outside this lane's owned files; the coordinator should update them at integration (brief ownership).

Browser layout, pointer/keyboard/focus behavior, real audio transitions, live meter performance and listening are unverified. No offline audio demo was rendered. No server was started; the built code is ready for coordinator integration, not an announced running-server testing window.

## Chrome checks for the coordinator

Use the Browser checks song, never a user's song (`CLAUDE.md:86`).

1. At 1280×800, open the default 1280×560 Mixer; check its internal horizontal overflow, pinned master, insert/send scrollers, menu placement and focus. Repeat at 1920×1080 and 2560×1440, and resize/minimise/restore (`apps/web/src/desk/mixer/mixer.css:15`, `apps/web/src/desk/mixer/mixer.css:61`).
2. Drag every utility and an effect from the browser onto a slot, empty area and selected wire. Search the + list; open two instances in Plugin windows. Reorder by drag and Earlier/Later; bypass/remove; undo and redo once per action (`apps/web/src/desk/windows/mixer.tsx:86`, `apps/web/src/desk/windows/mixer.tsx:155`).
3. Move/copy a modulated insert across strips with and without Ctrl/Alt. Check its parameters, key, bypass and cable targets; undo restores the complete prior state. Drop a preset and read the refusal (`apps/web/src/desk/mixer/model.ts:192`).
4. Create a return and group, route channels into the group, send Acid to delay and delay to reverb. Try self-routing and mixed output/send/key cycles; disabled choices explain why. Delete a used bus, read its named Master rerouting notice, confirm and undo (`apps/web/src/desk/mixer/model.ts:147`, `apps/web/src/desk/mixer/model.ts:185`).
5. On a Comp, select Kick before/after fader and Own signal. Listen to the sidechain and change its source strip's level, pan and mute (`apps/web/src/desk/windows/mixer.tsx:157`).
6. Route each Drum Kit pad to its own strip. Listen for no duplicated pad in the parent sum, use child fader/pan/mute/solo, return a pad to its kit and undo (`apps/web/src/desk/windows/mixer.tsx:135`).
7. Play, drag channel/bus/master faders and pans, type values and nudge by keyboard. Listen for smooth values and post-send tracking during the gesture; release then undo once. Check buses/master have no Solo (`apps/web/src/desk/windows/mixer.tsx:77`, `apps/web/src/desk/mixer/model.ts:171`).
8. While audio runs, verify all meters, clip text/mark and decay. Minimise, hide the browser tab, stop audio, show Send matrix and close: sampling stops; restoring resumes without accumulated loops. Check reduced motion, keyboard focus and no page errors (`apps/web/src/desk/mixer/meters.ts:46`, `apps/web/src/desk/mixer/meters.test.ts:16`).
