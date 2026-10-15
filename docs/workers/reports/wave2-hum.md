# DAW Wave 2, lane C: hum into the roll

2026-10-15. Branch `codex/wave2-hum`, clone `cs-hum`. Implementation is uncommitted; no commit or push was attempted. No browser, network, paid API, real microphone or user song was used.

## Numbered tasks

1. **Done: capture on the engine clock.** `performance/voice.ts` receives the existing engine context from `masterAnalysisSource().context` in the performance controller. It requests the mic only on Record, with echo cancellation, noise suppression and automatic gain disabled. `voice-worklet.ts` posts mono PCM with `currentFrame` stamps and produces only silence at its output. Stop releases the physical mic immediately, then drains posted blocks through an ordered stop acknowledgment. Abort, engine teardown, song switch, permission resolving after cancellation, mic disconnection and processor failure release capture resources. The worklet uses the existing Vite `?worker&url` pattern and is emitted as JavaScript by the production build.
2. **Done: Voice takes.** The Record control now offers Keys / Voice. `PerformanceSettings.source` is a viewer preference saved in localStorage (`cs-performance-source-v1`); the storage round-trip test verifies reloading it. Voice always counts in one bar, then suppresses the click even when the metronome setting is on. It freezes destination, tempo and key for the take, transcribes locally with grid `0.25` and strength `1`, and uses the song scale or the detected key. The first captured frame is mapped back from a paired audible beat and context time; input latency from track settings is subtracted once, with a 10 ms default. Main-thread delivery delay is therefore not added to note timing. Output, limiter and graph latency remain the existing `playbackBeat()` clock's responsibility. Voice notes pass through the MIDI recorder for loop folding, block offsets and note-end clipping. Repeat and MIDI input cannot add notes to the Voice take.
3. **Done: one undo step.** `prepareTake` now prefers the selected MIDI clip under the playhead, including an empty clip without a notes array for the selected track yet. It retains the MIDI path's fallback destination and creates a new clip at the playhead when no destination exists. No destination is created before there are notes. Transcription feeds that take's recorder and commits its pending commands with one `synthStore.edit("Record notes", ...)`. The resulting roll opens with the same helper as a Keys take. An empty or cancelled take creates no envelope; a changed song never receives the old take.
4. **Done: T34 key offer.** A completed take on a keyless song offers “Your hum is in F# minor. Set the song key?” using the actual detected name. Accept emits one `set key` command in a separate undo entry, with origin `take`; declining changes nothing. No offer is produced for silence or a song that already has a key. A song switch or subsequently set key clears the offer; acceptance also checks that it still belongs to this keyless song.
5. **Done: words.** Voice shows “Headphones advised” beside Record and explains in the recording settings that the click and song can bleed into the mic. Those settings display Voice's fixed one-bar count-in and full-strength 1/16 quantisation. The source switch is disabled during a take; the finishing state is visible.

## Scope and integration

- All new implementation and tests live in `apps/web/src/desk/performance/`. The only other app edit is the Record-control slot in `pages/Synth/parts/TransportBar.tsx`, delegating it to `performance/RecordControl.tsx`.
- No changes to schemas, commands, validation, desk verbs, audio.ts, session.ts, store.ts, Ears or editor views. No additional export is needed in audio.ts.
- The existing controller-to-audio import is already grandfathered by `test/boundaries.test.ts`. Engine access stays in that existing bridge; `voice.ts` takes a context and clock callback and adds no new desk-to-audio import edge. Moving that older controller bridge behind session.ts remains coordinator work, outside this lane.
- A handover of the armed instrument while Record is starting no longer cancels startup. A later handover still ends the take. Keys regression tests remain green.

## Gates

- `npm run typecheck`: **PASS**, exit 0.
- `npm run build`: **PASS**, exit 0. Includes web TypeScript and the emitted voice capture worklet. Vite reports the existing history static/dynamic-import and large-chunk warnings.
- `npx vitest run apps/web/src/desk/performance apps/web/src/desk/wording.test.ts test/boundaries.test.ts`: **PASS**, 9 files / 63 tests. Covers synthetic PCM placement, selected-clip priority and offsets, scale snapping, loop wrap, new destination, silence, latency arithmetic, key offer/acceptance, source persistence, the real worklet with stubbed globals, mocked mic lifecycle, controller count-in/muting, repeat isolation, engine handover and permission refusal.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`: **PASS**, 1 file / 7 tests.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: **PASS**, 1 file / 12 tests, run after SAG as the last test gate.
- Both regenerated surface files are unchanged. The new `record.source` and `record.key.*` control identities were **not found** in either generated JSON; this lane did not change the shared SAG declaration/registry files. The Record command retains its existing identity.
- `git diff --check`: PASS after the final generated-surface gates.
- No full suite was run.

## Browser and ear check still required

**Not announced safe to test live:** the app builds, but this worker did not start a server or open a browser. The coordinator should serve this clone on its worker port, then announce safe to test using the Browser checks song and a real microphone with headphones.

1. Select a melody instrument and its clip, put the playhead inside it, choose Voice, press Record and allow the mic. Hear exactly one bar of click, then no click while humming, including with Metronome on.
2. Hum a simple phrase, stop, and listen to the resulting notes in the roll. Check onset alignment against the count-in, placement at a nonzero playhead, clip offsets, a loop crossing and one Undo restoring the original notes.
3. Repeat on a song without a key: decline the key offer once; repeat and accept it, then undo just that key change. Reload and verify the chosen Record source survives.
4. Cancel permission/count-in, stop audio, change songs and unplug the mic. Verify the browser mic indicator turns off and no old take lands in another song. Test a real Stop during capture as well as pressing Record to finish.
5. Check the transport's source menu, headphones text and key-offer panel for layout and keyboard operation. Real device latency and transcription quality are **unverified**. Long takes also need responsiveness evaluation: transcription currently runs synchronously on stop, using the existing pure transcriber.

No new audible render was produced: this lane changes capture and note placement, and the brief forbids browser/device checks. Synthesizer/DSP sound was not changed.

## Proposed commit

One commit after coordinator review, including implementation, tests, this report and any generated surface diff:

`DAW Wave 2: record hummed melodies into the roll Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`

## Emergent insights

- **Capture stamps plus the audible clock make message delivery delay irrelevant to alignment.** The worklet's sample frame and a later audible-beat/context-time pair reconstruct when the first sample was heard; a test deliberately moves the delivery pair forward while keeping the resulting origin identical. This also keeps output compensation in one place, rather than adding output latency to a recorder twice.
- **Transcription plus the existing MIDI recorder gives voice overdub and loop handling without another recording model.** The transcriber supplies unfolded song-beat note events; the recorder already owns destination-relative placement, offset compensation, replacement of matching notes and cutting held notes at a loop edge. Per-pass voice comping (T33) is still future work; no comping behavior is claimed here.
