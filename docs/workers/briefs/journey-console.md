# Task: the Journey console, the DAW's debug console tailored to its signal paths (reporters + the window + the collaborative report). Sol `high`, clone `../cs-journey`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand; a render-ahead engine in a Worker, a player AudioWorklet with a light live engine).
- **Where:** work only in `../cs-journey` (branch `codex/journey`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap. Write your report only to the `-o` file.

## Why (the user's design)

The user designed this in 2025 for an earlier project (`~/Desktop/codex/my_project/Background studio/` and `~/Downloads/3.html`): sensors report to an invisible **Console Director**, which feeds a **Debug Console** with `CLR / CPY / RPT`, where `RPT` is a **collaborative report** to paste to the AI. Tonight a Launchkey note was silent and it took about 20 probes to find that the player worklet never armed; one report would have shown "✗ worklet not armed, 0 quanta". Build that console **tailored to this DAW**: its journeys are the DAW's own signal paths.

## The contract (done, use it; don't change its API without saying why)

`apps/web/src/debug/director.ts` (with `director.test.ts`): `director.begin(kind, title) → id`, `director.stage(id, name, ok, detail?)` (`ok` true, false = the break, null = information), `director.end(id, reason?)`, `director.event(kind, title, ok, detail?)`, `director.registerState(name, provide)`, `director.clear()`, `useDirector` (history, broken count), `journeyText(j)`, `collaborativeReport()`. Reporting never throws; a journey not ended within 3 s closes as broken.

## The journeys (stage names are fixed: the report and the window read them)

1. **note** (a key played: MIDI, computer keys, the key strip, a pad): `input` (device, channel, note, velocity; or "computer keys"), `router` (passes the input and channel filters, or why not), `track` (the armed track, its mode `light`/`shared`, whether it was auto-armed), `engine` (sound engine running?), `transport` (`noteOn` accepted?), `worklet` (light mode: `transport.stats().live.workletArmed` and the quanta rising within 100 ms; shared mode: `monitoring` true), `output` (the master output level in the next 150 ms, from a page-side `AnalyserNode` tap on the context's destination that the director owns; informational, since a quiet sound is not a failure). Then `end`. Code: `apps/web/src/desk/performance/controller.ts` (`noteOn`, `midiMessage`, `MidiRouter`), `apps/web/src/pages/Synth/audio.ts` (`pressNote`, `syncArm`), `packages/synth/src/host/browser/transport.ts` (`stats()`; it now reports `live.workletArmed`).
2. **cc** (a MIDI controller moved): `input`, `learn` (mapped to which parameter, or "not learned"; mod wheel and bend routes), `gesture` (live value sent), `commit` (one undo step after the 400 ms rest). Code: `controller.ts` `learnedCC`, `apps/web/src/pages/Synth/midilearn.ts`.
3. **gesture** (a knob, fader or handle drag on any face or panel): `begin`, `set` (first and last value), `commit` (the command envelope accepted: the new song revision) or `cancel`, `engine` (the applied value read back when the parameter is cabled; otherwise skip). Code: `studioBridge` in `apps/web/src/pages/Synth/pluginbridge.ts`. One journey per gesture, not per move.
4. **command** (any song edit through the store: `synthStore.getState().edit(label, commands)` in `apps/web/src/pages/Synth/store.ts`): `apply` (the label and the op names; refused → the reason), `save` (the server revision when it is saved, or the error). Low noise: one journey per edit.
5. **cable** (a connection made, refused or removed: wiring mode, the parameter menu, the cable layer, Copilot apply): `source`, `target`, `legal` (ok, or the refusal reason from `addCable`/the wiring legality), `commit`. Code: `apps/web/src/desk/cables/**`, `wiring.ts`, `apps/web/src/pages/Synth/bay.ts`.
6. **arm** (`syncArm`, each mode switch: light while stopped, shared while playing): `wanted`, `arm` (the mode, ok or the reason), `worklet` (armed flag after 100 ms in light mode).
7. **engine** (the sound engine starting or stopping, play, stop, an underrun or a live disarm): one-stage events with the reason.
8. **record** (a take): `arm`, `count-in`, `notes` (count), `write` (one envelope accepted).

**State providers** (`director.registerState`), so the report shows the studio as it is: `engine` (status, sample rate, latency, underruns, playing, position), `live` (`transport.stats().live`), `midi` (connected inputs, the chosen input and channel, keys on/off, octave), `song` (id, revision, saved revision, tracks with their instrument module), `workspace` (open windows, focused window), `notices` (the last notice and the last 3 problems).

## The window and the lamp (the debug console)

- A desk window **"Journeys"** (`apps/web/src/desk/registry.ts`: a new window type `journeys`, its body registered in a `apps/web/src/desk/windows/` file), opened from the Windows menu and from a **lamp** in the status bar that shows the broken count and turns to the fault colour when it is above 0 (`var(--fault)`; desk tokens only).
- **The list**, newest at the bottom, auto-scrolling unless the user scrolled up: one row per journey (kind, title, ✓/✗/…, total time), expandable to its stages (✓ ✗ – with time and detail). Filters as segmented keys: All, Broken, and one key per kind. Broken journeys have the fault colour on their mark only, not whole rows.
- **CLR** (clear), **CPY** (copy the visible journeys as text), **RPT** ("Copy report for Claude": `collaborativeReport()` to the clipboard, with a "Copied" confirmation and a textarea fallback when the clipboard is refused). Plain words on the keys: "Clear", "Copy", "Copy report".
- A session timer and the count, as in the original.
- **Cost:** the window renders only while open and not minimised; the director runs always but is cheap (capped history; no per-frame work; the output tap reads only inside a note journey).
- Desk rules: no native `<select>`, no middle dots, no hard-coded colours (`apps/web/src/desk/wording.test.ts`); zustand selectors return primitives or stable references.

## Tests

Pure helpers and `react-dom/server` renders (no DOM test environment), as in `apps/web/src/desk/**/*.test.ts*`: each reporter produces the right stage names in order with a mocked transport (a silent worklet gives `✗ worklet`; an unknown armed track gives `✗ track`), the cc journey with and without a learn mapping, a gesture is one journey, a refused cable shows its reason, the window renders filters and the three keys, the lamp shows the broken count, the report includes every provider.

## Gates

`npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/debug apps/web/src/desk apps/web/src/pages/Synth packages/synth/test/live.test.ts`, `npm run bundle -w packages/synth` if `packages/synth` changed, `npm run build`. Never the whole suite, never `flock`, no browser, no process left running.

## Report

Each journey and provider: Done, Blocked or Cancelled. The commits. Chrome checks for the coordinator. Cite `path:line`.
