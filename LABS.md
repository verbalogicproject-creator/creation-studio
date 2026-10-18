# LABS.md: what building Creation Studio revealed

Findings from real calls (2026-09-28), not from the docs. Each one changed the design; the ones marked **upgrade** are still to build. Keep adding to this file: implementation keeps revealing things that planning doesn't.

## 1. The docs and the API disagree, so the studio asks the API

- **Found:** the docs list `lyria-3.5-clip-preview` and `lyria-3.5-pro-preview`. The API (`models.list`) serves **`lyria-3.5`** (one model), `lyria-3-clip-preview`, `lyria-3-pro-preview` and `lyria-realtime-exp`, and the documented 3.5 ids return 404. The same happened with Gemini TTS: the docs MCP index lagged behind the live docs.
- **Did:** `discoverModels()` checks the live list; the UI and CLI only offer models that exist (`lyria models --discover`).
- **Lesson for every provider integration:** build a reality check into the tool, never hard-code the docs.

## 2. The safety filter is per model, unexplained, and fixable

- **Found:** a harmless prompt ("…light hand percussion like a distant bus rolling, morning air…") was **blocked on `lyria-3.5`** ("unspecified policy reason") and **accepted on `lyria-3-clip-preview`**. Similes about people, vehicles and places are the likely trigger.
- **Did:** `generateSmart` rewrites a blocked prompt with Gemini into purely musical terms (genre, instruments, tempo, key, dynamics, texture), retries, then falls back to another model. Blocked calls cost nothing.
- **Upgrade:** log every blocked prompt and its successful rewrite, so a learned filter linter warns before sending.

## 3. `lyria-3.5` returns the musical form, undocumented

- **Found:** alongside the audio, `lyria-3.5` returns text like `[[A0]] [[B1]] [[C2]] [[D3]] [[C4]] [[E5]]`: the sections in order, with repeats visible (C comes back). `lyria-3-clip` returns `<instrumental>`.
- **Did:** the library draws these letters as regions on the waveform.
- **Upgrade:** use the repeats for **musically coherent loops**. Loop between two occurrences of the same section instead of crossfading end to start, and find the exact boundaries with onset detection.

## 4. Length is not controllable by prompt

- **Found:** asked for a 12-second score, `lyria-3.5` wrote **116 s**. Clip is always 30 s. Timestamps in prompts are aspirational.
- **Did:** video scoring trims to the picture with a fade. Beds use seamless loops. Duration is a post-production job (trim, fade, loop), never a prompt promise.

## 5. Adherence is weak, and Gemini's ears are inconsistent

- **Found:** the "arrival" prompt asked for *G major, nylon-string, hopeful*. Gemini described the result as *E minor, steel-string, melancholic*. Then, listening to the **same file** again, Gemini said *D major, about 95 BPM* instead of *E minor, about 75 BPM*.
- **Meaning:**
  - Lyria drifts from specs.
  - Gemini is good at **qualitative** judgement (mood, defects, "fits the brief") but unreliable at **numbers** (key, BPM).
- **Upgrade:** a closed loop. Generate N, then measure key and BPM **deterministically** with DSP (essentia.js: key, BPM, onsets), then let Gemini judge only the qualities, then auto-pick or auto-retry. Or have Gemini listen 3 times and take the majority.
- **Superseded (2026-09-29):** the "auto-retry" part. The rule is now "judge only, I decide": judging never triggers a new generation, and every paid call needs the user's click (CLAUDE.md, §20).

## 6. Gemini as judge finds real, fixable defects

- **Found:** both test takes scored 8.5/10 for a study loop. It heard "reverb tail cut off at the end" and "abrupt ending", exactly what the seamless-loop export fixes.
- **Upgrade:** a pipeline rule. If the judge hears an ending or loop defect, export as a loop automatically.

## 7. RealTime: mute flags change the music, not the mix (pseudo-stems: no)

- **Tested:** same seed and prompts, rendered full / no bass and drums / bass and drums only. Correlation of full against the sum of the parts: **0.016**. The passes are different music.
- **Meaning:** `muteDrums`, `muteBass` and `onlyBassAndDrums` are **arrangement** controls, not a mixer. Real stems need source separation after the fact.
- **Upgrade:** Demucs (open source) run on a free Colab GPU or a Hugging Face Space, to split any take into drums, bass, other and vocals.

## 8. Headless RealTime is fast, and maybe the cheapest long-bed source

- **Found:** 10 s of 48 kHz audio rendered in 14 s of wall time from the phone, with no browser. RealTime pricing is unlisted (experimental).
- **Upgrade:** if billing confirms it's free or cheap (check the Cloud billing page), RealTime renders are the cheapest way to make 60–180 s ambient beds, compared with $0.04 per 30 s clip.

## 9. Cross-modal embeddings connect pictures and music

- **Found:** `gemini-embedding-2` puts audio, images and text in one space, and ranked correctly ("warm acoustic guitar morning" → the arrival bed).
- **Upgrade for Arrivals:** embed each story illustration and pick, for each beat, the library music that sits closest to its picture. Or generate music from the illustration itself (Lyria takes up to 10 images, and accepts `store: false`, which matters for family likenesses).

## 10. `store: false` works on Lyria

- **Found:** Lyria accepts `store: false` in the Interactions API, so prompts, reference images and results aren't kept. It's now the default for every music call.
- **Limit (Astra review F17, 2026-09-29):** `store: false` is an Interactions API setting, not a property of every call. What each endpoint the studio uses actually offers:

| Endpoint | Used for | `store: false` | Sensitive media (family, the user's voice) |
|---|---|---|---|
| Interactions (`genai().interactions.create`) | Lyria, prompt writing, Gemini TTS, images | **Yes**, set on every call | Allowed (the parents guardrails apply) |
| generateContent (`models.generateContent`) | judge, describe, revise prompt | **No such field** | Not verified: don't send the user's voice or family recordings without explicit consent per use |
| embedContent | search by sound | **No such field** | Not verified: same rule |
| Lyria RealTime (`live.music`) | RealTime console and renders | **No such field**; text prompts only | Takes no audio input |
| OpenAI `audio.speech` | OpenAI TTS | Not applicable (text in, audio out) | Text only; never a relative's voice |
| Freesound | SFX search and import (proxied) | Not applicable | Nothing sent but the search words |

`store: false` controls whether the provider keeps the request for later retrieval. It is not a general statement about the provider's retention or data use, and it doesn't replace asking the user.

## 11. The phone's memory is the real ceiling

- **Found:** Termux was killed (exit 137, the Android low-memory killer) while the story app, the studio (API + Vite) and headless Chrome at 2× all ran with this session.
- **Did:** the studio serves its built web app from the API server (one process), and screenshots run at 1×. Servers can move into Termux `tmux` over the SSH key, outside Claude's process tree.

## 12. npm 9.2's cache race explained the "random" install failures

- **Found:** `rename … ENOENT` in `~/.npm/_cacache` hit a different small package each time (Mermaid, MCP SDK). Upgrading to npm 10.9 fixed it at once.

## 13. The two projects are converging into one media studio

- The parents narration tooling (`gen-voice`: ledger, library, provenance, takes, lock, audition, a tone panel) and this studio (ledger, library, provenance, takes, judge, panel) are the same shape.
- **Upgrade:** one studio core for **voice, music, image and video**, behind one MCP server. Arrivals would then get narration, music beds, ducking under the voice, and judge/describe for voice takes too (Gemini can hear whether a line sounds "sad enough").

## 14. DSP measures, Gemini judges: the split works

- **Did:** key and BPM come from essentia.js (KeyExtractor, RhythmExtractor2013), loudness, true peak and tail from ffmpeg. Gemini gets those facts in its prompt and scores only fit, mood and defects. The revised prompt mentions tempo or key only when the measurement is "off".
- **Found:** tempo must be matched octave-tolerantly (Lyria often plays half or double time: 70 asked, 140 measured is a match), and keys fifth, relative and parallel apart are "close", not wrong. Without that, most takes were falsely flagged.
- **Found:** Gemini's own key/BPM guesses are now ignored; its description keeps the DSP numbers.

## 15. Two independent key estimates agree

- **Found:** transcribing a take to MIDI (Basic Pitch, ONNX on arm64 without TensorFlow) and fitting Krumhansl profiles to the note histogram gave **D major**, the same key essentia measured from the audio. Two unrelated methods agreeing is a cheap confidence check; disagreement marks a take as tonally ambiguous.

## 16. Loops cut at a repeated section beat end-to-start crossfades

- **Found:** PyMusicLooper found a 7.9–21.6 s loop (similarity 0.93) in an Arrival take. Snapped to essentia beats with a 30 ms seam, three cycles play without a click. The end-to-start crossfade remains the fallback when no repeat scores well.

## 17. One edit list, rendered by ffmpeg, keeps preview and result honest

- **Did:** an arrangement is one zod-validated JSON document compiled into a single ffmpeg `filter_complex`; renders are cached by content hash, so undo and re-render cost nothing. The trance-gate is a volume expression on the project's beat grid; filter sweeps drive `lowpass`/`highpass` with an `asendcmd` command file. Rubber Band handles stretch and pitch.
- **Limit:** the browser preview uses `playbackRate`; stretch and effects are heard after Render. A live stretch preview (Signalsmith WASM) is still open.

## 18. Chrome on this phone allows only a handful of WASM memories per page

- **Did (Synth M1 spike, `apps/web/public/synth-spike.html`, `~/pw/synth-*.mjs`):** compiled Kick, PsyBass and Zita Faust modules to WASM on the phone (faustwasm 0.18.5: 150–205 MB peak RSS, 1–2 s each) and ran them as WAM2 plugins (our shared wrapper adapted from faust2wam) live and in `OfflineAudioContext`.
- **Found:** WAM2 works, offline too, and the render is bit-identical twice, with or without COOP/COEP. But every Faust node owns its own `WebAssembly.Memory`, and each 64-bit memory reserves a large guard region of virtual address space. With the arm64 39-bit address space, headless Chrome 153 allows **7 memories on the main thread and about 14 Faust nodes in the audio worklet**. After that it throws "could not allocate memory" and the node dies silently. One-node-per-module cannot hold a real song (30–50 modules).
- **Fix that works:** one engine `AudioWorkletProcessor` with **one shared memory**. Modules are compiled to import `env.memory` (faustwasm's "poly" factory), each module type is instantiated once, and every voice or effect instance is a region passed as the `dsp` pointer. The spike ran 114 DSP instances (204 voices, 12 Zita) in 12.8 MB, bit-identical twice, with no COOP/COEP. Events split the block at their frame (sample-accurate); a gated voice is closed and reopened one frame later so the DSP sees a rising edge.
- **CPU (Node, TurboFan, one core):** PsyBass 2.5% per voice, Kick 1.8%, Zita 1.6%. The `-ftz` mode makes no difference. Headless Chrome under proot is clean at light load but underruns at 12 voices + 6 Zita, so the real live test is the phone's own Chrome.
- **Sizes (gzip):** engine runtime 4 KB, modules 2–6 KB each; the WAM path adds faustwasm 42 KB + WAM SDK 19 KB.

## 19. Live audio on the phone: the deadline, not the CPU, is the limit

- **Found (phone Chrome, M1 spike):** 12 voices + 6 Zita render offline at 2.2× real time (about 45% of one core), yet live on the audio thread the audio fell about 19 s behind in 67 s. Each 128-frame quantum has a 2.7 ms deadline on one thread that Android neither prioritises nor pins to a big core. Offline has no deadline. `playbackStats.underrunEvents` misses most of it; compare audio time with wall time instead.
- **Did (M1b):** one `EngineCore` (`packages/synth-dsp/runtime/engine-core.js`) now runs in the worklet, in render-ahead Workers and offline. Released voices sleep after 2048 silent frames (active voices 36 → 15). **Render-ahead:** Workers render into a SharedArrayBuffer ring 150–600 ms ahead and the audio thread only copies (`ra-player-processor.js`). This needs COOP/COEP; the server sends them for `/synth-spike*` and `/wam/*` only.
- **Found (headless, 12 voices + 6 Zita, 20 s):** render-ahead with 1 worker: 0 underruns, never below 277 ms buffered, worker at 60%. The audio-thread engine with sleeping voices: 0 ms lost (it was 3.2 s before). 2–3 workers did slightly worse here: one instance can't be split across workers, and extra threads compete on a busy machine. At 32 voices one worker passes 100% load and nothing buffers that away; the load readings also crept up from run to run (throttling).
- **Found (Node):** PsyBass's `ve.moog_vcf_2bn` calls `tan` through a JS import twice per sample. Two TPT state-variable stages with a Padé `tan` cost 0.92% of a core per voice instead of 2.57% (2.8×). To apply in M3, with a listening check.
- **Found (phone Chrome, render-ahead, 1 Worker, 300 ms ahead, 200 ms output, 12 voices + 6 Zita):** it sounded good to the user and the device reported 0 underruns. Offline renders were identical at 2.4× real time. But the ring ran dry for 4.5 s in 60 s, in bursts: the Worker's average load was 0.65, yet one second reached 9.6×, so Android paused the thread (probably during screenshots or app switches). Plan: a bigger ahead buffer while only playing, plus an "audio lost" indicator.

## 20. Every paid call now goes through one gate (S0, 2026-09-29)

- **Found (Astra F16, verified):** several paid calls bypassed the ledger. Judge, describe and "revise prompt" (Gemini text), embeddings, RealTime renders and the RealTime console, and TTS were never recorded. The MCP `judge_takes` said "Never spends money", and `render_realtime` had no confirmation. An unknown price counted as $0.
- **Found while fixing it:**
  - `packages/image` generated **2K** Flash images but recorded the 1K price (**$0.067 instead of $0.101**).
  - The prompt package's Gemini text call lacked `store: false`.
  - The Library's "By sound" search and MCP `find_by_sound` silently embedded every new take, at about $0.03 per 3-minute take.
- **Did:**
  - `billedCall()` in `packages/core/src/ledger.ts` reserves the cost before the request (so the daily cap holds while calls are in flight) and settles it from the response's token usage.
  - A failed call keeps its reservation marked "charge uncertain", except for a 4xx refusal, which is recorded as not billed.
  - An unknown price blocks the call unless the user confirmed it: RealTime needs `confirm` in MCP, `--yes` in the CLI, and a started session in the console, which is ledgered by seconds and auto-stops after `STUDIO_REALTIME_SESSION_MAX_S`.
  - Prices live in `packages/core/src/prices.ts` with dated rates, because several Gemini prices double on 2027-01-01.
  - Judgements and descriptions are cached by take, brief and model (`cached()`), so asking again is free.
  - Search asks before indexing ("Add them (about $X)").
  - `describe()` no longer falls back to Gemini's key and BPM, and tells Gemini to leave unmeasured values out of the prompt.
  - `toMidi()` writes each run into its own job folder, so two transcriptions can't pick up each other's MIDI.
- **Open:** OpenAI's speech endpoint reports no usage, so its cost is estimated from the audio length (the ledger note says so). RealTime's real price still has to be read from Cloud billing.


## 21. The kick masks the bass; the TPT filter is cheaper and close in sound (Sol-4 auditions)

- **Did:** offline renders in Node of the committed Faust modules (`npm run audition:filter` / `audition:lowend -w packages/synth-dsp`). Reports are in `docs/synth/auditions/2026-09-29-*.md`, and the WAVs are in the phone's `Download/creation-studio-auditions/2026-09-29/` (including 108 blind A/B clips with a key file).
- **Filter:**
  - The TPT cascade costs **1.77% of a core per voice against 3.99% for the Moog ladder** (2.3×; 4 held voices, Node).
  - Loudness-matched, they differ little: at most 0.4 dB in 30–120 Hz. The largest brightness gap is at low cutoff and high resonance (TPT up to 80 Hz duller).
  - **Before matching, TPT is louder at high resonance: +2.2 dB at reso 0.5 and +9.6 dB at 0.85.** The ladder loses bass as resonance rises and the cascade doesn't, so a Moog→TPT switch needs resonance-dependent gain compensation.
- **Kick vs bass:**
  - With the kick's default 0.32 s decay, the kick is only 2.5 dB below its own peak when the first bass 16th starts (103 ms), and 10.8 dB louder than the bass in 30–120 Hz. **It masks the bass.**
  - Decay 0.18 s is borderline; **0.12 s is clean** (tail 19 dB down).
  - M3 should default to a short psy kick, and keep the long kick as a preset.
- **Duck:** at 3 dB / 1 ms / 60 ms, the duck has recovered 61 ms after the kick, before the first rolling-bass note, so it changes nothing for the roll. The pattern's gap does the work. It matters only for long or sustained bass.
- **Clean:** no clicks at note starts; sum peak −1.2 dBFS.

## 22. This phone: 2 fast cores, slow file I/O everywhere, and why we stay serial (2026-09-29)

- **CPU:** 8 cores = 6 × Cortex-A55 (small) + **2 × Cortex-A76 (big)**. A CPU-bound Node loop takes 4.8 s pinned to a small core and 1.4 s on a big one; unpinned, it already lands on a big core (1.43 s).
  - Spreading work over all 8 cores would push jobs onto 3.4× slower cores *and* multiply memory. Memory is what crashed Termux.
  - So heavy jobs stay one at a time (`flock /root/projects/.heavy.lock`). On the desktop (16 threads, plenty of RAM), parallel tests and more render Workers are fine.
- **File I/O:** 2,000 small files, stat + read × 5, take 13–19 s in both `/root/projects` (proot rootfs) and `/data/data/com.termux/files/home` (Termux home, bound into proot). There is no consistent difference, because proot's cost is per system call, not per path, and both are on the same partition. **Moving the project to Termux home wouldn't help.**
- **Transport on the phone** (`/synth-spike-transport.html`): the loop plays well, but moving sliders crackles and underruns climb to 10–12. Two causes:
  1. The Faust parameters have no smoothing yet (cutoff jumps, F27).
  2. "Touch" shortens the ahead buffer to 100 ms, which is too tight for this phone.
  
  Fix: `si.smoo` on continuous parameters, and a minimum of about 200 ms ahead on the phone.

## 23. Click-free parameters: glides, and envelopes that integrate (task A1, 2026-09-29)

- **Found:** the crackle on the phone had two sources in the DSP.
  1. Parameters arrived as steps.
  2. The library envelopes (`en.adsr`, `en.ar`) compute their level from the time since the note started. Changing an attack, decay or sustain while a note sounds makes the level **jump**: up to 500× the sound's own steepest slope in our test. This is very likely the "kick decay crackles" report.
- **Did:**
  - Continuous parameters glide with a one-pole (10 ms; 15 ms for the reverb's wet and level). The glide **jumps to its target when a note starts**, so a fresh or sleeping voice doesn't fade in from a stale value, and notes still start on their exact frame.
  - The envelopes were replaced by **integrating** ones (`adsrI`, `arI`): a changed time only changes the slope from that moment. For constant settings the shape is the same (the golden render differs by −70 dB).
- **Cost, measured in pairs on the phone:** PsyBass Moog +5 to +10%, PsyBass TPT +3 to +8%, Kick −6 to −8%, Zita 0 to +4%.
  - A naive version cost 17–27%.
  - The biggest single saving: with a gliding resonance, the library's `k^2` became a JavaScript `pow()` call per sample and voice. Writing `k*k` gives the same number.
  - Short benchmark runs (2–4 s) mislead badly on this phone; only paired ratios from 10 s runs are trustworthy.
- **Render-ahead floor:** the target is now `max(what the UI asks, an adaptive floor)`. The floor starts at 200 ms, rises 100 ms per burst of dropouts, and falls 100 ms after each 10 s without one. The player restarts only on a real cushion.
- **Checked in Chrome (headless, Synth tab):** 180 control moves in 6 s while playing: 0 dropouts, 405 ms buffered, no errors. The phone check by ear is the gate.

## 24. The agent bridge and the first licence audit (tasks A1b and B2, 2026-09-29)

- **The bridge works end to end in Chrome** (`~/pw/synth-bridge.mjs`, server started with `STUDIO_DEV_BRIDGE=1`): play, observe, seek, `song.apply`, undo and `ui.controls` all answer. `engine.observe` measured peak −3.9 dBFS, RMS −15 dBFS, 0 underruns before and after a seek.
- **It is off three times over:** without the flag every `/api/dev/*` request answers 404; a request with a foreign `Origin` gets 403; the page connects only after "Allow agent control", and that switch is off again after every page load.
- **A spend verb is refused** (`generate_music` → 422 unknown verb), by the server and again by the page. A stale `baseRevision` is refused with plain words.
- **WebSockets have no CORS.** Loopback alone does not stop a web page on another site from opening a socket or sending a simple POST to `127.0.0.1:5174`. The bridge checks `Origin` and `Host`. **Since task B2b the whole `/api/*` surface does too** (`apps/server/src/origin-guard.ts`), including the RealTime socket: a foreign or `null` Origin and a non-loopback Host get 403 before any handler runs (checked with curl on the running server). `STUDIO_ALLOWED_ORIGINS` adds exceptions; it is empty by default.
- **`engine.observe` measures level, not quality.** It answers "does sound come out, and did it drop out". In the check, lowering the bass by 6 dB did not change the peak or the RMS reading, because the kick dominates both. Do not use it to judge a mix.
- **The first licence audit:** `personal` passes. `sellable` fails on **`essentia.js` (AGPL-3.0)** in `packages/analysis`; it must move into a `*-gpl` pack or a helper process before anything is sold. `@breezystack/lamejs` is LGPL-3.0 (usable, with its conditions). The four Faust modules show `unknown` until task A2 writes their licence.
- **Left open by A1b:** a tempo or loop edit while playing does not restart the render, so later audio can misalign (task A2).
- **No route that spends may answer a GET.** A GET needs no preflight and carries no Origin, so an `<img>` tag on any website can fire it. B2b found two: `GET /api/labs/find` (it embedded the query, and the whole library with `?index=1`) and `GET /api/voice/:scene/generate`. The first is now a POST, the second answers 405. The old search address now falls through to the web app's page and spends nothing.
- **Browser checks create songs in the real library.** A headless Chrome starts with empty storage, so every run of a Synth tab check makes a new "Psy Roll" song on the server. Give the check a remembered song id before the page loads.

## 25. What each module costs, imports and is licensed as (task A2, 2026-09-29)

The DSP build now writes these facts into every `descriptor.json`, and fails on a JS math import that is not on the allow-list (`packages/synth-dsp/scripts/facts.ts`).

| Module | CPU, share of one fast core | Per-sample JS calls left | Latency | Licence |
|---|---|---|---|---|
| kick | 0.89% per voice | `powf` (pitch sweep), `sin`, `tanh`: they are the sound | 0 | STK-4.3 (MIT-style) |
| psybass (Moog) | 1.62% per voice | 4 × `powf`, 1 × `tan`, inside library code | 0 | **unknown** |
| psybass-tpt | 0.61% per voice | none | 0 | STK-4.3 |
| zita | 1.60% per instance | none | 0 | STK-4.3 |

Measured in Node on the phone (median of 5 runs of 20 s, about ±5%). Compare these numbers only with each other, not with §21: the method differs.

- **The Faust wasm backend turns every repeated multiplication into a call into JavaScript.** `x*x` becomes `powf(x, 2)` per sample, however it is written. §23 said `k*k` fixed it; it did not. The fix is `sq(x) = x * min(1e30, max(-1e30, x))`, which gives the same number and which Faust cannot see through. It made the kick 14%, the Moog bass 19% and the TPT bass 37% cheaper. It only helps code we own.
- **The sound changed below hearing:** the new builds differ from the old by −103 dB or less (rounding). The golden hash was updated on purpose.
- **The TPT bass is 2.6 times cheaper than the Moog bass and has a clean licence.** It should be the default in Psy Bass v2 (task A3).
- **`re.zita_rev1_stereo` is STK-4.3** by the library's own declaration (`reverbs.lib`, jos section). Caveat: the library says the algorithm follows zita-rev1, a GPL program. We rely on the declaration; before selling, decide whether that is enough, or use `re.jpverb` (MIT).
- **The Moog bass is `unknown`** because `fi.tf2snp` carries no licence declaration in `filters.lib`, though its neighbours are STK-4.3. Our `psybass.dsp` also holds a written-out copy of it. Replacing the Moog ladder in A3 removes the question.
- **No licence is chosen yet for our own `.dsp` files.** The build records a placeholder. The owner decides.
- **A tempo or loop edit while playing** now restarts the render at the beat being heard (a short fade). The meter does not restart anything: nothing that renders reads it. Dragging a tempo control would restart on every step, so the UI must debounce it.
- **`studio licence-audit` lists STK-4.3 as "other".** It should count as permissive (small task for Worker B).

## 26. Kick v2 and Psy Bass v2 (task A3a, 2026-09-29)

- **Module ids:** `psybass` is now version 2 on the TPT filter, `psybass-moog` is the old Moog version, `psybass-tpt` is gone. Old songs load unchanged but sound slightly different (filter, and the kick's default decay is now 0.12 s).
- **Cost per voice on the phone:** kick 1.18%, Psy Bass v2 1.05% (the phone ran about 18% slower during this measurement than during §25, judged by the unchanged Moog module: 1.62% then, 1.92% now). The target of 0.9% is met only after that correction. Measurements on this phone vary by device state; compare within one run.
- **Masking:** with the new defaults the kick is 17.4 dB under its peak when the first 1/16 bass note starts (old default: 2.5 dB under), and 6.5 dB under the bass in the 30–120 Hz band. That is clear, but not by a wide margin.
- **Resonance keeps its level:** within 1.27 dB over 16 cases (before: up to +14 dB). The correction depends only on the ratio of cutoff to note frequency. It does not cover the filter envelope's sweep.
- **Neither instrument calls JavaScript per sample for the new parts:** the sub is a parabola with a correction, not a `sin`; drive and clip are cubic soft clips with exact bypass at 0.
- **Slide** is hardware legato: the slid note-on moves the held voice and the previous note's off is not sent. A slide is ignored when the previous note ended more than a 1/16 before. The glide is linear in Hz, not in pitch (a 303 glides in pitch); to be judged by ear.
- **To clean up:** `unroll.ts` does not carry the `slide` flag, so `slideInfo` finds it by parsing the unrolled note id. Carry the flag in the timeline note instead.
- **Tests must not pin measured numbers.** Worker B's tests expected the CPU values of the committed descriptors and failed when the modules were rebuilt.
- **Audition files** for the ear: `packages/synth-dsp/auditions/a3a/` (not in git; render with `npx tsx packages/synth-dsp/scripts/audition-a3a.ts`).

## 27. The Lite effects (task A3b-fx, 2026-09-29)

| Module | Cost, share of one core | Note |
|---|---|---|
| eq3 | 0.41% | Three parallel bands added to the dry signal; at 0 dB the output is bit-identical to the input |
| delay | 0.39% | Synced to the tempo or in ms, ping-pong, filters in the feedback; a time change crossfades two taps (a glide would bend the pitch of the repeats) |
| comp | 0.54% | Feed-forward, soft knee, parallel mix; no `log` or `exp` per sample (square roots and short series instead; the first version cost 1.48%) |
| limiter | 0.42% | Look-ahead 96 frames (2 ms), written from scratch because the library's look-ahead limiters are GPL; holds the **sample** peak under the ceiling, not the inter-sample peak |
| zita | 1.55% | Now with a low cut on its input |
| space (`re.jpverb`, MIT) | 5.42% | 3.5 times the cost of Zita |

- **A typical Lite song costs about 9.4% of one core** in Node on the phone: kick (2 voices), Psy Bass (4 voices), 2 EQs, reverb, delay, compressor, limiter. With Space in place of Zita it is about 13.3%. Chrome will differ; the phone check decides.
- **The reverb choice is now a trade:** Zita is cheap but its algorithm comes from a GPL program (§25); Space is MIT but costs 3.5 times as much. For personal use Zita is fine. For a sellable build the choice must be made, or a cheaper permissive reverb found.
- **The tempo reaches the delay as a parameter** (`bpm`), sent at the start of every window and at each tempo point, so a fresh engine after a seek knows it.
- **Meters:** `EngineCore.readParam` reads a module's bargraph (`reduction` on the limiter and the compressor, linear; dB = 20·log10(1 − x)). The render Worker does not post them to the page yet.
- **A send has `on`** in the schema (coordinator, same day). Off compiles to silence and keeps the level.
- **Live playback ignores the limiter's 2 ms latency**; export trims it. Inaudible, but it is a difference.
- **Audio channels are still a silent source** in the compiler: ducking them from the kick is wired and tested as far as it can be; the audio player is task A5.
- **The compressor's attack and release are time constants** of its level follower, not 10–90% times, so the numbers feel a little different from hardware.
- **Audition files:** `packages/synth-dsp/auditions/a3b/` (not in git).

## 28. The bass envelope locked to the tempo (task A4-sync, 2026-09-30)

The user's rule: the Psy Bass envelope is always one 1/16 note long, so no note runs into the next one or into the kick. **One 1/16 = 15000 / bpm ms** (103.4 ms at 145 BPM).

- **Parameters (psybass 0.3.0):** `sync` (0/1); with sync on, `attack` and `hold` stay in ms (clamped to the step), `sync_decay` and `sync_release` are **shares of the time left after attack and hold**, and release wins when the two shares exceed 1 (dragging release up shortens the decay first). `decay` and `release` in seconds are ignored in sync mode, so saved songs are unchanged. `env_link` (0/1) makes the filter envelope equal to the amp envelope times `env_amount`: the same click and slope on gain and cutoff.
- **The tempo reaches the bass as `bpm`** the same way as the delay (sent at every window start and tempo point). `bpm` and `retrig` are host-written parameters with no "hidden" flag in the descriptor: the UI skips them by name.
- **Forced release:** the gate is cut at `step − release` after the note-on, whatever the sequencer does, so a held note ends at the step.
- **Slides re-arm:** the engine bumps a `retrig` counter on a slide (only for modules that have the parameter); the module restarts its step timer and its hold, keeps the attack, continues the decay from the current level. A slide on the step edge dips into the release and comes back over 4 ms (a 1 ms ramp counted as a click in the no-jump test).
- **Sync off is bit-identical to v2** (goldens unchanged). Cost: +2 to +4% on the bass voice (0.96% of a core).
- **The −60 dB check** in the tests is at the last frame before the next step: the linear release reaches zero exactly at the step. Read it as "cut at the step", not "quiet well before it".
- **Audition files:** `packages/synth-dsp/auditions/a4/` (punchy, rolling, round; link on and off; with slides; sync off for comparison).

## 29. Drum Kit, magic and meters in the app; a start-up dropout (tasks B5-kit and B5-bass, 2026-09-30)

- **The Drum Kit is usable on the phone:** 8 pads, waveform with start and end, tune, decay, filter, level, pan, reverse, choke; a picker with the kit, the library (106 takes, with slicing on the measured beat grid into beats or 1/16s) and uploads (any format ffmpeg reads, converted to 48 kHz wav); a "magic" recipe (trim, reverse, pitch, stretch, fade, filter, normalise, the Edit tab's effects) rendered once by ffmpeg into a new library asset that remembers its parent and its recipe. Nothing in it spends money.
- **Meters are live** (strip peaks with fall-off and clip hold; compressor and limiter gain reduction), stamped to the audible frame.
- **Dropouts at start-up, not in steady state.** Pressing Play right after the audio starts gave 2 dropouts in the first 8 s; waiting 8 s first gave 0, and a stop and restart gave 0 over 10 s. Cause: the kit samples arrive after the engine is built, and each `addSamples` rebuilds the engine at the audible position while the player is still priming. Fix planned as a small Worker A task (load samples before `ready`, or delay the rebuild until primed).
- **The bass envelope graph** shows one 1/16 step ("1/16 · 103 ms @ 145"), hold 25 ms, decay and release as shares; Sync off returns the old graph and values. The template's bass is now tempo-locked with link on.
- **Pad mute is page-side and not undoable**; a later edit of the pad's level could un-mute it. The duck has no gain-reduction meter yet (no unit to watch). The page cannot yet tell when the Worker failed to decode a sample.

## 30. The Sample Synth, root-note detection, and the start-up rebuild (tasks A5, 2026-09-30)

- **`samplesynth`**: a chromatic native sampler (one sample, root note, 6 voices, Hermite read, region and loop with a 5 ms seam crossfade, the integrating AHDSR with the same sync mode as the bass, a 2-pole TPT low-pass per voice with `env_link`, glide for slid notes). Cost 0.42% of a core per sounding voice in the worst case (looping stereo 44.1 kHz source, filter on): six voices about 2.5%. Changing the sample, root or loop mode is a structure change (rebuild); everything else is a live value.
- **`pitched` is a hint for the page only**: the keyboard always transposes, so an unpitched chunk still plays across the keys (the psy melody on `zap` in the a5 auditions is exactly that).
- **`rootOf(chunk)`** (McLeod tracker over the chunk, median of voiced frames): sines and saws give the exact note within 10 cents; chords, noise, silence and every starter-kit hit come back **unpitched** (confidence 0; the ride 0.24). A "fundamental support" check (energy at f0) was needed, or a tritone dyad scored 0.84 from a virtual period. A real instrument with a weak fundamental can read as unpitched (about 0.4): the root can be set by hand.
- **Start-up rebuilds**: `addSamples` now merges batches and rebuilds once per step; while the player is idle or priming it rebuilds in place (no new epoch), only while playing does it seek. Whether this is the cause of the two start-up dropouts on the phone is not yet confirmed in Chrome.
- **Audition files:** `packages/synth-dsp/auditions/a5/` (a 4-bar psy melody on `zap` and `rim` as chromatic instruments, dry and through the delay send, plus sync off).

## 31. The patch bay in the engine (task A8-sources, 2026-09-30)

- **One converter library** (`packages/synth/src/engine/convert.ts`): the page's converter ported unchanged (21 parity tests), exported from the package so the page and the engine share it. Unit space per target from its spec (Hz and time log, dB and percent straight, pan centre-based, switches at 0.5, stepped snapped); `add` modulates around the base by `depth`, `set` replaces; rows on one target sum in unit space; Kahn's sort refuses cycles with the validator's sentence.
- **`BayRuntime`** (`engine/bay.ts`): rows whose source is a note (velocity, pitch), a meter (level, reduction) or the song (section, bar, beat) are applied by the engine at 128-frame block edges; **only targets whose source moved by more than 1e-4 are re-evaluated**. Note sources apply per voice on Faust instruments (set on that voice before its gate), unit-wide on native ones. Any ordinary parameter event on a cabled target becomes its new base, so a knob, a song edit and a cable compose.
- **Cost:** 20 rows on a busy bar add about 50–60 µs per block in Node, about 2% of the block budget; 8338 evaluations over 1244 ticks. It grows with how many sources move, not with how many rows exist.
- **Value edits stay value edits:** min, max, depth, curve, invert, smoothing and `on` change nothing in the graph; adding or removing rows or changing addresses rebuilds.
- **Same output at any chunk size** (100 to 4096 frames); golden `bay-psy-2bars`.
- **A meter-driven duck follows the kick's audio tail**, so it dips shallower and later than the note-scheduled duck; the two correlate above 0.6 but are not the same shape. Keep the note-scheduled duck for the tight psy pump; use meter cables for everything else.
- **Open:** a modulated `volDb` does not carry into post-fader sends; a meter row and a note row on one target let the meter's block evaluation override older voices' per-voice values.

## 32. The Macros tab and the table on the page (task B6-bay, 2026-09-30)

- **One table, three views:** the song's `connections` are edited on the Macros tab (a grid canvas of sliders, knobs, XY pads, pads and toggles, added as needed), shown on every target knob (the ring, "What moves this?", "Connect from…"), and carried by the instrument's four macros, which now hold only a name and a value. Old macro targets migrate to rows once, with a notice and no undo step.
- **The page applies only control and macro rows;** note, meter, song and modulator rows are the engine's and are drawn grey with the word "engine". Both compose on one target because the page's value is the engine's base.
- **Caps:** a cable into the master or a return is limited to ±6 dB on levels and 20 % of the range otherwise, on edit and again in evaluation, with a warning chip.
- **A crossfade in dB space cannot reach silence:** two "set" rows on the exponential curve give −3 dB at the middle but stop at −12 dB at the ends. A gain-domain curve (`"gain"`, linear in amplitude) is the missing converter option; queued for Worker A after the modulators.
- **Pads:** a long press would clash with holding a pad to play, so a pad's menu opens from Edit mode, a right click or the context-menu key. A spring-back pad commits nothing (a 1 then a 0 would be two junk undo steps).
- **Smoothing (`smoothMs`) is stored, shown for pad and meter sources, and applied only by the engine** (meters). Whether the page smooths pads is undecided.
- **Rings** exist on instrument knobs only; insert and strip knobs still lack them.

## 33. Modulators as cable sources (task A8-mod, 2026-09-30)

- **`lfo`, `envfollow`, `random`** are native nodes in an instrument patch with no audio: they produce a unit value per block for the bay, readable as a meter (`watch(key, "value")`). Costs per instance: 0.005%, 0.007%, 0.011% of a core; 8 modulators with 16 cables on a busy bar about 2.5%, most of it the target parameter writes.
- **Deterministic by construction:** the phase is a function of the song frame (free-running) or of the last note-on frame (retrigger), never of wall time; random is a hash of the seed, the node key and the block index. A fresh engine at beat 8 gives the same value as playing to beat 8 (to 9 decimals); chunk sizes 100–4096 give identical samples.
- **Sync** uses the delay's note-value table; 1/8 at 145 BPM measures 206.9 ms from the output. A synced free-running LFO follows the loop; a free-Hz or retriggering one follows playback time, so it does not jump at the loop point.
- **Speed edits keep the phase** (re-anchored at the next block edge), so a rate change while playing has no jump; `phase` jumps by design. LFO smoothing is a one-pole with state, so after a seek its first milliseconds differ from playing through.
- **Not supported** (superseded 2026-10-12 by INV-016: modulators now run in insert, bus and master patches and their parameters are cable targets; the last note stays as below): a modulator as a cable *target* (an LFO's rate driven by another modulator); modulators in insert, bus or master patches; a retriggering modulator does not know the last note before a seek (anchored at the song start until the next note).
- **`renderIdentity` changes for every song** when modules are added to the installed set (the identity hashes all installed descriptors): expect re-renders after a module ships.

## 34. Sounds: presets that carry the track (task B6-sounds, 2026-09-30)

- **A Sound is applied by one command** (`apply_sound`): the instrument (module, parameters, data such as a sample or the pads), and what the Sound carries of the track (inserts, sends, duck, macros). One undo restores the channel exactly; a channel's modulator nodes survive and never become the head.
- **Factory Sounds** live in `apps/web/public/sounds/<module>/*.json` with an index, generated by `apps/web/scripts/make-sounds.mjs` (12 today: bass Punchy/Rolling/Round in link and filter-envelope variants from the a4 auditions, kick Tight/Long, the Psy starter kit, Zap keys, Rim keys). **User Sounds** go to the data folder through `/api/sounds` (factory ones are read-only there).
- **Presets first:** a panel whose track has no Sound opens on the Sound sheet (a Dev-panel setting, default on). The chip reads the Sound's name until any instrument value differs ("Custom"); it does not watch effects or cables.
- **Cables in a Sound** ride in the macro-targets form for now (macro sources to same-track targets); cables from surface controls or to strips stay in the song. A `Sound.connections` field is the cleaner form (queued).
- **"Play a note"** auditions the track's current sound, not the row's, so auditioning means loading (undoable).

## 35. The user's ears on the sound design (2026-10-01)

The a4 (tempo-locked bass), a5 (Sample Synth), kit (starter drums) and earlier kick/bass audition files, all made and checked by numbers only, were listened to by the user on 2026-10-01: **"actually good kick and bass; with drums, without, not bad at all."** The kick masking numbers (§26), the resonance compensation and the tempo-locked envelope (§28) hold up by ear. The synthesised starter kit is usable; a chopped real kit (task B5-chop) will be the comparison.

## 36. The Lite Synth, and two crossfade curves (tasks A3c and A8-gain, 2026-10-01)

- **`litesynth`:** two oscillators (saw, pulse, triangle, sine) with octave and detune, a sine sub, a 24 dB TPT filter (low, high, band) with resonance compensation and key tracking, the sync AHDSR with link, a filter ADSR, one LFO per voice (sine, triangle, saw, square, S&H; free or tempo-synced; retrigger per note or free from the note-on's song time, written by the engine as `song_time`), glide for slid notes, velocity, pan spread by note. 6 voices. Harmonic signatures verified (saw 1/n, pulse odd only, triangle odd 1/n², sine one line); the triangle is a naive closed form with aliasing about −44 dB.
- **Cost: 1.36% of a core per voice**, 2.7× the 0.5% target; six voices about 8%. Faust computes every branch (an unused oscillator or LFO still costs), so reaching 0.5% would mean dropping features (one filter stage, one oscillator, a block-rate LFO). **Decision: accept 1.36%.** Two Lite Synths with three-note chords fit the phone budget; the target was a guess, the budget is the fact.
- **Stepped parameters switch without a glide** (wave, filter type, LFO shape and target), like a hardware switch: they can click.
- **Descriptor tags:** sliders may carry `[label:]`, `[plate:]` and `[hidden:1]` metadata; the build reads them into the descriptor, so a panel can be laid out from the module itself.
- **Converter curves `gain` and `equal-power`:** on a dB "set" target `gain` is linear in amplitude and a −96 dB end reaches silence; `equal-power` is sin(u·π/2) and its inverted twin is the cos half: two cables sum to constant power within 0.1 dB, −3 dB at the middle. The schema's `Curve` enum now has both; the cable editor offers all five.
- **Audition files:** `packages/synth-dsp/auditions/a3c/` (an off-beat chord stab, a lead with vibrato, a pad with a slow filter LFO; dry and through the delay).

## 37. The guided prompt designer (task B6-designer, 2026-10-01)

- **Four sound types as pure data** (`packages/prompt/src/designer.ts`): abstract sequence for the Forge (no tempo, no key, "free of any steady pulse", drums and melody kept out), texture or pad (a key, no tempo), riser/impact/SFX (bars at the song's tempo), lead phrase or loop (tempo and key). Every combination of the chips lints clean on the clip model and on Lyria 3.5 (108 + 360 + 120 + 192 combinations) with no filter words.
- **No spend without the click, provably:** `api.generate` is reached from one function only; a press before the price is known, with a lint error, mid-run or with nothing picked does nothing; above `STUDIO_CONFIRM_USD` the press only opens the confirm sheet. Tests drive every question of every type and count zero generate calls. The Chrome check saw the prompt and the price ("Generate · $0.04") and zero generate requests.
- **`renderPrompt` and `lint` moved to `packages/prompt/src/render.ts`** (pure, browser-safe); `bpm: 0` and `key: ""` mean "none".
- **After a generation:** the take's measured BPM, key and loudness (DSP values from the asset record) are shown beside the prompt with the note that they come from analysis, not the model; "Use as audio track" adds a channel, an audio pattern, a lane and a block in one envelope (silent until the audio player, task A5); "Save as Sound" makes a `samplesynth` Sound from the take (WAV, `rootOf`); export as mp3 (`web`) or wav (`master`) to `~/creation-studio-exports`.
- **Length is aspirational:** the designer says per model what will really happen (Clip always makes 30 s, LABS §4).
- **The Chrome check of the day:** the Sound sheet opens first on the bass (7 bass Sounds), Load "Rolling (link)" sets the cutoff to 250 Hz with the chip reading the name; the Macros tab adds a slider whose keyboard moves commit; the designer builds an abstract prompt with the price and no spend.

## 38. The Macros canvas under a real finger (2026-10-01)

The user tested the Macros tab and the macros on the phone (add a control, cable it, play it): **"the macro canvas and the macros are so cool."** The headless check had covered the flow by keyboard and through Edit mode only; the long-press, the drag of the control and the feel are now confirmed by hand. This is the user's own connection model (insight T14) working in the app.

The user's own patch on the phone: an XY pad cabled to the bass EQ's mid gain (an insert parameter) and the filter cutoff (an instrument parameter), and a slider cabled to the kick's click (another track). Two axes, three target kinds, cross-track reach, all through `song.connections`.

## 39. The audio player (task A5, 2026-10-01)

- **Audio channels play their patterns.** The position is computed from the absolute engine frame, never accumulated, so output is identical at any chunk size and entering a region mid-way (seek, loop wrap, a take arriving late) starts at the right offset. 5 ms fades at region edges; overlapping regions sum; a looping pattern wraps inside `srcIn..srcOut`.
- **Stretch is by rate for now** ("tape" mode): `songBpm / sourceBpm × 2^(semitones/12)`; a 120 BPM take in a 145 BPM song reads 531.7 Hz for a 440 Hz tone. Pitch-keeping time-stretch is a later task. The rate is fixed per region (the tempo at its start).
- **The kick duck is audible on audio channels** (the level dips after each hit): insight E1 works.
- **Memory is the limit, not CPU:** a 30 s stereo take at 48 kHz is 11 MB in the Worker, held once per asset; 16 takes ≈ 180 MB (the page caps the song at 16). Cost: about 0.6% of a core per playing region, 1.4% with 16 different takes at once.
- **The Worker decodes WAV only:** the page asks `/api/samples/:id/wav` for anything else (Lyria takes are mp3) before handing it over.
- **Open:** a block moved or muted while its region plays sounds on to its old end; the seam between abutting repeats is a hard cut (fine for loopable takes only).

## 40. The Forge, the Lite Synth panel and Add track (tasks B6-forge and B-litesynth, 2026-10-01)

- **The Forge:** a take (library or upload) → the magic recipe on the whole take, previewed free → a grab window exactly one 1/16 at the song's tempo (also 1/8 and 1/32), dragged by finger or set in ms, heard as a loop while held, with Random (seeded, with Back) and Snap to onset → **Grab** renders the chunk on the server (recipe + trim + 2 ms fades) as a library asset with its parent → `rootOf` names its root or says "unpitched" → a new Sample Synth track (one envelope, a one-bar line on the root, tempo-locked envelope), a replacement sample, a Drum Kit pad, or a Sound. Dozens of chunks from one take; no step spends.
- **A window position refers to the processed preview**, which lives 10 minutes; reopening previews again.
- **Add track** on the Rack adds Lite Synth, Sample Synth, Psy Bass, Kick or Drum Kit in one envelope; the Lite Synth arrives with a one-bar line so it is heard at once.
- **The Lite Synth panel is laid out from the module's own tags** (`plate`, `label`, `hidden` in the descriptor); stepped parameters are segmented keys with words. The words are in the layout because the descriptor carries no `choices` text yet.

## 41. Painted shapes in the engine (task A9-shapes, 2026-10-01)

- **A shape layer is a bay source read with the one shared reader** (`packages/synth/src/shape.ts`), at block edges. Song clock: the loop-folded song position minus the shape's start (so a value is a pure function of where you are in the song; a `once` shape starts over at each pass of a song loop). Note clock: beats since the last note-on of its channel, "not yet" before the first note; slid notes do not restart it.
- **Per voice:** a note-clock shape cabled into a parameter of its own Faust instrument runs separately for each voice (two overlapping notes each run their own drawn envelope). Native instruments (Drum Kit, Sample Synth) fall back to unit-wide.
- **Repainting is a value edit:** points, length, mode, start and grid change nothing in the graph and are heard from the next block. Adding a layer, painting z for the first time, or changing a note clock's channel rebuilds once.
- **Time resolution is one block (2.7 ms).** A step reaches a module parameter over its 10 ms glide and a strip gain over one block: no click (tested on the bass cutoff and a strip). A step lane costs one evaluation per step.
- **Cost:** 8 shape cables (two per-voice) on a busy bar ≈ 2% of a core.
- **Meter key:** `shape:<shape>/<layer>/<axis>` with name `value`, for every painted axis.

## 42. Four engine gaps closed (task A10, 2026-10-01)

- **Audio follows the song while playing:** on a song edit the audio player reconciles its sounding voices with the new placements at the render cursor: a region that is gone, moved, muted or resized fades out over 5 ms and the new placement starts mid-way with its fade-in (a resize crossfades with no dip). Like every edit it is heard after the buffered audio; it is not retroactive.
- **A cable on a track's volume carries into its post-fader sends** (a "follower" target per post-fader send that is on); pre-fader and off sends are untouched. Toggling a send while its fader is cabled now rebuilds the engine once.
- **`keys.missingSamples`:** the asset ids the song needs and the engine lacks (never delivered, failed to decode, or empty), posted after every song and samples message. A failed fetch is not retried until reload.
- **Per-voice and unit-wide cables compose:** velocity and pitch rows on a voiced Faust instrument's own parameter are per voice, like note-clock shapes; a meter or shape row on the same target adds to every voice; a knob move keeps the per-voice offsets. Native instruments stay unit-wide.
- Each fix has a test that fails without it.

## 43. The polish list (task B10, 2026-10-01)

- **The nav at 360 px:** the seven views scroll sideways inside the nav with edge shadows and Sing is pinned outside the scroller; every key stays at 44 px. (The design assumed 412 px; the user's phone is 360.)
- **Modulators have a screen:** Macros → Add → LFO, Follower or Random asks for a track and adds the node; a strip above the grid shows a tile per modulator with a live trace; its panel is built from the descriptor; "Cables…" opens the cable sheet with the modulator as the source. A `modulator` tile type on the grid is still wanted in the schema.
- **The Forge's empty waveform was missing CSS** (classes written, no styles, so the path had no stroke and the box no size), and its player read 0:00 because it did not preload metadata. Both fixed, with a "Preparing the take…" state. The headless check had flagged it; no test had.
- **"Play a note" auditions the row's Sound** by sending its values as live parameters and restoring the track's own after 200 ms; a Sound with its own sample says "Load to hear".
- **Rings and "What moves this?"** now cover effect parameters, sends, volume, pan, returns and the master.
- **Sounds save cables in `Sound.connections`**; the old form still loads.
- **Missing samples** come from the engine's list, with Retry (which restarts the engine today: a re-request call on the transport is wanted).
- Also: display names instead of module ids, a note-value stepper in place of eleven wrapping keys, the duck reading "3.0 dB down", pad mute robust but still page-side (a `padN/mute` parameter is wanted).

## 44. Free of licensing constraints (task A11-free, 2026-10-01)

`studio licence-audit --profile sellable` passes: 142 production dependencies, none GPL, AGPL or LGPL; 15 modules, all STK-4.3 or our own.

- **essentia.js (AGPL) is a dev dependency only.** Our own analysis (`packages/analysis/src/dsp.ts`: a radix-2 FFT, a spectral-flux onset envelope, tempo by weighted autocorrelation with a comb refinement and an octave rule, key from a pitch-class profile against Temperley's 2001 profiles with a tuning estimate) is the default; `STUDIO_ANALYSIS=essentia` switches back for comparison. About 1.6 s per take on the phone.
- **The evidence is thin and says so:** the library has only 8 music takes with essentia's numbers (the other 98 assets are voice clips). Against essentia: tempo 4/8 within 2 %, 6/8 octave-tolerant; key 4/8 exact, 3 more a fifth or relative away. Where a take's prompt states the truth, ours is at least as good (essentia reads 140 for a 70 BPM prompt). On 16 engine renders with a known tempo: 15/16 within 2 %. Known weak spot: slow real music (a 90 BPM lo-fi take reads 60, a 3:2 error). Re-score when more real takes exist; treat measured tempo as a suggestion in the grid-fit UI.
- **lamejs (LGPL) is gone:** the voice package encodes mp3 through the `ffmpeg` binary (same bitrate, mono, bare frames).
- **Room, our own reverb:** an 8-line feedback-delay network (prime delay lengths, Hadamard feedback, per-line damping, allpass fractional delays, two allpass diffusers per side), written from primitives. Measured RT60 equals `decay` within 0.5 % from 0.4 to 20 s; 1.42 % of a core (Zita 1.55 %, Space 5.4 %). Loudness against Zita depends on the material (+5.6 dB needed on the drum groove, matched on a stab). Zita and Space still build and pass the scan; Room is the clean default-to-be.
- **The old Moog bass is deleted;** a saved song naming `psybass-moog` plays as `psybass` through an alias (same parameter names; the filter sounds different).
- **Audition files:** `packages/synth-dsp/auditions/a11/` (a stab and the drum groove through Zita, Space and Room).

## 45. Chop a kit file into hits (task B5-chop, 2026-10-01)

- **The user's challenge works on the real file:** "Boom Bap Drum Kit 14" (one 54 s mp3 of one-shots) → **44 hits** through `POST /api/samples/:id/chop` (ffmpeg `silencedetect` at −40 dB / 80 ms, each hit trimmed to its onset with 2 ms fades, saved as a derived WAV asset with its parent and a guess). Guessed types: 15 kick, 12 snare, 4 clap, 3 open hat, 1 cymbal, 7 perc, 2 other; no closed hats in this pack by the guess.
- **The type guess** (length, spectral centroid, low and high energy shares, decay, bursts in the first 60 ms) is right on 7 of the 8 starter-kit sounds (the synthetic zap reads as a snare). It never claims certainty (confidence capped at 0.9) and every hit keeps a "?" until the user picks its type. Snare versus clap is the weakest call.
- **Chopping again with the same settings returns the same hits**, not duplicates; other settings add new hits beside the old ones. Hits are hidden from the library list unless searched.
- **Fill the kit** puts the surest hit of each type on its pad in one command (hats in choke group 1); kicks are offered separately because the kick is its own synth track. **Save pads as kit** stores a user kit (`<data>/kits/<slug>/kit.json`) listed beside the starter kit.
- **Licence:** hits of an upload carry `unknown`. A long ringing cymbal can be cut short at −40 dB: the picker has threshold and gap steppers to chop again.

## 46. The live input path and the piano roll (tasks A3d and B11, 2026-10-01)

- **Live input:** the armed channel's instrument (with its inserts, strip and the cables that target it) runs as a second small engine on the audio thread, mixed in after the ring copy. Notes reach it through a lock-free queue in shared memory; a played note starts within one quantum (128 frames, 2.7 ms) plus the output latency, instead of about 200 ms. The ring's output is bit-identical with and without it. **Live notes are dry** (no sends, no master limiter); they come back wet on the next pass once written to the pattern.
- **Cost on the audio thread** (Node, per quantum of 2.67 ms): Psy Bass with two voices 2.7 %, Lite Synth chord 4.7 %, Drum Kit taps 2.2 %. Arming builds the engine on the audio thread (2–5 ms): expect at most one glitch when arming.
- **The guard:** 8 overruns in 100 quanta (a quantum over 60 % of its budget, or a late thread) disarm the live engine with a 5 ms fade and tell the page.
- **No double sound when recording:** the Worker's render cursor is at least about 200 ms ahead of what is heard, so a note written at the audible position is behind it; `transport.renderedBeat()` is the check.
- **Not yet run in a browser:** cloning a `WebAssembly.Module` into the worklet, whether the worklet has a clock for the guard, and the extra WASM memories (up to three in the page).
- **Accent sources:** an accented note is sent at velocity 127; `accent` (per voice) and `accent_build` (per instrument: each accent adds half the remaining distance to 1 and it decays with a 200 ms time constant, seek-exact) are cable sources, the TB-303's accent as wiring.
- **The piano roll:** tool keys Draw / Select / Erase with two-finger scroll and zoom; velocity, slide and accent lanes; scale light, lock and fold; ghost notes and kick marks; chord and arp stamps; an inspector with number fields as the tap alternative; one envelope per gesture. Its pointer wiring is untested outside the pure gesture machine.
- **Room is the default reverb**, with a type selector that swaps Room, Zita and Space in one undoable step.

## 47. Acid, the acid bass module (task A12-acid, 2026-10-01)

- **What it is:** `acid`, one voice, inspired by the Roland TB-303 (the name is a trademark and stays out of the app). Saw or square (the square is shaped from the saw and narrows with pitch), one decay envelope on the filter, a gate-shaped amp with a soft tail, drive after the filter.
- **The filter is our own**: a coupled ladder solved without a one-sample delay (ZDF) with a saturating feedback path, so the resonance squelches without full self-oscillation. No library model is used, so nothing new enters the licence audit.
- **Accent** makes the note louder, widens the sweep and shortens the decay; consecutive accents push the cutoff higher (the build-up). **Slide** glides the pitch and does not restart the filter sweep.
- **Cost:** about 1.4–1.6 % of one core in the Node measurement (the descriptor holds the current figure).
- **Not tuned by ear yet.** The values are from the circuit descriptions and arithmetic; the audition files (`packages/synth-dsp/auditions/a12`, script `audition-a12.ts`, 130 BPM, one change per file plus an 8-bar knob ride) are for the user's listening rounds.
- **Not yet in the app:** the panel, the factory Sounds and the "303 feel" switch in the roll are Worker B's next tasks.

## 48. First browser run of the live path, the roll, the shapes editor and a paid Generate (B11b merged, 2026-10-01)

Headless Chrome at 412 × 900 on the phone, both workers idle, 1776 tests passing. Scripts: `~/pw/synth-roll-live.mjs`, `synth-shapes.mjs`, `synth-generate-once.mjs`.

- **The live path runs in Chrome.** Opening the Roll arms the bass ("Live · Bass"); the Drums tab arms the drums; the Mixer disarms. After 5 s of playing with the roll armed: 0 overruns, 0 disarms, 0 underruns. So the `WebAssembly.Module` clone into the worklet and the guard's clock work there. Not measured: the real latency by ear, and the arming glitch.
- **The piano roll's pointers work:** a Draw tap adds a note and saves, an Erase tap removes it, the keyboard column takes taps. Not exercised: drag, two-finger scroll and zoom, the slide and accent lanes (only the velocity lane was on screen).
- **The shapes editor works:** Draw makes a line (16 points from one stroke), Points adds one, a stamp places a sine, Steps shows 16 bars, a second layer is added. A modulator tile (LFO on the kick) appears on the canvas. Not exercised: Record, Paint z, the live read-out.
- **One paid Generate, end to end** ($0.04, the user's approved test): designer (abstract) → one `generate` call → a 30.8 s take at −11.1 LUFS → the Forge → Random → Grab → a 103 ms chunk (1/16 at 145 BPM), reported "unpitched" → a new Sample Synth track. No errors. The take is kept in the library (`20261001-e842ddc0`); the test chunk was deleted. Tempo and key of the take read "not measured" (an abstract take has none; the label could say so more plainly).
- **Phone layout, seen in the screenshots:** the Roll's tool rows take the top half of the screen, leaving about 380 px of grid; the shape plot is about 150 px tall under its tool rows. Both work; both are candidates for a collapsible tool row.
- **B11b limits (not bugs):** the Live lamp is hidden in landscape; auditioning the Acid Sound from the list plays without its accent cables; a muted track still sounds when played by hand.

## 49. Five prompt approaches for psychedelic forge material (2026-10-01, $0.20, user's request)

One take each on `lyria-3-clip-preview` ($0.04, 30.8 s), titled "Psy test 1–5" in the library (project `synth-forge`), next to the designer's baseline. One take per prompt is **one sample, not a trend**: Lyria varies between takes of the same prompt (§5).

| # | Approach | Prompt (short) | Take |
|---|---|---|---|
| 0 | Baseline: the designer's abstract type | glassy bell harmonics, one sustained note, no pulse | `20261001-e842ddc0` |
| 1 | Sequenced: many different notes in a row | dense FM sixteenths at 145 BPM, every note a different timbre, dry | `20261001-9a6acd45` |
| 2 | One instrument, one movement | a squelchy resonant acid line, 145 BPM, A minor, filter sweeping, mono, dry | `20261001-af54699b` |
| 3 | Formants | a "talking" synth morphing between vowels, no words | `20261001-792a09e3` |
| 4 | Glitch and grains | stutters, reversed fragments, crushed bursts, silence between events | `20261001-f97a3ef9` |
| 5 | Short genre prompt | "Psytrance lead and effects, 145 BPM, twisted alien zaps and liquid squelches, no drums, no bass" | `20261001-8aae217e` |

**Measured by DSP** (whole take: `studio analyze`; chunks: each take cut into 297 windows of 103 ms, a 1/16 at 145 BPM, not aligned to the take's own grid):

| # | Tempo found | Key found | Pitched chunks | Brightness, 10 % / 50 % / 90 % (zero-crossing Hz) | Level range | Jumps up > 6 dB |
|---|---|---|---|---|---|---|
| 0 | 56.9 (none real) | G# major | 1 % | 884 / 1170 / 2141 | 4 dB | 1 |
| 1 | **145** | D# major | 0 % | 454 / 1798 / 3315 | 13 dB | 5 |
| 2 | **145** | D major (A minor asked) | **29 %** | 53 / 174 / 372 | 9 dB | **71** |
| 3 | 51.6 (none real) | E major | 2 % | 575 / 899 / 1431 | 4 dB | 1 |
| 4 | 60 (none real) | F# minor | 3 % | 358 / 1242 / 2992 | **23 dB** | 26 |
| 5 | 96.7 (2:3 of 145) | C# minor | 0 % | 237 / 662 / 1609 | 5 dB | 1 |

What these numbers say, and no more:

- **A tempo in a descriptive prompt was followed** (1 and 2 measure 145). In the short genre prompt (5) the same "145 BPM" was not (96.7). The asked key was not followed (2), as §5 found before.
- **Asking for separate events gives separate events:** the acid line (2) and the glitch prompt (4) have many level jumps, so a chunk grabbed from them has an attack. The sustained prompts (0, 3, 5) and, unexpectedly, the FM blips (1: only 5 jumps) are dense, continuous sound: a chunk from them is a slice of texture, and the Sample Synth's envelope makes the attack.
- **Only the single-instrument, mono, dry prompt (2) gives chunks the tracker calls pitched** (29 %). Everything else is "unpitched" at 103 ms. The window is short for a pitch tracker, so this understates pitch for low notes.
- **Widest variety of chunks** by brightness spread and level range: the FM blips (1) and the glitch prompt (4). Narrowest: the formants (3).
- Not measured: whether any of it sounds good. That is the user's ears; the files are in the phone's Download folder `creation-studio-psy-tests`.

**The user's verdict by ear, and the rule it gives (same day):** for the melodic Sample Synth, takes 0, 1 and 3 are better than 2, 4 and 5. A chunk is the raw tone of an instrument: the keys give the pitch, the roll the rhythm, the envelope the attack. A take with its own events (notes, a line, hits, drums, silence) fights that: its attacks land anywhere inside the 103 ms window, its own pitch movement is transposed with the timbre, and anything drum-like is re-triggered on every note. So for forge material the good signs are **few level jumps and a small level range** (continuous sound), with a **wide brightness spread** for variety; many jumps and "pitched" chunks (take 2) are warning signs, the opposite of how the coordinator first read them. Prompt rule: ask for one continuous, evolving sound; never for notes, lines, hits or silence; no genre words (they pull in an arrangement); a tempo only as movement inside the sound; keep the "free of drums, percussion, melody, bass line, a steady beat" sentence. Possible follow-up: a "steady / has events" read-out per take in the Forge from these free measurements.

## 50. B12 merged: Acid as a track, the roll's touch fixes, sample packs (2026-10-01)

1873 tests pass. Chrome check `~/pw/synth-b12.mjs`, and the user's own finger test of the roll.

- **The roll's touch fixes work, confirmed by the user on the phone:** notes are easy to drag, a double tap deletes, short notes can be written. Chrome agrees: the bass roll opens on "Short"; tap a note then empty space gives a note of the same length; a drag up one row changes the pitch (33 → 34) and keeps the start (1.75 → 1.75); a double tap on a note deletes it.
- **Bug: a double tap in the empty part of a cell stacks two notes.** A Short note fills 60 % of its cell; a second tap that lands in the other 40 % misses the note and places another on the same start and pitch. Rule to add: Draw never places a note where one already starts at that pitch; a tap anywhere in that cell hits the note.
- **Bug: adding an Acid track fails in the browser:** "The sound engine reported an error: Module acid isn't installed" and live arming fails with the same message. The panel, its six Sounds and the cost line (1.6 % per voice) show correctly. Adding a Lite Synth track worked on 2026-09-30. Not yet traced; the module files are in `public/wam/acid/` and in the build.
- **Sample packs work on the real folder:** `ALI3N KIT` registers in place as 928 samples, 734 MB, 29 MIDI patterns, 73 folders; KICKS lists 33 files with "Use for pad 1" and "Forge"; the fill plan picks one sample per pad by folder type. No write reached the server during the check (nothing was "used"). Layout: the 73 folders are one flat wall of keys (FOLEY alone is 50); they need grouping by top folder.

## 51. A13 and B13 merged: the Acid fix, the drum roll, and the engine side of playing and recording (2026-10-01)

1991 tests pass. Chrome check `~/pw/synth-eod.mjs`.

- **"Module acid isn't installed": cause and fix.** The transport loaded module types once at start; a song that gained a type (Add track → Acid) was sent to the render Worker, whose compiler threw. Now each song goes through one ordered chain: load the missing types, hand the Worker their code, then send the song; arming loads modules too. A type that does not exist is one plain error and the engine keeps its last song. In Chrome: Acid added while the audio runs, plays, 0 underruns, no error. Why the Lite Synth worked before was not found.
- **The drum roll** (Drums tab → Roll): rows are the kick channel and the eight pads; a tap cycles off → on → accent → off (seen in Chrome); it writes ordinary notes with `Note.accent` into the same pattern the other views read. The tools sit in one folded row in both rolls. Not confirmed in Chrome: painting along a row by dragging (a simulated mouse drag painted nothing; untested by finger).
- **Drum accent:** an accented hit is louder by `accent_gain` (0–8 dB, default 4) on the Drum Kit and the kick; for these two the accent flag no longer forces velocity 127, so velocity stays free. Other instruments still get 127 with the flag.
- **A lesson from the merge:** the kick's new `accent_gain` had no place in the panel layout, so it fell onto a "More" plate and three panel tests failed. Rule added to `CLAUDE.md`: a new module parameter is placed in its layout map or marked hidden.
- **MIDI import and the user's pack:** `parseMidi` and `midiToDrumPattern` (General MIDI drum notes to the kick channel and the pads). The 29 hat patterns of the user's pack are **not** General MIDI: 58 different note numbers used as pitch rolls of one hat, about 8 bars each, note lengths near zero. Loading them means sending every note to one pad (`only: { pad }`), and their pitch movement is lost unless the pad is tuned per note.
- **Recorder, note repeat, tap tempo, MIDI messages** exist as tested engine and pure parts with a transport surface (`transport.record`, `transport.repeat`, `transport.pressure`); none is wired to the page or run in a browser. Note repeat's cost in Node: 2.3 % of a quantum (Drum Kit, four pads at 1/32), 5.4 % (Psy Bass, two voices at 1/16).
- **Packs:** folders are grouped by top folder (16 keys for the user's pack instead of 73). A sample's length still does not show for the pack's WAVs (only the size); the fix for big metadata chunks did not change that, cause not found.
- **Six Lyria takes** cost $0.24 on this day (§48, §49).

## 52. Acid rebuilt by the circuit research; the Vowel effect; kick and bass parity (2026-10-02)

2138 tests pass. Chrome check `~/pw/synth-acid-vowel.mjs` (both workers idle): no errors, 0 underruns.

- **Acid 0.2.0** (A14, design and sources in `docs/synth/acid-synth-design.md` and `docs/synth/research/acid-303-research-2026-10-02.md`): the filter adapted from Open303's TB_303 form (MIT, attributed) with a 150 Hz high-pass inside the resonance feedback and our zero-delay solve; cutoff knob 300 Hz – 2.4 kHz with the biased Env Mod; the accent circuit (shortest decay, envelope into loudness, a smoothed push on the cutoff that does not reset between notes and follows the resonance knob); the amp; a slide knob; distortion types (off, overdrive, distortion, fuzz; 2× oversampled hard clips); extra envelope controls whose zero positions are the classic behaviour (a test proves the defaults are bit-identical). 2.3 % of a core per voice. **The user's ears on steps 1–2: "actually sounds really good."** Not tuned against the TD-3: the worker's tuning list (resonance against cutoff, accent constants, slide time 12 / 20 / 22 ms, the Env Mod low end) waits for recordings. The accent's loudness boost is half of Open303's by the worker's judgement.
- **Acid in the app** (B17): a lead-range riff, reverb and delay sends on, eight Sounds (untuned), the filter envelope drawn by the envelope editor, a Quick plate with cutoff, resonance, env mod, decay and the envelope. Seen in Chrome: adds and plays, the panel draws, a Sound loads while playing. Acid is a melody synth for the user (their TD-3), never a bass; the Psy Bass Sound "Acid" is now "Accent bass".
- **Kick and bass parity** (B16, `docs/synth/research/kickbass-parity-2026-10-02.md`): the user heard the audition files as better than the app. **The wiring is right:** the app's song with effects off and the audition's settings is bit-identical to the audition render. The differences are in the default song: the Drum Kit at −3 dB drives the master limiter (kick and bass bands about 2 dB down, dips on every snare and clap), the template's bass settings give a flatter note than the "rolling" set, and the pattern's velocity (127 against 105) changes the note's shape. EQs at 0 dB, the bypassed compressor, sends off and the duck are inert. Proposal (waits for the user's ears on `Download/creation-studio-parity-b16`): the "rolling" set as the default bass and the Drum Kit at −12 dB.
- **Vowel** (A15, the Wob's first step): three parallel band-passes; ports `f1`, `f2`, `mouth`, `bite`, `mix`, `level`; the Csound bass and tenor tables in `packages/synth/src/vowels.ts`; 0.5 % of a core. Formant peaks within 3 % of the table on noise, except close pairs (o, u) where F2 reads 3–5.5 % high. The third formant and the formant levels are fixed compromises. **The picker** (B15): three letters and a step write one note-clock shape and two cables in one undoable step; in Chrome "yoy" was written on the bass and played with no errors. Whether it talks is for the user's ears (`Download/creation-studio-wob1`).
- **Music written as text** (insight T18): the user typed `k121 k111 k121 k134` and rides in words; the coordinator built it as a song (a pattern, two shapes, three cables) and rendered it offline. A parser waits until the shorthand has settled over more examples.
- **A build note:** libfaust-wasm prints "Aborted(Assertion failed…)" while compiling acid and vowel; the compile succeeds and the modules pass their tests. Not investigated further.

## 53. "I connect but no change in sound": what the cable checks found (2026-10-02)

The user's report: macros (XY pad, LFO) cabled to cutoff, resonance and effects made no audible change. Checks, both workers idle (`~/pw/synth-cable-live.mjs`, `synth-cable-acid.mjs`, `synth-cable-xy-lfo.mjs`, and an offline matrix):

- **Live, in clean songs, the cables reach the engine.** Slider → Psy Bass cutoff: the panel shows 2.5 kHz and the level rises about 1 dB. Slider → Acid cutoff: 2.4 kHz and +1.8 dB. LFO → Acid cutoff: the level swings between −14.8 and −16.2 dB in 0.4 s windows. XY pad → Acid cutoff: the cable and the pad's value are in the song; the level change was within the noise of the measurement (inconclusive). The user's case is **not reproduced**; it needs their song and the exact cable.
- **Offline render ignores control and macro cables** (by design the page owns those rows and sends values through slots; the engine owns note, meter, modulator, shape and song rows). A slider at 1 cabled to cutoff renders exactly like no cable, for the bass and for Acid; a shape cable renders correctly. Consequence: **an exported song will not contain what the Macros tab's controls and the per-instrument macros do.** To fix before export is built.
- **A new Acid track alone peaks at the master limiter's ceiling** (−1 dB): its default level is too hot, so the limiter works all the time on it.
- The bridge's `engine.observe` gives only the master's peak and RMS: too blunt to prove a filter move. A per-channel spectrum or a parameter read-back from the engine would make this kind of check exact.


## 54. New-song defaults and headroom (B19, 2026-10-02)

Adopted after the B16 audit (`docs/synth/research/kickbass-parity-2026-10-02.md`); existing songs are not touched. `apps/web/scripts/headroom.ts` renders the starter song and one new track of each kind offline, with the master limiter bypassed, and prints the sample peak that reaches it (the limiter's ceiling is -1 dBFS; the master fader sits AFTER the limiter, so only channel faders make headroom).

- **The starter song peaked above the ceiling even with the drums at -12 dB** (+0.9 dBFS before the limiter; +6.7 at the old -3). Kick at 0 dB and bass at -3 dB are themselves near it (-2.9 without drums). So the whole song went down 3 dB with its balance kept: **kick -3, bass -6, drums -15 dB** (`KICK_DB`, `BASS_DB` in template.ts, `DRUMS_DB` in drumkit.ts). Peak before the limiter: about -2.1 dBFS, so the limiter is idle. The user's -12 for the drums alone was not enough; say so if you want the drums louder and the kick and bass lower instead.
- **The template bass is the factory Sound Rolling (link)** (cutoff 250, reso 0.4, env amount 2200, sustain 0.35, sync release 0.25, env link on); a test holds the two equal.
- **A new track alone peaks about -8 dBFS** (the Acid rule from §53); the faders (`TRACK_DB` in addtrack.ts): Lite Synth -3, Sample Synth -6, Psy Bass -6 (the starter bass), Acid -10 (Classic peaks -8.1; as added -10), Kick -3, Drum Kit -15; the Forge's new track -6; "Use as audio track" -6 (a kit sample stands in for a Lyria take: a real take may be louder). A new track on top of the starter can still pass the ceiling where its hits coincide with the kick (the limiter is for accidents).
- Tests hold the structure (the constants are used everywhere a track is made), never the levels.

## 55. Pro EQ standalone build and qualification (2026-10-03)

The owner requested an independent plugin-style build and an MP3 test player without DAW code changes. `tools/proeq/` implements eight stable Stereo/Mid/Side bands, matched bell/cut equations adapted from MIT Signalsmith DSP, corrected shelves/notch, an original TPT state-variable realization, and a response renderer generated from the same equation source. Residual processing preserves neutral input and untouched M/S domains exactly. Discrete type/slope changes crossfade two banks over 20 ms; coefficients smooth over 10 ms. Original host/runtime code ships; Faust's compiler remains dev-only, and helper use carries its compiled-code exception. Original public licensing remains the owner's decision.

13 audio/model tests pass: response agrees within 0.15 dB at tested points above −80 dB at 44.1/48/96 kHz through 20 kHz; all cut slopes, exact neutrality, M/S isolation, block-size determinism, extreme transitions, no-step discrete boundaries, and control-rate math imports. Desktop/touch Chrome checks cover MP3 playback, graph/undo, A/B, presets, processed-loop float WAV, level matching, independent browser plugin factory, and pinch width, without overflow/page errors. Existing DAW EngineCore processes the isolated artifact bit-identically to its standalone host. The first `proeq-v1` golden was deliberately established with `UPDATE_GOLDENS=1`; no DAW golden file was edited. Both EQ attribution and repository sellable audits passed.

**The phone cost target is not met:** direct WASM-host measurement, five warmed three-second runs, 48 kHz/128 frames, Cortex-A55: median 29.46% of one core at neutral, 26.92% with eight bells, 26.83% with eight 48 dB/oct cuts. A 4096-point stereo FFT takes 2.46 ms; pre and post need two transforms, in a separate Worker. These measurements exclude messaging/UI/decoding and differ from the DAW's full-song measurement method. The enable-gating experiment did not achieve the proposed 2% budget. Three EQs alongside the starter song and PC performance remain unqualified. Do not describe this as completed integrated production qualification.

The user tested sound and said, "wow i just tested with sound, im impressed." The standalone server is port 5180 (`npm start --prefix tools/proeq`). Player PCM is capped at 256 MiB with approximate-loop streaming fallback; export is static 32-bit float WAV with up to one second of preroll, no limiter or normalization. Source, build, primary references, attribution, performance data, and remaining boundaries are in `tools/proeq/completion-report.md`. DAW UI, wiring adapter, engine analysis taps, and native VST3 remain future work; DAW source is untouched.


## 56. Pro EQ stage 1 refinement: large CPU reduction, gate still fails (2026-10-03)

Standalone only: one bank replaces two, with a 10 ms additive-delta fade to neutral before switching type/slope, then 10 ms back. Four cascade stages only for bands 1/8; one for 2–7. UI, generated parameter ranges, presets and response share the slope policy: middle-band steep cuts normalize to 12 dB/oct, a deliberate audible product change. Five coefficient smoothers per section and small coefficient latches remain; the further smoother reduction is not qualified. Source topology drops from 128 M/S SVFs to 28; WASM drops from 357,395 to 97,250 bytes.

Standalone benchmark, Cortex-A55 / 48 kHz / 128 frames / five warmed three-second runs: first attempt eight bells 5.41%, eight cuts 5.24%; final full-gate run neutral 5.12%, eight bells **5.15%**, eight cuts **5.29%**. Prior bells 26.92%. **Under-5% gate fails; stop before Stage 2**, as instructed. DAW measurement via `measure.ts` is deferred until Stage 2 registration per the brief; descriptor CPU is currently the standalone method. No native kernel started.

14/14 standalone tests pass (all 13 old checks plus slope-policy contract); EngineCore compatibility and original PCM golden pass unchanged. Attribution audit now includes reviewed `ba.sAndH` in pinned basics.lib with compiled-code exception; both standalone and repository sellable audits pass. No DAW changes. New `npm run check-stage1 --prefix tools/proeq` runs sequential locked checks and writes a source-hash-linked ignored report, exiting nonzero if CPU misses. Do not nest its lock. CPU timing remains statistical; deterministic fixtures do not remove thermal/JIT noise. New browser checks, listening, three-instance headroom and reduced-smoother design remain unverified. Details: `tools/proeq/completion-report.md`.


## 57. Pro EQ stage 1 passes after combining latch and smoother state (2026-10-03)

Authorized follow-up to §56: each coefficient now has one original recursive smoother that freezes its current value during discrete fade-out, snaps on the first sample, and resumes toward the requested coefficient at neutral. This removes the separate target latch and `ba.sAndH` dependency, while retaining the five independent matched-design coefficients. No equation change or native kernel. WASM 88,070 bytes. Candidate standalone CPU: eight bells 4.39%, eight cuts 4.44%; complete gate: neutral 4.37%, bells **4.40%**, cuts **4.43%**, warmed five-run medians at 48 kHz/128 frames. Under-5% standalone gate **passes**; about-2% stretch remains unmet.

All 14 focused checks, existing EngineCore parity, unchanged `proeq-v1` golden, and standalone attribution audit pass in `check-stage1`. No golden regeneration. DAW measurement is next in Stage 2, so these are still standalone CPU figures. This is the rapid workflow: one candidate → focused checks → benchmark → complete stage gate → commit. Tests are deterministic; timings remain statistical. Changes during the fade have different transient coefficient trajectories; listening to that follow-up remains unverified.


## 58. Pro EQ stage 2: registered in the DAW build (2026-10-03)

`tools/proeq/scripts/generate-daw.mjs` generates `packages/synth-dsp/dsp/proeq.dsp` from the same equation/generator source and retains the full Signalsmith MIT notice in shipped `wam/proeq/THIRD_PARTY.md` and build licence notes. Band labels, honest Hz/dB/log/switch tags and middle/end slope limits are in the descriptor. Import reasons and both build-facts module lists are registered. A complete layout places all 58 parameters, without schema changes.

DAW build uses the existing measurement method: EngineCore, Pro EQ behind a held Psy Bass note minus the note alone, five alternating 20-second renders after warm-up. **4.335% of one phone core per instance**, runs 4.388/4.335/4.329/4.300/4.467; zero added sample latency. This default-state measurement runs the same always-active topology as enabled bands; eight-active standalone gate remains 4.40/4.43%. Descriptor records the DAW method.

Host tests prove float-WAV offline export equals playback PCM, 64/100/128/512/1000-frame chunk parity, neutral graph equals bypass, and parameter readback changes on frame 317. Build-facts plus host tests: 83 passed, 25 existing native skips. Typecheck, web build and sellable licence audit pass. The unrelated SDK file regenerated by the build was restored to its prior content. Stage 3 editor, Stage 4 macros/wiring, browser qualification and three-instance starter-song headroom remain to do. No full-suite result is claimed yet.

## 59. Pro EQ editor and cabled export checkpoint (2026-10-03)

The FX tab selects channels, returns and master, with atomic insert add/remove/reorder and distinct engine-off/DSP-bypass controls. Generated TypeScript response retains the one equation source; the build required explicit number typing for generated constant shape selectors. Stable band slots preserve cable identities. DOM-free graph gestures preview live parameters and commit once on release, restoring on cancellation; touch fine/pinch Q and wiring chips are covered by focused tests. The Track FX shortcut closes its sheet before opening the full editor.

Chrome 412 × 900 passes adding a channel EQ, dragging, one-step undo, marking frequency and no document overflow. Focused checks: 28 owner/editor/shell and 63 sheet/bay/wiring/response tests pass. Stage 4 adds one-envelope XY pad + x-frequency/y-gain cables, initialized without moving the base values and respecting existing master/return reach caps. Three-owner recipe tests and host tests total 9 passes. Real `exportSong` WAV spectral ratios verify a painted LP sweep and release to base after its block; type changes under the frequency cable pass chunk parity and source-relative step checks. No measured CPU/level is pinned.

Current limits: final master output spectrum only, from separate L/R analyser power (preserves opposite-phase Side energy); no input or per-insert tap exists. Handles explicitly show saved base values until the B21 engine handover. Full regression suite, final live XY/three-instance headroom and listening export are pending at this checkpoint. CPU remains the Stage 2 measurement, 4.335% per instance.

Final checkpoint (2026-10-04): **123 Vitest files / 2,323 tests pass**, 25 existing skips; all 14 standalone Node tests, typecheck, build and sellable audit pass. Root discovery now excludes standalone `node:test` files rather than reporting them as empty Vitest suites; they run separately. The nav contract now includes both pinned 62 px Sing/Wire keys: eight 44 px views scroll inside the bar at 412 px, without page overflow.

Final browser check proves atomic pad/cables undo/redo, live XY sound and three EQs on the starter: 20 seconds with master spectrum visible, then XY edit, **0 underruns** (before/startup/observation/final counters all zero), 384 ms buffered / 400 ms ahead. RMS changed −14.9 to −12.2 dBFS on XY movement; these are observations, not pinned assertions. An earlier immediate-start run had **1 underrun**; the successful repeat waited for the edited graph to settle/refill. This is bounded phone evidence, not a guarantee under every load. Chromium refused Wake Lock but produced no page errors.

`daw-audition.ts` exports the starter groove through the real engine with a master LP sweep over a painted block: 10.431 seconds, 24-bit 48 kHz WAV, no export warnings. Copied to `/storage/emulated/0/Download/proeq-daw-sweep.wav` and opened with `termux-open`; audible user confirmation remains. New `check-daw.mjs` runs focused checks/build/audit sequentially, `--full` adds the full suite, and `check-daw-browser.mjs` saves ignored viewport/audio/performance evidence using disposable data. Heavy jobs remain serialized. No schemas, B21 handover, native kernel or insert taps changed.

## 60. Lite Synth factory Sounds: levels are a per-Sound number

The Lite Synth has twelve more factory Sounds (3 leads, 3 plucks, 3 pads, 3 keys/arps; `apps/web/scripts/make-sounds.mjs`). One note of each, alone, at a 0 dB fader and with the limiter bypassed, peaks at −8.0 dBFS (`apps/web/scripts/lite-level.ts level`). The `level` that gets there varies a lot with the patch: from −8.7 (organ, sine and triangle at full sustain) to −1.8 dB (the dark pad, closed at 500 Hz, which peaks at −16 dBFS at level −10). Plucks and the arp, whose tempo-locked envelope has sustain 0 and decays inside a 1/16, need −3 to −5.5 dB. So a new Sound cannot borrow another's `level`: measure it. The older Psy stab (−13.5 dBFS) and Soft pad (−10.9) were left as they are; they are about 3 to 5.5 dB quiet by the same rule. Measured on a phrase, not a single note, chords and fast lines can peak higher. `lite-level.ts demo` renders a 4-bar 145 BPM phrase per Sound into one WAV.

## 61. The FM synth: three operators, four depth knobs, and what the build needed

`fm` (`packages/synth-dsp/dsp/fm.dsp`, voice in `fm.lib`): six voices, operators C, M1, M2 with the OPL waves (sine, half, abs, pulse-sine, all from one parabola sine), routing by `m1_index`, `m2_to_m1`, `m2_to_c` and M2 `feedback`, an ADSR for the amp and one for each modulator's depth, a pitch envelope, unison, key scale, velocity to index, a one-pole tone and one LFO (pitch, M1 index or tone). Measured 1.80 % of a phone core per voice with the unison copy always computed (target under 2.5 %); imports `_expf` and `_powf` only, both once per block.

- **A local `.lib` needs an inline step.** The Faust compiler in this build has no cross-file import, so `build.ts` replaces `import("x.lib");` with the file's text before hashing, compiling and scanning licences (`packages/synth-dsp/.expanded/`, git-ignored). The inlined library is our own code in the licence record.
- **Smooth after the power function, not before.** `ba.semi2ratio(glide(cents) / 100)` ran `powf` three times per sample; `glide(ba.semi2ratio(cents / 100))` runs it once per block (`count-imports.ts`: 3.008 calls per frame down to 0.031).
- **No expf or powf per sample.** The pitch envelope, the LFO depths and the tone filter use `fmexp`, the 4-term series of exp(c/16) squared four times (error below 1e-5 for |c| up to 2.8).
- **Mono in a six-voice module needs no engine change.** The engine's `slide` event moves a held voice to the new pitch without a gate edge; `mono` only makes the module glide over `glide` on that event. It does not cut earlier notes that are not slid.
- **The anti-alias limit.** The effective index is multiplied by min(1, 1800 / f). With all four depths at their maximum a top note still aliases heavily (they stack), so the limit protects a single stage at full index (C7 at `m1_index` 10 stays below the test bound), not every setting.
- **A new FM track is louder than its Sound.** The sixteenth-note line overlaps itself through the release: one note at level −8 peaks −8 dBFS, the starter line −3.6 dBFS at a 0 dB fader, so the add-track fader is −4.5 dB (`apps/web/scripts/fm-track-level.ts`).
- **The Flow plate.** A plate can be `diagram: "fm"` in the layout map: `parts/FmFlow.tsx` draws a map whose line widths follow the four depth knobs (live), then the operators as cards in signal order with each depth knob on its arrow. The controls are the same ports as on any plate.

## 62. B21: page bases and engine-owned cables (2026-10-09)

The page now enables engine control evaluation and sends each parameter's own base through its slot. Surface controls, XY axes and instrument macros send node values; holding a source yields its incoming cables to the hand. Instrument/effect knob gestures edit the base, while their rings show engine-applied values. XY dots, macro/source displays and Pro EQ handles read the engine too.

Saved node values must be tracked separately from live writes: comparing a saved value with the last drag value resets an active gesture whenever an unrelated song edit arrives. Focused audio-session tests prove live values survive that edit, a parameter cable is never written through a page slot, and control/knob undo restores bases.

The bridge's `engine.applied` exposes actual parameter and node read-back. Display polls only visible cabled parameter values, with one request per value in flight. Read-back is from the render cursor, so it can lead audible playback by the buffered audio; it is not an audible-frame observation. The extended 412 px browser check passed slider cutoff/undo/redo, base-knob editing under a cable and an XY-driven EQ handle with zero underruns and no page errors. Final full regression: **124 files, 2,329 tests passed, 25 existing skips**. Focused synchronization run: 66 passed. Typecheck/build and sellable audit pass. No DSP changed or CPU measurement was repeated.

The engine export demo places a modulation block that drives an XY control, which drives Acid cutoff and a master Pro EQ band: 10.431 seconds, stereo 24-bit/48 kHz WAV, no export warnings, opened as `Download/b21-xy-sweep.wav`. User listening confirmation remains. Commands and ignored evidence live in `tools/b21/README.md`.

## 63. The Pro Filter, Stage A: Clean and Ladder (2026-10-11)

`profilter` (`packages/synth-dsp/dsp/profilter.dsp`, generated by `scripts/profilter-source.mjs` from `src/profilter-equations.mjs`, which the page imports as well for its curve): a stereo insert, zero latency, nine ports (`character`, `type`, `slope`, `cutoff`, `reso`, `drive`, `spread`, `mix`, `level`). Review of the Codex WIP and what changed:

- **Clean's resonance ran away.** The WIP damping went negative from reso 0.9 and only a hard state clip at 4 stopped it: +24 dB broadband, a +12 dBFS square. Damping is now `0.707(1-reso)^2 - 0.005 reso` (it crosses zero near 0.93), and the damping also rises with the amplitude of the filter's own state (`+0.12 s1^2`), so a self-oscillation settles (peak about 1.5 at reso 1, drive 24, 10 s) instead of clipping. At small signal the term is nil, so the curve is exact.
- **24 dB stacked two full peaks.** Each of the two cascaded stages now takes damping `sqrt(0.707 d)`, which gives about the 12 dB peak height and a Linkwitz-Riley-like 24 dB at reso 0.
- **Drive was not transparent.** The WIP soft-clipped every sample, so a full-scale signal at 0 dB drive lost 22 %. `knee()` is exactly linear up to |v| = 1 (drive 0 dB is bit-exact), then a rational soft knee to a ceiling of 4; drive is half-compensated (small-signal gain `10^(drive/40)`). The wet path has one more knee with a ceiling of 2, so nothing leaves the filter above +6 dBFS before `level`.
- **mix 0 clicked.** The hard `mix == 0` switch jumped while the smoothed mix was still settling. Exact pass-through now needs `mix == 0` and the smoothed mix under 1e-4 (about 90 ms), so it is bit-exact at rest and click-free on the way.
- **Ladder bandpass sat 17 dB hot at high reso.** Its input is scaled by `1 - 0.9 reso`; the Ladder LP keeps its bass by `1 + 0.75 k` (k = 4.2 reso). Ladder ceilings: states at 8, output at the knee. The Newton solve for the delay-free `tanh`-style feedback runs 2 steps from the linear solution (3 steps cost 20 % more and changed nothing measurable). The saturator is the rational `v(27+v^2)/(27+9v^2)`, no JS math call.
- **Click-free switching** was already right (the Pro EQ's fade, 10 ms down then up, states keep running so the switch only changes the output tap). The step across a switch of character, type or slope stays within 2.5 times the signal's own steepest step (tested).

Tests (`packages/synth/test/profilter.test.ts`, helper `profilter-lab.ts` runs the real module in the real `EngineCore` behind a Sample Synth note): the Clean curve is within 0.5 dB of the impulse response at every frequency for all 5 types and both slopes (not only below the peak; the model is the TPT transfer, exact), the Ladder within 1 dB at low drive for LP/HP/BP, both slopes (a stopband below -90 dB is skipped: float32 noise). Safety: reso 1, drive 24 dB, 10 s, cutoff changed at every 1/16, 12 combinations, finite and under a ceiling, no growth. A high-pass swept 20 Hz to 2 kHz keeps two passband tones within 3 dB in every quarter second. Chunk sizes 64, 100, 512 and 1000 give the same bits as 128, with parameter events and a character change; live chunks and the offline float WAV are bit-identical; mix 0 and a bypassed node equal the dry song bit for bit. No level or CPU is pinned.

**CPU** (`measure.ts`, Node 22 on the 16-thread PC, 5 alternating 20 s runs, medians): `proeq` 2.111 / 2.115 % of a core, `profilter` 0.962 % with three Newton steps and 0.799 / 0.798 % with two. The phone number is an estimate: profilter_pc x proeq_phone / proeq_pc = 0.799 x 4.335 / 2.113 = **1.64 %** of a phone core, under the 2 % line; the descriptor's `cpu` holds that estimate (its `device` field says so), not the PC numbers. The WIP's own phone figure was 2.297 %; it ran the 3-step solve. Measure again on the phone when it is next in hand. The estimate assumes the PC and phone cost scale alike for both modules, which is only roughly true (the WIP at 0.962 PC scaled to 2.19 %, the phone measured 2.297 %, 5 % apart).

**Not verified:** the Ladder at reso above 0.9 is loud by design (a bounded self-oscillation), the level knob is the remedy; no spectrum behind the curve; the page was checked headless at 412 px (add, chips, Notch and Peak greyed in Ladder, drag, Connect XY), not on a phone.

**User approval (2026-10-11):** The user listened to `~/Downloads/profilter-sweep.wav` and approved Stage A.


## 64. Direction A: audio latency on the PC, PipeWire defaults (2026-10-11)

Measured with `~/pw/pc-latency.mjs` in Google Chrome 155 (headless, Playwright `channel: "chrome"`), against the PC's PipeWire as installed. No system setting was changed. PipeWire: 48 kHz only, `clock.quantum` 1024 (21.3 ms), `min-quantum` 32, `max-quantum` 2048.

**What Chrome reports for a 48 kHz `AudioContext`**, by latency hint:

| `latencyHint` | `baseLatency` | `outputLatency` |
|---|---|---|
| `interactive` | 10.7 ms | 40 ms |
| `balanced` | 10.0 ms | 40 ms |
| `playback` (what `startAudio` uses) | 21.3 ms | 72 ms |

**The engine while playing** (the dev sheet, `data-ctl="dev.*"`):
- An empty new song for 30 s: 0 underruns, stall 0 ms, buffered 384 ms, ahead 400 ms, floor 200 ms, reported latency 72 ms.
- A real saved song (`song-ee32fc1b`, revision 293: 5 instrument channels, 2 returns, 8 cables, 2 patterns) for 60 s: 0 underruns, stall 0 ms, buffered 405 ms, ahead 400 ms, floor 200 ms, reported latency 80 ms. The song's revision was unchanged afterwards.

**What it means:**
- The render-ahead policy (`host/ahead.ts`, `AHEAD_DEFAULTS.minMs` 200) is the phone's floor (§22). On this PC it never rose: the floor stayed at its minimum with no underrun. An edit therefore reaches the speakers about 400 ms later (ahead) plus 72–80 ms of output latency. Live notes take the live path (`engine/live.ts`), not the ahead ring.
- `playback` costs 32 ms of output latency compared with `interactive` (72 vs 40 ms). For Phase 4 (recording, monitoring), the live path should use `interactive` (or a second context with it), and the ahead floor can drop on desktop-class machines.
- Suggested next experiment (not done; needs the user's go, since it changes behaviour): a desktop profile with `minMs` 50–100 and `latencyHint: "interactive"`. Repeat this 60 s run, then a long-session load test (Phase 6), and keep the phone defaults for the future light version (Q2).

**Not verified:**
- Headed Chrome with a real output device the user listens to: headless Chrome still opens the PipeWire sink, but nobody heard it.
- A loopback measurement of the true round trip: that is P4.5 (`calibrationMs`), which needs a cable or interface (Q6).
- Load from the GUI while dragging and from other tabs.
- Lower PipeWire quanta (a system change, left alone).


## 65. Sol desktop mockup: mixer sizing and visual state (2026-10-11)

A Chromium visual pass found that the original static Sol mockup clipped fader handles and mute/solo controls even at 1920×1080. Percentage-height vertical inputs in flex strips and an implicitly sized grid row let the history canvas force content taller than the mixer. Explicit channel rows, a `minmax(0, 1fr)` mixer row, and zero minimum height on the history bay bound both surfaces. Compact mode preserves faders, pan and mute/solo while Details can expand the inserts/sends. All eight channel controls fit in the tested Arrange/Edit notes/Mix/Sound design/Tile layouts at 1080p, 1440p and 1280×800.

The preview now keeps three independent facts visible: track identity, selected track/clip, and focused window. Editor ownership stays independent of selection; opening Kick's EQ explicitly changes its owner and retains separate preview values. EQ response/history remain synthetic, with no DSP or audio changes. These are design-preview findings, not proof of DAW integration or real-session performance; see `docs/design/bakeoff/sol/DESIGN.md`.

## 66. DK1b: live monitoring through the shared graph, measured (2026-10-11)

The question (`docs/reviews/how-it-works-2026-10-11.md` §7.1): when a track is armed and played, should its notes go through the **same** graph as the song (option A, shared), or through a separate live engine that has its own copy of the chain, sends and master (option B), or stay as today, dry beside the mix (option C, `engine/live.ts`)?

**How it was measured:**
- Script: `node --import tsx packages/synth/scripts/spike-live.ts <song.json> acid1 64`.
- Song: a read-only copy of the real song `song-ee32fc1b` (5 channels, a reverb and a delay return, a limiter on the master). The played line is the Acid track; 64 beats.
- Machine: Node 22 on the PC (Ryzen 7 5800XT), one core.

**1. Cost.** The main engine rendering the whole song in 128-frame blocks, over 9,732 blocks after warm-up:

| | Time per block | Share of the 2.67 ms quantum |
|---|---|---|
| Mean | 0.121 ms | 4.5 % |
| p99 | 0.234 ms | 8.8 % |
| Max | 0.739 ms | — |

So running the whole song at a short render-ahead while a track is armed costs little CPU on the PC.

**2. Sound.** Each option against A, which plays the line inside the song:

| Option | Difference from A (RMS, below the mix) | Peak |
|---|---|---|
| A, shared graph | — | −1.00 dBFS (the limiter holds) |
| B, own copy of sends, buses and master, summed after both limiters | −25.6 dB | **+1.84 dBFS: clips** |
| C, today's dry live path | −23.7 dB | **+1.79 dBFS: clips** |

- Two limited signals summed after their limiters exceed the ceiling, so B and C overshoot even though each part is limited.
- B is wet like A, but it is not A.
- The files are in `~/Downloads/`: `dk1b-live-A-shared.wav`, `dk1b-live-B-approximate.wav`, `dk1b-live-C-today-dry.wav`.

**Decision: option A** (the user, 2026-10-11, after listening).
- While a track is armed, its notes enter the main engine, and the session shortens the render-ahead to a few blocks.
- The live engine stays as a fallback only if the browser cannot hold the short render-ahead. The status bar would then say so.

**Not measured yet (Chrome, DK2 C):**
- whether the browser Worker holds a render-ahead of a few blocks without underruns;
- the end-to-end latency with `latencyHint: "interactive"` (40 ms output, §64) plus that render-ahead;
- a true loopback measurement, which needs the hardware (Q6, P4.5).

**Also found:** the committed browser engine bundles (`apps/web/public/wam/_runtime`) were stale against the source. They are rebuilt now, and `packages/synth/test/runtime-fresh.test.ts` fails whenever they drift.

## 67. DK2 C: the graph engine, the utility modules and comp 2.0 (2026-10-11)

**The graph engine.** Patches now run as graphs (`engine/compile.ts` `graph()` on `engine/graph.ts` plans):
- Each input port sums its edges. An edge with a level, a delay or a merge becomes a strip keyed `<owner>/edge/<edge id>`, so changing an edge's level is a value change, not a rebuild.
- Merges are lined up by delaying the earlier branches.
- Feedback goes through a ring of at least one block (`ringread` before the node it feeds, `ringwrite` after the node it leaves), with the gain capped at 0.98 and soft-clipped.
- One plain edge passes its buffer on with no unit at all. So a straight chain compiles exactly as before: **36 of 36 real songs compile to identical programs.**
- Keys read taps: pre-fader, or post-fader through a copy of the strip, from channels and from buses. The taps are filled before their readers run, in one owner order that covers outputs, sends, keys and duck.
- **Bus-path latency compensation (P2.5):** a path that skips a latent bus is delayed to meet it at its destination.
- **Not cleared on a seek, panic or stop:** effects' state and feedback rings. Tails ring on, as an effect's own memory always has.

**The new modules** (our own DSP; licence `LicenseRef-STK-4.3`, from the Faust stdlib's `ba.tau2pole` and `ba.db2linear`, like every effect):

| Module | Ports | Parameters |
|---|---|---|
| Blend | `in` (A), `b` (B), `out` | `mix` (equal power by default, exact at both ends), `law` |
| Utility | `in`, `out` | `gain`, `pan` (balance), `width`, `invert_l`, `invert_r`; exact at the defaults |
| Crossover | `in`, `out` (low), `out2` (mid), `out3` (high) | `low_freq`, `high_freq`; LR4, and the bands sum to an all-pass |
| Mix | `in`, `in2`, `in3`, `in4`, `out` | `level1`–`level4` |

- Explicit ports live in `packages/synth-dsp/scripts/facts.ts` `PORTS` and are written into the descriptor. Without them, Blend's and Mix's extra inputs would be taken as a sidechain key.
- **Comp 2.0:** a `key` input pair and a hidden `key_on`. The compiler sets `key_on` when the graph wires a key, so a comp without one behaves exactly as before.

**CPU on the PC** (Node 22, Ryzen 7 5800XT, `measure.ts`), converted to phone units as new × 4.335 / Pro EQ's 2.278 % on the same run:

| Module | PC | In the descriptor |
|---|---|---|
| Blend | 0.046 % | 0.088 % |
| Utility | 0.035 % | 0.067 % |
| Crossover | 0.268 % | 0.510 % |
| Mix | 0.040 % | 0.076 % |

Comp measured 0.157 % on the PC. It keeps its phone measurement (0.543 %), because the key adds one select per sample.

**The build's facts:**
- The probe instance now wires every input and output channel, and the latency probe listens to every output, because a Crossover's high band answers before its low band.
- The parameter check skips meters before the first compute: a bargraph holds stray memory until then.
- **Found, not fixed (a coordinator check in Chrome):** in this probe, comp's `reduction` meter reads 0.99 on silence, in the old build as well as the new one. Check the meter on a quiet track before trusting it.

## 68. DK2 C: shared monitoring (option A) built and checked in Chrome (2026-10-11)

**What it does.** Arming a track (the Roll, the Drums tab, an instrument panel) now plays its live notes in the song's own render engine (`RenderAhead.monitor` and `liveEvent`), so they go through the track's graph, its sends, the buses and the master limiter, exactly as its song notes do.

**How:**
- While a track is armed, the render-ahead uses its own floor, `MONITOR_AHEAD` (`host/render-ahead.ts`): it starts at 20 ms, rises by 10 ms after a burst of underruns (with a 200 ms settle), and falls by 5 ms after 10 s clean.
- The worker renders in 128-frame chunks while a track is armed.
- Priming never asks for more than the target holds.
- Note repeat, accent and pressure are carried over from the light path.
- The light, dry path on the audio thread stays an explicit choice: `transport.arm(channel, "light")`. It is never a silent fallback.

**Measured** (`~/pw/desk-monitor.mjs`, headless Chromium, the check song playing, the Roll armed):

| Floor | Result |
|---|---|
| 10 ms, rising by 5 ms | 17 underruns in 15 s; the floor reached only 20 ms |
| 20 ms, rising by 10 ms | 0 underruns in 25 s, ahead 20 ms; disarming returns to 400 ms |

**In Node tests** (`dk2c-monitor.test.ts`): a note is heard within the floor plus a chunk, the limiter holds its ceiling on the live part, repeats land on the song's grid, and disarming stops every note.

**Still to check:** the user's ear on a real device with `latencyHint: "interactive"`, and the phone, which needs a 200 ms floor for playback (§22). The adaptive floor rises there, so a phone gets a longer, safe monitor delay.

## 69. DK2 C: the analysis feed (T22) and the whole-song benchmark (2026-10-11)

**The analysis feed.**
- **What it is:** a spectrum of any unit (an insert, an instrument, a strip, the master) computed in the render worker, never on the main thread. It uses a 2048-point FFT with a Hann window and a hop of 1024, reduced to 128 log-spaced bands from 20 Hz to 20 kHz in dB. A full-scale sine reads 0 dB in its band (Parseval), and silence reads −140 dB.
- **How it gets to the page:**
  - the engine taps unit outputs per block (`EngineCore.tapUnits`);
  - `RenderAhead.spectrum(slot, key)` writes rows stamped with ring frames into a shared block of 8 slots × 64 rows;
  - the page reads the row in step with what the listener hears (`readSpectrum`, `transport.spectrum(key).read()`).
- **Resolution limit:** below about 150 Hz, the bands share FFT bins of 23 Hz.
- **Not moved yet:** the page's consumers, the Pro EQ backdrop (still on an `AnalyserNode` on the master) and the meters, move onto it with the DK3 faces.

**The whole-song benchmark.**
- **Method:** `node --import tsx packages/synth/scripts/bench-songs.ts <copy of songs/> 20`. Every real song, 20 s each, through the graph engine in 128-frame blocks, after a warm-up of 200 blocks.
- **Machine:** the PC, Node 22, one core.

| | Mean | p99 | Max |
|---|---|---|---|
| All 36 songs (160,600 blocks) | 0.084 ms (3.2 % of the 2.667 ms quantum) | 0.232 ms (8.7 %) | 1.565 ms |
| Heaviest song (`song-acf66a45`: 4 tracks, 2 buses, 34 units) | 0.225 ms (8.4 %) | 0.302 ms (11.3 %) | 0.761 ms |

The graph engine costs the same as the old chains on these songs, since they compile to identical programs. Shared monitoring at a 20 ms floor has wide room on the PC.

## 70. FX0 modulation effects: costs and safety contracts (2026-10-12)

FX0 adds a shared, original Faust modulation library (`modfx.lib`) and a shared multimode filter (`mfilter.lib`). The standalone inserts are Phaser, Flanger, Chorus and Frequency Shifter. They use a bounded return path (±0.95), allpass/delay/Hilbert structures written in our DSP, 10 ms control glides, and a hidden host-owned `bpm` port. Vowel's three-formant TPT block now lives in `vowel.lib`; a compiled pre-extraction golden is sample-identical to the shipped Vowel module.

**CPU.** `measure.ts`, EngineCore with one held Psy Bass input, five alternating 20-second Node 22 PC renders (median): Pro EQ 2.261%, Phaser 1.185%, Flanger 0.169%, Chorus 0.313%, Shifter 0.305%. The descriptors hold phone-core estimates, not these PC figures: `effect_pc × 4.335 / 2.261`.

| Module | PC | Descriptor, phone-core estimate |
|---|---:|---:|
| Phaser | 1.185% | 2.272% |
| Flanger | 0.169% | 0.324% |
| Chorus | 0.313% | 0.600% |
| Shifter | 0.305% | 0.585% |

The estimate needs a phone re-measure before it is treated as a device result. Offline contracts: all inserts are exact dry at `mix=0`; feedback extremes stay finite for ten seconds; the shifter at 0 Hz is dry at full wet; eight phaser stages show four cancellation notches; sync responds to the supplied BPM; the mfilter mode crossfade has a bounded sample delta.

## 71. Local models: Qwen2.5-Omni-7B against Qwen3.5-9B (2026-10-12)

**The setup:** llama.cpp b11559 on the RTX 3060, both IQ4_NL. Omni ran with its BF16 projector, which gives it audio and image input (audio is marked experimental in llama.cpp). Omni's speech-output half, the talker in its `config.json`, isn't in llama.cpp, so it gives text only.

**Always load with CUDA.** Without the CUDA library path (`ai-llm/scripts/common.sh` `prepare_llama`, or `.libdir` in `LD_LIBRARY_PATH`), llama.cpp silently loads on the CPU. For Omni that meant 8.6 GB of RAM and 253 MiB of VRAM. On a PC with no swap, running beside workers, it froze the machine. On CUDA, Omni uses 8.5 GB of VRAM and about 2 GB of RAM; Qwen3.5 uses 7.6 GB of VRAM. The two don't fit on the card together.

**Hearing (Omni, 16 kHz mono clips of up to 20 s, about 1–2 s per answer): coarse.**
- **A psytrance mix:** it called it "glitch hop … no significant changes".
- **A Pro Filter sweep:** it said "drum machine to synthesizer" and missed the sweep.
- **Five Sounds** (choose from bell, pad, pluck, laser, bass, drums, psychedelic): it got 2 of 5, the pad and the acid pluck. It called the bell, the laser and the alien chatter "pluck".
- **So it isn't the Listener's ears for timbre or genre.** At most it could give a rough first impression next to the DSP numbers, and the project rule stands: measured facts come from DSP.

**The Copilot** (the real `propose()` on the starter song, five requests):

| Request | Omni (about 2 s) | Qwen3.5 (about 4.5 s) |
|---|---|---|
| Pro Filter on the bass | right | right |
| Sidechain the bass from the kick | **backwards**: a new compressor on the Kick, keyed from the Bass. The validator passes it, because it is a valid structure | right: keys the Bass's existing compressor from the Kick |
| Send the lead to a new Space return | asks back: no lead channel | asks back, naming the channels |
| Make the hats brighter | asks back | asks back, with the reason (no hat parameters on the Drum Kit) |
| Phaser on the drums | right | right |

- **Qwen3.5 stays the Copilot's model.** Omni is faster, but it gets meaning wrong in ways the structural validator can't catch.
- **Improvement to consider:** a semantic check for "sidechain X from Y", so that the key source is the named Y and the compressor sits on X.

## 72. WT1: bend lookup passes; the full native instrument still exceeds FM (2026-10-12)

The freeze continuation retained the implementation in e7c0515 and reran its gates and measurements. The bend lookup itself, the native instrument, registration, descriptor, all required contract tests and six-example audition script were already done before interruption. This continuation fixes retiring unison copies after their gain glide, seeds copies enabled mid-note, removes the unison control-cache string allocation, adds retirement/BPM-event regressions and refreshes the descriptor/runtime and measured evidence (`packages/synth/src/engine/wt.ts:245`, `packages/synth/test/wavetable.test.ts:79`).

The shared ~2 MiB lookup (`packages/synth/src/engine/wt.ts:114`) preserves the original bend curve to tested phase error <0.00002, with no sample-rate power/exp inside the warps. Eight voices × four unison bend: **WT0 before fix 324.56 µs/block / 24.840% phone estimate**; **saved WT1 LUT 151.78 µs / 11.277%**; **fresh continuation 144.40 µs / 10.396%**. The single-oscillator target passes FM's eight-voice 14.424% budget; the complete engine does not. These are separately calibrated runs, not a controlled claim that copy retirement caused all the latest timing difference.

Quiet Worker measurement: Ryzen 7 5800XT, Node v22.23.3, 48 kHz / 128 samples, 5 × 20 s, 2 s warm-up; DAW measure.ts runner / active minus asleep. Pro EQ PC medians **2.244% before / 2.276% after**, pooled **2.258%**. Phone units = PC × 4.335 / 2.258; direct phone performance and TS/Faust cross-device scaling remain unverified. Raw runs are git-ignored `auditions/benchmark.json`.

| Complete two-oscillator instrument, eight held notes | PC block % | Estimated phone % |
|---|---:|---:|
| One copy each, LP | 11.779 | 22.614 |
| Four copies each, bend + ladder + LFO matrix | 29.052 | 55.774 |

`descriptor.cpu` is now **2.827% per phone voice** for the one-copy/two-oscillator LP case; the heavy scenario is recorded separately. **Full-engine FM budget remains blocked.** A WASM voice is the proposed next implementation decision. Outside lane ownership, the coordinator must register tempo changes/seek/live handover in events.ts/live.ts and hash wavetable.ts plus wt.ts for export identity in node/render.ts. Initial compiler tempo and explicit BPM parameter events already work; no schema edit was needed.

Six solo float32 engine auditions were regenerated into ignored `auditions/`, without normalization; measured RMS spread is 1.45 dB and all samples are finite and below full scale. Levels match the saved run to two decimals:

| Example | Peak dBFS | RMS dBFS |
|---|---:|---:|
| 01-saw-lead | -13.31 | -23.61 |
| 02-moving-pad | -10.56 | -23.46 |
| 03-formant-bend-growl | -11.92 | -23.21 |
| 04-sync-lead | -14.02 | -24.63 |
| 05-sub-bass | -14.25 | -23.43 |
| 06-supersaw-chord | -7.87 | -23.19 |

Repo/web/strict scripts typechecks, fresh runtime bundles, 321 affected tests across 18 files, sellable licence audit (25 modules / 157 dependencies) and production build pass. The required focused gate has **1388 pass / 5 fail in 75 files**: five existing ffprobe checks fail with sandbox EPERM and need the coordinator's unsandboxed run. Base mip alias contracts pass; warped output, browser/live playback, phone performance and ear checks remain unverified. No server is running. Parts 1 and 2 are blocked for shipping/gate completion respectively; Part 3 is Done. Full verified report, interruption provenance, parameter IDs, commands and proposed continuation commits: `docs/synth/research/wt0-spike.md:1`.

## 73. FX1 Psy FX: four-voice cost, auditions and retained state (2026-10-12)

`psyfx` v0.1.0 is a four-voice Faust instrument: white/pink/crackle noise, a sine/triangle/PolyBLEP-saw tone, ratio/fixed-Hz ring modulation and a centred impact sub. Five per-note curves drive pitch, cutoff, level, pan and FX depth. Riser/Downlifter use host tempo, Zap/Impact use milliseconds, and Texture loops a triangle. Two LFOs and four matrix slots modulate each voice. The shipped chain is phaser → flanger → chorus → shifter → comb/vox. No wavetable oscillator, DSP macros or factory Sounds are included in FX1.

**CPU target missed.** On this x64 PC, Node 22, Pro EQ measured **2.101%** of one core per instance and Psy FX with all five FX amounts and depth at 1 measured **4.056082% per voice**, or **16.224327% for four held voices**. These are five alternating 20-second runs after a 2-second warm-up in EngineCore, at 48 kHz in 128-frame blocks. Psy FX is measured as four held Texture notes minus the same program asleep, divided by four; a one-shot would finish sounding during the benchmark. The descriptor records **8.369% per voice**, estimated in phone units by `psyfx_pc × 4.335 / 2.101`, giving **33.476% for four voices**, against the brief's roughly 8% target. This is a PC-relative estimate, not a new phone measurement. Pro EQ's descriptor was not changed.

`node --max-old-space-size=512 --import tsx packages/synth-dsp/scripts/audition-psyfx.ts --cpu --stages` regenerates the files and CPU evidence in the ignored `auditions/` folder. Stage probes compile in temporary storage and retain the same sources and filter. Each stage alternates against a *sounding* dry-chain probe; subtracting separately measured medians produced negative apparent costs for small stages when timing drifted. The report retains all five paired runs. The following estimates describe isolated stereo stages per voice and are diagnostic, not an additive prediction of the compiled full chain.

| Probe | PC % per voice | Phone % per voice | Phone % for four voices |
|---|---:|---:|---:|
| Sources + filter + output, FX chain removed | 2.058218 | 4.247 | 16.987 |
| Phaser increment | 1.354238 | 2.794 | 11.177 |
| Flanger increment | 0.308786 | 0.637 | 2.548 |
| Chorus increment | 0.192268 | 0.397 | 1.587 |
| Shifter increment | 0.171510 | 0.354 | 1.416 |
| Comb increment | 0.061484 | 0.127 | 0.507 |
| Vox increment | 0.177726 | 0.367 | 1.467 |

The source/filter base alone exceeds the four-voice budget; the stereo phaser is the largest FX increment. All filter branches and both comb/vox tail branches retain their state and run continuously. Zero FX amounts are sample-equivalent to a separately compiled bypass, but do not eliminate their CPU cost. Meeting the target needs further DSP optimisation, not an output-gain change.

**Auditions.** Seven solo stereo float WAVs at 145 BPM: a four-bar riser, two-bar downlifter, three zaps (90/240/650 ms), an impact and an eight-bar Texture note (a two-bar triangle repeated). Peak levels are **−17.53, −17.50, −16.16, −15.10, −14.58, −16.24 and −13.68 dBFS**, respectively, within the −20 to −12 dBFS aim. Whole-file stereo RMS, including tails and silence, is **−33.39, −32.73, −29.95, −28.54, −26.68, −31.48 and −33.03 dBFS**. These files use explicit audition trims; they do not change the instrument's −12 dB default. Listening quality awaits the coordinator's ear.

**Implementation findings.**
- Downlifter reverses only pairs still at their declared defaults; edited endpoints stay chronological. Curvature is a bounded rational exponential/logarithmic-like bend with exact endpoints, rather than a transcendental curve.
- A wrapped phase inside feedback avoids float-accumulator precision loss during long textures. Curve outputs glide for 10 ms from their current value on retrigger, oscillator phase is retained, and early note-off releases from the current amplitude.
- A fresh noise generator's first sample is nearly zero; random-per-note instead uses a deterministic frequency-seeded integer generator, advancing at every strike.
- The multimode filter wires `mfl_ladder`'s implicit audio input explicitly because its named `x` argument is unused, and shares one SVF's three outputs. The FX0 libraries remain unchanged.
- `count-imports.ts psyfx` finds three `pow` and three `tan` calls per 128-frame block and no post-init `exp` calls. Audio-rate pitch exponentials use a range-reduced polynomial; squared terms stay in WASM. Compilation uses `-ftz 2` for denormals. Offline tests cover finite/bounded extremes, sweep direction, tempo timing, exact dry/depth-zero bypass, early release, retriggers, deterministic modulation, layout coverage and cablable ports; no measured CPU or levels are pinned.

## 74. RV0: Space 3D reverb baselines, measured but unshipped (2026-10-12)

**Scope and candidate gate.** RV0 adds three isolated Faust *spikes*: `rv-greyhole`, `rv-dattorro` and `rv-fdnrev0`. Their descriptors carry `spike: true`; none appears in a manifest, layout, Sound, starter song or add-track list. `re.greyhole` exists in the bundled Faust 0.18.5 library and declares MIT (the compiled dependency closure is STK-4.3 because it also reaches permissive STK helpers); `re.dattorro_rev` and `re.fdnrev0` both exist and are STK-4.3. All rank below GPL in `licence.ts`; the scanner was corrected to find Greyhole's line-broken public wrapper without indexing its internal `environment` names as public functions. `re.valhallaSupermassive` / `valhallaSupermassive` is **absent from this exact bundled library**, so `rv-supermassive` is blocked: creating a substitute under that name would make the result false. `fdnrev0` is an explicit permissive replacement, so the requested six-module comparison remains complete; `vital_rev` and `kb_rom_rev1` were not called (GPL-3.0).

The three spikes compile with `-ftz`, are stereo in/out, and expose the Space-style send controls where truthful. Greyhole and fdnrev0 have `predelay`, `decay`, `size`, `damp`, `wet`, `level`, `low_cut`; Dattorro omits `size` because its tank lengths are fixed. The focused test drives all spikes at max settings after loud input and asserts a bounded, finite five-second decay; the benchmark separately runs 60 s of silence.

**CPU and tail safety.** `bench-rv0.ts` used the usual EngineCore/measure method at 48 kHz: one held Psy Bass through the effect minus that note alone, five alternating 20 s runs after a 2 s warm-up, with maximum meaningful decay/size. Pro EQ measured **2.288%** of this PC core (runs 2.418, 2.288, 2.229, 2.496, 2.278), so phone-core estimates are `PC × 4.335 / 2.288`, not device measurements. Latency is descriptor pipeline latency, not the musical pre-delay or first reflection.

| Module | Max controls | PC core % | Phone-core estimate % | Latency frames | 60 s silence after loud input | Tail CPU, PC % median / max |
|---|---|---:|---:|---:|---|---:|
| Space (`jpverb`) | decay 30 s, size 3 | 1.813 | 3.435 | 0 | finite; 0 subnormals | 1.745 / 2.420 |
| Zita | low/mid RT60 15 s | 0.405 | 0.767 | 0 | finite; 0 subnormals | 0.427 / 0.843 |
| Room (our 8-line FDN) | decay 30 s, size 2 | 0.524 | 0.993 | 0 | finite; 0 subnormals | 0.573 / 0.673 |
| Greyhole (RV0 spike) | decay 30 s, size 3 | 1.489 | 2.821 | 0 | finite; 0 subnormals | 1.475 / 1.676 |
| Dattorro (RV0 spike) | decay 30 s; fixed tank | 0.151 | 0.286 | 0 | finite; 0 subnormals | 0.189 / 0.331 |
| fdnrev0 (RV0 spike) | decay 30 s, size 3 | 1.339 | 2.537 | 0 | finite; 0 subnormals | 1.378 / 1.567 |
| Supermassive | symbol unavailable in bundled Faust 0.18.5 | — | — | — | **blocked, not substituted** | — |

The 60-second figures are full tail-program cost, not isolated-module CPU; their small maxima show no denormal-related CPU spike on this PC. The optional parameters added to `measure.ts` only supply non-default controls for this bench; no existing module descriptor holds a PC CPU number.

**Auditions.** `auditions/rv0-report.md` (git-ignored) lists 26 float 48 kHz WAVs: a four-bar 145 BPM kick + rolling Psy Bass + FM Wide lead loop, plus one lead stab with a dry two-bar reference tail. Every effect is wet=1 on the lead send at exactly −12 dB; a transparent post-return Utility gain matches the isolated wet return to Zita within 0.2 LU. No peak normalisation was applied. Mix LUFS is integrated mono BS.1770; RT60 is the wet tail's −5 to −35 dB regression; correlation is whole-tail L/R Pearson.

| Source / setting | Reverb | File | Mix LUFS | RT60 est. s | Tail L/R corr |
|---|---|---|---:|---:|---:|
| Loop bypass | dry | `rv0-loop-bypass.wav` | −13.3 | — | 0.816 |
| Loop / short | Zita | `rv0-loop-short-zita.wav` | −13.4 | 1.3 | −0.312 |
| Loop / short | Space | `rv0-loop-short-space.wav` | −13.4 | 2.0 | −0.001 |
| Loop / short | Room | `rv0-loop-short-room.wav` | −13.4 | 1.2 | 0.027 |
| Loop / short | Greyhole | `rv0-loop-short-rv-greyhole.wav` | −13.5 | 5.6 | −0.214 |
| Loop / short | Dattorro | `rv0-loop-short-rv-dattorro.wav` | −13.4 | 1.1 | 0.889 |
| Loop / short | fdnrev0 | `rv0-loop-short-rv-fdnrev0.wav` | −13.5 | 1.3 | 0.059 |
| Loop / big | Zita | `rv0-loop-big-zita.wav` | −13.4 | 7.8 | −0.361 |
| Loop / big | Space | `rv0-loop-big-space.wav` | −13.4 | 13.5 | 0.054 |
| Loop / big | Room | `rv0-loop-big-room.wav` | −13.4 | 7.1 | −0.027 |
| Loop / big | Greyhole | `rv0-loop-big-rv-greyhole.wav` | −13.4 | 14.3 | 0.092 |
| Loop / big | Dattorro | `rv0-loop-big-rv-dattorro.wav` | −13.4 | 8.2 | 0.329 |
| Loop / big | fdnrev0 | `rv0-loop-big-rv-fdnrev0.wav` | −13.5 | 6.6 | −0.241 |
| Stab bypass | dry | `rv0-stab-bypass.wav` | −24.1 | — | 0.255 |
| Stab / short | Zita | `rv0-stab-short-zita.wav` | −23.7 | 1.3 | −0.512 |
| Stab / short | Space | `rv0-stab-short-space.wav` | −23.9 | 2.1 | −0.091 |
| Stab / short | Room | `rv0-stab-short-room.wav` | −23.9 | 1.1 | −0.026 |
| Stab / short | Greyhole | `rv0-stab-short-rv-greyhole.wav` | −23.9 | 1.6 | −0.018 |
| Stab / short | Dattorro | `rv0-stab-short-rv-dattorro.wav` | −24.0 | 1.2 | 0.957 |
| Stab / short | fdnrev0 | `rv0-stab-short-rv-fdnrev0.wav` | −24.1 | 1.3 | 0.014 |
| Stab / big | Zita | `rv0-stab-big-zita.wav` | −28.2 | 7.9 | −0.302 |
| Stab / big | Space | `rv0-stab-big-space.wav` | −31.0 | 12.4 | 0.021 |
| Stab / big | Room | `rv0-stab-big-room.wav` | −28.1 | 7.3 | −0.189 |
| Stab / big | Greyhole | `rv0-stab-big-rv-greyhole.wav` | −28.5 | 11.6 | 0.341 |
| Stab / big | Dattorro | `rv0-stab-big-rv-dattorro.wav` | −28.1 | 8.1 | 0.589 |
| Stab / big | fdnrev0 | `rv0-stab-big-rv-fdnrev0.wav` | −27.7 | 6.7 | −0.222 |

**Character from the numbers, not an unclaimed listening test.** Envelope spread over the first 40 dB is the density proxy (lower = more even build-up), max-to-median tail spectral-bin ratio is a metallic-ringing flag, correlation drift is a modulation/chorus proxy only, and a less-negative 30–160 Hz share means more mud.

- **Zita** calibrates the requested 1.2 / 8 s closely, costs 0.767 phone-core estimate, and decorrelates strongly (−0.51 to −0.30 on stabs). Its 88–105 dB spectral-peak flags leave modal risk, so it is a calibration reference rather than RV1's sonic finish.
- **Space/jpverb** has the lowest ringing flags (72–87 dB), near-zero correlation, and lush tails, but overshoots both decay controls (about 2.0 / 12.4–13.5 s), needs +12 to +19 dB matching trim, and costs 3.435%: it is above RV1's CPU bar.
- **Room** reaches the decay targets and decorrelates, but has the highest ringing flags (103–115 dB) and the muddiest big stab/loop share (about −52.8 / −52.6 dB). Those are the explicit weaknesses RV1 must remove.
- **Greyhole** has smooth-looking loop tails (26–27 dB spread) and good decorrelation in short loop mode, but its source-dependent feedback/diffuser behaviour remains poorly calibrated: 5.6 s loop versus 1.6 s stab at the same short setting, 14.3 / 11.6 s big. Its correlation drift (0.21–0.42) says the 0.2 Hz modulation moves stereo character; only the owner's ear can call that chorus good or bad.
- **Dattorro** is exceptionally cheap (0.286%), hits the nominal times after calibration, and keeps low share low in short mode (−70 to −71 dB), but its 0.59–0.96 stab correlation is a narrow plate, not 3D space. Its 83–102 dB peaks and modest 0.12–0.17 correlation drift are a compact plate reference.
- **fdnrev0** gives 1.3 s short and 6.6–6.7 s big, with strong stereo decorrelation (−0.24 to +0.06 except the short stab at +0.014), inexpensive 2.537% estimated CPU, and low spectral peaks at big size (72–85 dB). Its tail is less even than Greyhole (30–34 dB spread) and it still lacks ERs and carefully controlled modulation, but it is the closest permissive library-FDN comparator.

**The RV1 bar.** At short and big presets RV1 must reach 1.2 and 8 s within roughly 20%, remain below 3% estimated phone-core cost, stay finite with no subnormals or 60-second tail CPU spike, and keep whole-tail correlation below 0.2 (avoiding Dattorro's centred plate). It must beat Room's 103–115 dB modal flags and about −52.6 dB big-tail mud while retaining only motion the product owner hears as useful, not chorus. Start from `packages/synth-dsp/dsp/room.dsp`'s own 8-line FDN, input diffusion and separated stereo taps—not Greyhole or GPL reference code—then add the planned Householder mixing, per-band decay, better diffusers and slow random delay modulation; Room is our own code and its library helpers are permissive STK-4.3.

**Where the spikes live now (coordinator, at merge):** the three spike sources and the bench and audition scripts are kept in `packages/synth-dsp/spikes/rv0/`, outside the build, so no test reverb reaches an effect list, the Copilot catalogue or the licence audit (nothing filtered the `spike` flag). To measure them again, copy a `.dsp` into `dsp/` in a scratch clone. RV1 builds from `room.dsp`.

## 75. RV1: Space 3D MVP meets the numerical RV0 bar (2026-10-12)

**Implementation.** `packages/synth-dsp/dsp/space3d.dsp` is our own Room-derived eight-line FDN, version 0.1.0. Its nominal 48 kHz lengths are mutually prime (1493, 1759, 1999, 2357, 2693, 3083, 3469, 3911 samples). Four input allpasses precede it. Each loop has an allpass fractional delay and a complementary first-order crossover shelf, with DC/Nyquist gains `exp(-3 ln(10) (length + 1) / (SR × decay × band_multiplier))`. The extra sample accounts for Faust's feedback operator. Filter warps and decay gains are computed at control rate and then glided. Eight independent deterministic random clocks/targets are twice smoothed; the input diffusers reuse four of those trajectories at one eighth of the tank excursion. This reduced CPU without reducing the number of independent tank motions. Wet high/low cuts, mid/side width and a low-frequency side high-pass finish the output. `mono_low` is a crossover, with progressive side attenuation below it, rather than a brick-wall mono switch.

Freeze uses a finite 50 ms ramp to exact unity loop gains and zero tank input. It also holds the tank read heads/random state/size, so moving fractional allpasses do not pump a frozen tail. Input is muted both before pre-delay and at tank entry: queued pre-delay/diffuser audio cannot feed freeze. Duck is a stereo dry-peak follower with 5 ms attack and glided release, applied to the wet output; the tank keeps filling while a lead plays. Feedback and wet output have an inaudible `1e-25` silence floor in addition to `-ftz 2`; the dry path bypasses that floor. An initial fast-decay safety test found subnormal final outputs despite `-ftz 2`, which is why the explicit floor remains.

**Matrix A/B.** Normalised Hadamard won over Householder with otherwise identical final controls/taps/diffusers. On the short loop, Hadamard gave 75.7 dB ringing flag / 29.1 dB envelope spread / 0.138 correlation drift, versus Householder's 81.6 / 34.2 / 0.246. Short-stab absolute correlation was 0.114 versus 0.201. Hadamard's short-stab flag is slightly worse (92.2 versus 89.2 dB), but both beat Room, and Hadamard's big-stab flag is better (85.8 versus 87.9). Householder measured 1.245% PC core; Hadamard 1.283%, so Hadamard's better short-loop behaviour costs about 0.076 phone-core percentage points. This is a measured choice, not a claim of universal superiority.

**Same RV0 method and sources.** `scripts/audition-rv1.ts` uses the four-bar 145 BPM Kick + rolling Psy Bass + FM Wide lead and the single FM lead stab. Only the lead is sent, at exactly −12 dB, with `wet=1`; a Utility after the return matches isolated wet BS.1770 mono loudness to Zita, with a 0.5 LU gate. Space 3D matches all four cases to 0.1 LU or better. RT60 is the wet mono tail's −5 to −35 dB regression; envelope spread uses its first 40 dB; ringing is max/median tail spectral-bin power; mud is the 30–160 Hz power share; correlation is whole-tail L/R Pearson. Lower ringing and more-negative mud are better. Baseline CPU figures in this comparison are §74's phone estimates; Space 3D's is the new calibrated estimate below. The other columns are reproduced by the RV1 script with RV0's baseline controls.

| Source / preset | Module | RT60 s | Ringing flag dB | Mud share dB | Tail L/R corr | Envelope spread dB | Phone CPU % |
|---|---|---:|---:|---:|---:|---:|---:|
| Loop / short | Room | 1.18 | 115.4 | −61.2 | 0.027 | 32.8 | 0.993 |
| Loop / short | Zita | 1.29 | 104.8 | −63.4 | −0.312 | 28.3 | 0.767 |
| Loop / short | Space | 2.04 | 82.4 | −61.6 | −0.001 | 29.3 | 3.435 |
| Loop / short | **Space 3D** | **1.28** | **75.7** | **−77.1** | **0.152** | **29.1** | **2.581** |
| Stab / short | Room | 1.12 | 109.1 | −59.1 | −0.026 | 33.4 | 0.993 |
| Stab / short | Zita | 1.27 | 98.1 | −63.2 | −0.512 | 33.1 | 0.767 |
| Stab / short | Space | 2.06 | 86.6 | −58.9 | −0.091 | 31.9 | 3.435 |
| Stab / short | **Space 3D** | **1.16** | **92.2** | **−69.0** | **−0.114** | **35.1** | **2.581** |
| Loop / big | Room | 7.09 | 109.1 | −52.6 | −0.027 | 31.8 | 0.993 |
| Loop / big | Zita | 7.76 | 87.9 | −56.3 | −0.361 | 31.9 | 0.767 |
| Loop / big | Space | 13.48 | 72.2 | −57.4 | 0.054 | 32.0 | 3.435 |
| Loop / big | **Space 3D** | **7.24** | **68.6** | **−63.8** | **−0.001** | **31.2** | **2.581** |
| Stab / big | Room | 7.34 | 103.1 | −52.8 | −0.189 | 32.0 | 0.993 |
| Stab / big | Zita | 7.88 | 94.7 | −58.4 | −0.302 | 32.9 | 0.767 |
| Stab / big | Space | 12.45 | 84.4 | −57.9 | 0.021 | 30.2 | 3.435 |
| Stab / big | **Space 3D** | **7.36** | **85.8** | **−65.3** | **−0.172** | **33.4** | **2.581** |

**CPU.** `scripts/bench-rv1.ts` uses `measure.ts`: 48 kHz, 128 frames, held Psy Bass + effect minus that note alone, five alternating 20 s runs after a 2 s warm-up. Space 3D uses maximum decay 30 s, size 2, both band multipliers 2, depth 1, rate 3 and pre-delay 500 ms. Pro EQ PC median **2.155%** (runs 2.155, 2.163, 2.170, 2.153, 2.135); Space 3D median **1.283%** (1.281, 1.273, 1.294, 1.297, 1.283). Its descriptor stores **1.283 × 4.335 / 2.155 = 2.581%**, with all runs converted to phone units. Every other descriptor was restored byte-for-byte after the full DSP build. No descriptor contains a new PC CPU number.

| Same-session module | PC core % | Phone estimate % | 60 s tail | Tail-program PC % median / max |
|---|---:|---:|---|---:|
| Room | 0.512 | 1.030 | finite; zero subnormals | 0.559 / 0.937 |
| Zita | 0.382 | 0.768 | finite; zero subnormals | 0.431 / 0.816 |
| Space | 1.688 | 3.396 | finite; zero subnormals | 1.726 / 2.253 |
| Space 3D | 1.283 | 2.581 | finite; zero subnormals | 1.353 / 1.449 |

The Space 3D 60 s tail costs stay within 7.1% of their median: no denormal CPU spike on this PC. These tail figures include the source/engine and sample scan, not isolated effect CPU. `count-imports.ts space3d` finds four tan, eighteen exp and one pow calls per 128-frame block, none at audio rate. There is no sine or cosine import. The compiled dependency closure is permissive STK-4.3 plus the Faust compiled-code exception; the original tank calls no library reverb. Sellable licence audit passes.

**RV1 bar:** short target range 0.96–1.44 s: **pass** (1.28 loop / 1.16 stab); big range 6.4–9.6 s: **pass** (7.24 / 7.36). CPU <3%: **pass**, with 0.419 percentage points of estimated headroom. Finite / no subnormals / no 60 s tail CPU spike: **pass**. Even the stricter **absolute** whole-tail correlation <0.2: **pass**, maximum 0.172. Ringing beats Room in every case by 16.9–40.5 dB: **pass**. Mud beats Room in every case by 9.9–15.9 dB (big cases by 11.2 / 12.5 dB): **pass**. Loudness match ≤0.5 LU: **pass**. Useful motion without audible chorus: **unverified until the owner's ear**. The envelope spread is worse than Room on both stabs, so the figures do not justify claiming every density measure improved.

**Integration and evidence.** Five generated presets: Short room, Plate-like, Big psy space, Huge FX tail and Ducked lead space. The AutoFace map places all 19 musical controls; `bpm` alone is hidden and is now host-written on song start/seek/tempo changes. Space 3D is also registered in the return selector, decay/range and parameter-swap tables; general insert/add-effect catalogues discover its descriptor. Eight offline tests cover exact dry bypass (including tiny dry samples), 60 s bounded/finite/non-subnormal extremes, freeze energy/input rejection and both switch transients, decay/size direction, independent band decays, duck/recovery, mono/width and host tempo. With equal band multipliers, size preserves calibrated T60 while spacing arrivals; with unequal multipliers it lengthens the blended crossover tail. Tests assert these relative contracts, not measured CPU or fixed levels.

`auditions/` contains twenty git-ignored float stereo 48 kHz WAVs: sixteen effect comparisons (including Space), two bypasses and the freeze/duck demos. All return comparisons match Zita's wet loudness; both demos are −13.4 mix LUFS, like the big-loop reference. Demos retain its return trim so rematching the ducked wet cannot conceal duck's reduction. Freeze engages on bar 3 at 3.310 s and releases at 10.621 s. The comparison index/measurements are `auditions/rv1-report.md`, `rv1-metrics.json`, `rv1-demos.json` and `rv1-cpu.json`. Render files are safe to listen to; browser/product listening checks were not run. No server is left running.

**Gates.** `npm run typecheck`, full `npm run build -w packages/synth-dsp`, `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts` (also the focused return swap/mixer tests), `npm run build`, and `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable` pass. No whole-suite run, browser, spending, commit or push. Proposed commits belong in the worker's final report.


## 76. Desk SAG identities and bridge state (2026-10-12, worker branch)

SAG joins the desk registry and shipped module specs to the face layout maps in one deterministic JSON declaration. It records ranges, choices, capability and plate placement; it deliberately contains no predicted rectangles or song-instance lists. Live rows measure the identity-bearing interactive element, retain duplicate presentations of the same parameter, and distinguish drawn from visible so an off-screen control cannot escape the geometry gate by being marked invisible. The geometry gate has synthetic tests for unknown ids, zero size, off-screen rectangles and sub-20px hit boxes. Its real Chrome sweep is unverified here.

A stateful detail matters: a new ParamBridge for each agent request loses a face's local automation arming. The host now lends SAG its mounted bridge with an agent view that captures provenance at gesture begin/menu run. The same bridge supplies the face, the act and subsequent automation gestures. A focused test arms through `ui.act`'s menu path, sets the parameter through the same live seam, verifies the arm survives, and checks exactly one agent envelope. Source and mixer adapters use their existing command planners and balance preview/touch on commit or cancel. Browser/audio behavior and complete ancillary-control adoption remain unverified/open; no DSP, CPU descriptors, synth schemas, command definitions or validators changed.


The repeated focused gate exposed a test-isolation issue: the PID-named temporary data folder could be reused between runs here. Kit creation then returned 409 instead of 201, and a first pack-use returned the cached 200 instead of 201. Vitest now allocates its data folder with `mkdtempSync` per run, keeping the existing zero-spending budget and serial test-file policy. Existing temporary folders and user data were not removed.

## 77. SG0: deterministic DAW facts and the scope of static acceptance (2026-10-12)

The SG0 worker builds the surface graph through the existing Node module and
factory-library loaders, the command catalogue, Copilot op flags and numbered
LABS sections. The core has strict declaration, schema validation, six ordered
integrity checks, canonical JSON, an in-memory Unicode FTS5 index, weighted RRF,
and evidence/citation gate contracts. This is implemented and structurally
tested; retrieval quality and a grounded Copilot are not established by SG0.

**Static acceptance has conditions.** `validateProposal` restricts inserted and
branched modules to effects/utilities. Remove/move category restrictions apply
inside the instrument patch, rather than universally. A non-null sidechain key
requires an input with role `key`; clearing a key requires none. Editable and
cablable parameter caps are separate facts. The graph records those conditions;
fixtures exercise the real `propose()` validator with an injected JSON reply,
without running a model. Song ownership, module versions, ranges, structural
data and cycles remain runtime validation responsibilities.

**Stable provenance needs a projection.** Module, parameter and port hashes
cover the shared loader's semantic facts, without raw descriptor CPU or clock
fields. LABS hashes cover exact section text and inclusive source lines. Preset
and Sound nodes keep id/name and the module relationship only. Integrity reads
all graph facts; retrieval reads admitted facts. LABS and operations without a
static category relation are legitimate orphan warnings until findings attach.

## 79. SG2: retrieval receipts and evidence before chat (2026-10-12, worker branch)

Reviewed findings enter the graph with their exact quote-line hash and
admission. Candidate and rejected records remain inspectable, but the Copilot
retrieves and packs admitted records only. Missing about ids fail declaration;
changed quote ranges or hashes produce `stale_evidence` errors.

Retrieval combines whole names/ids (including song tracks and their modules),
in-memory FTS5 over names/summaries/tags/claims, and one-hop incident neighbours
on traversable admitted edges through glassbox RRF. Section bodies do not
become evidence. Song instances exist only in a request overlay; their plugin
and parameter identities match SAG's mint without a web import.

Packing estimates characters / 3 and records each prompt part, packed ids and
dropped ids. Only touched track details and a list of other track identities
are sent; module parameter contracts are editable, with cablable recorded
separately. Claims retain status and `verified_here`; admission does not mean
they were verified on this machine. A request without an exact anchor needs
0.7 lexical coverage; otherwise the Copilot returns clarification candidates
before injected chat can run. SG3 still owns command-derived citations and
SG5 still owns real tokenizer measurements and live retrieval-quality evals.

**Source access limit, then checked.** The worker's sandbox had no network, so the toolkit, strict-declare and declared-core contracts were written from the brief (credit in `packages/glassbox/NOTICE`). The coordinator then read `NLKE_kg_toolkit/kg_toolkit/integrity.py` through `gh`: the same six checks in the same order (dangling, undeclared types, endpoint types, cycles as errors; orphans, self-loops as warnings), issues grouped by check in that order. Only the check names are shortened (`dangling_edges` → `dangling`, `orphan_nodes` → `orphans`).

## 78. SG4: SAG joins declared graph facts; focus is transport context (2026-10-12)

The Node surface extractor reads `apps/web/public/sag-surface.json` as data and
joins parameters to module plates. SAG words become retrieval aliases; source
hashes include the complete SAG bytes so even declaration metadata changes
invalidate the committed graph. No web runtime code enters the synth package.
The agreement test uses SAG's geometry fixture addresses for every module and
checks parameters, windows, commands and ancillary identity families against
`knownIdentity`. Ancillary controls resolve to their containing window or module.

Context is optional, strictly bounded transport data. `contextSeeds` is pure;
live plugin instance nodes carry an exact SAG window identity and an admitted
`instance_of` edge to their static module. Static window type ids alone contain
no song address and therefore cannot identify a module. The desk currently sends
those type ids as requested. The route forwards context at the proposal seam;
SG2's coordinator must connect retrieval on merge. Context changing model output
and real browser behavior remain unverified in this lane.

## 80. Terra review hardening: agent mounts and lazy evidence (2026-10-12, worker branch)

Agent window opening now requires an explicit audited allowlist. The Designer is refused before mount, including its window command, because its model-discovery GET reaches Google. Audited studio/static reads remain local (plugin presets, Sounds, peaks, kits, descriptors, versions and loopback model health); the mount audit is in `docs/reviews/terra-fixes-2026-10-12.md`. Newly built windows must choose an allow/refuse policy.

Named track level/volume/fader/pan/mute/solo words deliberately prefer mixer controls. Equal best scores remain an ambiguity with candidate identities, and word actions refuse to mutate until a single best identity exists. Explicit module names and exact ids still reach internal synth parameters.

LABS graph nodes retain section/title, inclusive lines and the exact section hash, without prose. Excerpts are read afresh and hash-checked before use; packing verifies a finding's quoted range and its enclosing source. Changes or missing evidence raise `stale_evidence`. Runtime graph declaration checks all node/edge field shapes before canonicalisation, including string tags and plain-object extras. Director history caps require positive safe integers and timers are scheduled only for retained, open journeys. Validation and remaining limits are recorded in the worker report; no audible behavior changed.

## 81. SG3: derived citations withhold ungrounded edits (2026-10-12, worker branch)

Copilot citations come from parsed commands, never from model text. Each command
gets sorted, deduplicated graph identities for its operation, modules, parameter
names, role-resolved ports and song owners/nodes. Sequential snapshots retain
new buses/nodes and removed nodes within an envelope. The host validates first,
then checks those identities against admitted overlay facts and the packing
receipt. Invented identities receive at most one repair naming the missing
facts in plain words; a remaining failure carries the rejected preview. Known
but unpacked static contracts are withheld immediately. Only song-derived
track and node identities are exempt from packing; static parameter and port
contracts are not exempt.

The answer envelope also accepts `noop` with a fixed reason code. Host rule
refusals carry stable finding ids, including the LABS §71 backwards-sidechain
finding. The supplied JSON grammar keeps its existing top-level union for both
providers. `studio surface relocate` moves finding evidence only when its exact
quote occurs uniquely; missing/ambiguous quotes are reported without guesses.

Operation packing needed one additional declared join: a module's category
can supply the admitted `accepts` operations (Pro Filter -> effect -> add_insert).
Static acceptance tests now call the actual validator directly: being legal is
separate from having enough packed evidence to offer a preview. Strip cable
parameter contracts currently have no graph nodes; those edits fail closed.
Saved presets also fail closed when their identities are not packed. This lane
cannot change the packer. These are coverage limits, not verified model-quality
claims. Validation uses injected chat only; no live model, browser or audio run.

## 82. Glassbox: inspection can describe evidence that retrieval refuses (2026-10-12, worker branch)

The Glassbox desk window reads local GET routes for search, a node and integrity. Search uses the same strict graph loader and retrieval as the Copilot, including exact/text/one-hop/context signals and rank. Song overlays include track nodes as well as installed module and parameter nodes; the UI can open those ephemeral identities through the song-aware node route without saving graph facts into the song.

The strict loader rejects stale source hashes before it returns a graph. An inspector needs to describe that failure, so the node and integrity routes may read the committed artifact for inspection after a strict-load failure. LABS excerpts are verified afresh; findings verify their quote range and enclosing source. Failed verification returns `stale: true` without an excerpt. This inspection fallback never enters search or the Copilot's evidence path.

Status is encoded with the approved five shapes, alongside words. Candidate edges remain hidden by default and show a dashed mark with their recorded confidence when requested; inspection does not invent a confidence score. The SVG uses fixed elliptical arcs grouped by edge type. No audio, DSP, engine controls, song schemas or command contracts changed. Focused gates and coordinator checks are recorded in `docs/reviews/sgui-a-report.md`.

## 83. FX2 Psy FX step sequencer: deterministic lanes and held-note edits (2026-10-12, worker branch)

`psyfx` v0.2.0 keeps its pattern in `state.data.seq`: 16–64 steps, five beat rates, swing up to 0.75, pitch/filter/gate/FX/probability lanes. `engine/psyfxseq.ts` parses defaults, clamps finite numbers, pads missing steps with rests, and falls back to a silent pattern on malformed data. Saved real parameters `seq_steps`, `seq_rate`, `seq_swing` override the data's timing; the bridge's complete-pattern `seq` action writes both representations in one command envelope. There is no existing node-data command: it uses the existing channel `update` plus `set_params`, preserving the other node data. `context.seq()` is a frozen, detached view.

**Three matrix sources, preserving IDs 0–4:** source 5 is Seq Pitch (semitones / 48, so amount 1 into pitch gives the lane's exact −24…24 st); 6 is Seq Filter (0…1); 7 is Seq FX (0…1). Each can drive any of the eight destinations through any of the four slots. Gate/probability are a separate output gate after the wet chain, so a rest also silences FX tails. The finite 4 ms slew reaches exact zero; the existing 10 ms modulation glide smooths pitch/filter/FX changes. Steps do not retrigger the note-length sweep.

The host compiles the pattern and song clock into the engine program. EngineCore writes hidden, host-owned `seq_value_pitch/filter/fx/gate` after parameter events and bay writes, splitting at rounded step and loop boundaries. Its clock is playback/song time, shared by render-ahead and export; the light live host follows the audible playhead while playing, and its own frame while stopped. Probability hashes the song seed/full node address, the step's onset bar (four quarter-note beats), and the absolute step ordinal. The ordinal distinguishes repeated 16-step 1/32 patterns within one bar; using the onset bar avoids redrawing probability halfway through a step crossing a bar. Swing delays odd ordinals by `swing × stepBeats`, preserving pair length. Fresh at beat 8 equals continuous playback for lane values. DSP oscillator/filter/glide history is intentionally not seek-identical (the same caveat as §33).

Lane/seed edits update the running engine without rebuilding or losing a held FX note. Pattern data is excluded from `structureKey`; RenderAhead and the light host explicitly replace sequencer plans on a song edit. Real timing controls are read from applied DSP parameters, so live/automation/cabled swing is heard. Timing edits reselect the step at the current song position.

**CPU, final same-session A/B:** Node 22 on this x64 PC, 48 kHz, 128-frame blocks, five alternating 20-second held-minus-asleep runs after a two-second warm-up. Baseline WASM/meta comes from `be97ed299500ff4d0b347a64bbc10452ea684e7b`. Four Texture notes stay sounding with all FX at 1; enabled FX2 uses three matrix lanes, swing 0.3 and gates/probabilities at 1. Pro EQ measured **2.243% PC per instance**. Psy FX measured **4.283934% PC per voice before**, **4.456208% after/off**, **4.438009% after/on**. Applying `PC × 4.335 / 2.243` gives **8.279%, 8.612%, 8.577% phone per voice**, respectively; **34.309% phone for four enabled voices**. The descriptor stores the enabled phone estimate and converted runs, never raw PC CPU. The prior shipped descriptor was 8.369% per voice (§73); do not compare it directly with a different-session PC ratio. The small on/off reversal is timing noise, not evidence that sequencing saves CPU. The inherited FX1 CPU budget remains missed. Held-minus-asleep includes the DSP cost; host work common to both programs cancels, as in the DAW's standard method.

Reproduce: extract the baseline's `apps/web/public/wam/psyfx/{dsp-module.wasm,dsp-meta.json}` into a scratch directory, then run `node --import tsx packages/synth-dsp/scripts/audition-psyfxseq.ts --cpu --baseline-dir <directory>`. Raw runs are in ignored `auditions/psyfxseq-cpu.json`. Soloed offline A/B files are `auditions/psyfxseq-on.wav` and `auditions/psyfxseq-off.wav` (3.510 s, stereo float/48 kHz, eight beats at 145 BPM), peak −20.17 and −19.41 dBFS. These are for listening, not pinned measurements.

The new 16-step audio golden was deliberately created with `UPDATE_GOLDENS=1`; its SHA-256 matches chunks 37/100/128/4096. Focused tests verify normal finite output, exact rest/probability-zero silence after the slew, all three sources in all four slots, bounded held-note step discontinuities, tempo/loop/export offset handling, live playback at a rest and loop wrap, held-note preservation during a lane edit, parser clamps/defaults, seeded probability and one-step bridge undo/redo. Human listening and the FX3 face remain coordinator checks; no browser or persistent server was started in this worker.

## 84. SG5: evaluation scaffolding cannot establish model quality (2026-10-12, worker branch)

The harness separates model-free retrieval/evidence/packing assertions from
live proposals. Five coordinator-written queries cover the result shapes;
none is independent user evidence. Qualification requires at least 20 distinct
independent user-written requests, passing expectations and no degraded
component. A model without observed responses, or one that fails even once,
prevents qualification. Token usage is taken from provider replies, with null
when absent; character estimates are not tokenizer measurements.

The naive variant restores the pre-SG2 likely-module details and whole module
list through the injected chat seam. Both variants retain current host gates,
so this compares prompts, not legacy ungated behavior. Frozen song fixtures
are copied in memory and never applied or saved as songs. Cloud evaluation
confirms the prices-table estimate for two rounds before chat, checks the daily
budget, and retains the provider's per-call reservation. Tests inject every chat;
no live run or spend was made. Model quality and live A/B are NOT_ESTABLISHED.

## 85. FIXB: SAG opening must observe the rendered identity (2026-10-12, worker branch)

Workspace opening is synchronous, but a store mutation is not proof that React has drawn the window. SAG previously retried only face/Glassbox-control identities; ordinary `w:` titlebars received a short frame wait and the reply unconditionally said `ok: true`, even with `drawn: false`. Window identities now join the bounded retry, including background-tab timer fallback, and missing titlebars return an explicit deadline failure. Consent and song identity are checked again after the final wait. Agent actions propagate that failure rather than proceeding.

Overlay display names use distinct track/module/parameter parts, with case-insensitive adjacent-word cleanup shared with retrieval. This changes display names only; song data, SAG identities and graph relationships are preserved. Focused fake-document tests exercise new and restored single-instance windows plus separate per-target Plugin windows; surface tests exercise deterministic overlays and module-named tracks.

## 86. WT3: a native route's display must read the voice, not its parameter target (2026-10-12, worker branch)

The Wavetable face uses the generated or decoded raw frames through an optional read-only table bridge, cached per reference. The table action accepts a stable string (`factory:<id>` / `asset:<id>`) as well as the existing `{ kind, id }` reference and remains one command envelope. Tabs declare their panel ports and read the bridge's modulation state, including native slots; their cable marks do not inspect the DOM. Each panel is a fixed 236 px well, with hidden controls mounted for port discovery and parameter reveal.

Native Wavetable `param()` returns the saved target, which cannot show its internal matrix. A separate `appliedParam()` reads voice 0 (oscillator Position includes its smoothing), and EngineCore's `appliedValue()` uses it. Base reads for the patch bay keep their existing contract. The adapter polls native matrix destinations as well as song cables. Regression checks compare observed/unobserved audio buffers exactly and verify the saved target stays fixed while the applied frame moves. Runtime bundles were regenerated. No descriptor CPU value or audio algorithm changed.

Static wave previews follow the engine's bend, sync, PWM and mirror phases; Quantise steps the table position rather than the waveform amplitude. FM is frequency modulation driven by the other oscillator and a played note, including a delayed reverse path. The raw-frame contract cannot supply its actual post-FM cycle, so the face shows the dashed raw frame and a plain hint rather than inventing a phase-warp curve. Browser/live read-back timing, sharpness and audition sound remain for the coordinator at 100 % and 200 %. Details and gate results: `docs/reviews/wt3-face-report.md`.

## 87. Keys gate: transport acceptance does not prove the worklet (2026-10-12, worker branch)

The gate uses fresh note journey IDs and exact input pitches, rather than accepting the SAG command journey or an earlier note. A successful `transport` stage can coexist with an unarmed or stalled worklet; all stages through `worklet` must report, and worklet must be verified true. The director's master output remains informational: even a silent sample instrument can pass the path contract. Silence is recorded as the JSON-safe string `-Infinity`, unavailable levels as null. Stopped light mode and playing shared monitoring are checked separately against director live state. The declared module inventory supplies instruments; drawn SAG rows supply strip pitches, avoiding a second hand-maintained octave map. Browser/audio behavior is unverified here; only pure fixtures and typechecks were run.

## 88. AL2: local identity evidence, content aliases and excerpt offsets (2026-10-12, worker clone)

Chromaprint's ffmpeg `-fp_format raw` output is binary little-endian uint32 words, rather than fpcalc's comma-separated text. The code hashes those words with SHA-256 and compares bit-error rate over an alignment with at least 80% of the shorter fingerprint. Exact lookup uses a 0.92 similarity threshold, similar full-take duration and varied chroma; silence and steady single tones cannot prove identity. The system ffmpeg here is GPL-enabled, recorded honestly in provenance as a separate process; no Chromaprint code/library or new dependency is linked or shipped.

Our own landmark extractor uses mono 11,025 Hz, Hann FFT 512, hop 256 (23.220 ms/frame), local time/frequency maxima, at most five peaks per quarter second and four forward pairs per anchor. The SQLite inverted table stores numeric recording ids rather than repeating 64-byte content hashes in every landmark row. One-frame frequency/delta tolerance and unique query-landmark votes are collected around an offset; recognition requires at least 20 aligned hits, eight different hashes, two seconds of evidence and a 0.12 aligned share. Confidence is a measured evidence fraction, not a probability. Full audio is streamed, with only a rolling spectrogram in memory; peaks/hashes are retained for indexing.

Content is indexed once, with an alias for each asset or in-place reference. The migration is additive; writes are transactional. Failed ingest fingerprinting marks the saved asset for backfill instead of throwing into a paid generation's retry loop. Backfill skips completed content, retries failures and stores each success independently. Generated takes cache only flags and a matched-source count; matching asset ids are not written into metadata, where the library reference walker would mistake them for dependencies. Listen reports query the current index, exclude the source asset and retain optional `listen.identify/v1` evidence separately from measured loudness/musical fields.

Measured on this PC, using `node --import tsx packages/analysis/scripts/bench-fingerprint.ts` in fresh throwaway data: **0.2353 s per minute** for a 60 s own-FM engine render (0.1902 s fingerprint extraction/storage), 4,773 pairs, **122,880 added database bytes**, or **7,372,800 bytes per hour** by linear extrapolation including both SQLite indexes and page allocation. Cached indexing took 0.0227 s. A 6 s, −6 dB, 4 kHz low-pass excerpt queried in 0.1207 s and returned 5.13161 s for its known 5.137 s offset (within one frame), with aligned share 0.7193. These are measurements, not test constants or guarantees for other material/libraries.

Fixtures are our own offline FM synth renders, an unrelated seeded sequence, an MP3 re-encode, a 9 ms trim, a −6 dB excerpt and its mild low-pass variant. Focused tests cover correct identity/offset, unrelated rejection, content alias idempotence, backfill interruption/retry, provenance, copy flags and CLI/MCP contracts. No cloud call, network, user-data access, browser or persistent server was used. Coordinator review/merge and real-library threshold calibration remain.


## 89. FX3: the sweep glass must draw the DSP's curve (2026-10-12, worker branch)

Psy FX's approved compact face is implemented in `packages/plugin-ui/src/instruments/psyfx/`. The glass draws Faust's rational `pfx_curve`: `t / max(0.05, 1 + bend * 0.95 * (t - 1))`. The mockup's power curve is illustrative. Cutoff interpolates actual Hz in the DSP, then the face places that value on a logarithmic display axis; interpolating logarithmic endpoints would describe another sound. Downlifter reverses only untouched default endpoint pairs, and Texture traverses the curve forward and back. Applied endpoints/bend draw a separate patina trace; saved values are never overwritten.

The step painter owns a detached draft and interpolates skipped cells, dispatching one complete-pattern `seq` action on release. Escape, pointer cancellation, a lane change and unmount discard the draft. Effective timing is parsed again after numeric parameter overrides so extending to 32/64 steps pads Chance with 1 and Gate with 0, as FX2 does. The mock bridge now exposes frozen sequence context and records sequence actions. A read-only optional host-tempo context drives the held-key audition display; it does not schedule audio. The five deck tabs share 350 px, with all controls mounted for port discovery and parameter reveal. The output rail stays visible.

No DSP, descriptor CPU, schema, command or validator changed. Browser, detached-window sharpness and listening checks are the coordinator's; see `docs/workers/reports/fx3-face.md`.


## 90. FX optimisation: remove Psy FX's four zero-weight phaser stages (2026-10-12, worker branch)

Psy FX requests eight stages in each of its three phasers (the filter-bank mode and the two stereo FX sides), but FX0's variable-stage kernel computes twelve. Stages 9–12 have identically zero weights for this caller. `psyfx.lib` now provides a fixed-eight-stage kernel with the original first-eight arithmetic, coefficient warps, phase and feedback. FX0's library, all live wet/filter states, parameter IDs and factory Sounds remain unchanged. Source: `packages/synth-dsp/dsp/psyfx.lib:45`; callers: `packages/synth-dsp/dsp/psyfx.dsp:162` and `:165`.

**Same-session CPU:** Node 22, Ryzen 7 5800XT, 48 kHz, 128-frame EngineCore blocks; four held Texture notes minus asleep / 4, five alternating 20 s runs after 2 s warm-up, with before/after order reversed on alternate pairs. `measure.ts` measured Pro EQ at **2.280% PC per instance**, runs 2.375/2.282/2.280/2.275/2.275. All-FX/off Psy FX: **4.464198% → 3.806872% PC/voice**. Sequencer on (three matrix lanes, swing 0.3, gates/probabilities at 1): **4.427587% → 3.799231% PC/voice**. `PC × 4.335 / 2.280` gives **8.418% → 7.224% phone/voice**, **33.673% → 28.894% for four voices**, a **14.19% reduction**. Descriptor CPU and runs are converted to phone units; Pro EQ and every other module's descriptors were preserved. These are PC-relative phone estimates, not a fresh phone measurement. The old FX1 aspiration of about 8% for four voices is still exceeded.

**Diagnostic stages:** PC percentages below are per voice. They overlap and must not be summed: sources include their curve/LFO prerequisites, filter is incremental over sounding sources, FX increments are measured against the sounding dry chain. Shares divide these probes by the paired all-FX/off medians 4.464198% / 3.806872%. Small unchanged-stage differences are timing noise, not savings. Component Pro EQ reference: 2.147% PC. Original/after FX1 stage-run references: 2.154% / 2.145% PC. The reliable reduction is the full before/after paired comparison above.

| Stage/probe | Before PC % / voice | After PC % / voice | Before share | After share |
|---|---:|---:|---:|---:|
| Sources (with prerequisites) | 0.607835 | 0.626815 | 13.62% | 16.47% |
| Five per-note curves | 0.150103 | 0.153746 | 3.36% | 4.04% |
| Filter + pre-drive increment | 1.255451 | 1.074707 | 28.12% | 28.23% |
| Two LFOs | 0.154619 | 0.157417 | 3.46% | 4.14% |
| Sequencer DSP gate/values | 0.022287 | 0.021337 | 0.50% | 0.56% |
| Sub + decay/burst prerequisites | 0.232306 | 0.236818 | 5.20% | 6.22% |
| Stereo phaser | 1.360660 | 1.020617 | 30.48% | 26.81% |
| Stereo flanger | 0.066950 | 0.145081 | 1.50% | 3.81% |
| Stereo chorus | 0.211080 | 0.312699 | 4.73% | 8.21% |
| Stereo shifter | 0.065939 | 0.172468 | 1.48% | 4.53% |
| Comb/vox tail: comb | 0.119602 | 0.026650 | 2.68% | 0.70% |
| Comb/vox tail: vox alternative | 0.058390 | 0.076146 | 1.31% | 2.00% |
| Sources/filter/output, whole dry chain | 2.393552 | 1.930070 | 53.62% | 50.70% |


The isolated sequencer gate/values probe is about 0.02% PC/voice; the full optimised on-minus-off paired delta (−0.014596% PC/voice) is below timing resolution and is not a sequencing speedup. The host already computes lane values at step boundaries. `count-imports.ts psyfx` remains **3 pow + 3 tan per 128-frame block; 0 post-init exp; no other tracked JS math calls**. Glide poles use exp only at init; pitch/sweep exponentials stay in WASM.

**Sound:** all 40 FX4 Sounds (complete inserts/modulation, existing solo FX4 phrases), all seven FX1 auditions, both FX2 auditions and the existing `goldens/psyfxseq.json` fixture are **sample-identical** before/after (difference −∞ dB, zero peak delta, matching SHA-256). No goldens were updated. Both extreme-feedback engine 60-second tails and the raw-WASM 60-second tail regressions are finite, normal or exactly zero, with exact final silence. The raw test prevents EngineCore voice retirement from masking bad state. The specialised kernel is also checked against FX0 through live coefficient/feedback edits.

Repeatable scripts: `packages/synth-dsp/scripts/profile-psyfx-opt.ts:32` (paired CPU and optional component probes), `packages/synth-dsp/scripts/verify-psyfx-opt.ts:20` (complete song renders), `packages/synth-dsp/test/psyfx-opt.test.ts:55` (raw tail). The baseline is `a0dba9be74dbd1a09206ef47b2c90911377bc6dd`; full timings, hashes and WAVs are ignored under `auditions/fxopt/`. The DSP build, typecheck and sellable audit pass. Full validation details and the per-Sound difference table are in `packages/synth-dsp/psyfx-opt-report.md`.

## 91. OVERS: a master insert limiter is not a final output guard (2026-10-12, worker clone)

The director's output tap read the actual player output (or the mono monitoring GainNode), after the Worker's complete master chain and post-buffer monitoring gain. It was not an insert meter. Shared notes already enter the channel instrument through `RenderAhead.liveEvent`, before that chain. The saved "Browser checks" song (`song-a69604e3`, revision 96) had `in → limiter (−1 dBFS) → Pro EQ (+7.4 dB at 101 Hz) → out`, then the master strip. That EQ could amplify limited samples. The stopped light engine drops master inserts, including this EQ, which explains the different readings without a note-routing defect.

Offline proof uses `tools/overs/proof.ts`: 64 beats (16 bars at 145 BPM), 48 kHz stereo float WAV, no tail, builtin samples and the shipped Wavetable asset. The shared run drives the actual `RenderAhead.monitor/liveEvent` and `playerQuantum`; MIDI 48 at velocity 127 stays held on the polyphonic Psy Bass, separate from the starter notes. LUFS comes from ffmpeg ebur128; the 4× peak is measured after explicit 192 kHz float resampling (no integer clipping). The original compiler was restored temporarily for the before renders, then restored to the fixed source.

| Render | Before sample peak / 4× peak / LUFS | After sample peak / 4× peak / LUFS |
|---|---|---|
| Fresh starter template | −1.777 / −1.777 / −14.6 | −1.777 / −1.777 / −14.6 |
| Saved check song, continuous export | +4.537 / +4.537 / −6.8 | −1.001 / −0.813 / −8.6 |
| Saved check song, shared path | +4.537 / +4.537 / −6.8 | −1.001 / −0.813 / −8.6 |
| Saved check song, shared held note | +4.117 / +4.117 / −6.8 | −1.001 / −0.856 / −8.6 |

The compiler preserves the song's insert graph and faders, adding a fixed −1 dBFS output limiter after the master strip when an active limiter is on the master's audio path. Offline bypass/raw-master behavior stays available when there is no active master limiter. Master meters, spectrum and the master stem observe this final output; export compensates its additional latency and the render identity has a new engine version. Browser playback always ends at a dedicated `studio-output-limiter` AudioWorklet, using the same shipped Faust DSP. The player, light engine, auditions, mono conversion, monitoring gain and metronome all feed it; destination and the director's unity analyser branch read only its output. Its 96 frames at 48 kHz (2 ms) are included in the audible clock and meter read clock. An active limited song adds another 96 frames in its render graph; no DSP binary or descriptor CPU value changed.

The browser graph regression and both hot shared-note cases fail on the original source, then pass with the fix. A separate test compares the output worklet's limiter runner with EngineCore sample for sample under arbitrary chunking; another checks the hot master stem is the protected export byte for byte. Requested test run: 1,224 passed, five blocked by `spawnSync ffprobe EPERM` (three WAV tests in `core.test.ts`, two in `render.test.ts`), 86 files. Final focused run after refinements: 160/160 in 16 files; typecheck, bundle freshness and web build pass. The limiter guarantees sample peaks, not true peaks; the measured −0.813 dBTP remains below 0 dBTP but is above −1 dBTP. Chrome and listening checks remain the coordinator's. Audio and JSON measurements are in `/tmp/cs-overs-{before,after}/`; this worker cannot write `~/Downloads/`.

## 92. AL3: live measurement needs PCM and channel power (2026-10-12, worker branch)

T22 deliberately exposes 128 logarithmic spectrum bands, computed in the render worker and read at the audible clock. Those bands cannot reconstruct a waveform or supply the channel-wise K-weighted energy required by R128. Ears therefore borrows the session's master output node and attaches a silent AudioWorklet branch. It observes actual playback PCM while History and the plugin glasses continue to share T22. It creates no extra engine, spectrum slot, song command or audible route. Microphone listening has a separate context opened by a trusted click; cancelling a pending permission result releases its late stream.

The pure DSP uses monophonic YIN, 400 ms momentary and 3 s short-term K-weighted windows, and 400 ms integrated blocks at 100 ms hops with the absolute -70 LUFS and relative -10 LU gates. Stereo loudness sums channel powers; averaging waveforms first would erase opposite-phase audio and lose the stereo weighting. Integrated gating uses bounded 0.1 LU histogram bins. The tuner interpolates the raw difference after choosing the lag with YIN's normalized difference: interpolating the normalized curve biased a generated 880 Hz note by more than 3 cents. Tempo autocorrelates 5 ms onset rises over eight seconds; choosing the first strong local peak avoids a fractional beat's doubled period winning because it happens to align better with a bin. Peak-pair distances then refine BPM, and four stable half-second updates light the lock. None of this changes song tempo.

Generated fixtures verify cents within 3, steady BPM within 0.5, swung eighths, tempo changes, stereo phase, silence and reset, 44.1 kHz, block invariance and bounded excerpts. The pink-noise loudness fixture uses Voss noise calibrated to -23 LUFS by an independent offline filter with the published 48 kHz BS.1770 coefficients. Worklet timing uses the Vite-built processor in Node with inert Web Audio globals; it measures the real process method without opening an audio device. Timing method and results are recorded in docs/workers/reports/al3.md. There are no third-party DSP dependencies or weights; new code is Apache-2.0.


## 93. P3.6: measured render load and the descriptor budget use different clocks (2026-10-12, worker clone)

The Worker measures each chunk from parameter/event scheduling through rendering, ring copy and meter publication, excluding its wait for the player. Load is wall milliseconds / audio milliseconds, with audio-duration-weighted exponential smoothing (500 ms and 3 s); the displayed load uses the short window. The peak is the highest raw chunk ratio in the trailing ten wall-clock seconds, retained in a preallocated monotonic deque (512 KiB; sized for 128-frame chunks through 192 kHz). Telemetry adds no per-sample work and allocates no objects in its chunk update. Only the throttled message (minimum 250 ms apart) allocates a snapshot.

`stats().cpu` holds the measured load, peak, current ring depth and player underrun count. `stats().budget` is a separate descriptor estimate in phone-core percent: peak pattern voices capped by descriptor voices, plus active effect instances, including every instrument patch node; missing descriptor costs remain unknown. It never scales or substitutes for this machine's load. Both bars show the same readout, with a two-second fault flash for a fresh underrun and fault colour above 80%. The player saves the last completed chunk's smoothed load and available frames at the dropout before incrementing its count; director details therefore survive the Worker's refill.

Local Node 22.23.3 microbenchmark (`node --import tsx packages/synth/scripts/measure-telemetry.ts`): seven warmed trials of 300,000 iterations, median **0.0964 microseconds/chunk**, including two clock reads, smoothing, peak deque and the atomic load write. At 48 kHz this is **0.00361% of one PC core** for 128-frame chunks, **0.000904%** for 512-frame chunks. These are telemetry microbenchmark observations, not phone descriptor units or end-to-end browser timings. Structured-clone posting and React painting are outside the measurement. Full validation and coordinator checklist: `docs/reviews/p3.6-cpu-report.md`.

## 94. P3.4 Pro Filter B+: shared vowel data and bounded new-mode costs (2026-10-12, worker branch)

`profilter` 0.2.0 retains the original nine ports/defaults and choice IDs; types 5/6/7 are Comb/Formant/Phaser, slope 2 is a one-pole TPT 6 dB LP/HP. `compatibleVersions: ["0.1.0"]` records the audio-verified old contract. A compiled v0.1.0 fixture is bit-identical for all 20 old character/type/slope combinations, including a separate stepped-automation/mix-to-dry fade render. The four old factory presets are unchanged.

Six new ports: `stereo_mode`, `comb_polarity`, `vowel`, `vowel_a`, `vowel_b`, `morph`. M/S encodes once around the existing two channel cores; the untouched component bypasses output gain as well as filtering. The original L/R remains the dry reference, so mix 0 is exact in every type/mode. The single vowel selector works when A is its default “Selected” value 5; B and explicit A choices use A/E/I/O/U. Bass/tenor numerical data now share `synth-dsp/src/vowel-tables.mjs` with the original Synth vowel API, the generated Faust table extension and the response display. The original Vowel block still renders its pre-FX0 golden exactly.

The new formant block glides TPT a1/a2/a3 coefficients calculated at block rate, removing the per-sample coefficient division. Frequencies, bandwidths and dB levels interpolate together; cutoff 1000 Hz leaves the formant table unshifted. The static phaser specialises the FX0 structure to six allpass stages; cutoff is centre, resonance is bounded feedback, with no internal LFO. New feedback/output residues below 1e-30 are flushed; the old audio path is untouched. Four new goldens, exact chunks, response/impulse agreement, click guards, and 24 extreme 60-second impulse tails pass with no nonfinite or float32-denormal output.

CPU, Node 22 PC, same-session `measureCpu` (five alternating 20 s renders, EngineCore, 48 kHz / 128 frames, held Psy Bass reference): Pro EQ **2.248% PC**. Convert as PC × 4.335 / 2.248. LP Clean/Ladder 2.937/2.898%, HP Clean/Ladder 2.943/2.929%, BP Clean/Ladder 2.950/3.028%, Notch 2.999%, Peak 2.987%, Comb positive/negative-low 2.920/2.921%, Formant/default-high 2.916/2.916%, Phaser stereo/Mid/Side 2.914/2.887/2.889%, 6 dB LP/HP 2.902/3.105%. The **worst tested 3.105% phone-equivalent** is written to `descriptor.cpu`; these are calibrated estimates, not an actual new phone measurement. The pre-optimisation expanded matrix reached 3.600%; all run data stays in ignored `artifacts/profilter-b/`. Other module CPU metadata remains in its original phone units.

Six new factory presets have real offline engine auditions against a bypass, on two solo stereo Acid melody riffs at 145 BPM. Bypass RMS −30.71 / peak −12.96 dBFS; preset RMS changes −2.57, −2.07, −1.04, −0.92, −1.87, −2.11 dB, with difference ratios 55.98, 44.55, 100.05, 39.25, 93.76, 57.15%. Formant Talk's wet level was raised to +9 dB after measuring its initial loss. An extra A→I→A morph ride uses an existing shape cable to the master insert. Files, all measurements and limits: `docs/reviews/p34-profilter-b-report.md`. Browser geometry and human listening are unverified in this no-browser worker lane; the coordinator copies its in-clone WAVs to Downloads before opening the listening window.


## 95. Channel freeze capture and engine cost (INV-011, 2026-10-12)

A freeze captures the channel after its instrument graph and inserts, before its strip. Rendering a post-fader stem and playing it through the same fader would apply the gain twice; pre-strip capture keeps fader, pan, duck and post-fader sends live. Return wet and the master chain never enter the freeze. Upstream key inputs can run during capture, but only the chosen channel buffer enters the WAV. The library receives a float stereo 48 kHz derived asset with song/revision/channel and a SHA-256 of patch, notes, placement, clocks and inputs.

The engine adapter compiles a fresh freeze as an audio player and no instrument or insert units. Windows, seeks and loop wraps read absolute song-time positions from that recording; mix edits reconcile the same voice. A note, patch or automation-placement edit changes the hash and selects live processing, with a page notice and Refreeze. Frozen media participates in the project manifest and relinking.

Serial engine measurement on the Ryzen 7 5800XT, Node 22.23.3: four held Psy FX voices in Drone mode, 48 kHz / 128 frames, 2 s warm-up, five alternating 20 s runs. Median complete engine load: **15.5353% PC live, 0.2118% PC frozen**, **98.6364% reduction**. Median paired saving: **15.3233 PC percentage points**. Pro EQ bracket calibration was 2.183% PC; using the existing 4.335% phone reference gives estimated equivalents 30.8500% live, 0.4207% frozen and 30.4291 points saved. These are whole-engine estimates in phone units, not a measurement on a phone. No descriptors were changed. Reproduce with `node --import tsx packages/synth/scripts/bench-freeze.ts 20 5`; raw runs and the worker handover are in `docs/workers/reports/inv011-freeze.md` and `docs/workers/reports/inv011-freeze-cpu.json`.

**INV-016 worker branch (2026-10-12):** `codex/modall` registers native modulators across instrument, channel insert, bus and master patches. Rate targets use the existing shared converter; a combined dependency order settles native parameters before evaluating their outputs, including chains through controls and macros. The original delivery limits above describe the 2026-09-30 implementation. Current evidence, exact validation handover and seek contracts are in `docs/reviews/inv-016-modall-report.md`.

## 96. (not used)

This number was skipped while parallel lanes claimed section numbers; no finding is missing.

## 97. INV-043: Pro Compressor uses fixed audio latency and a moving detector (2026-10-12, worker clone)

`procomp` 0.1.0 is an original feed-forward peak/RMS compressor (15 editable controls, three read-only meters, hidden `key_on`). The main audio always waits 240 frames. At 48 kHz, the detector waits `240 - 48 * lookahead_ms`, giving 0–5 ms of lead without changing the graph latency when an automation cable moves lookahead. Both sides of the parallel mix use the exact same delayed main audio, and mix zero snaps to exact dry after the 10 ms glide settles. The graph/export trims the reported 240-frame latency. Independent raw-WASM and graph tests cover this contract and arbitrary render chunk sizes.

Attack and release are 63.2% time constants of reduction in dB. Measured set → actual: 0.1 → 0.10417 ms / 10 → 10.02083 ms; 10 → 10.02083 ms / 120 → 120.02083 ms; 100 → 100.00000 ms / 500 → 500.04167 ms. RMS has a separate 5 ms power average. Auto release blends release/4 and release*4 with a 500 ms reduction-memory pole, so sustained material retains more slow recovery. Auto gain predicts the static loss at a −12 dBFS reference, capped at +12 dB. Limit mode is infinite ratio with the specified attack, not a proven sample/true-peak ceiling.

Five alternating 20-second `measure.ts` runs, same session: Pro EQ PC **2.150%** (2.169, 2.149, 2.147, 2.150, 2.164), Pro Compressor PC **0.962%** (0.937, 0.962, 0.969, 1.005, 0.956). Descriptor cost is the phone-core estimate **1.940%** = 0.962 × 4.335 / 2.150; this is calibration, not a phone measurement. The probe enables blended RMS, partial stereo link, auto release, high-pass and maximum lookahead. All 31 other descriptors and the full-build Psy Bass binary/metadata side effects were restored byte-for-byte to committed HEAD. Only Pro Compressor keeps a new CPU figure. JS math counts: five exp and two pow calls per 128-frame block, no audio-rate imports.

The reduction meter is `1 - gain` like Comp, but explicitly zero when delayed main audio is silent, including when the external key remains loud; the LABS §67 silence problem is not inherited. Tests exercise 60 seconds of loud programme with linked/unlinked channels and a separate 60-second silence tail, checking finite/normal-or-zero output and exact terminal zero meters. The pewter face plots the steady quadratic knee, applied/set curves, actual input/output peak point and ten-second reduction history; meter readback comes through the existing ParamBridge. Six isolated offline engine preset/bypass pairs and BS.1770/crest/reduction measurements live in ignored `auditions/procomp/`; repeat with `node --import tsx packages/synth-dsp/scripts/audition-procomp.ts`. Full measurements, gates, scope and coordinator checks: `docs/workers/reports/inv043-procomp.md`.


## 98. INV-013: execution-time PCM capture, audible-time FFT (2026-10-12, worker clone)

An insert's pre/post spectra must capture at its execution point, before later graph steps can overwrite scratch buffers. New optional EngineCore hooks therefore copy exact stereo PCM to on-demand shared rings; the page uses the audible ring clock to read a full 2048-frame window, once per 1024-frame hop, and applies the existing SpectrumTap transform. T22 has no spectrum smoothing to reproduce. Atomic row stamps reject incomplete or overwritten data, including a missing prefix when a tap starts mid-block; epoch changes invalidate cached FFTs on engine replacement. Four signal leases support two full faces; partial acquisitions release before falling back to the master feed. Bridge disposal and transport destruction release leases.

Local P3.6 chunk timing (scheduling, DSP, copies, output ring, meters) on Node v22.23.3 / Ryzen 7 5800XT: seven alternating paired 30-second renders at 48 kHz/512 frames, first 2 seconds excluded, one Psy Bass through Pro EQ. Median load without taps 3.03483%; with one insert's pre and post 3.07675%; median paired addition +0.04422 percentage points (pair range −0.02659 to +0.16752, scheduler noise). No open tap means no rings, copies, FFT or tap atomic writes; the two optional per-effect callback guards are still present, so this is not a proof of literal zero wall-clock overhead. FFT/page paint and Chrome behavior are outside the measurement. No descriptor CPU values changed. Reproduce with `node --import tsx packages/synth/scripts/measure-insert-taps.ts`; see `docs/reviews/inv013-tap-report.md`.

## 99. INV-035: a shared choke group crosses Perc instrument nodes (2026-10-12, worker clone)

`perc` 0.1.0 synthesizes Hat, Noise hat, Shaker, Ride, Bell, Clap, Snare and Tom with four voices. The metallic bank is six inharmonic squares; an original PolyBLEP reduces both square transitions to a nearest-edge quadratic. The bank sums linearly before a band-pass and high-pass. A seventh-order folded sine supplies the snare/tom body; clap has three noise bursts and an integrating tail. Current-level attacks, continuous oscillator phases, 5 ms parameter glides, a 3 ms choke ramp, and exact-zero envelope ends preserve retrigger continuity. `sync` uses a share of the host's 15/bpm-second sixteenth; `engine/events.ts` writes bpm on each window/tempo point. `engine/core.ts` captures a group's value at note-on, fades matching Perc voices even after note-off and across nodes, and invalidates queued stolen-voice reopenings. Group 0 permits four independent tails. The stock CPU probe must disable Perc choking, otherwise the fourth held note leaves only one sounding voice.

Same-session `measure.ts`, Node 22 x64, 48 kHz/128 frames, five alternating 20 s held-minus-asleep runs after 2 s warm-up: frozen **Pro EQ 0.1.0 fixture 2.348% PC**. Perc measures **0.612–0.621% PC for one voice**, **0.596–0.612% PC/voice with four voices**. PC × 4.335 / 2.348 gives **1.130–1.147% phone for one voice**, **4.401–4.520% phone total with four voices**. Descriptor CPU conservatively stores 1.147%/voice and converted runs; all other modules' committed outputs/descriptors are preserved byte-for-byte. These are relative phone estimates. `measure-perc.ts` compiles the frozen reference under ignored artifacts, never over Pro EQ's shipped module.

Actual compiled square probe, 16,384-point Hann spectra at coherent bins after 2 s settling: unwanted-bin power / total is **−46.42 dB at 55.66 Hz to −25.91 dB at 3688.48 Hz**, **14.16–16.54 dB below naive squares** over that bank range. A 6999 Hz stress probe improves 22.54 dB. This includes phase/window residual, not a claim of alias-free oscillators. `count-imports.ts perc` finds **two pow and two exp calls per 128-frame block**, none at sample rate. The closure is permissive STK-4.3; the original source is MIT.

The compact face places all 12 musical parameters, shows eight percussion glyph keys, the static current-model envelope/filter response, applied traces and audition keys. It is registered on the desk and in Add track; the added MIDI line has four velocities on 1/16s. Sixteen factory Sounds are generated in their own `make-sounds.mjs` section. Mono BS.1770 loudness on an identical 32-hit 145 BPM velocity line spans **−24.1…−23.8 LUFS**; init is −33.3 LUFS. Every Sound has a solo render, Kick-only groove and loudness-matched init A/B. Spectral Hellinger distances from init span 0.517…0.986; the smallest pairwise distance is 0.0976 (clap / sand shaker, which have different burst envelopes). Evidence and reproduction commands are in `docs/workers/reports/inv035-hats.md`; local WAVs/JSON remain ignored.

## 100. INV-015: bus latency verified, external keys and strip exports aligned (2026-10-12, worker clone)

The inventory's missing-return-compensation inference was stale: DK2 C already compensated owner outputs/sends at destination merges. The pre-fix impulse measurements confirmed dry, return, group, nested group and format-2 return-to-return paths at the master. Two actual gaps remained: external keys were absent from patch arrival planning (a latent channel/bus key was 37 samples late), and export skipped the same pre-master latency for every stem even though strips sit before downstream compensation/bus inserts.

Measured with a native audio impulse at sample **16**, fake inserts reporting `ModuleInfo.latencySamples = 37`, and pure core delay/copy processors replacing those fixture effect units. Samples are engine frames at 48 kHz, not measured CPU or audio-level goldens. Each route is also rendered separately so a missing wet contribution cannot pass as an aligned dry impulse. `packages/synth/scripts/check-latency.ts` prints the master, strip and key measurements; `packages/synth/test/latency.test.ts` checks exact alignment and 17/128-frame chunk identity.

| Fixture | Master before | Master after | Total latency before / after | Key error before → after | Earliest stem error before → after |
|---|---:|---:|---:|---:|---:|
| Channel insert | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |
| Return, pre-fader send | 53 | 53 | 37 / 37 | 0 → 0 | −37 → 0 |
| Return, post-fader send | 53 | 53 | 37 / 37 | 0 → 0 | −37 → 0 |
| Group | 53 | 53 | 37 / 37 | 0 → 0 | −37 → 0 |
| Master insert | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |
| Groups of groups | 90 | 90 | 74 / 74 | 0 → 0 | −74 → 0 |
| Return-to-return send | 90 | 90 | 74 / 74 | 0 → 0 | −74 → 0 |
| Latent channel key | 53 | 53 | 37 / 37 | 37 → 0 | 0 → 0 |
| Key after latent insert | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |
| Latent bus key | 53 | 53 | 37 / 37 | 37 → 0 | −37 → 0 |
| Master key | 53 | 53 | 37 / 37 | 0 → 0 | 0 → 0 |

Stem error is the strip impulse minus the export's skip minus source sample 16; a negative value means export starts too late and can cut an early impulse entirely. The nested-return fixture's first return was also 37 samples early under the old shared skip. Afterward every strip uses its own reported `stripLatencies` value, including freeze capture's pre-strip input; the final master includes both master inserts and the output limiter. A separate WAV integration test runs the committed limiter on channel, two returns and master, and verifies all exports and both channel captures start at source sample 512.

Owner arrivals are now planned in the existing acyclic routing order, without padding channel audio before a keyed insert reads it. Patch planning compares absolute input and external-key arrival; it delays whichever input is early. Each delayed external key is copied into its own buffer, so one reader cannot shift another reader's key. Audio strips/sends still compensate at their destination, including groups of groups and return sends. Bypassed inserts add zero latency; return send loops (even off sends) remain refused. Intentional edge delays and feedback rings retain §67's musical-delay semantics and are not treated as processing latency; future-dependent routing keys remain refused by the existing dependency cycle check. Latency compensation assumes the descriptor matches the processor's real latency.

The transport Worker now reports the complete graph latency with its keys. The browser audible song clock subtracts that figure as well as the external output limiter/device latency; ring-indexed output meters and spectrum still follow their rendered audio frames. Host changes are restricted to carrying/using the latency figure. Render identity is bumped to `2026-10-12.bus-latency` for changed processing/export timing.

Zero-latency compatibility: **23/23** available real song files compile to completely identical pre/post programs with zero-latency descriptors; **1/1** actual zero-latency song also matches with installed descriptors. This is the same whole-program check as §67, on the current available library rather than its historical 36 files. No user songs are copied into git. Reproduce with `packages/synth/scripts/check-latency-identity.ts <read-only songs dir> <pre-change compiler path>`; put the reference compiler beside `compile.ts` so relative imports resolve, then remove it. Eleven committed fixture fingerprints additionally check the complete zero-latency output against the pre-change compiler; intentional DSP delays/levels are not pinned.

Validation: typecheck, four runtime bundles and web build pass. The requested Synth run has **1,258 passes**, with only five `ffprobe EPERM` sandbox failures (three in `core.test.ts`, two in `render.test.ts`). Final focused run: **69/69** tests across six files, including runtime freshness and the additional transport graph-edit case; the new latency file has 19 tests. Full worker report: `docs/workers/reports/inv015-latency.md`. No persistent process or server was started.


## 101. Waveform feed: a played carrier window and audible sequencer state (2026-10-12, worker branch)

The static WT3 preview cannot recover FM from the selected raw frame: oscillator 2 supplies its played output to oscillator 1, with one-sample feedback in the reverse direction. The optional voice feed samples the first active, non-stealing voice's actual mono oscillator scratch signals, after warp/FM and before oscillator levels/filter/envelope. A 256-point trace covers one nominal carrier period, so through-zero or non-periodic FM is represented as a played window rather than a claim of periodicity. Two capture buffers swap at each seam; closing the final reader removes capture entirely. Shared rows retain engine positions and MIDI note as well as both oscillators' traces.

Psy FX's held-key timer is still appropriate for the note sweep reference but cannot locate a song sequencer step. Voice rows carry the engine's effective timing, seed and five lanes; the host uses the same `seqFrame` with its half-sample bias at the audible, latency-corrected playback frame. Thus the marker crosses swing and loop boundaries at the song clock even if no face key is held. The engine retains its actual step/lane values in the row too. No render split or audio parameter is introduced by readback; tests compare audio sample-for-sample with capture disabled for both instruments.

Publication and bridge callbacks are at most 30 Hz; four shared-history slots retry on exhaustion and are released on unmount/disposal. The history block adds about 2.08 MiB per transport, allocated once; no audio copies or capture calls occur without readers. Live edits of timing/lanes are sampled at feed cadence, so a change between snapshots can appear up to one feed interval late. Chrome/detached-window timing and real-device cost remain unverified; coordinator checks and gates are in `docs/workers/reports/waveform-feed.md`.

## 102. INV-044: Drive, shared antiderivatives and output underflow (2026-10-12, worker clone)

The original `drive` insert adds six characters (Soft, asymmetric Tube, Tape with a 9 kHz loss, Hard, triangle Fold and sample-held Bit), tilt, bias, mix/output/optional gain compensation, and shared pre/post band cuts. First-order ADAA evaluates the primitive at two adjacent samples; the common midpoint limit handles near-equal endpoints. A mode crossfade can weight both primitive endpoints with the same current weights, sharing a divided difference across all shaping modes. Tape keeps its own low-pass history. The six 10 ms mode gates retain their histories through edits.

`-ftz 2` protects recursive state but can leave an arithmetic output subnormal in a silent tail. Drive explicitly flushes its processed output below the float32 normal threshold while its exact dry branch preserves every input float, including subnormals. The compiled tests cover both 60-second extreme cases in every mode, all 30 mode-switch pairs, dry output and a wet-to-dry return.

The **first-pass, 1x ADAA** phone-unit estimates used five alternating 20-second EngineCore runs behind a held Psy Bass, with Pro EQ measured immediately before each mode in the same Node session. PC / Pro EQ PC / phone estimate: Soft 0.553% / 2.187% / 1.096%, Tube 0.554% / 2.185% / 1.099%, Tape 0.557% / 2.218% / 1.089%, Hard 0.568% / 2.202% / 1.118%, Fold 0.551% / 2.209% / 1.081%, Bit 0.552% / 2.195% / 1.090%. That version stored 1.118%; the continuation below supersedes it. Other descriptors were restored after each build.

**Aliasing continuation:** a 33-tap outer halfband leaked the 25 kHz harmonic into the 23 kHz folded bin, so doubling the shaping rate alone did not cure the gate. A 257-tap outer / 33-tap inner linear FIR reaches the specified bar but has a 137-frame peak delay. Original phase-fitted allpass halfbands (four sections per arm) reach the bar with a seven-frame peak and fixed compensation delay; the wet group delay remains frequency-dependent. Its low-frequency group delay with padding is 6.81725 frames. Exact dry is `x@7`, and all six real graph renders equal bypass bit-for-bit after compensation. Clean wet/residual references share the same resampler phase; otherwise a dry-phase residue can artificially inflate the probe fundamental.

Fold's generic second divided difference was costly and numerically noisy. Sorting endpoints, using a bounded symmetric periodic second primitive, the exact linear-segment average and repeated-node limits gives −63.24 dBc at 4x. The 8x version gains about 4.41 dB but costs 9.050% phone versus 6.351% at 4x; it is not selected. Soft/Tube/Tape/Hard use first-order ADAA plus two-tap alignment: −65.16/−61.22/−73.64/−61.90 dBc on the full-drive coherent 5 kHz probe. Bit is exempt and visibly labeled intentional aliasing. These are isolated partials, not a universal or total-energy guarantee.

**Final same-session calibration, selected 4x DSP:** PC / Pro EQ PC / phone estimate: Soft 2.862% / 2.187% / 5.673%; Tube 3.020% / 2.214% / 5.913%; Tape 2.844% / 2.183% / 5.648%; Hard 2.586% / 2.185% / 5.131%; Fold 3.172% / 2.165% / 6.351%; Bit 1.525% / 2.176% / 3.038%. Standard five alternating 20-second EngineCore runs, 48 kHz/128 frames, two-second warmups; `PC × 4.335 / ProEQ_PC`. Descriptor stores the conservative 6.351% in phone units. **CPU admission remains blocked by the 2.5% budget.** Branch freezing, shared interpolation and FTZ variants did not establish that limit; recursive FTZ2 remains. Peak stress output 8.17572, final-second peak ≤2.25e−8, zero NaN/nonfinite and zero subnormal outputs in all 12 60-second cases. All 30 switches pass; largest constant-input adjacent jump 2.20e−6. Live listening is unverified.

One compiler gotcha recurred: `x*sq(x)` in a cube can still be reassociated into a JS `powf(x,2)`. Two differently bounded factors fix it. The regression counts imported powers in **every driven mode**, catching a Fold-only failure that a default Soft/silence check misses; only five control-rate powers per 128-frame block remain. Twelve fresh Psy Bass/Acid-lead auditions now trim graph latency like export; none clips (maximum −2.41 dBFS). Factory parameters are preserved. Report and ignored evidence hold the full before/after, phase, CPU and loudness tables. The continuation remains uncommitted because `.git` is read-only.

Methods, the aliasing comparison and qualification status, twelve soloed Psy Bass/Acid-lead preset measurements, licence record and worker delivery details are in `docs/reviews/inv-044-drive-report.md`. Reproducible evidence: `packages/synth-dsp/scripts/verify-drive.ts`, `audition-drive.ts` and ignored `auditions/drive/`.

**Eco and HQ (the coordinator, 2026-10-12, at the user's choice).** HQ, the 4x oversampled path, meets the −60 dBc bar in every shaping mode (Soft −65.2, Tube −61.2, Tape −73.6, Hard −61.9, Fold −63.2; Bit exempt) at 6.1 to 7.2 % of a phone core. Eco, the first pass's first-order ADAA at 1x, delayed seven frames so the reported latency stays 7, runs at 2.17 to 2.25 % in every mode (within the 2.5 % budget; above the first pass's 1.1 % because the band split, Bit and the dry delay are shared). `quality` (Eco 0, HQ 1, default HQ) gates each path so only the selected one runs, with a 10 ms crossfade; tests: Eco is exact dry at mix 0, differs from HQ when driven, and the switch does not jump.

## 103. 3D Delay (delay3d): binaural from the start (2026-10-12, lane A)

`delay3d` 0.1.0 has four mono repeat lines, a shared horizontal virtual-speaker bus, headphones/speakers decode, a stereo external duck key, and an exact dry path at settled mix zero. The host already writes bpm and beat. Integer samples since the last beat write avoid accumulating float32 beat increments; synced orbit is read back as `orbit_az1..4`. Stereo dry is preserved, while the wet input is `(L+R)/2`. Each routing choice is a permutation (ping-pong swaps pairs, circular rotates four lines, parallel recirculates each); their crossfade cannot raise the matrix max norm. Disabled tap lines are gated out, so a one-tap ping-pong has no feedback partner. Static time edits use Delay's two-read crossfade. No wow/Doppler or continuously modulated time read exists; no Lagrange reader is needed. Times clamp to 8 s at 48 kHz. Azimuth extends the research's ±90° to ±180° for the rear speakers.

**Binaural notice.** SADIE II D1 (Neumann KU100), modified minimum-phase horizontal HRIRs. Copyright 2018 University of York. Apache-2.0. Armstrong, Thresh, Murphy and Kearney (2018), Applied Sciences 8(11), 2029, doi:10.3390/app8112029. The full Apache licence ships in the generated table and descriptor notes. `bake-hrir.ts` reads only the local, git-excluded 48 kHz/24-bit/256-frame WAVs. SADIE-positive azimuth points left, so our positive-right coordinates reverse it. A 2048-point real-cepstrum minimum-phase bake removes common onset and all-pass phase; mirrored geometric-mean magnitudes and averaged 20%-peak onset ITDs give exact centre symmetry. Error figures compare truncated FIR magnitude with the full, mirror-averaged minimum-phase response, not phase reconstruction of the raw HRIR.

Started with eight speakers at 45° intervals and 128 taps: headphones 14.417% phone-core, speakers 3.690%. It missed the 8% target. Selected **six speakers (0, ±60, ±120, 180°), 64 taps**, retaining four taps. Worst truncation error across ears/speakers over 211 Hz–20 kHz: 0.522 dB RMS, 4.582 dB at a narrow notch; discarded minimum-phase energy ≤-25.527 dB. This is the accepted colour/CPU tradeoff. Fixed FIR pairs run once per virtual speaker after summing all sources, permitting RV3 to reuse the bus. Ring panning uses a complementary square-root smoothstep with constant summed squared gain; distance adds gain loss and a blended air low-pass, bypassed at zero distance. Speaker mode uses sin(azimuth) equal-power head-model panning and **zero ITD**, with no HRIR. Neither mode implements elevation. Coefficients/ITDs are fixed 48 kHz samples; other sample rates are not resampled or qualified.

**Final CPU:** headphones PC 3.686%, Pro EQ reference PC 2.152%, phone estimate **7.425%**; speakers PC 1.840%, reference PC 2.151%, phone **3.708%**. `measure.ts`, EngineCore/128 frames/48 kHz, four taps, orbit/drive/diffusion on and feedback 0.95: five alternating 20 s runs per mode with a two-second warmup. `new_pc × 4.335 / ProEQ_0.1.0_pc`; the real 0.1.0 fixture is compiled in /tmp. The descriptor stores the larger phone estimate; no other descriptors were changed. Six ten-second silent-tail windows: max above median 1.53% headphones and 1.59% speakers.

**Measured bar:** exact dry including tiny floats at mix zero on initialization/after the fade, zero compensation latency, 33 sync/tempo impulse cases with fractional arrival error <0.05 frame; exact L=R at 0°. At azimuth 15/30/45/60/90°, 500 Hz interaural phase-delay cues are 0.158/0.333/0.519/0.685/0.747 ms and broadband ILDs 4.35/7.99/12.46/17.40/17.62 dB, positive = right earlier/louder. Coherent HRIR interpolation means the largest impulse peaks can stay aligned at intermediate angles (45° peak lag zero): phase delay is the temporal cue being measured. Six 60 s extreme tests (all taps level 0/dist 0/mult 0.25, feedback .95, drive/diffusion 1, width 2, return +6 dB, orbit 90°/8 Hz) have no nonfinite or subnormal output; peaks 12.662 headphones, 12.507 speakers. Probe edits of time/tempo/angle/orbit/mode/mix and loop filters have max adjacent delta 0.003050 for a 0.1-amplitude 233 Hz source (baseline wet delta 0.001318). This is a bounded probe, not a universal transient bound. Mono impulse-sum at 0/45/90/135/180°: headphones 0/−1.662/−3.013/−2.087/0 dB; speakers 0/−0.602/−1.249/−0.602/0 dB relative to mean stereo channel power. Binaural mono can comb by frequency. Imported math counts per 128-frame block: exp 1, pow 5, tan 3; none audio rate. Duck/key/recovery and real graph key_on wiring pass.

**Drive limitation:** cheap 1x rational saturation in the feedback loop, no antialiasing promise. Actual isolated compiled shaper at drive 1, 5 kHz/0.5 peak: fifth harmonic folds from 25 to 23 kHz at **-21.26 dBc** relative to the fundamental. It is a single folded partial, not total alias energy or the filtered feedback loop. Low-pass reduces it on subsequent passes; this is not Drive HQ's −60 dBc quality.

Custom face: top-down head, paired angle/distance drags (one undo step, pointer capture and cancel), DSP orbit dots, clamped beat ruler, four plates, all controls through the kit and its SAG identities. Eight factory presets and soloed Psy Bass/Acid-lead renders in both modes, each with bypass/loudness/difference measurements; matched/mono/difference versions included. Kick-key audition uses a muted kick's pre tap. Raw presets are intentionally not loudness calibrated: matched files permit fair listening. Audit/typecheck/web build pass. Owned DSP+face tests pass (16); broader gate has four coordinator-owned expectation failures (553/557 pass). Report: `docs/workers/reports/fx-delay3d.md`. Browser layout/drag/live orbit and the user's headphone ear remain unverified. No server or browser started; nothing pushed. Git metadata is read-only, so the coordinator must commit and regenerate the preset index/central test lists and HANDOFF after merging.

**Compact face follow-up (2026-10-12).** The large listener above four simultaneous plates is replaced by a fixed **960 × 560 px** face. The 216 × 172 px listener sits beside four read-only tap rows (effective grid time, level, orbit azimuth, distance) and a 30 px beat ruler. Taps has four 40 px editing rows; Loop, Space and Output share its 258 px tab well. All 36 writable parameters still use kit controls/ports, hidden panels stay mounted, and SAG reveal opens the containing tab. Set rings now use saved/gesture angle and distance; applied values and DSP orbit move the filled dots and overview only. Paired polar drags still use one bridge gesture, with pointer cancel, capture loss, unmount and Escape cancellation. The scoped styles travel inside the face, so no host CSS registration is required. ReactDOM server rendering in every tab at descriptor maxima confirms the declared size; the CSS vertical estimate is 24 padding + 38 header + 188 bezel + 20 gaps + 32 tab bar + 258 well = 560 px, with 256 px estimated content in the Taps well. This is an SSR/layout estimate, not a Chrome overflow measurement. Focused tests pass (591/591), typecheck, DSP build, web build and sellable audit pass; no DSP, parameter, preset, descriptor or CPU changes. Chrome geometry, readability and actual pointer/undo/reveal checks remain the coordinator's. The worker started no server/browser; Git metadata remains read-only.

## 104. Pro Gate (progate) 0.1.0 (FX wave lane B, 2026-10-12)

`progate` 0.1.0 is an original downward gate / expander. It keeps the Pro Compressor's fixed 240-frame main delay (5 ms at 48 kHz) while detector lookahead moves from 0 to 5 ms, so every lookahead setting retains the descriptor latency and an exact delayed dry branch at mix zero. The detector has a 4 ms peak-release follower before the peak/RMS blend; this avoids low-frequency sample-ripple chatter. A slow -60 to -10 to -60 dB ramp with threshold -30 dB and 6 dB hysteresis produced exactly one open and one close transition. With 80 ms hold, a -34 dB post-burst signal stayed open at 70 ms and was closing by 120 ms (the 5 ms release was included in the latter observation). A 30 Hz external key at 0.8 passes at the default high-pass off; at 1 kHz high-pass it no longer opens the -30 dB gate. A silent main reports zero `reduction` even under a loud external key.

Same-session EngineCore CPU calibration (five alternating 20-second runs, 48 kHz / 128 frames): Pro EQ reference 2.183% PC; Pro Gate 0.626% PC (0.619, 0.653, 0.626, 0.621, 0.658); conversion `0.626 × 4.335 / 2.183` gives **1.243% of a phone core**, stored in its descriptor. The full-mute range (-80 dB) reaches exact zero after release; 60-second loud and silent extremes stayed finite and normal-or-zero. The descriptor imports `_expf`, `_powf`, and `_tanf` only for control-rate glide, manual-makeup and key-filter coefficients; gain conversion remains polynomial Faust DSP.

**Review fix (2026-10-13).** The gain smoother now snaps to the current detector target on its first sample, including a fresh instance after seek. The regression previously measured only 2.46 dB attenuation at the first audible sample with a -60 dB range; it now stays at least 59 dB down through the first 10 ms of delayed output, across 0/1/5 ms lookahead and repeated fresh instances. A loud signal from sample zero still opens with the selected attack (tested at zero lookahead). Fixed latency and exact delayed dry tests remain unchanged; actual transport seeks and listening are not checked here. CPU was not re-measured and its descriptor value is unchanged.

**Clicks report (2026-10-13, the user's ear).** The user heard only clicks in the first Pro Gate auditions. Cause: their generated source was 105 Hz bursts about 7 ms long that stopped mid-decay (at about 14 % of peak), so every render clicked, bypass included. `scripts/audition-progate-music.ts` now renders each preset on the material it is for (synthesized kick, kit hats and clap with a noise tail, rolling bass, sub, pad with hiss, a kick-keyed pad) and counts clicks the gate adds in absolute level: per 1 ms window, the wet second-difference peak beyond the bypass's scaled by the window's gain, above -40 dBFS, calibrated per source with a planted 0.02 step. Seven presets add nothing (worst -55 dBFS); `trance-chop` added 9 clicks up to -37.5 dBFS when its 0.05 ms attack reopened onto the loud pad (lookahead cannot help on continuous material). Its attack is now 1 ms: 0 clicks, worst -67.7 dBFS. A suspected detector chatter (the 4 ms peak release ripples about 7 dB on 150 Hz) was tested with a 20 ms peak hold and rejected: on smooth sine bursts both detectors add nothing above -54 dBFS, and the window-relative metric that suggested it flagged inaudible gain changes on a -50 dB tail.

## 105. Pro Multiband (promb) 0.1.0 (FX wave lane C, 2026-10-12)

**What it is.** Three LR4 bands (`xover.lib`, all-pass compensated), each with its own downward and upward gain computer (`dyn.lib`), a stereo-linked RMS detector, makeup, solo and bypass; `mode` 1 is the OTT view (depth, time, upward, downward drive fixed per-band settings: a mapping, no other DSP). 45 parameters (permanent names `b1_*`..`b3_*`), hidden meters `reduction` (1 - gain of the most reduced band, the patch-bay source), `gr_low/mid/high` (per-band dB, positive = reduced, negative = boosted), `input_level`, `output_level`. Latency 0 (IIR crossover, no look-ahead). One smoother carries `need` = reduction - boost in dB: it grows with the attack pole and shrinks with the release pole, so a boost rises at the release time and leaves at the attack time. Own constants, chosen by the measurements below; `xfer_ott` (MIT) was read for its structure only, and no `compressors.lib` function is used (the scan lists none).

**Band-sum flatness** (impulse, 16384-point FFT, 20 Hz to 20 kHz, every ratio and up ratio 1, gains 0): worst deviation 0.0028 dB at xover 40/12000 and 40/1000, 0.0020 dB at the defaults, 0.0002 dB or less at 1000/1000, 1000/12000, 400/1000; the same at `mix` 0.5 (the dry is fed through the same all-pass network, so a parallel blend does not comb; it fades in over 10 ms as `mix` leaves zero, and at a settled `mix` 0 the output is the input sample for sample). Solo of a band equals the Crossover module's split of that band to under 1e-4.

**Static curves** (1 kHz tone in a wide mid band, soft and hard knee, ratios 2/4/10, levels -30 to 0 dB): the downward curve is within 0.036 dB of the Giannoulis formula, the upward curve (cap 18 dB) within 0.032 dB. Low-frequency bands read a little low under heavy reduction because the RMS window (20 ms in band 1, 6 in band 2, 3 in band 3) ripples at 2f: 0.16 dB at 40 Hz, 0.07 dB at 100 Hz.

**The upward floor.** The upward branch fades out linearly between -70 and -80 dBFS of the band level. Pad dying into a -84 dBFS noise floor, the strongest upward settings (up threshold -10, ratio 8, release 500 to 600 ms): with the floor the last three seconds stay at -88.77 dBFS (the input's level); with the floor removed (a throw-away build, `auditions/promb/_nofloor/`) the tail is lifted to -70.82 dBFS, +18 dB, the cap: the pump. Digital silence in gives exactly 0 out.

**Silence safety.** 60 s of loud programme at extreme settings (thresholds -60, ratios 20, up ratio 8 up to -10, +12 dB makeup, +24 dB in and out, attack 0.1 ms, both modes), then 60 s of silence: every output sample finite and normal or zero (the biquad tails needed an output flush `dyn_zero`; without it a subnormal 6.7e-39 appeared), nothing past the -1 dBFS ceiling, the last sample exactly 0, all six meters 0. Test `promb.test.ts`.

**Crossover smoothing.** A crossover frequency changed once per block clicked (a 0.95 step on a tone sweep), so the frequencies glide per sample (10 ms). `xo_split3` would then call `cos` and `sin` at audio rate, so promb carries its own copy of the LR4 split with polynomial sin and cos (`mb_sinp`, `mb_cosp`, 9th and 10th order, frequency clamped to 0.24 SR; `xover.lib` unchanged). The build imports only `_expf` and `_powf` (control rate); `count-imports` shows 0.04 and 0.05 calls per frame. A 2 s sweep of both crossovers keeps the largest adjacent-sample delta within 2x the input's own.

**Timing.** Attack 40 ms / release 200 ms measured at 63.2 % of the gain change: the 48 and 44.1 kHz results agree within 8 % (the test bound; the detector adds a few ms to the attack).

**OTT view constants** (ours, tuned on the audition programmes): thresholds -22/-28/-32 dB, up thresholds -40/-40/-42, attacks 2/1.5/0.5 ms, releases 120/70/45 ms (x `time`), down slopes 0.75/0.85/0.85, up slopes 0.20/0.55/0.60 (band 1 is sub-safe: 0.20 against 0.55), make-up 5/7.5/7.5 dB (x `depth`), detector windows 10/6/3 ms; macros scale the slopes (`upward`, `downward`, `depth`). Band 1's `b1_up_ratio` defaults to 1 in the Pro view.

**CPU (phone-core units, Pro EQ 0.1.0 reference, same session).** PC 2.378 / 2.317 / 2.382 % for the Pro / OTT / solo views against the reference's 2.318 %: **4.45 / 4.33 / 4.46 % phone-core**, 4.455 % (worst, solo) written to `descriptor.cpu`, `scripts/measure-promb.ts`. Over the 2.5 % budget (accepted by the user, 2026-10-12, as Drive HQ); inside the 0.05 to 25 % bounds. The research estimate was 5 to 9 %.

**Audition results** (synthetic programmes, 145 BPM, each preset alone on its source, BS.1770 against the unprocessed source, `scripts/audition-promb.ts`; no sample difference is reported because the all-pass crossover rotates phase). LU change: Air lift +0.1, Bass tame -2.4, Glue bus -1.3, Kick punch -1.2, OTT 100 +0.2 (level spread 10th to 90th percentile 2.6 to 1.3 dB), OTT soft -0.1, Pad swell +1.5, Parallel crush +0.2, Wob squash -3.9 (the wobbling growl has nothing to lift, so it is squashed). Psy bass ladder: neutral 0.0, OTT 50 % -2.5, OTT 100 % -4.4 (the sub band is only compressed), band solos -7.5 / -9.8 / -16.6. The synthetic programmes are ours; the coordinator's ears decide the constants.

**0.2.0: per-band overdrive (the user's request, 2026-10-12).** Appended parameters `b1_/b2_/b3_drive` (0 to 24 dB, default 0), `drive_type` (Soft, Tube, Tape, Hard, Fold) and `drive_mix`, and the OTT macro `drive_mids` (band 2 at up to 18 dB, band 3 at half of that, band 1 keeps its own drive). The shaper sits after each band's gain computer, makeup and solo, before the sum; `drive.lib`'s first-order ADAA shapers are imported, not copied (Tape is Soft followed by its 9 kHz loss); level is compensated by 1/sqrt(drive gain). Only the selected shaper runs (`control`), and the whole path is gated off at drive 0. **Bit-identity:** with every drive at 0 the output equals the 0.1.0 build sample for sample (`Object.is`) over 2 s of noise plus tone in eight parameter sets (Pro, OTT, solo, bypass, mix, link, extreme compressor settings, drive types and mix set but drive 0); the check is against the committed 0.1.0 wasm in `test/fixtures/promb-pre-drive/`. It needed the blend written `x + amt * (wet - x)` with no `select2` (a `select2` made the compiler round the band gain one ulp differently); consequence: a negative-zero input becomes positive zero. **Aliasing (no oversampling; a 0.5 amplitude 5 kHz tone in the high band, 1 s coherent window, `scripts/probe-promb-drive.ts`), peak folded partial relative to the fundamental:** at +24 dB Soft -19.1 dBc, Tube -18.9, Tape -33.6, Hard -18.9, Fold -12.1 (alias rms -6.8); at +12 dB Soft -38.9, Tube -30.4, Tape -58.8, Hard -33.7, Fold -20.2. These are worse than Drive's 4x HQ path and for a bright high band at full drive they are audible; the mids (where the drive is meant for) fold less because their harmonics land in the 8 kHz-and-up range later. Extreme 20 s runs (all drives 24 dB, each type) are finite, normal, and end at exactly 0. **CPU (calibrate-cpu.ts, Pro EQ 0.1.0 same session, reference 2.136 % PC):** 5.51 % phone-core at drive 0 and 5.65 % OTT (the 0.1.0 build measured side by side in the same session: about 4.6 %); 7.46 % Soft/Hard/Fold-class on all three bands, 7.49 % Tape on all three bands (worst, written to the descriptor). The idle drive sleeps: the whole shaper (all four ADAA paths, the Tape loss, the type weights and the drive-gain glide) sits inside one `control(gate)` and runs only while a band's drive is above 0 or its amount is still fading out (10 ms, so turning drive up or down is click-free). Without the gate drive 0 cost 5.77 %. What remains (about 0.6 to 0.9 phone-core) is the structure around it: the per-band amount glide and the blend, which cannot be removed without losing the exact-zero guarantee; a 0.2.0 build with the shaper replaced by a constant measured the same, so it is not the shapers. **Presets:** Mid crush (+2.0 LU from its drive, -1.3 LU against bypass on the loop), Growl squash (+0.9 LU from its drive, -3.4 LU against bypass on the wobbling growl); the WAV pairs `<preset>.wav` and `<preset>-drive0.wav` are in `auditions/promb/`. The descriptor is 0.2.0 with `compatible_versions` 0.1.0, so the nine earlier presets still load.

**Not verified.** The face in a browser; a real phone measurement (only the calibrated estimate); the sound on real programmes; the OTT constants against Xfer's (not compared on purpose).

## 106. Auto-Pan (autopan) 0.1.0 (FX wave lane D, 2026-10-12)

`autopan` 0.1.0 is an insert Auto-Pan for the hard, fast psytrance movements that a block-rate LFO → Utility pan cannot make. It has its own sample clock: for sync it starts from the most recent hidden `beat` host write and integrates `bpm / (60 * SR)` per sample. The host writes that position on window starts, seek/loop and tempo points, so a 1/4 sine is at its extremum on the first sample of every integer beat after a seek. Free rate counts frames then computes the fractional cycle; this avoids the f32 increment drift that initially exceeded the 0.1% rate bar.

The four laws are balance (the Utility law), constant-power mono-component pan, ±45° stereo-vector rotation, and M/S width. Mode weights crossfade on a finite 10 ms ramp, rather than an asymptotic glide, so the chosen law reaches an exact endpoint. `depth = 0` and `mix = 0` take a direct dry branch in every law. M/S R is derived from the original `L + R`; a separately observed f32 mono sum can differ by at most one final-add ULP, which is the arithmetic observer's rounding rather than a changed M/S mid. The module has no delay line and descriptor latency is 0.

On the PC calibration session (Node 22, 48 kHz, 128 frames, five alternating 20 s EngineCore runs), the dense S&H/rotate case was **0.299% PC core**. Frozen Pro EQ 0.1.0 was **2.145% PC** in that same session; applying `0.299 × 4.335 / 2.145` gives **0.604% phone-core equivalent**, written to the descriptor. Direct compiled-WASM contracts cover dry endpoints, constant power (<0.1 dB), rotation, phase writes at beats 3/19/211, 0.1 Hz rate (<0.1%), S&H holds, mode changes and 60 s finite/non-subnormal extremes. Auditions are ignored under `auditions/autopan/`; their measured kick-and-bass results are in `measurements.json`.

**Review fix (2026-10-13).** Constant-power theta now spans a quarter turn, `(pan + 1) * 0.125`, instead of a half turn. The new compiled-WASM regression failed on a silent left channel at centre and negative correlation at the right extreme; after the fix both centred channels are equal within 0.05 dB of -3.0103 dB and neither extreme inverts. Centre is tested with depth 1 / width 0: depth zero remains the existing bit-exact dry bypass. The existing constant-power variation test is retained. No golden or CPU value changed; browser playback and listening remain unverified.

## 107. Psy Bass 0.4.0: super-saw and an optional second voice (task G, 2026-10-12, Sonnet clone)

`psybass` 0.4.0 adds, all appended and neutral at their defaults: `supersaw` (0 to 1, a crossfade from the saw/pulse blend into a stack), `super_detune` (cents, default 18), `super_voices` (3 to 7, default 5), and a second voice `v2_on` (0/1), `v2_semi` (-24..24, default +12), `v2_fine` (cents), `v2_wave` (0 saw, 1 square, 2 super-saw), `v2_level` (dB), `v2_cutoff`, `v2_reso`, `v2_env_amount` (driven by the SAME filter envelope as the main voice, so it rolls with the 1/16 and `env_link`), `v2_drive`. `wave`, `pulse_width` and every old address and default are untouched.

**Bit-identity.** With the new parameters at their defaults (and with them moved but not enabled) the 0.4.0 build renders sample-for-sample the same as the frozen 0.3.0 build (`packages/synth-dsp/test/fixtures/psybass-v0.3.0/`, the committed 0.3.0 wasm) for the default module, every pre-0.4.0 factory Sound and a free/driven/pulse set, over a line with slides, overlaps and a chord (`packages/synth-dsp/test/psybass.test.ts`, byte comparison). The crossfade is written `osc0 + supersaw * (stack - osc0)`, which is exactly `osc0` at 0; the second voice is `voice1 + v2Out` with `v2Out` exactly 0 when off. The same Faust functions (`sawShape`, `pulseOf`, `stageOf`, `driveOf`, `resoCompOf`) now serve both voices; the 0.3.0 expressions are the same operations in the same order, which is why the bytes match.

**Super-saw.** N saws, the centre one being the main saw itself and the other N-1 in symmetric pairs at +-detune/R, +-2 detune/R ... (R = number of pairs), each a `sawShape(frac(phase + offset), period)`: the very same `sawN(2, f)` polynomial as the main saw, so its aliasing is the main saw's, no better (no oversampling, no extra band-limiting; at high notes and wide detune the aliased products of the detuned copies beat against each other like the single saw's). Starts are spread by a golden-ratio phase offset per saw, deterministic (no random). The stack is summed and divided by sqrt(N) (equal power): about the level of the single saw (RMS of the filtered stack, G1 at cutoff 1500 Hz, against the single saw: 3 voices +1.9 dB, 5 voices +2.3 dB, 7 voices -0.2 dB, so it is matched in power but not exactly in perceived level; the detuned copies beat, and the filter is not linear in the sum). The six extra saws are `control()`-gated by `supersaw > 0` and by the voice count, so Faust skips them.

**The second voice** has its own oscillator (saw, the square from the saw minus itself half a period later, or the same stack at its pitch), its own pair of TPT stages with the same reso mapping and resonance compensation (against its own cutoff and pitch), and its own cubic drive, summed after the main voice's drive and before `level`, so it follows the notes, the slide and the tempo-locked amp envelope. `v2_semi` and `v2_fine` glide (10 ms), so changing them is a smooth pitch move, not a click.

**Sleeping, honestly.** Each branch is gated by a control-rate `control()` of the raw slider, which Faust turns into a skipped block. Cost asleep is not exactly zero: the crossfade glide, a multiply-add and the gate tests stay in the sample loop. Measured on this PC (EngineCore, 8 held notes minus asleep, five alternating 20 s runs after a 2 s warm-up, same session): 0.3.0 default 0.338% of a core per voice, 0.4.0 default about 0.41% (+20%, of which about a half each for the super-saw crossfade and the voice-2 path). A sample-rate gate (so a fade-out could finish before the branch sleeps) was tried first: it computes the whole branch every sample and cost 0.57%, so the gates are control-rate. Switching OFF is made click-free by `holdOff`: the gated value is carried on and decays with a 2 ms time constant (about 10 ms to silence) instead of dropping to 0, and the branch sleeps at once; it is bit-exact when the gate is open. The test switches each branch off at 24 phases with voice 2 loud and its filter open (and a 7-voice super-saw) and the biggest next step stays within 1.25x the waveform's own. CPU re-measured after this fix (phone-core, one session, reference 2.238% PC): default 0.846%, super-saw 7 voices 1.143%, voice 2 1.340%, both 1.927% (the descriptor).

**Quality.** 60 s at extremes (7 voices, 50 cents, reso 0.95, both cutoffs, drives 1, +6 dB levels, ratio +-24 semitones and +-100 cents; and a low/sync/link case): no NaN, no infinity, no subnormal sample, peak below 40 (the extreme set is deliberately silly). Click tests (`supersaw` 0 to 1 and 1 to 0, `v2_on` both ways, `v2_semi`, `v2_cutoff` sweep, `v2_wave` change, on a held note at sustain 1): the biggest sample step in the 100 ms after the change is within 1.6x the steepest step of the same render before or after the change, plus 0.02. No JS math at audio rate: the imports stay `_expf` and `_powf`, both at control rate (the ratios and the detune powers are computed from sliders once per block). No measured numbers are pinned.

**CPU** (phone-core units = PC x 4.335 / frozen Pro EQ 0.1.0 PC, `calibrate-cpu.ts`, one session, reference 2.275% PC): default 0.846%, super-saw 7 voices 1.143%, second voice on 1.340%, both with the super-saw second wave 1.927% (PC 0.437 / 0.590 / 0.692 / 0.995). The descriptor stores the worst (both on, 1.927%); 0.3.0's descriptor said 0.96% (an earlier session). These are PC-relative estimates, not a phone measurement.

**Face.** A "Waveform" segment (Saw, Square, Super) sits over `wave`, `pulse_width` and `supersaw` without changing any old song: Saw writes wave 0, Square writes wave 1 and pulse width 0.5, Super writes supersaw 1 (one gesture, one undo step). A song whose wave is a blend or whose pulse is narrow lights no segment and plays as before; its knobs still show it. Knobs for Super-saw, Detune, Voices; a "Voice 2" plate (latch, wave segments, semitones, fine, level, cutoff, resonance, env amount, drive), its controls dimmed while it is off. The layout has a Voice 2 plate and the three super-saw items in Osc.

**Sounds** (`apps/web/scripts/make-sounds.mjs`; `packages/synth-dsp/scripts/audition-psybass-v2.ts --fit`): Rolling + mid saw, Super roll, Square sub + super mids, Growl layer, each on the Rolling (link) base. Levels fitted so the bass alone on a 4-bar 145 BPM line (three 1/16 notes after each beat) has the integrated LUFS of the default Rolling (link): -20.20 LUFS, each within 0.01 LU (levels -8.4, -7.2, -10.8, -8.9 dB; sample peaks -7.3, -3.0, -4.2, -6.9 dBFS). WAVs (solo and over the kick) are in the git-ignored `auditions/psybass/`. They are NOT tuned by ear: the mid timbres need the user's listening.

**Review fix (2026-10-13).** `holdOff` now flushes only its disabled recursive product below 1e-20, using a local helper equivalent to `dyn_zero`; enabled values remain bit-exact. A test compiles the actual helper from this source, seeds positive and negative states, disables it and requires exact zero within 150 ms (and on the following block); it failed before the fix and passes after. The full Psy Bass tests still pass, including frozen 0.3.0 sample identity with the new branches dormant and branch-off click bounds. No golden or CPU value changed; listening remains unverified.

## 108. Wavetable W1: envelopes 3/4 and the second filter (2026-10-12, worker clone)

Wavetable is now descriptor 0.2.0. Its old parameter order and all old DSP branches remain intact; the appended matrix sources are `env3` and `env4`, and the appended target is `filter2_cutoff`. The new AHDSR helper is an original table-shaped implementation: the 65×257 curve lookup is built at module load, so the voice loop does no `pow`. Curve 0 is a linear segment, as WT1 was. Its direct segment contract reaches the 1 ms attack and release endpoint at sample 48 at 48 kHz; the release begins from the current value, so it has no discontinuity.

Filter 2 defaults to bypass. `single` retains the WT1 sum/filter expression; `serial` sends selected oscillator/sub/noise sources through Filter 1 then Filter 2; `parallel` averages the two filter outputs. The serial neutral-bypass contract compares sample hashes to single. Per-source flags default to Filters, so a legacy Sound takes the exact old path. The face gives Envelopes 3/4 their real controls, adds Filter 2/routing and draws the base/live cutoff band; browser geometry/listening remain for the coordinator.

The only completed local CPU result is a short, same-method calibration (three alternating 5 s PC runs, 48 kHz/128): Pro EQ 2.198% PC; cheap whole instrument 12.263% PC = **24.185 phone units**; old recorded reference 22.614. The heavy old-matrix case is 31.263% PC = **61.659 phone units** against old 55.774, +10.55%. This marginally misses the +10% W1 gate, and the required 20 s × 5 run could not complete in this worker shell (30-second hard command window kills the child); it is therefore not qualified and the descriptor CPU remains unchanged. The three new solo audition renders measured peak/RMS dBFS: rolling Env 3 −10.02/−24.34, dive Env 4 −15.04/−27.51, serial ladder −16.51/−30.65. They were rendered in `/tmp/wt-w1-audition`; the sandbox denies writing the real Downloads directory, so no user-listenable copy was delivered.

**CPU qualification (coordinator, the same session, old and new back to back, 5 x 20 s):** heavy 8x4 bend + ladder + LFO matrix 58.419 -> 62.197 phone units (+6.5 %, within the +10 % gate); two oscillators 8x1 LP 23.002 -> 23.441 (+1.9 %); single-oscillator cases unchanged within noise. The worker's +10.55 % was a short run against an older baseline. The subblock interpolation did not measurably cut cost; the new features fit anyway.

**W2 face continuation (2026-10-13).** The LFO tab now selects one of four LFOs, with a 0..1 phase grid, pen/move/remove gestures, 4/8/16/32 phase snap, Shift-held steps, seven painted presets and keyboard editing. Static preview uses the same `curveAt` model as the engine, including sparse curves' closing segment. The owned shape command now saves its curve and selects `lfoN_shape = 5` in the same update: the first stroke and its Drawn activation undo together. Model and host-parser tests pass; the browser geometry and pointer/keyboard checks remain unverified. The coordinator added the read side (`b610d7d`): `TableView.lfoShape(lfo)` in the plugin contract, implemented by the studio bridge from node data and following undo through the table view's existing subscription; the face draws once it is present.

## 109. Wavetable W2: LFO data and compatibility core (2026-10-13, worker clone)

LFO 3 and 4 append after the W1 source table (`env3`, `env4`, `lfo3`, `lfo4`); no persisted source or target index moved. LFO 1/2 without a saved `lfoN_mode` take the original tick path, using the old retrigger flag as Free/Trigger. Focused hashes for both old retrigger states match an explicitly mapped W2 state.

Drawn cycles are ordinary `ShapePoint` records under node data `lfo<N>Shape`. `lfoshape.ts` validates up to 256 points, compiles once to 1024 entries with the shared `curveAt`, and reads it linearly at audio rate. The 64-point contract is within 0.01 normalized bipolar units in the focused test. New modes use per-voice Trigger/Envelope state; Envelope holds its end after one cycle unless Loop is on; Delay writes zero and Rise reaches unity on its rounded sample count. Offline chunk determinism remains covered by the Wavetable compiler test.

The coordinator committed the source-index/live-Mode corrections as `ef7326a`. The continuation left the engine unchanged and reran those contracts in the 496-test focused gate. Re-rendered auditions after those corrections supersede the previous W2 numbers: drawn wobble peak/RMS -14.03/-33.35 dBFS; one-shot kick drop -12.21/-26.76; rise pad -12.10/-26.88. The kick-drop audition now names its Sound's sine tables explicitly (the earlier script silently used analog). All twelve engine auditions are finite and below full scale; these are solo renders without normalization and remain unheard by the user.

The 3 × 1 s short same-session benchmark is only a smoke measurement, not a CPU qualification: cheap complete instrument 15.159% PC / 30.537 phone units; heavy W1 scenario 33.969% PC / 68.428 phone units, Pro EQ 2.152% PC. It is noisier and higher than the qualified W1 5 × 20 s baseline; do not alter descriptor CPU. The coordinator must run the specified 20 s × 5 old-vs-new comparison.

**Coordinator CPU qualification (2026-10-13).** `bench-wt.ts --seconds 20 --reps 5`, master and W2 in the same session; the standalone oscillator rows match within 1 % (machine stable). First W2 build: cheap two-oscillator case **11.640 → 14.841 % PC (+27.5 %)**, heavy **30.158 → 32.917 % (+9.1 %)**: LFO 3/4 skipped the legacy path, so every voice ran `tickLfo` per sample even with no route reading them. Fix `b698c22`: an LFO no matrix slot reads is skipped (it is never heard; legacy LFO 1/2 keep their phase-only tick, so the bit-identity hashes hold). After: cheap **12.651 % (+8.7 %)**, heavy **31.385 % (+4.1 %)**; a `--json` rerun gave 12.654 % and 32.340 % (heavy spread ~3 % between runs). The remainder is structural (about 30 more parameters in every per-voice copy and smoothing pass), in line with W1's accepted +6.5 %. Descriptor CPU now **3.260 % phone per voice** (cheap case / 8, × 4.335 / 2.103 Pro EQ 0.1.0 PC in the same run), from 2.827.

## 110. Wavetable W3: matrix ports and source-to-knob gestures (2026-10-13, worker clone)

Descriptor 0.4.0 appends sixteen matrix slots, route curve/polarity/aux/bypass controls, Macro 5–8, random-per-note, aftertouch and pitch-bend sources. Every continuous knob is a native destination; all old source/target IDs and the W2 parameter prefix stay in order. Curve zero returns its operand directly, and Bipolar preserves the source's native polarity (old envelopes stay 0..1); Unipolar maps signed LFO/bend values to 0..1. A selected aux source multiplies the shaped route by its value times aux amount; Off is the identity regardless of aux amount. Internal modulation of route amount/curve uses the preceding voice control value, including the subblock path.

Fourteen SHA-256 audio fixtures captured from the unchanged W2 implementation match curve 0 / bipolar 1 exactly. Focused tests cover aux scaling, a patch-bay cable to `mod16_depth`, slot-16/new-source event streaming versus offline output, and 60 s / 2,880,000 frames at extreme settings with no nonfinite sample. Chip values are hidden read-only ports through `appliedParam()`, for the first sounding voice. Unused sources use separate preview state while the face watches them: observation must not change an LFO/envelope subsequently enabled by a route. The observed/unobserved activation regression is sample-exact.

The reusable `ModChip` and modulation context give knobs source-coloured rings, a ghost preview, Alt-drag amount, Shift+Alt polarity, and a keyboard equivalent for each gesture. The Matrix table adds aux, curve, polarity, bypass, source filtering, destination sorting and cosmetic row ordering; hidden extension rows appear when used or explicitly added. Route creation is a single multi-parameter `ParamBridge.begin()` gesture; no new bridge method. A real host regression found that eight route-member names overflowed the command envelope's 120-character label limit. `pluginbridge.ts` now falls back to a compact history label and handles slots 9–16 in its change fan-out; undo, redo, read-only source polling and cancellation pass on the actual song store.

Short same-session old-versus-new bench, Node v22.23.3 / Ryzen 7 5800XT, 48 kHz / 128, 3 × 1 s with the existing 2 s warm-up and active-minus-idle method: cheap two-oscillator 8×1 LP **13.173 → 13.446 % PC (+2.07%)**; heavy 8×4 bend/ladder/old LFO matrix **31.655 → 34.102 % PC (+7.73%)**. Pro EQ reference old/new 2.156/2.185 % PC; pooled 2.1705. Legacy voices copy and clear only the old control prefix until an appended destination is used. These short numbers are smoke evidence, not the full 20 s × 5 qualification; descriptor CPU remains the W2 qualified phone value.

Two factory Sounds and four solo auditions were added without normalization. Peak/RMS dBFS: macro brightness −17.09/−27.92; curved velocity pluck −15.84/−27.53; velocity-to-level curve 0 −16.06/−29.69; curve 0.6 −16.06/−30.40. Curve 0.6 minus linear RMS is −0.71 dB; difference RMS −42.93 dBFS; peak unchanged. All are finite and below full scale. They remain unheard and are in `/tmp/wt-w3-audition`; this sandbox cannot deliver to Downloads. No Vital source was read or ported; no new dependency.

Raw MIDI aftertouch/bend delivery is **not implemented**: `engine/core.ts` only forwards notes, panic and CC1 to the native Wavetable, and is outside this lane. The new sources work through numeric ports, automation and patch-bay cables. Chrome drag/ring/undo/menu/keyboard geometry, real audio playback and the full CPU qualification remain for the coordinator; no server or browser was started. Full gate details and proposed commits: `docs/workers/reports/wt-w3.md`.

## 111. Chain Canvas CC-E Stage 0: one Faust program (2026-10-13, worker clone)

The real Drive and Pro Filter sources compose in one Faust 2.89.2 program, with the real Delay in a stereo `~` loop at gain 0.5. Local `.lib` files are expanded with the DSP build's rule, then each module is isolated in `environment { ... }`; `vgroup("drive", drv.process)` and `vgroup("flt", flt.process)` expose every parameter as `drive/<p>` and `flt/<p>`. No VFS component loader or identifier rewriting is needed. The compiler's poly factory generates shared-memory WASM for a single effect, as in the DSP build; it requires no polyphonic host. The existing import allow-lists accept `_expf`, `_powf`, `_tanf`, and the build's parameter write/read checks pass.

Two seconds of deterministic stereo noise are finite and non-silent. Independent parameter changes in Drive, Pro Filter and the Delay return affect output. A bare impulse loop verifies `~` plus `@(d-1)` has precisely one sample at `d=1`; the real Delay's own musical echo time remains additional. The serial two-module version has maximum sample error **0** against the same modules as plain inserts in this run (test tolerance `1e-5`, no measured level pinned). Measured compilation: compiler initialization 46.47 ms; real feedback program 7,167.06 ms; serial program 4,768.81 ms; bare one-sample recurrence 18.21 ms. Five Stage 0 tests pass.

**Short CPU smoke:** the serial prototype is 4.861% of one PC core versus 4.970% for plain inserts (EngineCore, a held Psy Bass note minus that note alone, 48 kHz/128 frames, 2 s warm-up, three alternating 3 s runs, median). These are PC measurements with no canvas controls/taps, not qualified phone-core figures; no descriptor changed. Full qualification remains the coordinator's.

**Blocked after Stage 0:** synth needs a declared runtime dependency on `@grame/faustwasm` 0.18.5 for the Node compile service. Today it is only synth-dsp's dev dependency. The brief requires stopping for the coordinator's package/lockfile change. The graph compiler, cache/routes and engine/cable/macro/tap integration are **not implemented**. Report and proposed quiet-edit command: `docs/workers/reports/cc-engine.md`. Gates pass: typecheck, 6 focused test files / 112 tests, runtime bundle. Bundling also exposes a pre-existing stale `synth-core.js` foundation validation check; the coordinator must regenerate it for one-sample canvas loops. No browser or listening readiness is claimed.

## 112. Chain Canvas CC-E: controlled Faust graph and separate compiler process (2026-10-13, worker clone)

Stages 1–2 and the engine/Node portions of Stage 3 are implemented. The canvas is one shared-memory Faust effect with stereo main and stereo wire-tap outputs. The codegen reuses original module sources in environments, local-library inlining, the structural graph planner and descriptor latencies. Backward edges use `~` / `@(d-1)` at a 0.95 maximum gain. Branches, solo points and nonzero dry/wet are aligned; global mix 0 is the explicit undelayed bit-exact dry bypass. Native `mix`/`bypass` controls live at `x/params/<name>` to avoid the canvas's `x/mix`/`x/bypass` wrapper controls. Bypass uses a Faust counter-based 5 ms ramp with an exact endpoint; no TypeScript sample math was added.

**Compiler stays separate.** The app imports only the zod/type protocol and spawns the faust-compiler package's serve entrypoint. libfaust loads once and processes JSON lines serially; the client is asynchronous, checks imports/parameters and the main-output impulse, deduplicates builds and atomically publishes `(code, Faust version)` cache entries. GET serves only cache. This sandbox silently fails Node children with socketpair stdio; private POSIX FIFOs and numeric stdio work, without network. Separate open-file descriptions keep the parent's reader nonblocking. The helper idles out and tests close its owned PID. Windows portability is unverified.

**Faust can remove controls for silent ports.** A Mix with only input 1 connected lost levels 2–4. Distinct hidden zero anchors at the node inputs retain native controls even for silent or identical inputs; host parameters/specs omit those anchors, whose runtime values stay zero. The regression checks every Mix level remains addressable. Root dry bypass preserves signed zero; zero addition within a wet node can normalize it. Scheduling shadows also prevent an intentional last-node → out delay being misclassified as feedback.

**Performance:** Stage 0's bare serial composition was about 2.2% cheaper than inserts. The final controlled canvas/tap path measured **5.318% PC core versus 5.051% for plain Drive → Pro Filter inserts** (one held Psy Bass note minus itself, EngineCore at 48 kHz/128, 2 s warm-up, three alternating 3 s runs, medians): about **5.3% overhead**, with noisy earlier short runs around 5–8%. These are PC smoke figures, not phone-core qualification; public descriptor CPU is unchanged and cached cost is marked unmeasured. Full qualification is the coordinator's. Compilation is **17.90 s** for the final two-node controlled program, versus Stage 0's 4.77 s serial prototype. Trials with `-O0`, `-O1`, `-mcd 0` and flat/prefixed definitions were all around 18 s with maximum sample error 0. O0/O1 were absent from effective compile options (not an activated optimization level); flat definitions gave no benefit, so environment wrapping is not the observed bottleneck. A main-process timer continued during the child compilation.

**Verified:** 9 focused files / 136 tests, typecheck, four runtime bundles, diff check and sellable licence audit. Contracts cover real module equality, crossover/four-input Mix, disconnected controls, aligned branches, a finite 60 s one-sample loop, exact dry/bypass endpoints, value-only updates, actual inner cable movement, macro conversion, tap outputs, old-program retention during edits/presets, offline cache/preparation/render, cache hits/deduplication and helper error recovery. The tsx CLI audit was socket-denied; the one alternative `node --import tsx` invocation passed.

**Coordinator handover remains:** lockfile dependency edge; browser-safe helper exports; POST orchestration and quiet `set_canvas_compiled`; inner face/bind/readback aliases and cable counting; a hidden tap parameter (not found in the native descriptor) and hover feed key `<owner>/<canvas>/tap`; `/bpm` and `/beat` writes in songEvents/light monitoring; async export callers; active-hash CPU budget lookup. No browser/live/ear verification, and no claim of a complete end-to-end face or tempo-change integration. Exact hooks, measurements and proposed commits: `docs/workers/reports/cc-engine.md`. New work is uncommitted; the user runs pushes.

## 113. Chain Canvas hybrid: installed effects first, only tight loops compile (2026-10-13, worker clone)

The coordinator's hybrid decision supersedes §112's whole-canvas runtime. Ordinary inner nodes now run as `<owner>/<canvas>:x` with native parameters, using the installed Faust modules and existing graph latency compensation. A tight SCC (an internal delay below 128 samples) compiles independently only with one incoming and one outgoing audio wire; missing/pending/failed or unsupported components play in the block graph with 128-sample feedback. The route prepares all supported SCCs in one request, with individual hash/facts/error results. The page's fingerprint covers loop structure alone, and the existing quiet command stores a compatible JSON loop manifest in `compiled.structure`; no routing/schema edit was needed. A persisted validator warning remains a coordinator patch in the worker report.

Permanent per-port Faust Blends, edge strips and solo routes keep value changes out of `structureKey`. The prebuilt control has raw dry, aligned dry and wet stereo inputs: global mix 0 is exact undelayed dry through latent Drive; mix/bypass fades reach their endpoint after 5 ms. Output gain is in that Faust control to preserve dry bits. Its 3,157-byte shared-memory module builds once in 36.80 ms (Faust 2.89.2), retaining original-source and standard-library notices; playback never compiles it. Utility's one-node sample loop compiled in 61–75 ms; a real 3D Delay loop/clock case takes about 5 s. The source/codegen/helper/cache remain separate from shipped compiler code.

Targets, macros and taps now resolve inline or into a ready loop. Virtual parent macro bases feed ordinary converter rows, including cables into those macros. Wire hover watches the post-Blend source/secondary port; compiled loops use their local tap selector and extra output. Scheduled windows, tempo changes, light-engine arm/updates and seeks write compiled `/bpm` and `/beat`. Browser startup plays fallback before cached loop downloads; the static Blend is transferred to the worklet as bytes, honoring its Module-transfer restriction. Server/CLI exports prepare asynchronously. Freeze waits for a quiet compiled state if preparation would change its captured source hash.

**Evidence:** 12 focused files / 185 tests, typecheck, four runtime bundles, web build, diff check and sellable audit pass. The factory Psy lead graph equals plain inserts without compilation; the 0.95 one-sample loop is finite for 60 s; independent SCCs, pending/missing/unsupported fallback, stable value updates, cables/macros and taps are covered. The Acid melody through the factory chain is byte-equal to the plain graph: `/tmp/cc-hybrid-audition/{canvas,plain-inserts}.wav`, 2.655 s at 48 kHz. It remains unheard; Downloads is outside this worker's writable roots.

**CPU parity is not achieved.** Three warmed alternating 2 s PC runs measure the factory effect increment at 10.527% of a PC core for hybrid versus 9.677% for plain inserts (+8.8%; total programs 11.121% versus 10.218%). Effects use unchanged math; always-present controls add work. These are smoke figures, not phone units or a qualified bench. Descriptor CPU is unchanged; its canvas budget is unavailable rather than a false zero. A neutral Blend routing fast path in `engine/core.ts` is a candidate, outside this lane's file ownership. No browser/live/hardware/ear verification or running server. Details, coordinator validator patch, reproduction commands and proposed unmade commits: `docs/workers/reports/cc-engine.md`.


## 114. Polish 0.1.0 and the shared true-peak guard (2026-10-13, worker clone)

Polish is an original master enhancer: input trim/optional 20 Hz cut, three LR4 bands (120 Hz / 2.5 kHz), linked RMS upward/downward soft-knee gain and makeup, shared ADAA shapers in Eco 1× or HQ 2×, low-side removal/mid width, slow glue and the new true-peak guard. Amount drives the blend and the character depths together. One table owns Tight/Warm/Dense/Clean constants; these are starting assumptions, **not ear-qualified**. Eight factory presets, the generated effect catalogue registration and a complete AutoFace placeholder are delivered. The bespoke face is another lane. No Pro Multiband, schema, command or validation edit.

`truepeak.lib` is ours (Apache-2.0): four original 24-tap normalized Blackman sinc phases, a 4× reconstructed detector, and a conservative absolute-coefficient safety bound. A 129-frame hold and 48-frame reduction mean at 96 frames of audio look-ahead include each interpolation window in every contributing sample's applied gain; release only lowers that gain. This bounds the chosen FIR even while gain changes. Reserve 0.25 dB plus independent longer 8×/64-tap tests cover +12 dB bursts and clipped high-frequency sine at 44.1/48/96 kHz. This is not certified standard conformance or a guarantee for all continuous-time reconstruction filters. The conservative bound can flatten cancellation-heavy/high-frequency material earlier; listen to that tradeoff.

Limiter 0.3.0 appends hidden permanent `true_peak` (default off); the old sample path remains bit-identical to the pre-edit captured 0.2.0 binary (full float-buffer comparisons at three gain/ceiling/release settings). Its meter follows the selected mode, and default/off freezes the TP detector. Both modes retain **96 frames** of latency. A visible switch in the existing Limiter face needs the face/coordinator lane; the host parameter works now.

Polish always declares **102 frames** (6 shaping alignment + 96 limiter). The exact delayed Amount-zero input nulls bit-for-bit, including startup and subnormal input floats. Above zero, dry shares the crossover/stereo all-passes and shaping timeline. HQ reuses `driveos.lib`'s original allpass arms as one 2× stage; adjacent points share ADAA history. Its frequency-dependent phase remains, so timeline compensation is not an exact wet-phase inverse. Coefficients glide before the LR4 filters, keeping trig at control rate; character constants/type weights glide.

Auto gain is a slow closed-loop K-weighted level match of **actual limited output**, with three-second exponential power and gain poles, one stereo correction capped 0.25…4. The first feed-forward attempt lost 2–3 LU after the guard; a multiplicative meter-feedback loop includes that attenuation without another audio delay. The unweighted version exceeded the pink-noise LUFS bar by 0.016 LU in Clean; using our analysis package's K-weighting equations in Faust fixes the cause, without relaxing ±1 dB. It cannot restore a hot input's level when the ceiling/correction bounds prevent it. The separate offline audition match uses gated integrated BS.1770 LUFS.

**Final CPU**, five alternating 20-second EngineCore runs per case, 48 kHz/128 frames, two-second warmups, behind held Psy Bass minus itself. Frozen Pro EQ 0.1.0 reference compiled into ignored audition evidence; new PC × 4.335 / reference PC. The table below is a phone-equivalent estimate, not a phone measurement; only Polish and Limiter CPU descriptors are written, all other module outputs preserved.

| Module | Mode / character | PC core % | Reference PC % | Phone-core estimate % |
|---|---|---:|---:|---:|
| polish | Eco 1× / Tight | 5.537 | 2.165 | 11.087 |
| polish | Eco 1× / Warm | 5.824 | 2.151 | 11.737 |
| polish | Eco 1× / Dense | 5.473 | 2.160 | 10.984 |
| polish | Eco 1× / Clean | 5.370 | 2.173 | 10.713 |
| polish | HQ 2× / Tight | 6.811 | 2.168 | 13.619 |
| polish | HQ 2× / Warm | 7.157 | 2.161 | 14.357 |
| polish | HQ 2× / Dense | 6.749 | 2.161 | 13.539 |
| polish | HQ 2× / Clean | 6.638 | 2.150 | 13.384 |
| limiter | Sample peak | 0.112 | 2.148 | 0.226 |
| limiter | True peak | 0.769 | 2.147 | 1.553 |

Descriptor maxima: Polish **14.357%** (Warm HQ), Limiter **1.553%** (TP on); worst Eco **11.737%**. Branch gating makes Eco cheaper and keeps default Limiter near its original cost. The initial always-running quality branches measured around 13.2% in both modes; those figures are superseded. HQ exceeds the 10–13% research estimate. Default compiled JS calls per 128-frame block: Polish pow 2 / sin 3 / cos 3 / exp 6, Limiter pow 2 / exp 1; fixed Tape/K-weighting warps only at init. Every driven character/quality has a control-rate import regression.

**Verification:** 38 focused files / 689 tests pass, including 12 DSP contracts (exact Amount-zero and legacy off nulls, TP ceiling, ≤1 dB low mono loss, 60 seconds of full-scale noise then 60 seconds of silence in all eight character/quality combinations, ±1 dB short-term pink-noise match, all character transitions, macro depth, import rate, latency and hidden parameter contracts). Typecheck, both no-measure DSP builds and sellable audit pass. Web build and derived surface gates are recorded in the worker report. No whole suite, browser, network, spend, commit or push.

**Auditions:** a deterministic eight-bar 145 BPM offline-engine master (Kick, the rolling 1/16 Psy Bass, original built-in drums, Acid melody), dry plus each character at Amount .5/1 in HQ. All nine listening files are **−17.56 LUFS** after constant-gain BS.1770 matching. Raw processed LUFS range **−18.53…−18.16**; final trims **+0.60…+0.98 dB** are outside the plugin, for listening. Renders/CPU evidence stay in ignored `auditions/polish/`, produced by `scripts/audition-polish.ts` / `measure-polish.ts`. The sandbox's owned clone is the delivery location; the coordinator can place copies in Downloads. **Listen next:** tune all four original characters by ear, judge kick movement/pumping, stereo and the guard's conservatism. No subjective quality or live browser/audio qualification is claimed. Scope, gate numbers, full CPU/LUFS tables and proposed commits: `docs/workers/reports/polish-dsp.md`.

## 115. LFO bar sync (2026-10-13, Sonnet clone)

- **Bar divisions.** The LFO's `sync` gains 11 = 1 bar, 12 = 2 bars, 13 = 4 bars, 14 = 8 bars (appended; `SYNC_BEATS` stays 11 long because the Wavetable's LFO reads it). The Random source keeps its 0..10.
- **Anchored to bar lines.** The phase of a bar division counts in bars (`barsAt` in `time.ts`: the meter map's count, each meter point starting where the last one's whole bars ended), so phase 0 is a bar line in 4/4, in 7/8 (3.5 beats) and across a tempo change (bars are beats divided by the bar's length, so the tempo does not enter). A free-running one reads the loop-folded position (a seek or a loop agrees with continuous play); a retriggering one counts bars of the playback beat from its note.
- **`anchor`** (appended, 0 default): with 1 a synced note value restarts on each bar line (phase = beats since the bar line over the note length). It is ignored with retrigger (the note is the restart) and for free Hz. A rate or sync edit keeps the phase only until the next bar line, then the bar restarts the cycle.
- **Bit-identical at 0.** The golden `modulators-anchor0-fixture` was recorded on the engine before the edit (six synced and free LFOs through tempo, meter, loop, retrigger and phase); it passes unchanged.
- The `anchor` name is a plugin parameter id from now on; do not rename it.


## 116. Chain Canvas neutral routing CPU fast path (2026-10-13, approved worker follow-up)

The user approved the narrow `engine/core.ts` change after §113's 8.8% canvas overhead. A settled prebuilt canvas Blend at mix 0/1 and output gain 0 dB now copies raw dry/wet rather than computing Faust. Initial/fade computes settle the existing 5 ms state before a block edge admits copying; any moved control resumes that state immediately. No DSP equations or modules changed. Copies keep taps and later in-place buffer writers correct. Fully muted canvas routes skip once their ramps settle; successive unity routing copies reuse span-local peaks of canonical positive-zero buffers, retaining meter/tap and summing behavior. Delays keep their history and invalidate those caches.

Byte comparisons against `EngineCore(...,{canvasFastPath:false})` cover neutral endpoints, control moves/reversals inside blocks, gain/solo/edge ramps, taps/meters, sums, 44.1/48/96 kHz, subnormal samples and partial render chunks. Existing hybrid contracts pass. Values retain `structureKey`.

Same-session short CPU comparison: held Psy Bass source, factory Psy lead effects, 48 kHz/128, 2 s warm-up and five alternating 2 s measurements with source subtraction. Effect medians: optimized canvas **10.191% PC core**, plain inserts **10.245%**, disabled canvas **11.234%**. Effect overhead **−0.52%**, within noise; whole-program overhead **+0.26%**. The under-2% smoke target is met, with full phone/long-run qualification still the coordinator's. Raw runs `/tmp/cc-fast-cpu-final.json`; gates and proposed unmade commits in `docs/workers/reports/cc-engine.md`. No live/browser/ear qualification or running server.

## 117. Wavetable W4: mip warps, phase ports and local bar-clock contracts (2026-10-13, worker clone)

Wavetable descriptor 0.5.0 appends ten warp IDs after the existing seven: asymmetric, flip, remap/fold, AM, ring modulation, phase distortion, harmonic stretch/shift and spectral low/high-pass. The original static warp implementations transform periodic frames or conjugate Fourier bins and build the existing mip pyramid at nine signed amount anchors; playback interpolates the amounts, frames and mips. This implements the published harmonic-amplitude idea recorded in the repository research. No Vital/GPL source was read or ported; no dependency was added. AM/ring use a separate half-Nyquist source/carrier read and interpolate the filtered product against the original full-band dry carrier, preserving continuity at zero depth. Product depth fades to dry as either oscillator's highest detuned fundamental approaches SR/4. Oscillator 2 is the source for oscillator 1; the reverse source is per-voice and delayed one sample. A source used for AM/ring is its pre-product carrier, preventing a recursive product chain.

`osc1_phase`, `osc2_phase` and both random-phase ports append after the W3 meters. The zero defaults preserve the old seeded unison scatter; random phase adds a separate seeded per-note offset, with its amount available as a matrix destination. Phase destinations explicitly use the audio-rate matrix path; old routes keep their existing scheduling. Four LFOs append Bars (1/2/4/8) and Anchor to bar. Bars use quarter-note beats per bar (6/8 = 3), and a meter origin; Free and Trigger anchor to song position, while Envelope remains note-relative. Anchored sample-and-hold is keyed by cycle and seed, so a seek returns to the same cycle value. **Host handoff:** add wavetable to BEAT_SYNCED and deliver beat, beats_per_bar and bar_origin at windows/seeks/loops and tempo/meter points. `events.ts` and other host files were not edited; a local stand-in and EngineCore parameter events verify the contract. Current production meter/seek delivery is incomplete.

Ten pre-edit W3 fixtures (all seven legacy warps, defaults, unison and slot 16) remain sample-exact, including explicit new zero phase defaults. New warps equal dry exactly at amount zero and converge at ±1e-8. Coherent 4096-point FFT checks at 6/9/12 kHz and amounts −1/−.37/.37/1 stay below stored 1e-6 energy ceilings; maximum above 20 kHz is 4.381e-11, maximum off the legitimate harmonic grid 2.190e-11. An intentionally unfiltered nonlinear signal fails the same ceiling. Each new warp runs 60 s at extreme pitch/amount/eight unison copies; an additional full W4 instrument run stresses both filters, a phase route, seek and meter change. Offline queued events and live block streaming are bit-identical; real browser playback remains unverified.

**Short CPU smoke**, 3 × 2 s, two-second warmups, 48 kHz/128 frames, alternating pre-edit W3 and W4 EngineCore runs in one process, active minus asleep. Frozen Pro EQ 0.1.0 medians 2.324/2.486% PC, pooled 2.385%; phone estimate = PC × 4.335 / 2.385. Cheap two-oscillator 8×1: 17.133 → 16.935% PC (−1.16%); old heavy 8×4 bend/ladder/LFO: 44.202 → 44.754 (+1.25%), 80.342 → 81.345 phone units. New remap/stretch heavy 57.374% PC / 104.284 phone units; AM/ring heavy 66.529 / 120.924. No descriptor CPU was overwritten; qualification is the coordinator's full bench. Oscillator 3 was skipped: the old heavy case already exceeds the directional 60-unit budget. Removing per-copy closures and redundant dry reads reduced one candidate's new-heavy measurement from 160.813 to 57.374% PC; that motivated the optimization, not a standalone performance guarantee.

**First-use limitation:** building the two new-heavy banks took 487 ms in setup. Banks are shared and the cache retains two modes per table; active voices retain their current/previous banks. A cold mode selected by an engine parameter event can therefore stall the render Worker. Warmed steady-state CPU and offline determinism do not qualify cold switching in Chrome. Do not claim uninterrupted live switching until this is checked or bank preparation is moved ahead of playback. A 32-frame bank is 22 MiB; a maximum-size 256-frame asset costs 176 MiB per bank at 48 kHz. Faust can take the playback lookup/interpolation, phase smoothing, AM/ring and matrix math; FFT/table generation remains host preprocessing. No voice migration was attempted in this lane.

Three Sounds and six original offline-engine float WAVs are in `/tmp/wt-w4-audition`, without normalization. Peak/RMS dBFS (dry → warp): FM bell −15.29/−24.41 → −15.31/−26.97; sync sweep −20.77/−30.39 → −22.68/−35.46; remapped growl −23.74/−45.50 → −27.01/−41.34. All are finite and below full scale; no ear-quality claim. This lane stays in the owned clone, so the coordinator must deliver listening copies to Downloads. Report and proposed unmade commits: `docs/workers/reports/wt-w4.md`. No server, browser, network, spending, commit or push was used.

## 118. Production-readiness review: freeze identity omits MIDI source state (2026-10-14)

Source review at `764e5b5`, requested by the user, is in [`improvements-gaps.md`](improvements-gaps.md). The report distinguishes implemented capabilities, verified gaps, unverified integration paths and proposals. No runtime code changed.

**Reproduced in memory with Node/tsx:** a `Song.parse` fixture with one Lite Synth channel and an enabled `midi` source → instrument `cutoff` connection passes `validateSong` with zero errors. Changing only the saved MIDI control value from 0.1 to 0.9 in a structured clone leaves `channelFreezeHash(song, "lead")` identical. The hash includes `connections`, `surface`, `shapes` and `macros` but not `song.midi` (`packages/synth/src/freeze.ts:55`). Thus the invalidation function cannot distinguish the changed source value. An audible frozen/unfrozen comparison and the browser journey were not run. Follow-up: hash relevant MIDI source dependencies and add a regression for affected versus unrelated changes.

Other directly inspected production limits: `engine/stretch.ts` caps the stretcher pool at 16 and `engine/audioplayer.ts` falls back to tape when acquisition fails; stem export omits group buses and their processing (both `node/render.ts` and the generated README in `node/export.ts`); `schema/song.ts` has no placement-owned gain/fade fields. The W4 cold-bank risk in §117 remains distinct from its subsequently completed host-clock handoff (`f334c56`). These are report findings, not fixes or new performance measurements.

Validation scope: read-only source inspection and the in-memory hash reproduction, plus documentation/link checks. No user songs, samples, servers or audio settings were changed; no full suite or browser/listening gate was run.

## 119. Stretch guard: offline pitch is never substituted silently (2026-10-14)

G02 changes the Signalsmith acquisition policy, without changing stretch equations or the song schema. `EngineCore` passes its `offline` option to each `AudioPlayer`. Both production Node construction sites (`node/render.ts`, including export/freeze/stems and render jobs, and `node/fit.ts`) opt in. Offline instances are separate from the live pool and have no capacity ceiling. If Signalsmith cannot create an instance, rendering throws an error naming the block and placement instead of playing tape. The render engine version changes so previously cached tape substitutions are not reused.

Live playback still permits 16 checked-out stretchers and uses tape when capacity or library availability prevents stretching. Each affected voice retains its placement/block identity and reason; reconciliation compares the requested placement, avoiding repeated restarts of a fallback. Engine replacement returns the old audio leases before warming the next engine. Offline instances never enlarge the live allowance.

Render-ahead reports the current affected voice count and up to five placement/block/pattern ids with reasons beside CPU/underrun telemetry. Transport also includes this in its CPU snapshot so the existing page snapshot can carry it into the single `session.stretchFallbacks()` getter. The desk status bar polls that getter every 250 ms: for example, “3 stretched clips play as tape: too many at once”, or “stretching unavailable” for library failure. Its tooltip lists affected ids. Finished/cut voices clear the count; stopped playback clears the displayed warning. This describes the render cursor, so the existing ahead buffer and telemetry cadence can delay its correspondence with audible playback.

Structural regressions check 20 simultaneous offline stretcher instances and their separate tempo/pitch arguments, 16 live instances plus four capacity substitutions, unavailable-library behavior through both the player and actual file renderer, host ids and seek lease recovery, and warning markup/clearance. Existing stretch/audio tests were left unchanged. No new DSP, licence, CPU measurement, browser check, listening claim or server start. Gate details and sandbox limitations are in `docs/workers/reports/stretch-guard.md`.

## 120. Wavetable W5: load warming and sliced cold banks in render-ahead (2026-10-14, worker clone)

The compiler records each Wavetable oscillator's saved warp (including an applied Sound) and the integer range reached by direct painted y/z shape cables, using the existing converter. Shape interpolation, inversion, additive rows and smoothing can pass intermediate modes, so the range is conservative. A non-shape cable, including a macro, leaves the target's other modes lazy: no all-mode preallocation. Preparation metadata is non-enumerable so parameter/shape edits retain their existing graph identity. Render-ahead warms at initial/stopped load, queues later revisions during playback, and handles late Wavetable sample delivery through its existing deferred rebuild. Offline EngineCore construction also warms the compiled mode list.

Render-ahead units and their note-on voices use request/lookup rather than the full synchronous bank builder. A cold request leaves the current oscillator bank and mode sounding; the existing 5 ms fade starts at the next render block after completion. One shared queue gets **1 ms and at most 32 operations per RenderAhead.step**, including steps with a full ring. A yielded operation is one periodic frame transform, validation, mip allocation, forward FFT or frame/mip inverse FFT. The deadline can overrun by one indivisible operation; this is cooperative scheduling, not a hard realtime guarantee. Only one partial bank is allocated at once. Original W4 equations and float32 rounding are shared by the synchronous and sliced generators; no synthesis math, parameters, descriptor CPU or dependencies changed.

Shared bank retention uses a **256 MiB byte budget** and LRU order across tables, replacing the old two-mode-per-table policy. At 48 kHz it accommodates one 176 MiB maximum import bank and several 22 MiB factory banks. Current banks, fading previous banks and completed banks awaited by live voices are protected through weak voice leases. Expired/released leases are removed; retired voices release their banks, and previous bank references clear when the fade ends. The budget is a retention target: compulsory held banks can exceed it, plus one in-flight bank (up to 176 MiB at 48 kHz, 240 MiB at the kernel's 768 kHz maximum), temporary source frames and FFT scratch. Base table mips are separate. Preparation does not promise every warmed mode remains resident if a song exceeds the cache budget; evicted modes use the same sliced fallback. Readback `preparing_warp` returns 1 while a selected mode waits and 0 after handover through both the existing parameter and applied-value seams, without adding a parameter port. A dedicated face status slot was not found; no face edit.

**PC cold-switch measurement:** Node 22.23.3, npm 10.9.9, repository baseline `e649e2d`, 48 kHz/128-frame chunks, one held voice, imported periodic analog frames, None → harmonic-shift at amount .7. `packages/synth/test/wt-w5.measure.ts` measures the actual RenderAhead.step wall time, including preparation, rendering and ring publication; the mock consumer advances the ring between steps. Same script before/after, no concurrent local gates during measurement. Before: 32 frames first/worst **188.651 ms**; 256 frames **1,201.065 ms**. Final after: 32 frames first **0.819 ms**, worst **2.872 ms**, ready after **196 steps**, total measured step time **241.486 ms**; 256 frames first **0.156 ms**, worst **2.241 ms**, ready after **1,378 steps**, total **1,528.389 ms**. These are single-session observations, not timing assertions or Chrome deadline qualification. Step count is measured preparation latency, not a promise of browser wall latency. The 32-frame worst step exceeds one 128-frame quantum (2.667 ms); render-ahead buffering is still required.

Three 4,096-frame stereo hashes captured before W5 cover six static bank modes in pairs, including non-block-aligned changes between already-warm modes; they remain exact at chunk sizes 128 and 511. Tests cover no synchronous build during cold live parameter writes/note-on, continued old-bank samples, bounded operation count and eventual different output, saved/Sound/y/z warm-up, lazy macro reach, stable graph identity, late assets, LRU eviction across tables, and protection of current/fading/awaited banks. Existing W4 quality/legacy tests also pass. Browser hardware playback, audible transition judgement, many-node stress and the separate stopped light/live AudioWorklet host remain unqualified. The light/live host still constructs a default synchronous EngineCore; this lane enables sliced preparation only in render-ahead. Original base-table mip construction on structural asset loads remains synchronous. Report and gate counts: `docs/workers/reports/wt-w5.md`. No server/browser, network, spend, commit or push.

## 121. G01 fixed: a cabled MIDI control's value is part of the freeze identity (2026-10-14)

`channelFreezeHash` now carries `{id, value}` of every MIDI control that an enabled cable in the hashed connections reads (§118). Offline renders play a modulate link at its saved value, so moving the control makes a freeze stale; a new device, channel or CC for the same control does not. The field is present only when such a cable exists, so every freeze made before this change keeps its hash. Move links need nothing new: they write the knob's own value, which the patch already hashes. Tests: `packages/synth/test/freeze-midi.test.ts`.

## 122. Oracle C2 server: measured admission, baked loops and read-only jobs (2026-10-14, worker clone)

Lane F implements the free pipeline in `apps/server/src/oracle.ts`: one persisted Oracle job covers generation, a bounded ACE reject retry, gate, Demucs, conform and asset ingestion. The page receives a schema-valid cell proposal and owns the quiet song commit; the server never writes the song. GET only reads saved state, including terminal results after restart; interrupted work gets a failed recovery answer without a write or automatic retry. The mounted Origin/Host guard precedes work. Existing SPA fallback can return HTML for an unknown GET after a build; its 200 is not evidence of an API generation handler.

Gate numbers come from `analyseTempo`/`analyseKey`, never a model. Policy tests supply measurements: nearest half/normal/double tempo within 10%, same key mode and at most ±2 semitones; unknown tempo/key rejects when required. Drums/fx ignore key, speech skips measurements. Exactly one ACE reject retry gets a new seed; MiniMax and own audio never retry. `gate.conformedAt` and the pure stale helper compare the original tempo/key snapshot with the song. This does not qualify model adherence.

Signalsmith owns offline tempo/pitch corrections, with the same latency warm-up as AudioPlayer and an explicit failure if unavailable. A request asks for N+1 bars; the finite-buffer seam edit blends the continuation after bar N into the cropped head over 20 ms, preserving exactly N bars. Demucs runs on admitted raw audio; full audio and its four stems receive identical conform/seam edits. The bass/other/vocals sum is saved once as float-WAV nodrums. Insufficient continuation or mismatched stem durations fails explicitly. A long loop slowed in the measured source can run short after correction even with the extra requested bar; only gate rejection triggers the automatic retry.

All produced assets carry recipe/seed/engine/version/weight names/licence/terms provenance, MiniMax release checks and child parentIds. Local accounting remains $0 and counts Demucs GPU seconds once across four outputs. Weight checksum/loaded-weight attestation was not found; helper version is recorded as not reported when absent. Terms dates use the repository's 2026-10-13 trial/policy, not a new terms audit; own terms are not found and its recorded licence is inherited.

**Coordinator blocker:** the broker routes text2music/cover to turbo with no caller model option. Base is selected only for continue; the continuation slicing contract was not found. ACE base and Continue recipes therefore get an explicit 422, with no silent turbo substitution. Enabling base needs a broker/protocol change outside lane F ownership. No schema/command/validator/engine/Python/web edits. Tests use fake.ts WAVs, injected measurements, real library/ledger and real Signalsmith, with probing/fingerprinting mocked. GPU, browser, memory/CPU, listening and safe hand-testing qualification were not run. Gate counts, web contract, proposed unmade commits and the targeted coordinator question are in `docs/workers/reports/oracle-server.md`.

## 123. Oracle C2 engine scheduling, row mixing and compatibility (2026-10-14, worker clone)

Oracle's live unit now uses one AudioPlayer against the engine's shared decoded-sample table, with one selected cell per row. Launch, stop, scenes, keys and stem views run as engine events. Launch boundaries are computed from the audible frame using the transport's absolute playback-beat clock. Beat quantization uses quarter-note beats; bars follow the meter map (7/8 is 3.5 beats). Meter changes start a bar; 2/4-bar groups count across those changes. A loop wrap is a launch line even when its endpoints cut a bar short. Tempo-map conversion follows the existing scheduler: looped musical position does not reset the absolute playback frame clock.

**Accuracy and late presses:** the native output's first nonzero sample lands on the requested boundary frame when that frame has not yet been rendered. Already-buffered sound cannot be replaced: an event whose boundary was rendered enters at the render cursor, with AudioPlay.startFrame left at the original boundary. The source therefore enters in phase, with the same 5 ms late-entry envelope, rather than starting the clip's head late. oracle-state reports both the requested boundary and actual entry frame, and each row's original phase frame. An open window can request the existing 20 ms shared monitor through transport.monitorOracle; the web/session lane owns visibility and transport playback.

Cells, their assets and selected key/quantize values are separate oraclePlans; unit structure contains none of them. setSong updates the plan without replacing the player. Pure Oracle sample arrival mutates the same sample table and requests no seek or new epoch. If an asset is also used by an ordinary audio pattern or sampler, those consumers retain their existing sample-arrival restart policy. An unloaded or unready cell launch is ignored; loading it makes a subsequent press playable. Stem switching retains the original phase/rate/end frame. A keys voice uses the existing Signalsmith pool and ±24-semitone clamp, and exposes the existing capacity/unavailable tape substitutions through stretchFallbacks. Offline Oracle units ignore all performance operations; recorded takes play through ordinary audio units.

**Tempo-ramp limit:** the repository time.ts map is constant between tempo points; continuous tempo ramps were not found. The launch boundary converts through all applicable points, but a playing region's rate is fixed at launch (launch BPM divided by the baked/conformed BPM, when supplied). Subsequent tempo-plan changes do not continuously retime that voice. A host timing edit still follows the existing transport seek/reset policy.

**Row mixing completed after the coordinator approved the gain hook (2026-10-14):** AudioPlayer.render now optionally accepts a per-voice gain envelope on absolute frames, before summation. The hook owns entry/region fades; null retires a voice and releases its stretcher, while explicit stop retains the existing 5 ms cut. Without a hook the existing audio-channel sample arithmetic is unchanged. Oracle uses it for independent row1_level…row8_level and gain (dB; -Infinity is silence), and a sine/cosine launch replacement over xfade ms (0…2000, fixed at launch). Interrupted replacements snapshot every outgoing coefficient and scale the group together, preserving summed coefficient power. Row level edits affect all its tails; row slots follow the current grid row order. A stem replacement retains its phase and uses the crossfade instead of stacking a late-entry fade. Zero xfade retires the old group immediately; stop cuts every tail of its row. No schema or descriptor parameter IDs changed, and no alternative players or source copies were introduced.

**Compatibility evidence:** before changing AudioPlayer, three 8,192-frame stereo renders (tape resampling, late entry, real Signalsmith stretch, each with overlaps, fades, cuts and reconciliation) were captured as SHA-256 fixtures, together with the pre-hook AudioPlayer source hash. They remain bit-identical at chunk sizes 128 and 173. Mixing tests verify rendered orthogonal-source power through a full fade, isolated rendered components through three interrupted replacements, zero-xfade replacement, all eight row-only -Infinity mutes, global gain, live row levels/reorder, stop of all tails, and finite/chunk-identical output. Equal-power coefficients do not guarantee constant summed audio level for correlated sources.

Final focused gates: 8 files pass, 105 tests pass, 2 known ffprobe tests skipped by name (107 total). Typecheck and web build pass; runtime bundles and SAG/surface graphs regenerated in that order. Prior launch, meter/tempo/loop, phase, stop/scene/view, real Signalsmith transposition, pool, offline silence, stable structure and no-seek checks also pass. Browser, ear, CPU qualification and end-to-end session/recorder integration were not run; lane E is complete, and the coordinator owns the merged testing window. Gate details, fixtures and the unchanged message contract are in docs/workers/reports/oracle-engine.md.

## 124. Task L: key-to-sound latency on the desk, measured and cut (2026-10-14, follows §64 and §66)

**Cause of the user's 1/3–1/2 s.** A key played on a track that is not armed takes the render-ahead path: it is placed at the render cursor, behind the audio already in the ring. Measured headless on the Browser checks song (`~/pw/desk-latency.mjs`, which reads the transport's `bufferedMs` plus the context's `baseLatency` and `outputLatency`): playing, unarmed **384 ms in the ring + 21 ms base + 96 ms output ≈ 500 ms**. Armed, the shared monitor's 20 ms floor applies (§66), but only after the ring drains: about 400 ms after the arm. Before this task, the desk armed a track only when a roll window opened or at the first key press, so the first notes, and every note on a track the roll was not showing, came late.

**What changed:**
1. **The selected track is armed** as soon as it is selected (T27; `desk/selection.ts` → `armSelected` in `audio.ts`). The drain happens on selection, not on the first key. When a view lets go of its own arm (the phone's `useArm`), the selected track stays armed, not nothing. The desk always has a selected track (the first instrument until you pick one; FL's rule), so an armed track exists from the first play.
2. **The PC asks for `latencyHint: "interactive"`** (the phone keeps `"playback"`, §22). Headless: base 21 → 11 ms, output 80–96 → 40 ms. `?latency=playback` (or `interactive`) in the address overrides it.
3. **The shared monitor's floor learns** (`AheadFloor` option `learn`, only in `MONITOR_AHEAD`). It used to fall 5 ms after every clean 10 s, walk back into the floor where it ran dry, and raise again: **3 dropouts a minute** at 20–35 ms, the same with either latency hint, so not caused by the hint. Now after a dropout at F it never returns below F + 5 ms. The floor is also kept across track switches, so switching tracks does not relearn with dropouts. The phone's main floor keeps falling back to its minimum (its tests are unchanged).

**After (headless, the same script):** playing and armed, about **11–32 ms in the ring + 11 + 40 = 60–80 ms**; stopped (the light path), 2.7 + 11 + 40 ≈ **53 ms**; a track switch while playing stays at the short floor (no drain); **0 dropouts in two minutes** (was 3 a minute).

**Not done, on purpose: "flush the ring on arm."** Throwing away the rendered audio needs a fresh engine at the audible position (a seek): voices and reverb and delay tails cut on every selection change while playing. Arming on selection makes the drain happen before the first key in practice, so the flush is not worth the artefact.

**Limits.** Headless Chromium has no real device: `outputLatency` here is not the PC's, and dropouts in real Chrome may differ. The user's real-Chrome check is part of the wave's merge gate. PipeWire still runs at quantum 1024 (21 ms a period, `pw-metadata -n settings`); `~/Downloads/pipewire-lowlatency.conf` lowers it to 256 (the user applies it, no sudo; fall back to 512 on crackles).

## 125. GPU smoke of the Oracle cell pipeline; Demucs stems at the source's rate (2026-10-14)

The first real run of Oracle web part B against the GPU (two ACE turbo cells, 4 bars at 145 BPM, on the Browser checks song through `POST /api/oracle/<song>/cells`) generated both cells in about 145 s, then **failed both at the stems stage**: "Demucs stem lengths do not match the Oracle cell". Cause: ACE writes 48 kHz; `htdemucs_ft` runs at 44.1 kHz and `demucs_server.py` saved its stems at the model's rate, so `conformOracle` (whose `srcOut` is a sample count over the file's rate) gave the stems a slightly different length from the cell. **Fix:** the Demucs helper resamples each stem back to the source file's rate (`demucs.audio.convert_audio`) before writing; checked on the real files (a 44.1 kHz stem of 361,620 frames becomes 393,600, exactly the 48 kHz source). This also gives the general stem split (`stems.ts`) stems at the source's rate. A loaded helper keeps old code: `studio gpu release` unloads it.

**After the fix:** both cells ready on the first attempt. The gate measured 145.1 and 143.2 BPM and conformed both to 145 (`stretched`, 6.621 s for 16 beats), with drums, bass, other, vocals and no-drums stems. Peak load: ACE about 4.5 GB RAM and 9 GB VRAM. `~/pw/desk-oracle.mjs` then passed 6/6 in headless Chrome: the face opens on Grid, launched cells light as playing while they sound, the shared monitor carries the recorder (0 overruns), the take lands as two audio blocks ("Oracle · Drums", "Oracle · Bass") in one undo step, and one undo removes it.

**A worker beside the GPU (the user chose to run it anyway):** Grok compiled Faust from source with four parallel compilers (about 400 MB each) while ACE was loaded; available RAM fell to 1.5 GB and swap reached 6.3 GB. The poll's guard paused the GPU queue at 1.5 GB; the run resumed once the compile ended (10.9 GB available). The rule stands: no GPU model beside a worker's builds.

## 126. Task L2: a "key to ear" readout and a 10 ms monitor floor on the PC (2026-10-15, follows §124)

**What changed.** The page now passes its own floor for the shared monitor (`createTransport` option `monitorAheadMs`, carried by the `monitor` message to `ra.monitor(channel, aheadMs)`): **10 ms on the PC**, while the phone keeps the 20 ms default. The learning floor from §124 still raises it after a dropout and keeps it raised. The Dev panel has a new **Key to ear** row: the ring's buffered audio while playing (one 128-frame quantum when stopped, the light path), plus the context's base and output latency, shown as "about N ms".

**Measured headless** (`SOAK=2 ~/pw/desk-latency.mjs floor10`, Browser checks song, lane B's Terra run busy on the CPU): armed and playing, 11–37 ms in the ring; the floor learned from 10 to 30, then 40 ms after **one dropout in the first minute and none in the second**. Totals are 62–80 ms, the same as §124; stopped, 53 ms. Headless Chromium on a loaded PC cannot show what 10 ms gives. Real Chrome on an idle PC, with the user's Launchkey, is the check (merge gate), and the readout shows the number there.

## 127. DAW Wave 2b: findings from the merge gate (2026-10-16)

- **An undo that needs `undefined` is lost over JSON.** An `update` primitive's inverse holds the old value of every patched key; when the key did not exist, the inverse sets it to `undefined`, which the envelope (JSON) drops on its way to the server. So undoing a mute (`muted: true` added) left the note muted; Bake to tempo's `stretch: undefined` never reached the server (Wave 2). The pattern that works: **replace the item in place** (remove, then add at its index) for any edit that adds or removes an optional field; both directions invert exactly. `set_notes_muted` and Bake do this. A general fix (an explicit "unset" in the update primitive) is open.
- **A spied zustand method leaks past `restoreAllMocks`.** `vi.spyOn(store.getState(), "edit")` patches the current state object; any later `set` (a quiet commit, here the range growing after Ctrl+B) copies the spy into the new state, where `restoreAllMocks` cannot reach it, and every later test in the file runs with the mock. Restore the real method with `setState` after each test (`playlist-range.test.ts`).
- **A post-fader strip tap costs about 0.014 CPU percentage points** (lane D's render-ahead benchmark, PC; median of the local runs). It shares the four tap slots with the faces and turns off the silent-strip skip while open.
- **Journeys (`~/pw/desk-gestures.mjs`):** drawing 4 notes after adding a Psy Bass went from 5 gestures to 4 (the face no longer covers the roll); arranging 16 bars with ranges from 10 to 7 (maximise, Bar grid, one drag, then Ctrl+B four times; the range doubles).
- **New songs split the multi-track Roll clip by track** (`psySong`): the user heard Kick, Bass and Drums but saw only one "Roll" clip on an unnamed lane. Existing songs keep their clip; right-click it, Split by track.

## 128. The blind listening session: Psy Bass Sounds and Polish characters (2026-10-18)

Lane L4's renders (`packages/synth-dsp/scripts/listening-blind.ts`): each Psy Bass factory Sound on the same 2-bar rolling phrase at 145 BPM, dry; each Polish character (amount 1, auto gain on) on the Psy template's 2 bars. Every render gain-matched by DSP (ffmpeg integrated LUFS) to its set's quietest: spread before 2.5 LU (bass) and 1.3 LU (Polish), after 0.0 LU; true peaks under −3 dBTP. Shuffled names, the key held back until the user had scored (1–5) in a local page.

| Score | Psy Bass Sound |
|---|---|
| 5 | Rolling (link) (the template's default), Rolling (filter env), Square sub + super mids |
| 4 | Rolling + mid saw, Round (filter env), Round (link), Growl layer, Accent bass, v2 free, Super roll |
| 2 | Punchy (filter env), Punchy (link): "bass is too short" |

Polish: **Tight 5**; Clean, Warm, Dense 4.

**Decisions (the user):** the two Punchy Sounds are removed from the factory set (186 Sounds remain); Tight stays the default Polish character (it already was: index 0). The super-saw Sounds did not stand out as harsh by ear (§107's worry), and the default bass was confirmed blind. Rolling + mid saw, Rolling (link) and Rolling (filter env) measured the same loudness and peak; the user still told them apart (4, 5, 5). The Psy Bass plugin (`../psy-bass`) still carries the 12 Sounds in its frozen Sound list: changing it there is a plugin-versioning decision (not made).

## 129. DAW Wave 3: the frame budget and what the merge found (2026-10-18)

**The lag the user felt** ("the GUI looks like it's struggling to keep up"), measured headless with `~/pw/desk-frames.mjs` (Browser checks song; playlist, mixer and one instrument open; 5 s idle, 5 s playing; fps from a rAF counter, React commits from a `__REACT_DEVTOOLS_GLOBAL_HOOK__` stub):

| | idle fps | idle commits/s | playing fps | playing commits/s |
|---|---|---|---|---|
| Before Wave 3 | 60 | ~8 (audio off) / ~47 (audio on) | 28 | ~40, each re-rendering the whole desk |
| After the lanes S + P | 60 | 47 | 54 | 53 |
| After the merge fixes | 60 | **8** | **60** | **~34, each a leaf** |

- **The two biggest causes were not in the plan:** (1) the controller tick (`desk/performance/controller.ts`, every 25 ms) wrote `useMidiLearn.setState({ previews: {} })` whenever no controller ride was active, a fresh object 40 times a second, so every store listener ran; (2) the mixer meters were React state in the mixer body (`useMixerMeters` → `setReadings` 30×/s), so each meter frame re-rendered every strip, fader, knob and send. Fixes: write the previews only when something is shown; the meters live in a per-key store (`createMeterStore`, `useMeterReading` with `useSyncExternalStore`) and only a meter whose numbers changed re-renders.
- **The planned causes** (lane S, Terra): the guard light posted its reduction 30×/s (now on/off edges only, a boolean in the store); `session.ts` `read()` rebuilt its view per call (now cached on its inputs); Ears rebuilt its tap and two worklets on every selection (now a debounced lease swap); the step grid filtered notes twice per cell (now indexed per row). Lane P (Sol): playlist blocks memoised with the playhead on its own layer driven by a ref on the audible clock, cached waveform spans, the popover anchor measured once.
- **What still commits while playing:** the position LCD and the Kick face (~14/s each), the status bar and the CPU readout (a few per second). Each is a small leaf. Candidates for a ref-driven display later, not needed for 60 fps.
- **The budget is a check now:** `~/pw/budgets.json` `frames`: `fpsFloor` 50, `commitsCeiling` 40 (the first ceiling, 15, was set before we could see what a commit costs; the count is per commit, not per render size).
- **Probing commits, a trap:** a fiber's `PerformedWork` flag stays set on subtrees React skipped, so counting flagged fibers blamed components that never rendered (a hook-free button looked like it rendered 37×/s). Count a fiber only when it is new in this commit *and* its `memoizedProps` or `memoizedState` differs from its alternate. An unminified build (`npx vite build --minify false`) gives real component names for one probe run; rebuild minified after.
- **A server restart is part of a merge that adds a command:** the user's running server rejected `split_into_repeats` with 422 until it restarted (server code is not hot). Browser checks of a new command run on a second server (`STUDIO_PORT=5195`, a copy of the data folder) when the user's server must stay up; that server cannot own the GPU broker (`/api/gpu/status` answers 400), which is expected.

