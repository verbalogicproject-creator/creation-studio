# MIDI controllers — Done; Chrome and hardware checks pending

2026-10-14. Checkout `../cs-midi`, branch `codex/midi`. This replaces the obsolete blocked report. The coordinator supplied strip targets and authorized the host hooks on October 13, then secured the initial implementation in `e906313`. The requested `git diff d38bace..HEAD --stat` showed 49 files in that saved change. Resume fixes and this report remain uncommitted. This worker made no commits or pushes.

## Status by part

| Part | Status | Implementation and evidence |
|---|---|---|
| 1. Last touched and learn | **Done** | DOM-free store copies `MidiLink.target` shapes. Parameter bridge begins, macros, surface gestures and mixer volume/pan/send gestures update it. Chain Canvas macro knobs already use the bridge; dedicated tests verify macros and inner-effect addresses. Ctrl+L/menu arm learn, status names the target, Escape cancels. |
| 2. Devices and storage layers | **Done** | Device name plus duplicate indices accompany routing. Notes and CC input selection are independent; roles filter note input. Guarded GET/POST `/api/midi` validates and atomically persists `$STUDIO_DATA/midi.json`. Legacy localStorage mappings migrate once, with the marker set only after successful persistence. MIDI devices exposes roles, display names, edits, forget and transfers. |
| 3. Move links | **Done** | Song assignments beat global, including modulation-only song assignments. Pickup crosses without jumping and re-arms after software edits. Three relative modes, range, invert and curve use shared conversion. `RestGesture` gives one undo step after 400 ms; source values are quiet edits. Learn adds control and link in one envelope. |
| 4. Modulate links | **Done** | Menu creates an ordinary MIDI-source cable through existing cable planning. Wiring mode lists the sources. Session/audio, transport and worker feed live values to the bay; offline compilation uses `MidiControl.value`. Modulation-only sources expose device/channel/CC/encoder settings. Engine tests verify offline movement, live worker values, seeking and song switching. |
| 5. Controller recording | **Done** | Move-link destinations are sampled at the audible `playbackBeat()` used for notes. Existing ride planning and `recordedRide` create or punch a shape per target, all in one “Record controller moves” envelope. Tests verify simultaneous destinations, one undo step and preservation outside a punch range. |
| 6. SAG and wording | **Done** | New controls/menu actions have identities; Choice forwards trigger/option IDs. Window, MIDI actions and sources are declared. Registry, wording and SAG pass; regeneration is SAG first, surface graph last. |

The frozen schema, synth `commands.ts` and `validate.ts` have an empty diff relative to `d38bace`. No foundation change was needed.

## Behavior decisions and verification limits

- Learn defaults to a song assignment. Make global stores a move link in studio setup; move to song creates an undoable song assignment. Global target addresses act when that target exists in the open song. Device `*` matches any input.
- Move links are the recordable links described in the oracle. Modulate links are per-song patch-bay connections and retain their last source value for offline rendering. Global setup uses the existing move-only `MidiLink` shape; no global cable schema was invented.
- The foundation has no XY target axis. A hardware link moves X and preserves Y.
- Duplicate indices remain stable within a MIDI access session. Browser identity/order across restarts and physical hardware timing still need verification.
- No browser, real MIDI device, network request, spending, listening test or server was used. HTTP tests use in-process Hono requests; MIDI tests use fake access/inputs. Engine tests render and inspect applied values; no audible export was auditioned.

## Resume fixes

Pickup cancels a stale pending gesture after a mouse edit, and encoders step from the newly edited value. Mixer gestures hold/release incoming automation; canvas holds use the resolved engine parameter. Removed/replaced ports lose their handlers and held notes; unmount releases handlers, timers and subscriptions. Duplicate-name indices survive removal of a peer from the access map.

Queued setup edits apply to the last accepted setup, preserving resting CC values and custom names. Migration compares canonical targets, including canvas addresses, instead of JSON property order. Modulation-only controls expose hardware/encoder edits and can be forgotten with their cables in one envelope. Recorded shapes and learn status use readable target names.

## Hang cause

The original engine fixture called `createShared()` without its required capacity. That allocated a zero-byte audio ring. Undefined capacity made the render-ahead threshold `NaN`; the synchronous `RenderAhead.step()` loop's comparison against it never stopped rendering. Vitest's timeout cannot interrupt a synchronous loop that does not yield.

The corrected fixture, already in the coordinator's saved work, uses `createShared(32768)`. This resume adds a fail-fast positive-integer capacity assertion before the renderer. A separate five-second process reproduced the invalid call: output was `{"bytes":0}` and `before step`, with no `after step`; external timeout stopped it with exit 124. Log: `/tmp/cs-midi-hang-probe.log`. The original stopped run's log ended without an engine result; its process stack was unavailable after the coordinator killed it. No performance interval or MIDI-listener leak was reproduced. Teardown now asserts zero timers/audio-stop subscribers and cleared MIDI handlers.

Resumed tests ran one directory at a time with `--testTimeout=30000` and an external 300-second deadline plus five-second kill grace. All finished in seconds. The intentional hang probe was stopped. Nothing is left running by this worker.

## Gates and numbers

| Gate | Result | Log in `/tmp/` |
|---|---|---|
| `desk/performance` | **4 files, 36 tests passed**, 2.68 s | `cs-midi-resume-performance-final.log` |
| `desk/midi` | **2 files, 8 tests passed**, 1.81 s | `cs-midi-resume-devices-final.log` |
| Synth learn/last-touched, surface, macros, mixer, bay, modrec and modrec UI | **8 files, 88 tests passed**, 5.12 s | `cs-midi-resume-synth-ui.log` |
| Parameter bridge and menus | **2 files, 45 tests passed**, 3.17 s | `cs-midi-resume-bridge-final.log` |
| `desk/mixer` | **4 files, 46 tests passed**, 2.79 s | `cs-midi-resume-mixer.log` |
| `desk/panels` | **1 file, 5 tests passed**, 1.90 s | `cs-midi-resume-panels.log` |
| Desk registry, wording and commands | **3 files, 15 tests passed**, 1.93 s | `cs-midi-resume-desk-final.log` |
| All synth `bay*` and `midi*` tests | **6 files, 59 tests passed**, 3.09 s | `cs-midi-resume-engine.log` |
| Server MIDI routes and origin guard | **2 files, 38 tests passed**, 3.07 s | `cs-midi-resume-server.log` |
| `test/boundaries.test.ts` | **1 file, 8 tests passed**, 345 ms | `cs-midi-resume-boundaries.log` |
| `npm run typecheck` | **Pass**, exit 0 | `cs-midi-resume-typecheck-final.log` |
| `npm run bundle -w @creation-studio/synth` | **Pass**, four runtime bundles regenerated | `cs-midi-resume-bundle.log` |
| `npm run build` | **Pass**, exit 0, includes web TypeScript build | `cs-midi-resume-build-final.log` |
| SAG regeneration/tests | **8 files, 43 tests passed**, 8.41 s | `cs-midi-resume-sag.log` |
| Surface graph regeneration, last | **1 file, 12 tests passed**, 4.43 s | `cs-midi-resume-surface-graph.log` |
| `git diff --check`; frozen foundation diff | **Pass**; empty foundation diff | terminal checks |

The final focused runs total **42 files and 503 passing tests**. SAG and surface graph regeneration reproduced the saved artifacts without further content changes. Build completes with the mixed static/dynamic import warning for `history/Surface.tsx` and large bundle warnings. No whole suite was run. Sellable licence audit passed via `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`: 40 Faust modules, 160 production dependencies, no GPL/AGPL. The normal `tsx` CLI had an IPC socket permission failure and was not retried; the loader was the one alternative. Audit log: `/tmp/cs-midi-licence-loader.log`.

## Files outside the original brief

The October 13 authorization covers the narrow hooks in pluginbridge, MacroRow, live, mixer window, desk commands/status/windows registration, session/audio and wiring lists. Additional seams used narrowly:

| File | Purpose |
|---|---|
| `apps/web/src/pages/Synth/parts/SurfaceControls.tsx` | Show hardware previews; preserve XY Y when X is linked. |
| `apps/web/src/desk/panels/model.ts` | Add MIDI controls to the actual central source choices used by wiring/cable editors. |
| `apps/web/src/desk/editors/Choice.tsx` | Forward new control identities to the custom trigger and derived options. |
| `apps/web/src/desk/sag/{surface,known,windows}.ts` | Declare MIDI actions/sources and the new window. |
| `apps/web/public/sag-surface.json`, `packages/synth/surface-graph.json` | Required generated surface artifacts. |
| `apps/web/public/wam/_runtime/{synth-core,transport-player,transport-worker,transport}.js` | Required generated runtime bundles. |

Tests are authorized, including bridge regressions. No Chain Canvas source change was needed: its macro knobs already use `ParamBridge.begin`. Shared `HANDOFF.md` and `LABS.md` were not edited because this worker's ownership assigns the report; the coordinator can carry this handoff into those shared files. Untracked coordinator brief `docs/workers/briefs/midi-resume-2.md` was read and left unchanged.

## Proposed commits

Coordinator commit `e906313` already contains the initial implementation. No worker commits were made. Suggested logical subjects for reviewing/splitting it and the uncommitted follow-up:

1. `feat(midi): add device setup and song controller learn Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
2. `feat(midi): route controller modulation and record playlist rides Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
3. `fix(midi): preserve pickup edits and queued setup values on hotplug Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
4. `test(midi): bound render fixtures and verify gesture cleanup Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`
5. `docs(midi): report controller gates and hardware checks Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

## Coordinator Chrome checks

The app is built and ready for the coordinator to start with disposable studio data and a browser-check song. This worker has no server running: an interactive “safe to test” claim requires that start first.

1. Open MIDI devices, Connect MIDI and grant permission. Check every new control identity, window sizing/scrolling, keyboard focus and Choice menu geometry.
2. Touch Wavetable position, cutoff, an insert, channel macro, surface slider/pad/toggle, XY X, mixer volume/pan/send, canvas macro and inner effect. Check Ctrl+L, both menu actions, status target and Escape. Creating a song link should be one undo step.
3. Reload to check setup persistence. Exercise migration once, including save failure/retry; edit range/invert/curve/pickup and all encoder modes. Check forget, make-global/move-to-song and a global target absent from the song.
4. Verify song-over-global precedence, pickup after mouse/undo and an encoder tick during an unfinished gesture. Inspect previews and automation holds; undo a resting target move.
5. Create/edit a MIDI cable; check wiring source visibility, modulation-only source settings and forget. Compare live response with an offline export from saved source values.
6. Record several move-link destinations with and without notes. Confirm one “Record controller moves” envelope, one shape per target, playlist placement, audible-beat timing, playback and undo. Punch a short range and check both sides; exercise a loop wrap.
7. Unplug/replug, remove a fake port from the access map, close the desk and switch songs during learn/count-in/recording. Check released notes and no stale target edits, handlers or timers.

## User checks: Launchkey plus slider box

Set Launchkey to Notes and slider box to Controls. Play held notes while moving two linked controls; selecting only Launchkey as note input must still allow the box's CC links. For the same-channel/CC test, set Launchkey to Notes and controls and link the devices to distinct targets. If two inputs share a name, check their indices and reconnect behavior.

Test slider pickup after mouse edits/song changes and choose each encoder's actual relative mode. Record cutoff, Wavetable position and mixer/macro rides together. Listen live, on automation playback and in offline export. Punch a short section and listen for preserved motion either side. Chrome permission, physical identities, timing and audible results remain unverified until these checks.
