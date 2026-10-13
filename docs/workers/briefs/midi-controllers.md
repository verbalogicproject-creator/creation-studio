# Task: MIDI controllers: link last tweaked, several devices, move and modulate links, recording CC rides. Sol `high`, clone `../cs-midi`

The user, 2026-10-13, wants FL Studio's workflow:
- touch any knob (a filter cutoff, the Wavetable's position), "link to controller", move a hardware dial, and it's linked;
- use **several controllers** at once (a Launchkey for notes, a box of sliders and dials for hand modulation);
- **record hand moves into automation on the playlist**.

Their decisions:
- **both layers**: a global device setup in the studio, plus per-song links;
- **both link types**: "move" (the dial turns the knob) and "modulate" (the dial is a patch-bay source).

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-midi` (branch `codex/midi`). Codex cannot commit: leave the work uncommitted and list the commits you would
make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- CLAUDE.md and HANDOFF.md.
- `docs/synth/plans/oracle-2026-10-13.md`, the "MIDI controllers track" section.
- The foundation, which you use and never change:
  - `packages/synth/src/schema/bay.ts`: `MidiControl`, `MidiLink`, `SongMidi`, and the `midi` `ConnectionSource`;
  - `song.midi` in `schema/song.ts`;
  - the `midi/controls` and `midi/links` collections in `commands.ts`;
  - the MIDI checks in `validate.ts`;
  - `packages/synth/test/midi-links.test.ts`.
- What exists:
  - `apps/web/src/pages/Synth/midilearn.ts`: learn, mappings (channel + CC, no device, saved in localStorage), `RestGesture` (one undo step after 400 ms of rest);
  - `apps/web/src/desk/performance/controller.ts`: `learnedCC`, `midiMessage`, `MidiRouter`, `connectMidi`, inputs;
  - `MidiSection.tsx`;
  - `packages/synth/src/midi/` (message parsing);
  - the modulation recorder (`packages/synth/src/ride.ts` `recordedRide`, `apps/web/src/pages/Synth/automation.ts` `rideCommands`, `modrec.ts`);
  - `packages/plugin-ui/src/kit/ParamMenu.tsx` (the knob menu);
  - the bay runtime `packages/synth/src/engine/bay.ts` and `compile.ts` (sources are resolved at line ~175; a `midi` source is skipped there today).

## The task
1. **Last touched.** A small store that every parameter gesture updates: `ParamBridge.begin` in the desk adapter, macro and surface-control gestures, mixer faders, and Chain Canvas macros. It records the target as a `MidiLink` target shape.
   - The desk command **"Link to controller…"** (`Ctrl+L`, in the command registry with a menu entry) and an item in every knob's `ParamMenu` arm a learn for the last touched target. The next CC that moves binds it. The status bar says what's armed; Esc cancels.
2. **Devices.**
   - Every MIDI message carries its device: the input's name, plus an index when two inputs share a name.
   - **The global device setup** lives in `$STUDIO_DATA/midi.json`, read and written through `apps/server/src/midi.ts` (GET reads, POST writes; behind the guard). It holds device names, a display name, a role (`notes`, `controls` or `both`, which feeds the note input filter), and generic mappings (`MidiControl` + `MidiLink`-shaped, with "*" allowed as the device).
   - Migrate the existing localStorage mappings into it once.
   - A **"MIDI devices" desk window** lists connected inputs, their roles, and the global and song mappings, with forget, edit (min, max, invert, pickup, encoder) and "move to song" / "make global".
3. **Move links.** A matching control finds its song links first, then the global ones (a song link wins), and moves the target through the existing `RestGesture` path.
   - **Pickup:** don't follow until the hardware value crosses the current value.
   - **Relative encoders:** step the value per tick, following `encoder`.
   - Min, max, invert and curve go through the shared converter.
   - Creating a song link is one command envelope: add the control if new, then the link.
   - `MidiControl.value` is saved with a quiet edit when the hand rests, so offline renders hear the last value.
4. **Modulate links.**
   - In the knob menu, "Modulate with controller…" makes a connection whose source is `{kind: "midi", ref}`, through the existing cable UI.
   - The engine reads live CC values: the transport posts `{midi: {ref: value}}` to the render worker (the same path as live parameter values), and `compile.ts`/`bay.ts` resolve a `midi` source to that value.
   - Offline, the value is `MidiControl.value`.
   - Wiring mode shows MIDI controls as sources.
5. **Recording.** With record on, every hardware move on a linked target is sampled against the audible beat, as `host/record.ts` stamps notes. At stop, each touched target becomes one automation shape (`recordedRide`, then the existing ride commands), and all of them go in **one** envelope ("Record controller moves"). Punching in over existing automation replaces only the recorded range, as the knob ride already does.
6. **SAG ids** on every new control. The wording gate applies.

## Tests
- A last-touched store unit test.
- Learn binds the next CC, with its device.
- Song beats global.
- Pickup doesn't jump.
- Each of the three relative encoder modes.
- Min, max and invert.
- A modulate link source compiles and moves a parameter offline from `value` (engine test).
- Two devices sending the same CC drive different targets.
- The recorder gives one envelope with one shape per target.
- Migration of the old mappings.
- The server routes: GET reads, POST validates.

## Rules
- **Files you own:**
  - `apps/web/src/desk/performance/**`;
  - `apps/web/src/pages/Synth/{midilearn,lasttouched}.ts`;
  - a new `apps/web/src/desk/midi/**` window plus its registry lines;
  - the menu item in `packages/plugin-ui/src/kit/ParamMenu.tsx`;
  - `apps/server/src/midi.ts` plus its mount line;
  - the `midi` source in `packages/synth/src/engine/{compile,bay}.ts` (that part only);
  - the transport message in `host/browser/{transport,transport-worker}.ts` and `host/render-ahead.ts` (that part only);
  - tests;
  - `docs/workers/reports/midi-controllers.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`. Stop and describe what you need.
- No browser, no real MIDI device (use fake `MIDIAccess` and inputs in tests), no network, no spend.

## Gates
- `npm run typecheck`.
- Focused tests for your files, plus `apps/web/src/desk/registry.test.ts`, `apps/web/src/desk/sag`, `apps/web/src/desk/wording.test.ts`, `packages/synth/test/bay*`, `packages/synth/test/midi*`, `test/boundaries.test.ts`.
- `npm run bundle -w @creation-studio/synth` and `npm run build`.
- Regenerate SAG, then the surface graph, last.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/midi-controllers.md`: Done or Blocked per part, the commits, gate numbers, and the Chrome and hardware checks for the coordinator and the user (the Launchkey plus the slider box).
