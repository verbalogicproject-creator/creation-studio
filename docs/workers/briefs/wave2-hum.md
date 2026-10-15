# Task: DAW Wave 2, lane C (hum into the roll). Sol `high`, clone `../cs-hum`

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-15. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-hum` (branch `codex/wave2-hum`). Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Why
The user wants to hum a line into the selected clip. The transcriber is finished and pure: `transcribeSinging(pcm, sampleRate, {bpm, originBeat, grid, strength, snapScale, …})` returns schema notes snapped to key and grid (`packages/synth/src/sing/transcribe.ts:69`; `originBeat` is the song beat at PCM sample 0). The MIDI take path already does count-in, the metronome and one undo step: `toggleRecord` / `finishRecord` / `prepareTake` (`apps/web/src/desk/performance/controller.ts:307–360`, `performance/model.ts:21–52`). What's missing: a mic capture on the **engine's** clock (Ears opens its own AudioContext, `desk/ears/controller.ts:60–70`, a different clock), and the alignment. The user's decisions: Record gets a source switch (Keys / Voice); Voice counts in one bar with the click, **mutes the click while you hum**, and the notes go into the selected clip at the playhead as one undo step ("Record notes"); headphones are advised in the UI. 3rd knowledge T34 (adopted): when the song has no key, offer "Your hum is in F# minor. Set the song key?" (one click, one undo; never set silently).

## Read first
CLAUDE.md, `docs/co-planner/design-rules.md` (R7 two clocks is central here), `docs/workers/briefs/wave2-common.md`, the plan's "Lane C", LABS §124 (latency, the audible clock), `apps/web/src/pages/Synth/audio.ts` (`masterAnalysisSource`, `playbackBeat`, `metronomeClick`), `packages/synth/src/host/browser/transport.ts:310` (`playbackBeat` already subtracts output, limiter and graph latency).

## The task
1. **Capture on the engine clock:** a new `apps/web/src/desk/performance/voice.ts` opens the mic (`getUserMedia`, echo cancellation, noise suppression and auto gain off; only from a user click) **on the engine's AudioContext** (`masterAnalysisSource().context`), into a small capture worklet that posts mono blocks stamped with `currentFrame`. Release the mic on stop, on audio teardown and on song switch.
2. **Voice takes:** Record gets a source (Keys / Voice), stored with the performance settings. Voice: one bar of count-in with the click, then the click mutes; on stop, `transcribeSinging(pcm, sr, {bpm: the song tempo at the take, originBeat, grid: 0.25, strength: 1, snapScale: the song key, or "key" when the song has none})`. `originBeat` = the audible beat at capture start (`playbackBeat()` paired with the context time) minus the input latency (`MediaStreamTrack.getSettings().latency`, default 10 ms). Handle the loop wrap like the MIDI recorder does.
3. **One undo step:** the notes go through `prepareTake`'s destination (the selected clip under the playhead, or a new clip) and the same single `synthStore.edit("Record notes", …)`.
4. **The key offer (T34):** after a voice take on a song with no key, show the detected key with "Set the song key?"; accepting is one edit (`{op: "set", field: "key", …}`), declining does nothing.
5. **Words:** the Voice source says headphones are advised (the click and the song bleed into the mic).

## Tests (one per done-when)
- `apps/web/src/desk/performance/voice-take.test.ts`: a synthetic sine phrase (PCM) → notes on the grid at the right beats in the selected clip, one undo entry; `originBeat` from a given audible beat and input latency; the key offer appears only when the song has no key.

## Files you own
`apps/web/src/desk/performance/**` (controller, model, the Record control and its Source switch, the new `voice.ts` and worklet), their tests, `docs/workers/reports/wave2-hum.md`.
**Never:** `pages/Synth/audio.ts` (ask the coordinator if you need a new export there), `desk/ears/**`, `parts/PlaylistView.tsx`, `parts/RollView.tsx`, `store.ts`, `session.ts`, the coordinator files.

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
`docs/workers/reports/wave2-hum.md`: Done or Blocked per numbered task, the commits, gate numbers, what needs a browser or ear check (a real mic), and any insight.
