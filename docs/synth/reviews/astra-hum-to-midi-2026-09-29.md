# Sing-to-MIDI in the Synth tab

**This is feasible on this phone.** The strongest first version is: **sing a short phrase → see the detected melody → hear it on an instrument → correct anything uncertain → place it on the grid.** It can work entirely locally, without cloud generation or a large model.

Recommendation: browser pitch tracking and syllable detection for immediate feedback and an editable result; reuse the existing **on-device Basic Pitch server helper as an optional second opinion**. Keep recording separate from instrument assignment so one performance can become a lead, bass, harmony or arpeggio.

This report draws on [index.md](/root/projects/creation-studio/index.md), the [earlier review](/root/projects/creation-studio/docs/synth/reviews/astra-2026-09-29.md), [PLAN.md](/root/projects/creation-studio/docs/synth/PLAN.md), [LABS.md](/root/projects/creation-studio/LABS.md) and the current analysis/synth code. No files were changed, packages installed, servers started or paid APIs called.

## 1. Feasibility and recommended pipeline

The demanding problem is **recognising intended notes and rhythm**, particularly repeated syllables. Detecting the frequency of a reasonably clear solo voice is already practical with lightweight DSP.

Here, “server” means the existing Node/Python processes **on the same phone**. Moving inference there does not increase available RAM or CPU, but it avoids adding a browser ML runtime and reuses working infrastructure.

| Approach | Size and memory | Latency | Fit for this project |
|---|---|---|---|
| **YIN / McLeod pitch tracking** | No learned weights. Small JS implementation and reusable buffers; no additional WASM memory required. Proposed budget: **under 20 MB incremental browser memory**, including a short recording and analysis buffers. | With a proposed 16 kHz analysis stream, 512–1,024 samples cover **32–64 ms**. Target visible feedback within **80–150 ms**, including smoothing and scheduling; device latency adds uncertainty. | **Best default.** Cheap, transparent and suitable for isolated humming/singing. Background instruments and octave ambiguities remain problems. |
| **pYIN** | No learned weights, but candidate probabilities and sequence decoding add computation and storage. | Full-sequence decoding is naturally a final pass; streaming requires bounded lookahead and revisions. | Useful offline candidate if simpler smoothing fails. Do not transplant a full Python implementation into the audio callback. |
| **CREPE-tiny** | Approximately **487k parameters**, or **1.95 MB of float32 weights**, excluding serialization/runtime. Proposed browser runtime budget: **50–150 MB**, to be measured. | Uses **1,024 samples at 16 kHz: 64 ms of audio**; default output spacing is 10 ms. Neither number establishes inference speed. Require sustained processing faster than arrival before enabling live use. | Plausible optional refinement. TF.js has an upstream browser demonstration; ONNX would need a validated conversion. No reason to add it before testing existing approaches. |
| **SPICE** | Paper encoder: **2.38M parameters ≈9.5 MB float32**. A reduced **180k-parameter** research variant exists; verify the actual distributed artifact rather than assuming that size. Runtime/preprocessing memory is additional. | Paper uses a **32 ms hop**, which is not total latency; constant-Q analysis needs additional context. Phone inference speed is unmeasured. | Browser TF.js and mobile deployment are documented. Less attractive than CREPE-tiny for the first experiment because it adds another preprocessing/model integration. |
| **Existing Basic Pitch, Python/ONNX** | Upstream `nmp.onnx` is only **225 KB**. Python, ONNX Runtime, dependencies and intermediate tensors dominate memory. Reserve a provisional **200–600 MB process envelope**, then replace it with measured peak RSS. | Approximately **2-second model windows**, processed after recording. Cold Python startup and preprocessing matter. No verified phone turnaround estimate exists in the inspected code. | **Best available optional final-pass model**, already demonstrated on arm64. Polyphonic capability is useful for library material but can produce unwanted extra notes from vocal harmonics. |

**Evidence:** [Pitchy](https://github.com/ianprime0509/pitchy) implements McLeod in JavaScript and returns pitch plus clarity; [pYIN documentation](https://librosa.org/doc/0.11.0/generated/librosa.pyin.html) describes YIN candidates followed by Viterbi decoding. CREPE’s [implementation](https://raw.githubusercontent.com/marl/crepe/master/crepe/core.py) specifies its architecture; its [documentation](https://github.com/marl/crepe) covers frame timing and smoothing. Parameter counts above are reported in the [SPICE paper](https://arxiv.org/pdf/1910.11664); Google documents [SPICE browser/mobile availability](https://blog.tensorflow.org/2020/06/estimating-pitch-with-spice-and-tensorflow-hub.html). Basic Pitch’s [model artifact](https://github.com/spotify/basic-pitch/blob/main/basic_pitch/saved_models/icassp_2022/nmp.onnx) and [constants](https://raw.githubusercontent.com/spotify/basic-pitch/main/basic_pitch/constants.py) establish its size and input window.

**All runtime-memory envelopes and responsiveness targets above are engineering budgets, not measurements on this phone.** Weight size alone is a poor predictor of total memory.

**Recommended implementation:**

1. Capture mono PCM with `getUserMedia` and an **AudioWorklet**, timestamped by audio frames. Use the actual capture/context sample rate; resample properly to 16 kHz for pitch analysis.
2. Keep the worklet limited to capture, timestamps and inexpensive level measurements. Feed a bounded ring buffer to **one analysis Worker** running McLeod, initially evaluating Pitchy.
3. Analyse pitch every 10–20 ms; retain voicing/clarity, energy and spectral-change features. Draw a restrained live melody trace, with provisional note blocks.
4. On Stop, perform better segmentation and sequence smoothing in the Worker, using the complete phrase. Present a playable draft immediately.
5. Offer **“Try another transcription”** using existing local Basic Pitch. Compare candidates; never silently replace corrected notes.
6. Commit the selected interpretation as ordinary Synth MIDI notes. The transcription machinery is then unnecessary for playback/export.

A pure YIN/McLeod implementation **can** run inside an AudioWorklet, but this phone already has a documented 2.7 ms audio deadline problem. Put substantial analysis in a Worker unless measurements establish safe callback headroom. Chrome documents this worklet/Worker division and its scheduling tradeoffs. [AudioWorklet design guidance](https://developer.chrome.com/blog/audio-worklet-design-pattern)

Start with a **30-second take limit**. One 30-second mono float32 buffer is **5.76 MB at 48 kHz**, or **1.92 MB at 16 kHz**. Store inactive takes locally and decode only the selected one. Pause heavy synthesis during final inference; run one heavy job at a time.

For a later neural experiment, test CREPE-tiny in a Worker with a pinned local artifact. Compare TF.js against a validated ONNX export; do not assume GPU acceleration. Start ONNX WASM with one thread and account for the additional runtime/memory instance. [ONNX Runtime Web configuration](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)

## 2. Turning a pitch curve into musical notes

The pipeline must preserve **three separate things**: the original performance, the detected interpretation and the user’s corrected notes.

| Problem | Proposed treatment |
|---|---|
| **Repeated “la la la” on one pitch** | Detect attacks independently of pitch changes. Combine amplitude dips/re-attacks, spectral flux, changes in harmonicity and voicing transitions. A voiced “l” may contain no silence, so a silence gate alone will merge notes. Split at credible attacks even when pitch remains unchanged. |
| **Continuous humming** | Pitch changes can delimit notes, but two identical intended notes without any acoustic re-articulation are fundamentally ambiguous. Offer **Split here** and, optionally, rhythm tapped separately by the user. |
| **Vibrato** | Estimate note centres robustly in cents, using a short median/smoothing window and hysteresis. Preserve the residual curve separately. Do not create a note each time vibrato crosses a semitone boundary. |
| **Scoops and slides** | Identify stable destinations and sustained pitch changes; associate a brief scoop with its destination note. Offer **Clean notes / Keep slides**. Sustained glides can remain expression data where the instrument supports it. |
| **Octave errors** | Compare fundamental/harmonic candidates with nearby confident frames and a broad singer range. Penalise isolated octave flips, but allow genuine octave leaps. Show uncertain cases with an easy **Octave up/down** correction. |
| **Singers going flat** | Estimate global tuning offset from confident stable regions before rounding to semitones. Offer optional slow drift correction anchored to a reference/key. Bound it carefully: an intentional descending phrase must not be “corrected” into a stationary pitch. |
| **Breaths and background noise** | Use adaptive noise/voicing thresholds and mark uncertain spans. Do not interpolate a continuous note through every breath or interruption. |
| **Velocity** | Derive relative dynamics from the take’s envelope, with compression and a constant-velocity option. Phone automatic gain control makes recorded amplitude an imperfect measure of intended force. |

Use `69 + 12 × log2(frequency / 440)` for continuous MIDI pitch, but **round after segmentation and tuning estimation**, not independently on every frame. Initial smoothing/refractory settings around 40–100 ms are tuning parameters; validate them against fast notes and syllables rather than imposing a universal minimum note length.

**Tempo and placement:**

- **Default: sing to the song’s click.** Give a one-bar count-in, record into a selected region and preserve pickup notes. The existing song tempo wins.
- Timestamp against the **audible transport**, not the render-ahead cursor or UI clock. Record capture-frame origin, output-clock mapping and calibration offset. The earlier review’s F07/F10 are prerequisites.
- **Free singing:** first retain seconds. Estimate pulse from onset intervals, offer half/double-time alternatives, then let the user tap the beat or mark the first beat and phrase end.
- Sparse solo singing cannot always establish tempo, meter or downbeat uniquely. Essentia’s existing BPM analysis can supply another candidate; it should not become unquestioned truth.
- For an existing song, fit the take to its tempo. For a new song, offer **Use my timing** or **Fit to steady tempo**, preserving a seconds-to-beats map.

**Key and scale:**

Use the song key when supplied. Otherwise score candidate keys from stable note durations and phrase context; show alternatives when ambiguous. The current Basic Pitch helper counts note occurrences, so repeated short syllables can dominate its histogram. Prefer duration/confidence weighting for this feature.

Keep **tuning correction**, **scale snapping** and **transposition** separate. “Snap to C major” is not equivalent to moving a correctly sung D-major melody into C major. Scale snapping should be optional and previewable, particularly around intentional chromatic notes.

**Grid strength:** retain raw beat positions and calculate:

`editedStart = rawStart + strength × (nearestGridStart − rawStart)`

Expose **Timing: Natural → Tight**, plus a simple grid choice. Quantise note lengths separately; preserve ordering, positive durations, rests and repeated-note boundaries. Do not merge two syllables merely because both round to the same grid point.

**Confidence and correction:** show uncertain notes with both an icon and a colour, using labels such as “pitch unclear” or “possible extra syllable.” Pitch clarity is not a calibrated probability that the whole note is correct. Provide **Hear voice / Hear instrument**, tap-to-select, pitch arrows, split/join, length controls and Undo; dragging should be optional.

Basic Pitch already exposes note, onset and contour outputs, but the present wrapper returns only a MIDI path, count and pitch-class histogram. Extend the adapter to retain evidence for correction. Also override unsuitable defaults: upstream’s roughly **128 ms minimum note length** can lose fast notes, and its MIDI tempo default is **not a detected performance tempo**. [Basic Pitch inference implementation](https://raw.githubusercontent.com/spotify/basic-pitch/main/basic_pitch/inference.py)

## 3. Phone UX and the ABC example

Put **“Sing an idea”** beside Keys and the pattern-record button inside Synth. The first screen needs only **Record**, **Click on/off** and **Fit to song / Sing freely**. Technical detector settings belong behind an advanced panel.

The flow should be:

1. Select a song region or start a new idea; optionally hear a starting note.
2. Tap Record, grant microphone access, hear/see the count-in, then sing.
3. See input level and emerging notes without needing to watch a tuner.
4. Stop; immediately hear the draft through a simple melodic instrument.
5. Record another take if desired. Take cards provide Voice/Instrument playback and **Use this take**; never choose a favourite solely from detector confidence.
6. Correct highlighted notes, choose timing strength and audition a role.
7. Tap **Add to song**: one undoable action creates the pattern, instrument assignment and playlist block.

**Headphones:** recommend wired/USB headphones for a steady click and reduced bleed. Treat Bluetooth as a separately tested route with its own latency calibration. With phone speakers, offer **count-in then silent recording**, with a visual pulse; continuous click or backing can contaminate transcription.

Request echo cancellation, noise suppression and automatic gain control off for clean musical capture where supported, and inspect actual settings. A separate speaker mode can experiment with echo cancellation, but should not promise clean separation. Browser constraints are negotiated capabilities, not guarantees. [Media Capture specification](https://www.w3.org/TR/mediacapture-streams/)

Do not play the captured microphone back through the speaker by default. Live instrument monitoring can be an optional headphone feature after latency testing; visual preview is sufficient for the first release.

| “Use as…” | Result |
|---|---|
| **Lead / Melody** | Same corrected notes and rhythm, assigned to a melodic preset. |
| **Bass** | Preview one or two octaves lower: **−12 / −24 semitones**. Check the instrument’s useful range. |
| **Chords underneath** | Generate a separate accompaniment pattern; keep the melody intact. This requires harmony selection, not merely adding parallel triads to every note. |
| **Arp** | Use the melody as a changing root sequence, or use proposed chords as the arp’s note pool. Let the user hear the distinction. |
| **Drums from beatbox** | Switch to a separate rhythm/classification mode and place hits in the Step Grid. |

**ABC end to end:** the user opens Synth, chooses 120 BPM and taps **Sing an idea**. After four clicks, they sing the ABC tune using “la.” If they begin on C, its opening appears as **C C G G A A G—**: the repeated C, G and A syllables must remain separate.

They hear the instrument version, split a merged pair if necessary and move Timing toward Tight. They choose **Lead** and add it to the song. **Also use as Bass → Two octaves lower** creates a separate pattern, leaving the lead editable. **Chords underneath** offers two or three local accompaniment previews.

If they sang in another key, preserve that first and offer **Move to C major** afterward. The app transcribes what they performed; it does not need to recognise the song title or substitute a stored ABC melody.

## 4. Extensions worth building

| Extension | Concrete local design | Effort |
|---|---|---|
| **Harmonise my melody** | Generate a second voice using the chosen scale/chords, register limits and smooth voice leading. Offer “close,” “open” and “occasional harmony”; preserve the original line. | **M** |
| **Bass and chords underneath** | Score a small set of diatonic chord sequences against strong-beat melody notes, allowing passing tones. Penalise awkward voice movement and excessive chord changes. Derive root/fifth bass patterns or feed chord roots into existing psy generators. Seed alternatives for reproducibility. | **M** |
| **Beatbox to drums** | Ask for a few examples of the user’s “boom,” “ka” and “ts.” Detect transients, extract short spectral features, and classify against local templates. Show uncertain hits for kick/snare/hat reassignment. Start with sequential hits; simultaneous sounds are harder. | **M** constrained; **L** general |
| **Sing to automation** | Map pitch to filter cutoff and loudness to a macro. Calibrate a comfortable vocal range, smooth values and define hold/return behaviour during silence. Store editable automation using stable parameter addresses. | **M** after automation contracts |
| **Sing a variation** | Select a phrase, sing its replacement against the same count-in, then choose Replace, Alternate or Keep both. Later allow “keep rhythm, replace pitches” after sequence alignment. | **M**; robust alignment **L** |

These need no generative model or API spending. Their value depends on good defaults, audible alternatives and reversible edits.

**Lyria guidance has a narrower honest scope.** Current batch documentation describes **text and image inputs**, not sung-audio or MIDI conditioning. RealTime accepts weighted text prompts and generation controls such as BPM, scale and density; its documented API does not expose a note-by-note melody input. A “MIDI DJ” interface does not establish MIDI melody conditioning. [Batch API](https://ai.google.dev/gemini-api/docs/music-generation), [RealTime API](https://ai.google.dev/gemini-api/docs/realtime-music-generation)

A viable feature is **“Make a backing inspired by this idea”**: derive a text brief locally from the corrected MIDI—key, tempo, range, rhythmic density and harmonic suggestions—then show the exact brief and price before sending. The notes can be described in text, but faithful reproduction is unverified.

Preserve the sung melody on the local synth and fit selected Lyria audio around it. Per **LABS §§4–7**, do not promise exact duration, grid alignment, faithful key/motif adherence or isolated stems. Do not offer “send my humming to Lyria” until the selected endpoint demonstrably supports it and the user explicitly approves that voice upload.

## 5. Milestones, contracts and tests

Keep the earlier review’s order. This feature should influence contracts now without delaying the first usable kick/bass song.

| Stage | Addition |
|---|---|
| **M2a: contracts** | Capture/take references, raw timing, note IDs, provenance, expression references, musical roles and analysis-result commands. Define sensitive-source handling. |
| **M2b: engine hardening** | Audible-clock recording alignment, input/output calibration, interruption handling and reliable same-pitch retriggers. |
| **First result** | Preserve kick/bass scope. Include timing/retrigger fixtures; no requirement for a complete singing UI. |
| **Second result** | Share audio-to-pattern import with M8. Bring forward the minimal melodic instrument and piano-roll corrections. Ship **Sing an idea v1** here, or immediately afterward as a focused M9a input slice. |
| **Third result** | Connect vocal expression to the established macro/automation system; the patch canvas uses the same underlying data. |
| **Expansion** | Free-tempo alignment, advanced harmony, beatbox, optional neural refinement and expressive MIDI export. |

**Schema decisions to reserve now:**

| Entity | Required information |
|---|---|
| **Capture/take** | Stable ID, optional local audio asset, sample rate/frame count, capture-clock origin, selected song region, transport epoch, calibration offset and interruption spans. |
| **Analysis result** | Source region/hash, algorithm/model version, settings, frame-time convention, optional curve asset, suggested notes and separate pitch/onset/timing diagnostics. |
| **MIDI note** | Stable ID, pitch, start/duration in beats, velocity; optional source-time span and expression reference. Corrected notes remain valid if voice audio is deleted. |
| **Musical context** | Tempo/meter mapping, key/scale with origin and uncertainty, reference tuning, take-seconds-to-song-beats anchors. |
| **Derived pattern** | Source pattern/revision, transform type/settings/seed and materialised editable notes. Role and instrument routing remain separate. |
| **Privacy** | Sensitive-source flag, retention choice and export/cloud restrictions that propagate to derived assets. |

Store large pitch curves and audio outside `song.json`; reference them through the bounded asset service. Preserve unquantised timing. Follow the earlier recommendation to reconcile the 1/960-beat grid with MIDI export, preferably using **PPQ 960**.

Keep capture and model loading in browser/server adapters. Put deterministic segmentation, quantisation and musical transforms in the pure core, accepting arrays/events rather than importing DOM or Python dependencies.

**Command API:** distinguish analysis jobs from document edits. Proposed operations:

- `analyze_take`, `get_job`, `cancel_job`: return candidates and diagnostics without altering the song.
- `commit_take_as_pattern`: atomically add selected notes, channel assignment and playlist block.
- `split_note`, `merge_notes`, `update_notes`, `quantize_notes`, `transpose_pattern`, `derive_accompaniment`.
- Shared `apply_commands` envelope with base revision, idempotency key, validation, diff and undo support.

Reanalysis must create an alternative, never overwrite manual corrections. Microphone recording starts through the browser’s visible user action; CLI/MCP can operate on already-authorised local takes.

The existing [toMidi wrapper](/root/projects/creation-studio/packages/analysis/src/python.ts) also needs job isolation: it currently selects the newest `.mid` in an output directory. Use a unique job directory and explicit result path, expose cancellation, preserve note/onset evidence and report missing helpers without attempting installation.

**Test plan:**

1. **Exact synthetic fixture:** generate a vowel-like harmonic source with an amplitude envelope and voiced “l”-like transitions; use seeded noise. A pure sine alone does not exercise syllable detection.
2. **ABC opening golden:** at 120 BPM, MIDI pitches `[60,60,67,67,69,69,67]`, starts `[0,1,2,3,4,5,6]` beats, lengths `[1,1,1,1,1,1,2]`. Expect seven distinct notes and an eight-beat pattern. This explicitly tests repeated pitches.
3. **Controlled variants:** add vibrato, scoops, global detuning, gradual flattening, dominant second harmonics, breaths, fast repeated notes, click bleed and 44.1/48 kHz capture.
4. **Musical ambiguity:** genuine octave leaps, chromatic passing notes, rubato, pickups, triplets, sustained humming and intentionally ambiguous same-pitch repetitions.
5. **Real voice fixtures:** opt-in local recordings covering comfortable low/high registers, soft/breathy singing and room noise. Annotate intended notes manually; do not commit private recordings.
6. **Measure separately:** pitch accuracy, note precision/recall, repeated-note split rate, onset/offset error, octave errors and correction count. Proposed clean-fixture gate: exact pitches/count and onsets within 50 ms before quantisation; real-voice thresholds require a baseline.
7. **Integration:** MIDI round-trip, bass transpose, undo, save/reload, alternative takes, deletion of original voice and retained pattern playback. Parse expected MIDI events rather than compare file bytes.
8. **Phone acceptance:** sequential warm-device tests for preview latency, final-pass time, peak RSS, worklet glitches, interruption recovery and multiple takes without accumulating decoded buffers. Test headphones and speakers separately.
9. **Failure/privacy:** denied permission, missing Python helper, cancelled job, disk-full, screen lock and network inspection confirming that recording/transcription sends no voice to external services.

## 6. Risks, privacy and effort

The principal quality risk is **false certainty**: a plausible piano-roll melody can still contain merged syllables, octave errors or unwanted scale corrections. Make corrections fast and preserve the performance instead of hiding uncertainty behind an “AI accuracy” percentage.

The principal device risk is **contention**. Chrome, synthesis and Python share 3.5 GB. Load ML only when requested, bound buffers/jobs, release inactive analysis state and stop inference when recording begins. If final processing is slow, the browser draft must remain usable.

**Voice stays local by default.** Record into temporary local storage; offer **Keep voice recording** explicitly. “Keep notes only” should remove associated raw audio and temporary copies while retaining the musical pattern. Sensitive takes must be excluded from automatic cloud describing, judging, embedding and backups that leave the device.

Project sharing/export should default to MIDI and permitted assets, with a separate choice to include voice recordings. Cloud consent must identify **what will be sent, where and for what purpose**. An earlier approval to generate music is not approval to upload the singer’s voice. `store:false` does not replace consent or establish universal provider-retention guarantees, as the earlier review’s F17 explains.

| Deliverable | Effort |
|---|---|
| M2a schema/API reservations and privacy metadata | **S–M** |
| Capture, live trace, take handling and phone-safe timing | **M** |
| Reliable syllable segmentation and correction workflow | **M–L** |
| Existing Basic Pitch adapter, cancellation and candidate comparison | **M** |
| Lead/bass assignment and grid-strength controls | **S–M** once pattern editing exists |
| Complete sing-to-MIDI v1 across the current planned stack | **L**, delivered in the slices above |
| Optional neural backend or robust free-tempo transcription | **M–L** each |

The first release should promise **“turn a clearly sung phrase into editable notes, with quick fixes.”** That is useful immediately and leaves a clean path to harmony, beatbox and expressive control.
