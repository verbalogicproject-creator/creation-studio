# Task: DAW Wave 2, lane B (audio onto the playlist, Bake to tempo, the Samples window on a Sample Synth). Terra `xhigh`, clone `../cs-audio-insert`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-15. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-audio-insert` (branch `codex/wave2-audio-insert`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"; never push.

## Why
Nothing from the Browser can become audio on the playlist: `playlistDropPlan` accepts only module, Sound and pattern drops and answers "Drop a pattern on a playlist lane." (`apps/web/src/desk/editors/drops.ts:79`). Library samples, kit hits and takes are `{kind: "sample"}` drags (`desk/Browser.tsx:112–135`) that only land on a Sample Synth row or a Drum Kit pad (`drops.ts:37–45`). The Samples window targets Drum Kit pads only (`desk/windows/tools.tsx:22`, `desk/tools/model.ts:8`; `parts/SamplePicker.tsx` needs a pad). The user's decisions: an audio drop is FL-style (a clip at the drop bar on its own audio track; the same file reuses its track; an empty lane becomes its home, a busy span goes on a new lane below: the `place_audio` contract does this). Dropped loops **sync to the song tempo and keep their pitch, from the measured BPM (DSP, never the filename)**. A clip action **"Bake to tempo"** makes a clean, seamed, CPU-free copy by reusing Oracle's conform (3rd knowledge T35).

## Read first
CLAUDE.md (measured numbers come from DSP, never Gemini or filenames), `docs/co-planner/design-rules.md`, `docs/workers/briefs/wave2-common.md`, the plan's "Lane B", `desk/editors/sample.ts` (`droppedSample()`: a drag → an asset, WAV conversion, attribution), `pages/Synth/designer.ts:174–193` (`audioTrackCommands`, for reference), `packages/synth/src/node/conform.ts` (`conformOracle`), `apps/server/src/oracle.ts` (how it measures with `measure(audio)` and conforms), LABS §39 (the audio player) and INV-008 (stretch modes).

## The task
1. **Sample and pack-file drops on a lane:** a `sample` (and pack file, if its payload differs) branch in `playlistDropPlan` → `droppedSample()` → measure the tempo with the existing DSP (find the measuring path the server or `packages/analysis` already uses; one-shots with no confident tempo get no stretch) → `place_audio` with `stretch: {sourceBpm, mode: "stretch"}`, `loop` for loops, `lengthBeats` = the file's beats at its own tempo (or its seconds at the song tempo when unstretched), `idPrefix` `drop-<uuid>`. The async work happens before the envelope; refuse in words if the song changed meanwhile (the guard at `windows/editors.tsx:62`). One undo step.
2. **Bake to tempo** (`clip.bake-tempo`): export `bakeTempo: EditorVerb` from a new `apps/web/src/desk/editors/bake.ts` (do not edit `desk/editors/verbs.ts`: lane A owns it; the coordinator wires your verb at the merge): a new server route in `apps/server/src/conform.ts` (Origin-guarded POST, never a GET) that runs `conformOracle` on the clip's asset to the song tempo and stores a new derived asset with provenance; the client then swaps the pattern's asset and drops its `stretch` in one edit. Refuse in words for a clip with no measured tempo.
3. **The Samples window targets a Sample Synth:** the target becomes `{channel, pad?}` (the existing `SampleTarget`, `drops.ts:11`); `toolChannels` allows `samplesynth`; the pad picker hides for it; with no pad `SamplePicker` uses `sampleDropPlan` (`drops.ts:52`). The Kit tab and Magic stay Drum Kit only.

## Tests (one per done-when)
- `apps/web/src/desk/editors/drops.test.ts` (extend): a sample drop on an empty lane, on a busy span, the same file twice; a one-shot with no tempo gets no stretch.
- `apps/web/src/desk/tools/samples-target.test.ts`: the Samples window lists a Sample Synth and writes its sample in one edit.
- A server test for the conform route (a synthetic WAV at 140 BPM → the song's 145; refuses a GET).

## Files you own
`apps/web/src/desk/editors/{drops,sample}.ts`, `apps/web/src/desk/windows/editors.tsx` (the playlist drop handler only), `apps/web/src/desk/windows/tools.tsx`, `apps/web/src/desk/tools/model.ts`, `apps/web/src/pages/Synth/parts/SamplePicker.tsx`, `apps/web/src/desk/editors/bake.ts` (new), `apps/server/src/conform.ts` (new) and its registration in `apps/server/src/app.ts`, their tests, `docs/workers/reports/wave2-audio-insert.md`.
**Never:** `desk/editors/verbs.ts`, `parts/PlaylistView.tsx`, `playlist.ts`, `desk/performance/**`, `store.ts`, `Desk.tsx`, `session.ts`, the coordinator files.

## Rules (all Wave 2 lanes)
- Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts`, `validate.ts`, `apps/web/src/desk/verbs.ts`: if you need a change there, stop and describe it in the report.
- Never spend money; no browser, no network (unless your brief says otherwise). Never read or print `.env`, `~/.codex/auth.json`, keys.
- zustand selectors return primitives or are memoised (React error 185). Desk windows reach the engine only through `session.ts`. Package boundaries: `test/boundaries.test.ts`.
- Design rules R1–R7 in `docs/co-planner/design-rules.md` are binding (R5 saved means saved, R6 the desk never takes an editor's keys, R7 two clocks).
- Tests never pin measured numbers. No broad try/catch, no success-shaped fallbacks, no `as any`. Follow the codebase's patterns; search for an existing helper first. Every song change is one command envelope (one undo step) unless the brief says "quiet".
- Never revert changes you did not make; no `git commit --amend`, `git reset --hard`, `git checkout --`.
- **Log any insight or 3rd knowledge** (two components together making something neither does alone) that comes up while building, in your report, for the emergent-insights log.

## Gates
`npm run typecheck`; `npm run build`; your focused tests plus `apps/web/src/desk/wording.test.ts test/boundaries.test.ts`; regenerate SAG (`UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`) then the surface graph (`UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`), last. Never the whole suite, never `flock`.

## The contracts already on master (2026-10-15)
- Commands `slice_range`, `clear_range {channel?}`, `duplicate_range {to?}`, `insert_time`, `delete_time`, `place_audio` in `packages/synth/src/commands.ts` (all take an `idPrefix`; tests `packages/synth/test/range-verbs.test.ts`).
- `workspace.selection.range?: {start, end}` (beats) in `packages/synth/src/schema/workspace.ts`.
- Desk verbs in `apps/web/src/desk/verbs.ts`: object kind `range`, `range.duplicate|clear|clear-track|slice|insert-time|delete-time`, `clip.bake-tempo`, `file.new-template`, and `VerbTarget.range`. Their handlers are stubs that say "is being built (DAW Wave 2)" in `desk/editors/verbs.ts` and `desk/menu/files.ts`; replace the ones your lane owns.
- The plan: `docs/synth/plans/daw-wave2-2026-10-15.md`.

## Report
`docs/workers/reports/wave2-audio-insert.md`: Done or Blocked per numbered task, the commits, gate numbers, what needs a browser or ear check, and any insight.
