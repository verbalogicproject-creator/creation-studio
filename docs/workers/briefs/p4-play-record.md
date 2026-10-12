# Task: P4, play and record on the desk: MIDI input and learn, note recording with the Record key, count-in and metronome, note repeat and tap tempo. Sol `high`, clone `../cs-p4`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19 and zustand; a render-ahead engine in a Worker plus a live engine for the armed track).
- **Where:** work only in `../cs-p4` (branch `codex/p4`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap. Write your report only to the `-o` file.

## Why

The desk can only enter notes with the mouse. A DAW needs a keyboard and pads: play the armed track from a MIDI keyboard or the computer keyboard, record what you play into the pattern in one undo step, and map hardware knobs to parameters (implementation plan P4.1, P4.2, P4.3, P4.6; inventory INV-104, INV-052, INV-053, INV-054).

## What exists (read these, nothing else)

- **Engine parts, tested, unused by the page:** `packages/synth/src/midi/input.ts` (`parseMidiMessage`), `packages/synth/src/host/record.ts` (`Recorder`: quantise, loop fold, overdub, latency; ONE envelope at stop is the recommended write: read its header), `packages/synth/src/host/repeat.ts` (`repeatGrid`, `REPEAT_TICKS`; `transport.repeat` exists), `packages/synth/src/host/tap.ts` (tap tempo).
- **Live notes:** `apps/web/src/pages/Synth/audio.ts`: `pressNote(channelId, note, velocity, accent)` / `releaseNote`, the armed channel (`useLive`, `syncArm`: the armed track is heard through its whole chain), `positionBeat()` (what the listener hears).
- **The Record key** is disabled in `apps/web/src/pages/Synth/parts/TransportBar.tsx:77` (the desk reuses it; check the desk's transport bar too). Desk commands and keys: `apps/web/src/desk/registry.ts` and `commands.ts`.
- **Song edits:** command envelopes through the store (`apps/web/src/pages/Synth/store.ts` `edit(label, commands)`); notes live in patterns (`apps/web/src/pages/Synth/roll.ts` shows how notes are added; `collOf`, `freshIds`).
- **MIDI learn target:** the patch bay. A learned CC is a cable source? No: keep it simple and per viewer: a learned CC drives the parameter **live through the same path a knob drag uses** (`liveParam` in `audio.ts`, and `studioBridge` gestures in `apps/web/src/pages/Synth/pluginbridge.ts`), committing one undo step when the CC stops moving for 400 ms. Mappings are per viewer (browser storage, guarded), not in the song.

## The task

1. **MIDI input (P4.1):** Web MIDI access on a click (never on load), a device picker in a new desk "MIDI" section of the status bar or Project window (no native `<select>`: `apps/web/src/desk/editors/Choice.tsx`), all inputs or one, channel filter. Note on/off (velocity) play the armed track via `pressNote`/`releaseNote`; sustain pedal (CC64) holds notes; pitch bend and mod wheel go to the armed track's `bend`/`mod_wheel` parameters where they exist. Without Web MIDI or permission, say why in words.
2. **The computer keyboard as keys:** with no text field focused and a "Keys" toggle on (key K, in the View menu), the two rows A–L and Q–P play two octaves on the armed track, Z/X shift octaves, velocity from a small control. It never fires desk shortcuts while on, except Space (play) and Esc (turn keys off).
3. **Recording (P4.2, P4.6):** enable the Record key (R) on the desk transport. Record arms on the armed track's pattern under the playhead (the block being played on that track; if none, a new pattern and block at the loop start, one undo step together with the take). A count-in of 1 bar (off, 1, 2 bars) and a metronome (on/off, level) that click only while recording or when the metronome is on, through WebAudio on the page (not the song). Notes go into `Recorder` with the playback beat; quantise options (off, 1/16, 1/8; strength); overdub replaces same-pitch notes per the Recorder's rule. **Stop writes ONE envelope**: the whole take is one undo step. The pattern editor shows the take after stop.
4. **Note repeat and tap tempo (P4.3):** a Repeat toggle (1/8 to 1/32t from `REPEAT_TICKS`) that repeats held notes on the grid through `transport.repeat`; a Tap key that sets the song tempo from taps (`host/tap.ts`), one undo step after the last tap.
5. **MIDI learn (P4.1):** "Learn MIDI" in the parameter menu of every control (`parameterMenu` in `pluginbridge.ts`, `ParamMenu.tsx`): the next CC moved is mapped; "Forget MIDI" removes it; a small CC badge on mapped controls. Moving the CC moves the knob live and commits one undo step after 400 ms of rest. Mappings saved per viewer.
6. **Tests:** pure parts with fixtures: MIDI messages to note and CC actions, the computer-key map, the record flow producing one envelope (new pattern and block plus notes together when none exists), count-in timing, learn mapping and the commit-after-rest rule, the command and key registry entries. No DOM test environment: render with `react-dom/server` and test helpers, as `apps/web/src/desk/**/*.test.ts*` do.

## Rules

No native `<select>`, no middle dots, no hard-coded colours (`apps/web/src/desk/wording.test.ts`); zustand selectors return primitives or are memoised; `packages/plugin-ui` never imports `apps/web`; never `packages/synth/src/schema/**`, `commands.ts` or `validate.ts` (if you need a schema field, say so and keep it in browser storage instead).

## Gates

`npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/desk apps/web/src/pages/Synth packages/synth/test/record.test.ts packages/plugin-ui`, and `npm run build` at the end. Never the whole suite, never `flock`, no browser, no process left running.

## Report

Parts 1–6: Done, Blocked or Cancelled. The commits. A list of Chrome and hardware checks for the coordinator and the user (with a MIDI keyboard). Cite `path:line`.
