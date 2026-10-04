# Brief: Codex (phone): B21, then the Pro Filter, then the export button

Read `AGENTS.md`, `HANDOFF.md`, `parallel-work.md`. Branch: `codex/b21`, then `codex/filter`, then `codex/export` (each from the latest `origin/master` once the previous one is merged). Commit and push the branch after each step.

## 1. B21: the page hands control and macro cables to the engine

**Why first:** until this lands, a macro or XY cable can apply twice or not at all on the page ("connect but no change in sound"), and the Pro EQ handles show base values. Every new instrument's macros depend on it.

- Start from the WIP: `git merge 1adf8a3` (the local branch `worktree-agent-a4cf6e6861b128c95`; it exists only on this phone). Files it touched: `apps/web/src/pages/Synth/{audio.ts,bay.ts,live.ts,params.ts}`, `parts/{CableSheet,MacroRow,SurfaceControls}.tsx`. Read the diff first; finish it, do not restart.
- **The rule (HANDOFF "The handover rule"):** call `transport.setEngineControls(true)` on the page; push only each knob's own base value through its slot (never the cabled result from `paramValue`); send control and macro moves with `transport.setControl` / `setMacro` / `holdControl`. Offline render already works this way (`node/render.ts`, `engine/nodes.ts`).
- **Read-back:** a cabled knob, the XY dot and the Pro EQ band handles show the engine's applied value (`appliedValue`, through `transport` read-back), so they move while a shape or macro plays.
- **Bridge verb:** `engine.applied {key, param} → {value | null}` in `apps/server/src/bridge.ts` (dev bridge only, no spend), so an agent can check a cable without a browser.
- **Tests:** a cable applies once (page value = engine value, not doubled); a macro move changes the engine's applied value; turning a knob under a cable moves its base, not the cabled result; undo restores both.
- **Check:** Chrome at 412 px, nothing else running: an Acid track, a slider cabled to Cutoff: moving it changes the sound; an XY on a Pro EQ band moves the handle. Then tell the user it is **safe to test** (the user's own report, LABS §53: "connect but no change in sound").

## 2. The Pro Filter (the second High-quality FX)

The filter is where psytrance lives: sweeps, resonant rises, band-pass breaks. Same pattern as the Pro EQ (`docs/synth/eq-completion-refinements.md` stages 2–4; contracts in `docs/synth/parametric-eq-SOT.md` §2): Faust module, registrations, layout, `HQ_FX = ["proeq", "profilter"]`, editor in the FX tab, compact row in Track FX, wiring sockets, an XY recipe.

- **Module id `profilter`**, name "Pro Filter", stereo insert, zero latency, exact pass-through when `mix` is 0 (or bypassed).
- **Ports:** `type` (low-pass, high-pass, band-pass, notch, peak), `slope` (12 / 24 dB), `cutoff` 20–20 000 Hz `[unit:Hz][scale:log]`, `reso` 0–1 (near 1 it self-oscillates, safely bounded), `drive` 0–24 dB `[unit:dB]` before the filter with a soft clip, `spread` −1..1 (left and right cutoffs pulled apart by up to an octave; a stereo sweep for free), `mix`, `level` `[unit:dB]`.
- **The sound:** a TPT state-variable core like the Pro EQ (zero-delay feedback, stable under fast modulation); resonance gain compensation so a high `reso` does not drop the level badly; the drive and the self-oscillation must not explode (bound the state; test with `reso` 1 and full drive for 10 s).
- **No LFO inside.** Movement comes from the patch bay: cables, macros, modulation blocks (a shape on the playlist). That is the design (CLAUDE.md: the song is the bus).
- **XY recipe:** "Connect XY to filter": X → `cutoff`, Y → `reso`, one envelope (as the Pro EQ's band recipe).
- **The editor:** the response curve drawn from the same equations as the DSP (as the Pro EQ does), a draggable cutoff/reso point, type and slope chips, drive/spread/mix knobs (`FxKnob`, so wiring mode works).
- **Pass line:** under 1.5% of a phone core per instance by `measure.ts`; the curve matches the impulse response within 0.5 dB below the resonant peak; chunk-size parity; no NaN or runaway at extreme settings; licence audit passes.
- **Demo for the user:** render the starter groove with a painted low-pass sweep and a band-pass break through `node/export.ts`, copy to `/storage/emulated/0/Download/profilter-sweep.wav`, `termux-open` it.

## 3. The export button

The engine and CLI are done (`packages/synth/src/node/export.ts`, `studio song export`). Add the app side:

- A server route `POST /api/synth/songs/:id/export` (behind the Origin/Host guard; it spends nothing) that runs `exportSong` and writes to the data folder's renders; options WAV 24-bit / MP3 320 / stems / MIDI, from–to bars, tail.
- An **Export** key in the transport or song menu with those options and a progress state; on finish, a download link and the file size.
- Tests: the route rejects GET, the options reach `exportSong`, a failed render shows its error.
- **The yardstick:** export one full song from the app and play it in VLC; tell the user.
