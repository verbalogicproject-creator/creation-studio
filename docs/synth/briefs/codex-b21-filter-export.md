# Brief: Codex (phone): B21, then the Pro Filter, then the export button

> **Status (2026-10-11): B21, Pro Filter Stage A, and Export are merged.**
> - **B21:** merged (`3a32e47`, 2026-10-10; LABS §62).
> - **Pro Filter Stage A:** merged (`23d7fa8`, 2026-10-11; LABS §63). User listened to `~/Downloads/profilter-sweep.wav` and approved Stage A. Stage B (Comb, Formant, Phaser) is unblocked for Phase 3.
> - **Export button & route:** merged (`df471ea`, 2026-10-11; real route is `POST /api/songs/:id/export`).

Read `AGENTS.md`, `HANDOFF.md`, `docs/archive/parallel-work.md`. Branch: `codex/b21`, then `codex/filter`, then `codex/export` (each from the latest `origin/master` once the previous one is merged). Commit and push the branch after each step.

## 1. B21: the page hands control and macro cables to the engine

**Why first:** until this lands, a macro or XY cable can apply twice or not at all on the page ("connect but no change in sound"), and the Pro EQ handles show base values. Every new instrument's macros depend on it.

- Start from the WIP: `git merge 1adf8a3` (the local branch `worktree-agent-a4cf6e6861b128c95`; it exists only on this phone). Files it touched: `apps/web/src/pages/Synth/{audio.ts,bay.ts,live.ts,params.ts}`, `parts/{CableSheet,MacroRow,SurfaceControls}.tsx`. Read the diff first; finish it, do not restart.
- **The rule (HANDOFF "The handover rule"):** call `transport.setEngineControls(true)` on the page; push only each knob's own base value through its slot (never the cabled result from `paramValue`); send control and macro moves with `transport.setControl` / `setMacro` / `holdControl`. Offline render already works this way (`node/render.ts`, `engine/nodes.ts`).
- **Read-back:** a cabled knob, the XY dot and the Pro EQ band handles show the engine's applied value (`appliedValue`, through `transport` read-back), so they move while a shape or macro plays.
- **Bridge verb:** `engine.applied {key, param} → {value | null}` in `apps/server/src/bridge.ts` (dev bridge only, no spend), so an agent can check a cable without a browser.
- **Tests:** a cable applies once (page value = engine value, not doubled); a macro move changes the engine's applied value; turning a knob under a cable moves its base, not the cabled result; undo restores both.
- **Check:** Chrome at 412 px, nothing else running: an Acid track, a slider cabled to Cutoff: moving it changes the sound; an XY on a Pro EQ band moves the handle. Then tell the user it is **safe to test** (the user's own report, LABS §53: "connect but no change in sound").

## 2. The Pro Filter (the second High-quality FX)

*Settled with the user, 2026-10-07.* The filter is where psytrance lives. It must do four jobs well:

1. **build-up high-pass sweeps** on a bus or the master: clean, steep, with no level jump;
2. **acid lead squelch:** resonant, driven, modulated at 1/16 rate (on melodies; Acid is never bass);
3. **pad and atmos sweeps:** slow and wide, with stereo spread;
4. **band-pass breaks:** the whole groove narrowed to a telephone band, then opened.

Same pattern as the Pro EQ (`docs/synth/eq-completion-refinements.md` stages 2–4; contracts in `docs/synth/parametric-eq-SOT.md` §2): a Faust module, the registrations, a layout, `HQ_FX = ["proeq", "profilter"]`, an editor in the FX tab, a compact row in Track FX, wiring sockets and an XY recipe. Two stages, each its own commit, measure and report. **Stage A ships first, and the user plays it before Stage B starts.**

### Stage A: the core (Clean + Ladder)

- **The module:** id `profilter`, name "Pro Filter".
  - A stereo insert with zero latency.
  - Exact pass-through when `mix` is 0, or when bypassed.
- **Ports:**
  - `character`: Clean or Ladder.
  - `type`: low-pass, high-pass, band-pass, notch, peak.
    - Ladder offers LP, HP and BP, from pole-mixing taps.
    - Notch and peak are Clean only; the editor greys them out in Ladder.
  - `slope`: 12 or 24 dB.
  - `cutoff`: 20–20 000 Hz, `[unit:Hz][scale:log]`.
  - `reso`: 0–1. Near 1 it self-oscillates, safely bounded.
  - `drive`: 0–24 dB, `[unit:dB]`, before the filter, with a soft clip.
  - `spread`: −1..1. Pulls the left and right cutoffs apart by up to an octave.
  - `mix`.
  - `level`: `[unit:dB]`.
- **Clean:** a TPT state-variable core, as in the Pro EQ: zero-delay feedback, stable under fast modulation. It is transparent: the build-up and break filter.
- **Ladder:** a zero-delay-feedback 4-pole ladder (TPT one-poles) with a `tanh`-style saturation in the feedback path. This is the thick, squelchy acid character.
  - Its 12 dB slope is the 2-pole tap.
  - **Bass compensation:** as `reso` rises, add back part of the input, so a resonant low-pass keeps its body.
  - Any per-sample saturation stays inside `IMPORT_ALLOW`. Write a polynomial or rational soft clip if `tanh` would be a JS math call per sample.
- **Level:** resonance gain compensation in both characters, so a high `reso` does not drop the level badly. A high-pass swept 20 Hz → 2 kHz on the master must not jump in level. Test it: the RMS of the passband part stays within a few dB, with no pinned number.
- **Safety:** neither drive nor self-oscillation may explode. Bound the state. Test with `reso` 1 and full drive for 10 s in both characters, with a cable sweeping `cutoff` at 1/16 rate: no NaN, no runaway.
- **Click-free switching:** a change of `character`, `type` or `slope` fades the wet signal out over about 10 ms, switches, then fades back in (the Pro EQ's Stage 1 method).
- **No LFO inside.** Movement comes from the patch bay: cables, macros and modulation blocks (a shape on the playlist). That is the design (CLAUDE.md: the song is the bus).
- **XY recipe:** "Connect XY to filter" connects X → `cutoff` and Y → `reso` in one envelope, like the Pro EQ's band recipe.
- **The editor:** shows the response curve, drawn from the same equations as the DSP, as the Pro EQ does.
  - A draggable point: cutoff along X, reso along Y.
  - Chips for character, type and slope.
  - Knobs for drive, spread, mix and level, all `FxKnob`, so wiring mode works.
  - For Ladder, draw the linear model and label it "small-signal curve".
- **Pass line:**
  - under **2% of a phone core** per instance by `measure.ts` (both characters run every sample in Faust);
  - the Clean curve matches the impulse response within 0.5 dB below the resonant peak, and Ladder within 1 dB at low drive;
  - chunk-size parity, and live and offline output bit-identical;
  - the licence audit passes.
- **Demo for the user:** render the starter groove through `node/export.ts`:
  - a Clean high-pass build-up;
  - a Ladder squelch on the Acid track (a cable at 1/16);
  - a band-pass break.
  
  Copy the render to `~/Downloads/profilter-sweep.wav` for the user to open.

### Stage B: Comb, Formant and Phaser as modes (after the user has played Stage A)

The user chose one module for everything. The cost: in Faust every mode runs on every sample, so every Pro Filter instance pays for all of them.

- **Ports:** `character` gains Comb, Formant and Phaser. Bump the module version; songs saved with Stage A load with the defaults.
- **One XY drives every mode:** `cutoff` and `reso` mean something musical in each one.
  - **Comb:**
    - `cutoff` sets the comb pitch (delay = 1/cutoff, with fractional-delay interpolation, so sweeps are smooth);
    - `reso` sets the feedback (bounded under 1);
    - `type` low-pass gives positive feedback, high-pass gives negative (hollow).
  - **Formant:**
    - `cutoff` morphs the vowel position a → e → i → o → u across its log range;
    - `reso` sets the formant sharpness;
    - three parallel band-passes. Reuse the method of the existing Vowel module (`packages/synth-dsp/dsp/vowel.dsp`) and its tables (`packages/synth/src/vowels.ts`); do not write a second vowel table.
    
    The talking sweep is just a cutoff sweep.
  - **Phaser:**
    - six all-pass stages centred on `cutoff`;
    - `reso` sets the feedback;
    - `spread` offsets the left and right centres.
    
    There is no rate knob: movement comes from cables and shapes, as everywhere.
- **Switching:** a change of mode crossfades, as in Stage A.
- **Pass line:** under **3.5%** per instance in total. If it misses, report the number and stop. No hand-written kernel; splitting the modes back out is the user's call.
- **Demo:** `profilter-modes.wav`, one bar per mode with the same cutoff sweep.

## 3. The export button

The engine and CLI are done (`packages/synth/src/node/export.ts`, `studio song export`). Add the app side:

- A server route `POST /api/songs/:id/export` (behind the Origin/Host guard; it spends nothing) that runs `exportSong` and writes to the data folder's renders; options WAV 24-bit / MP3 320 / stems / MIDI, from–to bars, tail.
- An **Export** key in the transport or song menu with those options and a progress state; on finish, a download link and the file size.
- Tests: the route rejects GET, the options reach `exportSong`, a failed render shows its error.
- **The yardstick:** export one full song from the app and play it in VLC; tell the user.
