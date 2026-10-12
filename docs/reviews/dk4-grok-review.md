# DK4 review (Grok)

Reviewed the mixer, routing, editors, panels, tools, plugin frame, the new faces, and `pluginbridge.ts`. Nothing was changed.

## Findings

### 1. Major — A two-finger Pro EQ drag leaks engine touch and can drop the edit

`packages/plugin-ui/src/proeq/ProEqFace.tsx:129`, `apps/web/src/pages/Synth/pluginbridge.ts:235`, `apps/web/src/pages/Synth/audio.ts:729`

Every pointer down on a band calls `bridge.begin`, including the second finger of a pinch. `begin` always calls `engine.touch(true)`, and `setTouched` is a counter (`touching + 1` / `- 1`), not a flag. The second gesture replaces `open.current`, so only that one is committed or cancelled.

Pinch Q on a handle: touch goes 0 → 1 → 2, release brings it back to 1, and it stays there. Render-ahead remains the short “finger down” setting for the rest of the session. If the second finger is nearer another band (`handleNear` is 20 px), `set` ignores the first band’s frequency, gain, and Q, release writes nothing for that band, and the engine keeps the live preview while the song and undo keep the old value.

Start a bridge gesture only when `!gesture.active`, as Pro Filter does at `ProFilterFace.tsx:87`. Cancel the previous gesture before replacing it.

### 2. Major — Closing a plugin mid-drag leaves the sound and the touch counter wrong

`packages/plugin-ui/src/kit/Knob.tsx:99`, `packages/plugin-ui/src/kit/Instrument.tsx:61`, `packages/plugin-ui/src/kit/Instrument.tsx:129`, `packages/plugin-ui/src/instruments/psybass/PsyBassFace.tsx:65`, `apps/web/src/pages/Synth/pluginbridge.ts:317`

Knobs, ratio drums, envelope handles, and Psy Bass handles call `begin` (touch +1, `live` the preview) and only `commit` or `cancel` on pointer up. None of them cancel in an unmount effect. `studioBridge.dispose` drops listeners and the poll timer and does not close an open gesture. The window hides on minimise but unmounts on close (`Window.tsx:47`).

Drag cutoff, then press the window’s close control before pointer up. The song is unchanged, the engine keeps the dragged value, and `touching` stays at least 1, so playback stays on the short ahead time. Kick and FM already cancel on unmount. Pro EQ’s glass does too. These controls do not.

Track open gestures on the bridge and `cancel` them in `dispose`. Add the same cancel to each control’s unmount cleanup.

### 3. Major — The Drum Kit pad selection resets on ordinary re-renders

`apps/web/src/desk/plugin/PluginFrame.tsx:52`, `apps/web/src/desk/plugin/drumkitMedia.ts:11`, `packages/plugin-ui/src/instruments/drumkit/DrumKitFace.tsx:62`

`faceOf` calls `drumkitMedia(channelId)` during render, which returns a new object every time. `DrumKitFace`’s effect depends on that object and always does `select(1)`, `setDestination(2)`, and bumps `generation`. `PluginFrame` re-renders whenever the song, undo stack, or parent window re-renders (focus, moving the window).

Edit pad 5’s tune, or click the title bar. The deck jumps back to pad 1. An in-flight Sample, Copy, or Clear is ignored because its generation no longer matches, even if the song edit already landed.

Memoize one media object per channel and depend on the channel id, not object identity.

### 4. Major — Spectra keep running, and hold the eight feed slots, while minimised

`apps/web/src/desk/Window.tsx:47`, `packages/plugin-ui/src/kit/feed.ts:12`, `packages/plugin-ui/src/kit/Spectrum.tsx:19`, `packages/synth/src/host/ring.ts:62`

Minimised windows stay mounted (`hidden`, so effects keep running). `useAnalysisFeed` and `SpectrumGlass` start `requestAnimationFrame` and `bridge.analysis.watch()` on mount and stop only on unmount. The transport allows `SPEC_ROWS.SLOTS` (8) spectra. The bridge poll also keeps its 100 ms timer while any face is subscribed (`pluginbridge.ts:275`).

Minimise Pro EQ, Pro Filter, Kick, Drum Kit, and a few AutoFaces. Their worker spectra and frame loops continue. A ninth visible face gets “Too many spectra watched at once.” and shows “Start the audio” even though audio is running. The mixer already stops: `useMixerMeters(strips, visible && !matrix)` in `windows/mixer.tsx:41`.

Pass “window visible” into the face, or stop the feed when `document.hidden` or the window is minimised, the way `meters.ts:51` does.

### 5. Minor — “Play the line” keeps the tempo from the moment you pressed play

`packages/plugin-ui/src/instruments/acid/AcidFace.tsx:78`

`setInterval(tick, 1000 * latest.current.step)` is fixed at start. `tick` reads the latest step only for the gate length.

Play a bar, then turn BPM. The playhead and note-ons stay on the old sixteenth, while the gate uses the new one, so notes overlap or leave gaps. Restart the timer when `step` changes, or schedule the next tick from inside `tick`.

### 6. Minor — Recalling A or B can fail with no error and still light the slot

`apps/web/src/pages/Synth/pluginbridge.ts:299`, `packages/plugin-ui/src/kit/PresetStrip.tsx:30`

`presets.ab("recall-a" | "recall-b")` calls `write` and ignores the boolean. `pick` then sets `active` to that slot anyway.

Recall A after the module was removed, or after a value in the slot is no longer legal. The song stays put, the strip shows A, and there is no alert. `apply` already surfaces “This preset could not be opened.” Return `write`’s result and set the fault the same way.

### 7. Minor — Steps past the pattern length look editable and do nothing

`packages/plugin-ui/src/kit/Instrument.tsx:159`, `apps/web/src/pages/Synth/pluginbridge.ts:143`

`laneSteps` always builds 16 cells. `note-toggle` returns false when `step >= lengthBeats / 0.25`, and the button ignores that.

On a one-beat pattern, clicking step 5 or later does not add a note and shows no refusal. Disable or hide steps past `view.steps`, and show the bridge’s false result.

### 8. Minor — Editor playheads poll while the window is minimised

`apps/web/src/pages/Synth/parts/RollView.tsx:127`, `apps/web/src/pages/Synth/parts/RollView.tsx:192`, `apps/web/src/pages/Synth/parts/PlaylistView.tsx:156`, `apps/web/src/pages/Synth/parts/DrumRoll.tsx:191`, `apps/web/src/desk/windows/editors.tsx:35`

`RollView` names `useAudio(status === "ready")` as `playing`, then polls the playhead every 90 ms whenever audio has started, including when the transport is stopped. The interval does not look at the `active` flag (that flag only disarms the channel). Playlist and Steps never receive `active`. Minimised windows stay mounted.

Leave audio running with Playlist, Roll, and Steps minimised. Three timers keep calling `positionBeat` at 90 ms. Gate the interval on `active && !minimised`, and use transport-playing for the fast period.

### 9. Minor — Shape and modulator meters do the same when their panels are minimised

`apps/web/src/pages/Synth/parts/ShapeEditor.tsx:84`, `apps/web/src/pages/Synth/parts/ShapeEditor.tsx:161`, `apps/web/src/pages/Synth/parts/ModulatorPanel.tsx:26`, `apps/web/src/desk/windows/panels.tsx:53`

`useSongBeat(playing)` is a `requestAnimationFrame` loop for the whole time the transport plays. Each modulator tile runs a 20 Hz `setInterval` under the same condition. Neither panel is told that the desk window is minimised.

Minimise Macros or Shape during playback. The frame loop and one interval per modulator continue. Stop them when the window is minimised, same as the mixer meters.

### 10. Minor — Audition keys have no keyboard path, and a second finger sticks a note

`packages/plugin-ui/src/kit/Instrument.tsx:88`

`KeyStrip` starts notes only in `onPointerDown`. Enter or Space on a focused key fires `click`, which does nothing. `press` does not note-off the previous note, and `release` only offs the single `down` value.

Tab to a key and press Enter: silence. Hold two keys: releasing the strip sends note-off for the later pitch only, so the first note stays on until the window closes. Handle `keydown` / `keyup`, and keep a set of held pitches.

### 11. Minor — Envelope handles cannot be moved from the keyboard

`packages/plugin-ui/src/kit/Instrument.tsx:141`

Attack, decay, and release handles are `role="img"` with pointer handlers only. FM and Lite Synth both use this graph. Psy Bass handles are sliders with arrow keys.

Focus the FM envelope and press the arrows. Nothing moves. Give each handle `role="slider"` and the same one-step `bridge.set` the Psy Bass handles use.

### 12. Minor — Instrument windows still bind `nodes[0]`, not the engine’s instrument root

`apps/web/src/pages/Synth/params.ts:34`, `apps/web/src/desk/plugin/PluginFrame.tsx:34`, `apps/web/src/pages/Synth/pluginbridge.ts:67`, `packages/synth/src/schema/address.ts:78`, `apps/web/src/desk/panels/model.ts:18`

`headNode` is `channel.instrument.nodes[0]`. The compiler and `cableTargetAddress` use `instrumentRoot` (first node that is not an LFO, follower, or random). Modulators live in that same patch (`mods.ts:1`). `engineTargetOf` refuses to drive a node that is not `headNode`, then names the unit `${channel}/${node}`.

Open Instrument on a channel whose first instrument-patch node is an LFO. The face is the LFO, and live moves go to a unit key the compiler never created (`${channel}/${instrumentRoot.id}`). Cables still open the real instrument. Resolve the channel head with `instrumentRoot` in `frameAddress`, `engineTargetOf`, and the rack and tool checks that use `headNode` for “is this a drum kit”.