# MIDI controllers — Blocked

2026-10-13. Checkout: `../cs-midi`, branch `codex/midi`.

Stopped at the foundation audit, following the brief's instruction: **“Never: the schema, commands.ts, validate.ts. Stop and describe what you need.”** No implementation files or foundation files were changed. This report is the finished edit; it remains uncommitted. No push, browser, network request, hardware access, spending, or server was started.

## Named blocker: mixer targets are absent from the frozen foundation

`packages/synth/src/schema/bay.ts` defines `MidiLink.target` as only:

- `param`: an actual node parameter, with owner, patch, optional canvas, node and param;
- `macro`: channel and ref;
- `control`: ref.

The requested last-touched store must record every mixer fader gesture **as a MidiLink target shape**. That cannot represent a strip. The existing mixer fader in `apps/web/src/desk/windows/mixer.tsx:88` edits the strip's `volDb`, previews `gainDb`, and already identifies its journey target as `{ kind: "strip", owner: strip.id, param: "volDb" }`. A strip is not a node parameter. Pretending it is one would invent a target outside the foundation and fail the node lookup in `packages/synth/src/validate.ts:168`.

The coordinator needs to extend `MidiLink.target` with the existing strip target contract (owner, `volDb`/`pan`/`sendLevel`, optional bus), and add owner/send existence validation and foundation tests. At minimum, `volDb` is required for this brief. The collection commands already route `midi/controls` and `midi/links`; no missing collection path was found.

## Integration ownership also needs to be explicit

The brief requests hooks in files outside its owned-file list:

- `apps/web/src/pages/Synth/pluginbridge.ts:488`: the actual studio `ParamBridge.begin` implementation. Its MIDI menu dispatch is at line 447.
- `apps/web/src/pages/Synth/parts/MacroRow.tsx`: macro gestures.
- `apps/web/src/pages/Synth/live.ts`: the shared surface/macro `touching` seam.
- `apps/web/src/desk/windows/mixer.tsx`: mixer fader gestures.
- `apps/web/src/desk/commands.ts`: executable command handlers and Escape handling. A registry entry alone cannot implement Ctrl+L; unknown handlers throw.
- `apps/web/src/desk/StatusBar.tsx`: the requested status-bar learn state.
- `apps/web/src/desk/windows/index.ts`: window body registration imports.

Wiring-mode source presentation and the page/session seam for calling a new transport method will also need narrowly scoped integration ownership. Those seams have not been fully audited; the exact additional file list is not established here. Chain Canvas macro gesture ownership likewise still needs an audit after the foundation blocker is resolved.

## Status by part

| Part | Status | Evidence / remaining work |
|---|---|---|
| 1. Last touched, Ctrl+L, menu, status, Esc | **Blocked** | Missing mixer target in frozen schema; gesture and command integration outside ownership. No last-touched implementation added. |
| 2. Several devices, global setup, migration, devices window | **Blocked at task stop** | Existing localStorage mappings and input listening were read. Server/global migration/window implementation not started. |
| 3. Move links, precedence, pickup, encoders, conversion, quiet value save | **Blocked at task stop** | Foundation supports node/macro/control move links, but not mixer strips. Existing RestGesture read; behavior not changed. |
| 4. Modulate links, live/offline engine, wiring sources | **Blocked at task stop** | `midi` ConnectionSource exists; `compile.ts` has no MIDI source resolution branch. Runtime/transport changes not started. |
| 5. CC rides into playlist, one envelope, punch | **Blocked at task stop** | Existing `rideCommands`, `rideCore`, `recordedRide` usage and modulation recorder read. Controller recording not implemented. |
| 6. SAG and wording | **Blocked at task stop** | No new controls added; no generated graph changed. |

“Blocked at task stop” means work was deliberately stopped at the explicit foundation stop condition, not that each independent part was proved impossible.

## Gates and numbers

| Gate | Result |
|---|---|
| Existing `packages/synth/test/midi-links.test.ts` | **Pass: 1 file, 4 tests**, 703 ms. Disposable STUDIO_DATA, zero budget, no whole suite. |
| New requested controller tests | Not run; no implementation added. |
| `npm run typecheck` | Not run; report-only edit. |
| Registry, SAG, wording, bay, remaining MIDI, boundaries | Not run. |
| `npm run bundle -w @creation-studio/synth` | Not run. |
| `npm run build` | Not run. |
| Regenerate SAG, then surface graph last | Not run; no UI/code change to regenerate. |

The focused Vitest process completed. Nothing was left running by this worker. The passing foundation tests do **not** verify the requested controller workflow.

## Proposed commit

No commits made. The coordinator could commit this report with the subject:

`docs: report MIDI controller foundation and ownership blockers Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

Implementation commit subjects cannot be claimed before implementation exists.

## Coordinator Chrome checks after implementation

This checkout is **not ready to test the new workflow**. After implementation and all requested gates:

1. Build and run a throwaway-data server; open the coordinator's browser-check song. Confirm each new control has a declared SAG identity and passes the wording and geometry checks.
2. Touch instrument, insert, macro, surface, mixer and Chain Canvas controls. Check Ctrl+L and the knob menu arm the correct target, status names it, and Escape cancels without changing mappings.
3. Test global setup persistence, one-time localStorage migration, link editing/forgetting, move-to-song and make-global. Check one undo step for song link creation.
4. Verify song links win, pickup crosses without jumping, all three relative encoder modes, and min/max/invert/curve. Undo a resting move and confirm the knob and engine agree.
5. Create MIDI modulation through the cable UI; check wiring-mode source visibility, live response, saved last value, and offline render parity.
6. Record several linked targets in one take. Check one “Record controller moves” envelope, one shape per target, audible-beat alignment, playback, undo, loop wraps, and punch preservation outside the recorded range.
7. Disconnect/reconnect inputs and switch songs during learn/record. Check notes release and stale target gestures/recordings do not affect another song.

## User hardware checks after implementation

Use the Launchkey for notes and the slider box for controls together. Set their roles, play held notes while moving two controls, and confirm note input selection does not block the slider box's CC links. Send the same channel and CC from both devices and confirm distinct targets. Check duplicate-name devices have indexed identities. Test pickup after mouse edits and song changes; select the encoder mode that matches the hardware. Record simultaneous rides, listen on playback and in the offline export, then punch a short section and listen for preserved automation on either side. Chrome permission, actual controller identity stability, timing, and audible results remain unverified.

## One unblock question

Will the coordinator add strip targets to the frozen MIDI foundation and authorize the narrow host integration edits listed above so this lane can complete the full brief?
