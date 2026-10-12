# Task: IF A2: what the instrument faces need from the bridge (audition, a read-only pattern context, the Drum Kit's pad actions). Sonnet, clone `../cs-if-bridge`

You are a Sonnet implementation worker on Creation Studio.
- **Where:** work only in `../cs-if-bridge` (branch `claude/if-bridge`).
- **Commits:** commit after each part, ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push.
- **Gaps:** never stop for one gap: build the rest and report it.

The coordinator is designing new instrument faces (Psy Bass, Acid, FM, Kick, Lite Synth, Drum Kit). They will need three things the bridge lacks. You add them, **design-independent**, so the faces can be built the moment the design lands.

## Read only this

- `packages/plugin-ui/src/bridge.ts`: `ParamBridge`, `mockBridge`, `bridgeContract`. The existing optional `analysis?: { watch() }` shows how an optional capability is added without breaking adapters.
- `apps/web/src/pages/Synth/pluginbridge.ts`: `studioBridge(address, spec, deps)`, the studio adapter. Note `BridgeEngine` (dependency-injected so tests use a recorder) and `action: () => false` (where data actions go).
- `apps/web/src/pages/Synth/pluginbridge.test.ts`: the test style (a real `createSynthStore(psyTemplate())`, a recorder engine).
- `apps/web/src/pages/Synth/audio.ts`:
  - `pressNote(channelId, note, velocity = 100, accent = false)`;
  - `releaseNote(channelId, note)`;
  - `auditionNote(channelId, note, velocity, holdMs?)`.
- The pad commands:
  - `apps/web/src/pages/Synth/drumkit.ts` `setPadCommand(song, channelId, pad, sample | null)`, `copyPadCommand`, `padParam(pad, name)`;
  - `chopkit.ts` `setPadsCommand`;
  - `packs.ts` `takePackFile(packId, path)` (turns a pack file into a library sample).
  - The faces manifest names the Drum Kit actions `pad-sample`, `pad-name`, `pad-recipe` (`packages/plugin-ui/src/manifest.ts`).
- The pattern data: `song.patterns[]` (`kind: "midi"`, `notes[channelId]`: `{id, pitch, start, duration, velocity, slide, accent}`), `song.lanes[].blocks[]`. `apps/web/src/pages/Synth/roll.ts` and `droll.ts` show which pattern a channel is editing. Use the first MIDI pattern that has notes for the channel, or the one the playlist plays first.

## The task

**1. Audition.** In `bridge.ts`, add the optional `audition?: { noteOn(note: number, velocity?: number, accent?: boolean): void; noteOff(note: number): void }`.
- `mockBridge` records the calls (exposed for tests).
- `studioBridge` supplies it for an instrument address only, through two new optional `BridgeEngine` members (`noteOn`, `noteOff`; the default engine maps them to `pressNote`/`releaseNote` for the address's channel).
- It sets `capabilities.audition` to true when present.
- `bridgeContract` checks, when present, that a noteOn followed by noteOff leaves no undo step.

**2. A read-only pattern context.** In `bridge.ts`, add the optional `context?: { pattern(): PatternView | undefined; subscribe(fn: () => void): () => void }`.
- `PatternView = { id, name, lengthBeats, steps: number, notes: { id, pitch, start, duration, velocity, slide, accent }[] }`.
- The studio adapter reads it from the store for the address's channel and re-emits on song changes.
- Edits stay commands: add data actions to `studioBridge.action`:
  - `"note-toggle" {step, pitch}`: a 1/16 step on or off, at that pitch;
  - `"note-accent" {id, on}`;
  - `"note-slide" {id, on}`;
  - `"note-pitch" {id, pitch}`.
  - Each is one undo step through the existing note commands (`update_notes`, or `add`/`remove` on `patterns/<p>/notes/<channel>`, as the piano roll does in `roll.ts`).
  - Unknown actions are still refused.

**3. Drum Kit actions** in `studioBridge.action`, for a `drumkit` instrument address:
- `"pad-sample" {pad, asset}`;
- `"pad-copy" {from, to}`;
- `"pad-clear" {pad}`.
- Each is one undo step through `setPadCommand` / `copyPadCommand`.
- Keep `pad-name` and `pad-recipe` refused for now (the Sound recipe flow stays in the phone panel), and say so in the report.

**4. Tests** (extend `pluginbridge.test.ts` and `packages/plugin-ui/test/gates.test.ts` or a new `bridge-extras.test.ts`):
- audition calls reach the recorder, with no undo step;
- the pattern view matches the template's Acid line or bass notes, after adding an Acid track with `addTrackCommands` (`addtrack.ts`);
- each note action is one undo step and undo restores it;
- the pad actions are each one undo step;
- an unknown action is refused;
- the contract still passes for every adapter.

## Files you own

`packages/plugin-ui/src/bridge.ts` (additive optional members only: never change existing members), `apps/web/src/pages/Synth/pluginbridge.ts`, their tests, and new test files.

## Rules and gates

- Follow `docs/workers/rules.txt`.
- Gates: `npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run packages/plugin-ui apps/web/src/pages/Synth/pluginbridge.test.ts apps/web/src/desk`, and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser.

## Report

- Parts 1–4: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The files.
- The gate results with numbers.
- The exact new types, pasted, for the face builders.
