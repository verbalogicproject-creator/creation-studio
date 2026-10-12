# Task: P4.4, the modulation recorder: record a knob ride as automation, with touch takeover. Sol `medium`, clone `../cs-ride`

You are an implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-ride` (branch `codex/ride`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap. Write your report only to the `-o` file.

## What exists

- `packages/synth/src/ride.ts`: `RideSample`, `simplifyRide`, `recordedRide(samples, options)` (a ride becomes a shape's points), tested.
- **Automate in the parameter menu** (`parameterMenu` in `apps/web/src/pages/Synth/pluginbridge.ts`): makes a flat shape, places it on a playlist lane as a block over the selected clips or the loop, and cables it to the parameter, all in one envelope. The recorder does the same with the recorded points instead of a flat line.
- Gestures: `studioBridge`'s `begin`/`set`/`commit` (one undo step per drag); `positionBeat()` in `apps/web/src/pages/Synth/audio.ts` is what the listener hears.

## The task

1. **"Record automation"** in the parameter menu of every control: arms that parameter. While the transport plays, every movement of that knob (drag, wheel, keys, or a learned MIDI CC if present) is sampled with `positionBeat()` (at most every 10 ms). When the knob is released or the transport stops, the ride becomes ONE envelope: the shape from `recordedRide`, its playlist block over the beats ridden (or the loop when it wrapped), and the cable, exactly as Automate builds them (reuse that code; extract a shared helper rather than copying).
2. **Touch takeover:** a parameter that already has an automation cable: while the user holds the knob during playback, the knob wins (the cable's effect is suspended live for that parameter), and on release the recorded part replaces that span of the existing shape (one envelope), outside the span the old points stay.
3. **The knob shows it:** a red ring segment while armed, patina while the automation plays back.
4. **Tests:** the sampling to shape conversion, one envelope per take, replacing a span inside an existing shape, wrap-around at the loop end, the menu entries.

## Rules and gates

No native `<select>`, no middle dots, no hard-coded colours (`apps/web/src/desk/wording.test.ts`); never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`. Gates: `npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/desk apps/web/src/pages/Synth packages/synth/test/ride.test.ts packages/plugin-ui`, `npm run build`. Never the whole suite, never `flock`, no browser.

## Report

Parts 1–4: Done, Blocked or Cancelled. The commits. Chrome checks for the coordinator. Cite `path:line`.
