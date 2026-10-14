# Creation Studio: improvements and gaps toward a production-ready DAW

Review date: 2026-10-14. Code reviewed at `764e5b5`. Scope: the Synth DAW and its connections to the wider studio, with psytrance production as the primary use case.

**My assessment: you have enough synthesis and processing to make complete psytrance tracks. The largest remaining gaps are reliable finishing workflows, audio editing/recording, portable recall, and proof that a demanding session survives real use.** More instruments can expand the sound palette, but fixing those gaps will improve the system more immediately.

This is a source and documentation review, with a small executable reproduction of the freeze issue below. It is not a listening assessment, browser qualification, hardware latency measurement, or a fresh full-suite run. “Implemented” below means code exists; it does not imply that every user journey has passed. Previously reported test counts are not treated as current verification.

The existing decision to work **beside FL Studio** is sensible. I distinguish a dependable production companion from the larger scope of a general-purpose DAW replacement. You can reach the former without first building multitrack comping, a native plugin host, and every studio synchronization protocol.

## 1. What you already have

The current tree contains **40 module descriptors, including 10 instruments**. This is already a substantial palette:

| Area | Existing foundation | What the review does not assume |
|---|---|---|
| Instruments | Kick, Psy Bass, Acid, Lite Synth, FM, Sample Synth, Drum Kit, Perc, Wavetable, Psy FX | Acid is your TD-3-style **melody synth**. Psy Bass supplies the tempo-locked rolling bass. |
| Effects | Pro EQ, Pro Filter, Pro Compressor, Pro Gate, Pro Multiband, Drive, Polish, multiple reverbs/delays, 3D effects, chorus, flanger, phaser, shifter, Vowel, limiter and utilities | Having the module does not establish its musical quality, best presets, or worst-case live cost. |
| Routing | Audio graphs, branches, controlled feedback, sends, returns, groups, external sidechain keys, pad outputs, bus latency compensation, Chain Canvas | Audio, parameter modulation, and note/event routing are different contracts. |
| Modulation | Controls, macros, shapes, modulation blocks, note sources, meters, LFO/random/follower, MIDI controller schema, recording of control rides | A schema port is not proof that every hardware message reaches it and records correctly. |
| Editing | Playlist, reusable patterns, piano/drum rolls, sections, lane mute/reorder, song end, quantize, scale folding, chord/arp stamps | Editable audio placement fades, clip gain and a complete waveform editing workflow are still gaps. |
| Reliability | Command envelopes, undo, revisions, IndexedDB journal, conflict recovery branches, project versions, `.csp`/`.cspz`, missing-media UI, separate render jobs | These need destructive-failure tests on disposable projects and independent backup/restore verification. |
| Delivery | WAV/MP3, multiple WAV formats/rates, MIDI, channel/return stems, release analysis, freeze, pitch-preserving stretch | Exact mix reconstruction from the current stems is limited by group processing. |
| Inspection | Per-insert taps, meters, spectrum/voice feeds, Ears, SAG, surface graph, grounded Copilot | Surface identity and citations cannot prove that a musical suggestion is good. |

Evidence: [module catalogue](apps/web/public/wam/), [song schema](packages/synth/src/schema/song.ts), [engine](packages/synth/src/engine/), [recovery](apps/web/src/pages/Synth/sync.ts), [project format](packages/synth/src/project.ts), [export](packages/synth/src/node/export.ts).

**The handoff is behind the code.** Wavetable W3/W4, bar synchronization, Chain Canvas, Polish/true-peak work, and parts of Oracle's GPU/stems/groove infrastructure are present beyond its status table. In particular, W4's host clock delivery landed in `f334c56`; the older worker note saying it is incomplete is historical. Do not restart those tasks from an older checklist. Oracle's complete instrument journey is not established by the presence of its infrastructure.

## 2. Highest-priority gaps

Priority meanings: **P0** = can compromise the sound, recall, or delivery you trust; **P1** = blocks or slows normal production; **P2** = creative advantage; **P3** = broader DAW/platform scope. Effort estimates later are relative scope, not delivery promises.

### G01 — P0: freeze invalidation misses MIDI source values

**Verified with a small executable reproduction.** `channelFreezeHash()` includes controls, shapes, macros and connections, but omits `song.midi`. A valid song with a MIDI source cabled to an instrument cutoff produced the same freeze hash when the MIDI control's saved value changed from `0.1` to `0.9`. Validation returned no errors. The cable remained identical; its source value changed.

That means the stale check cannot distinguish these two states. I did not render an audible before/after or exercise the browser freeze workflow, so the exact user-visible sequence remains to be tested.

**Recommendation:** include the relevant MIDI source state and dependencies in freeze identity. Extend the same audit to nested canvases, bus keys, media content and module revisions. Do not invalidate merely because an unrelated hardware mapping changes.

**Done when:** a MIDI value that changes the rendered frozen source marks it stale; unrelated control edits do not; thaw/refreeze and undo survive save/reopen. Evidence: [freeze.ts](packages/synth/src/freeze.ts), `channelFreezeHash`, line 55; [bay.ts](packages/synth/src/schema/bay.ts), MIDI sources and controls.

### G02 — P0: stretch can change musical meaning under resource pressure

**Verified code path.** The stretcher pool has a limit of 16 instances. If a stretcher cannot be obtained, `AudioPlayer.play()` falls back to tape playback, where speed changes pitch. Initialization failure can take the same path. This is implemented behavior, not a claim that your current songs have hit the limit.

At a different source/song tempo, “preserve pitch” can therefore stop preserving pitch without the song changing. Overlapping clips matter, not just the number of audio tracks.

**Recommendation:** expose the reason and the affected clips. For a final export, refuse an unapproved substitution or pre-render the required stretched assets. For live playback, offer an explicit recovery choice such as freeze/pre-render. A sound-changing fallback needs visible state.

**Done when:** force initialization failure and more than 16 simultaneous stretch voices; playback reports the condition and export either preserves the requested sound or fails clearly. Evidence: [stretch.ts](packages/synth/src/engine/stretch.ts), lines 125–132; [audioplayer.ts](packages/synth/src/engine/audioplayer.ts), line 90.

### G03 — P0: cold Wavetable changes can stall the render worker

**Documented measurement plus matching code.** W4's report records a 487 ms first-use bank build and substantial bank memory. `Wavetable.setParam()` prepares warp banks when a warp parameter changes. This is different from steady-state CPU cost: a synth can be cheap after warming and still interrupt playback when you choose a sound.

**Recommendation:** prepare banks asynchronously ahead of use, keep the previous sound until the new bank is ready, and switch at a controlled boundary. Add a bounded cache and visible preparation state. Test automation that selects a previously unused mode, not only mouse changes to warmed modes.

**Done when:** cold preset changes, cold warp automation and large imported tables pass a live stress session without missed audio deadlines on the supported PC. Evidence: [LABS §117](LABS.md), especially line 1580; [wavetable.ts](packages/synth/src/engine/wavetable.ts), line 442; [wt.ts](packages/synth/src/engine/wt.ts), `prepareWarp`.

### G04 — P0 for FL handoff: stems omit group processing

**Explicit current export contract.** The stems README says group buses are not exported and their inserts are missing from channel stems. A drum group with compression or distortion will therefore lose that processing when its child stems are imported elsewhere.

**Recommendation:** offer distinct delivery modes:

- **Editable tracks:** individual tracks plus documented returns, routing and group settings; clearly state what must be reconstructed.
- **Mix-preserving stem groups:** a non-overlapping set such as Drums, Bass, Music, FX, with relevant group processing printed. Define how shared returns are included without double counting.
- **Reference master:** the exact approved mix, with revision and export settings.

A nonlinear shared compressor cannot generally be reproduced by processing isolated children and summing them. Define the routing cut first. Require a null/sum check where the processing permits it; document the exceptions where it does not.

**Done when:** a project with a compressed drum group, delay-to-reverb send and keyed processor has an unambiguous handoff package that reconstructs the intended pre-master mix. Evidence: [export.ts](packages/synth/src/node/export.ts), `stemsReadme`, especially line 254; [render.ts](packages/synth/src/node/render.ts).

### G05 — P0/P1: portable project files need stronger sound recall guarantees

**Partly implemented.** `.cspz` collects library media and verifies checksums. That is a good foundation. Built-in `kit:` and `wt:` assets are treated as installed dependencies; modules are loaded from installed module IDs. A saved project is not yet demonstrated to be a self-contained snapshot of its entire sound environment.

**Recommendation:** record a dependency manifest with module versions/content hashes, factory asset hashes, engine build, stretch implementation and canvas preparation state. On mismatch, offer compatible migration, the original environment where available, or rendered fallback stems. Backward-compatible song JSON alone does not guarantee backward-compatible audio.

Two specific audit leads:

- `renderIdentity()` manually lists native source files. Wavetable helpers such as `wtmod.ts` and `lfoshape.ts` are not directly included in its native source list. Version bumps can invalidate it, but the dependency coverage is fragile. Prefer a generated build/dependency fingerprint.
- Song wavetable references have special handling, while carried-document relinking handles fields named `asset`, `sample` and `parentAsset`. Test imported custom-table Sounds/presets separately from the song that currently uses them; I have not reproduced a broken import.

**Done when:** collect a project, open it in a clean installation with no original data directory, and compare its render; deliberately change a factory asset/module and obtain a clear mismatch instead of silent substitution. Evidence: [project.ts](packages/synth/src/project.ts), lines 22 and 28; [projectio.ts](packages/synth/src/node/projectio.ts), lines 43 and 100; [render.ts](packages/synth/src/node/render.ts), lines 47–81; [faust.ts](packages/synth/src/node/faust.ts).

### G06 — P0 qualification: prove a whole production session

**Still open in the handoff.** The deterministic engine and extensive tests are valuable, but neither proves a two-hour editing session, a device interruption, or a completed FL transfer. Some newer faces and audio paths still carry browser/ear gates.

Create one maintained qualification song: a full psytrance arrangement with kick, rolling Psy Bass, Acid melody, percussion, a polyphonic patch, stretched audio, grouped drums, returns, sidechain, macro rides and a nested canvas. Use realistic densities and long tails.

Exercise browser restart, server interruption, concurrent edits, missing/corrupt media, export cancellation, audio device loss, suspend/resume, cold presets and low-memory conditions. Recovery tests must use disposable data. Record which edits are recovered, which performance buffers are not durable, and how the UI communicates that distinction.

**Done when:** make, reopen, continue editing and deliver that song successfully, with a dated record of the tested application/browser/OS/hardware versions. This is the strongest basis for saying “production ready.”

### G07 — P1: audio clips need a real editing workflow

**Verified data-model gap.** A placement currently has pattern, start, length, offset and mute. The audio pattern owns its source range/stretch settings. There is no placement-owned clip gain or editable fade envelope. The player applies automatic 5 ms edge fades; those are useful click protection, not musical fade editing.

Build split, source slip, trim, clip gain, editable fades/crossfades, reverse, consolidate and bounce-in-place as one coherent waveform workflow. Show transient locations, source position and shared-pattern ownership. Define whether a split preserves the same source without modifying other pattern placements. Support small unsnapped edits for repairing a click or tightening a fill.

For psytrance, add quick operations for a reverse cymbal into a drop, a vocal chop, a tail-only reverb pickup and an eight-bar texture with a long fade.

**Done when:** perform those edits on repeated placements, undo once per gesture, reopen, and export the same transitions. Evidence: [song.ts](packages/synth/src/schema/song.ts), lines 66 and 105; [audioplayer.ts](packages/synth/src/engine/audioplayer.ts); [playlist.ts](apps/web/src/pages/Synth/playlist.ts). Established DAWs treat editable fades and crossfades as normal arrangement tools: [Ableton arrangement manual](https://www.ableton.com/en/manual/arrangement-view/).

### G08 — P1: external audio recording and resampling

**No complete recording-to-playlist journey found.** MIDI note recording exists. The Ears window captures microphone audio for analysis. The song has audio takes, but that does not provide an armed audio track with recording, monitoring and takes.

First build stereo/mono recording with input selection, input meters, dry/processed monitoring choice, calibrated placement, count-in, punch range, file durability and dropout marks. Then add loop takes and comping if your actual use needs them. Separately add internal resampling from any instrument, bus or selected region into a new audio block or sampler.

This enables hardware Acid recordings, vocals, field recordings and sound-design sessions. Comping is useful but can follow dependable single-take recording; [Ableton's comping documentation](https://help.ableton.com/hc/en-us/articles/360019092580-Comping-in-Live-FAQ) illustrates the larger workflow.

**Done when:** record an external phrase against the grid, verify latency by loopback, recover an interrupted take, and bounce a processed Psy FX phrase back into the arrangement. Evidence: [performance controller](apps/web/src/desk/performance/controller.ts), [Ears capture](apps/web/src/desk/ears/controller.ts), [Take schema](packages/synth/src/schema/song.ts).

### G09 — P1: auditioning and inserting content is fragmented

**Partly implemented.** The browser and typed drag/drop exist, but the playlist drop planner currently accepts patterns only. The browser's pack rows open the sample tool. This leaves avoidable steps between finding a texture and hearing it in the song.

Add a shared insertion command for Library, packs, Forge, generated takes, recording and resampling. Preview in three modes: original, synchronized to the song, and a proposed fitted version. Give preview its own monitor volume/path, excluded from exports and the musical master.

Support asset→playlist, one-shot→pad, sample→Sample Synth, Sound→track, effect→insert and shape→parameter consistently. Keep measured BPM/key separate from filename claims and let the user correct the downbeat.

**Done when:** browse while playback continues, preview on the next bar, place at the edit cursor, and undo the whole insertion once. Evidence: [Browser.tsx](apps/web/src/desk/Browser.tsx), [drops.ts](apps/web/src/desk/editors/drops.ts), line 58. This extends existing Phase 5 plans rather than introducing a second browser.

### G10 — P1: automation and hardware expression need a complete contract

**Strong foundation, incomplete end-to-end evidence.** Recorded shapes, touch takeover, MIDI links and controller pickup are present. The inspected `MidiRouter` handles notes, sustain, CC and bend but does not dispatch aftertouch or transport-clock messages. The parser recognizing a message and the schema declaring pressure are insufficient by themselves.

Audit the full path: hardware → live engine → stored performance → playback → export. Start with pitch bend, mod wheel, sustain and channel pressure; add poly pressure/MPE only if you need expressive controllers. Do not market per-note expression based only on `expressionRef`.

For automation editing, add explicit Read/Touch/Latch/Write behavior where useful, return-to-automation, visible ownership, trim/scale/simplify tools, and clear overlap rules. Keep shape blocks as the underlying model. Test seek, loop wrap and plugin latency while recording rides.

**Done when:** a played expressive phrase and knob ride reproduce after reopen/export, with predictable takeover and no parameter jump. Evidence: [midi/input.ts](packages/synth/src/midi/input.ts), [MidiRouter](apps/web/src/desk/performance/model.ts), line 58; [controller.ts](apps/web/src/desk/performance/controller.ts); [ride.ts](packages/synth/src/ride.ts).

### G11 — P1: memory and real-time resource admission

**Architectural risk; not a measured failure in this review.** Samples are decoded into channel arrays; project packing/unpacking uses synchronous whole-buffer operations; new wavetable banks can be large. Eight minutes of stereo 48 kHz float audio alone is about 184 MB decimal per asset. Twenty distinct assets are about 3.7 GB before extra copies, stretching, tables, UI and models.

Measure peak memory and cold-load times on a realistic project. Add bounded decoding caches, streaming for long audio, cancellation of obsolete preparation, render-ahead reserve indicators and project load estimates. Keep the existing GPU ownership policy. Do not replace phone-equivalent descriptor costs with PC percentages; show actual live render load separately.

**Done when:** a declared reference project loads, edits and exports within an agreed memory/latency budget, including cold sounds and background analysis. Evidence: [sample loading](packages/synth/src/node/faust.ts), [project packing](packages/synth/src/project.ts), [stretch caches](packages/synth/src/engine/stretch.ts), LABS §117.

### G12 — P1: delivery and mastering decisions need clearer semantics

The release summary currently hard-codes `-14 LUFS` and `-1 dBTP`. These are useful comparison values, but a single pair should not define whether a psytrance master is “correct.” Expose delivery profiles and producer-selected targets; separate measurement from an automatic judgment of musical quality.

Make final-output protection visible in the signal path and report its activity. Ensure its relationship to master inserts, stems, floating-point exports and reference audition is explicit. Add tail detection/preview, export presets, consistent file naming and a portable FL handoff bundle containing tempo/meter, MIDI, stems and a routing README. Revalidate the encoded deliverable, not only the source WAV.

**Done when:** the user can say exactly which processors and gains affected each delivered file and reproduce the export later. Evidence: [export.ts](packages/synth/src/node/export.ts), line 59; [output.ts](packages/synth/src/engine/output.ts); [Polish/guard findings](LABS.md). FL's own export documentation distinguishes master and split-track behavior: [Image-Line export manual](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/fformats_save_export.htm).

## 3. Other workflow gaps worth addressing

| Priority | Addition or refinement | Why it matters / current distinction |
|---|---|---|
| P1 | Section duplicate/move/delete with musical dependencies | Sections exist. A useful “duplicate drop” must also handle automation, pickups, tails and shared versus unique patterns, with a reviewable scope. |
| P1 | Tempo/meter timeline editor | Maps and timing code exist; the current plan still leaves map editing open. Do not implement tempo as a generic modulation target. |
| P1 | Track/lane organization | Folders, role tags, hide/show, groups, search and a clear distinction between a free playlist lane and a mixer channel reduce navigation cost as songs grow. Confirm each existing shortcut before adding another. |
| P1 | Dependency-aware freeze/bounce | Freeze already exists and has restrictions for outbound note/modulator connections. A render-and-replace workflow should preserve or explicitly bake these dependencies. |
| P1 | Monitor section | Reference-track A/B, mono, L/R, dim, correlation and adjustable monitor gain in a path that never changes the exported mix. Meters already provide part of the foundation. |
| P1 | Recovery and backup UX | Show pending versus acknowledged saves, recovery branches and backup age. Test restoring the data directory and media on a clean machine; local version history is not an independent backup. |
| P1 | Installation/update discipline | A supported browser/OS matrix, reproducible release artifact, migration fixtures, clean install instructions, rollback and a small release smoke suite. No `.github` directory was present in the reviewed tree; that does not prove checks are absent elsewhere. |
| P1 | Accessibility and precision | Audit keyboard-only production, focus after dialogs, typed values, readable scaling, high contrast and alternatives to color-only routing. SAG reachability does not prove comfortable keyboard or screen-reader use. |
| P2 | Better note transformations | Keep existing quantize/chord/arp stamps. Add seeded probability, ratchets, per-note microtiming, velocity patterns, groove templates and scale-aware variations with an explicit “commit to notes.” |
| P2 | Harmony and tuning | Global key currently allows major/minor. Broader scales, a chord lane and controlled microtuning would help melodic psytrance and unusual tonal material. Harmony/Pattern Players are already planned. |
| P2 | Preset/content production | Curate patches in full mixes, gain-match comparisons, tag by role and CPU, document useful macros, and save complete effect/modulation recipes. Ten excellent bass/lead/drum relationships can be more useful than hundreds of isolated presets. |
| P2 | Project notes and decisions | Attach a note to a section, Sound or version: “keep this bass envelope,” “vocal license here,” “drop B approved.” Carry this through handoff and optional Copilot context. |
| P2 | Reusable track/routing templates | A complete percussion group, Acid lead with returns, or Psy FX resampling setup should import with fresh IDs and all relevant cables. Validate references and keep it one undoable operation. |
| P3 | Clip launching/performance arrangement | Quantized scene launching, follow actions and recording a performance into the playlist. Valuable for jamming; not a prerequisite for finishing linear tracks. |
| P3 | General studio recording | Multichannel inputs, independent cue mixes, extensive take lanes/comping and advanced editing. Add when the DAW is expected to replace a recording host. |

## 4. Instruments and plugins I would add

These are capability proposals, not shopping recommendations. Their absence is judged against the reviewed module catalogue, not every possible experimental file. New sound math should follow your Faust-first rule; file streaming, scheduling and table preparation remain host responsibilities.

### Instruments: fill new musical roles

| Order | Instrument/capability | What it adds | Suggested scope |
|---|---|---|---|
| 1 | **Slice instrument / performance slicer** | Turns your own bounces, vocal phrases and generated audio into playable rhythmic material | Build on slicing and Drum Kit/Sample Synth: transient/manual slices, chromatic or pad mapping, choke, reverse, per-slice envelopes, sequence-to-MIDI and source provenance. Existing kit chopping is the starting point. |
| 2 | **Granular instrument** | Evolving atmospheres, stretched vocal grains, organic psychedelic textures and transitions | Sample position, grain size/density, pitch, envelope, spread and seeded randomness; tempo-aware position modulation and strict voice limits. Start with one sample and few controls. |
| 3 | **Resonator / physical-model voice** | Metallic percussion, plucked strings, tuned objects and ringing material distinct from subtractive/FM leads | Start as an effect driven by Perc/noise/external audio: tuned resonators, damping, excitation and feedback protection. A playable instrument can reuse it later. |
| 4 | **Sample Synth upgrade** | More convincing acoustic/percussive material and reusable personal libraries | Velocity layers, round robins, key zones, loop crossfades and clearer root/tuning controls. Keep the simple one-sample workflow. |
| 5 | **Wob** | A focused talking/growl performance instrument | Already planned. Reuse the current wavetable, Vowel, Drive and multiband work. Respect the decision to keep it parked until after 2026-10-23. |
| Later | Vocoder / spectral voice instrument | Rhythmic speech textures, robotic chants and carrier/modulator performance | Requires dependable audio inputs, intelligible routing and a measured CPU budget. |

I would not prioritize another generic subtractive synth, another supersaw, or a larger FM operator count before these. Wavetable, Lite Synth, FM and Psy Bass already cover much of that territory. A third Wavetable oscillator is especially hard to justify while W4's cold-load and heavy-mode costs remain open.

### Effects: improve control and contrast

| Order | Effect/tool | Production use | Relationship to what exists |
|---|---|---|---|
| 1 | **Dynamic EQ / focused de-essing** | Tame resonant leads, harsh hats and vocal sibilance; make room only when another part plays | Pro EQ + Pro Compressor/Multiband exist. Dynamic bands with frequency-selective detection and external keys add a distinct workflow. |
| 2 | **Transient shaper** | Adjust kick/percussion attack and sustain without drawing a compressor envelope each time | Complements the existing gate/compressors; include level-matched comparison. |
| 3 | **Reference/translation tool** | Compare sections at matched loudness, inspect low-end mono compatibility and hear small-speaker/filtered views | Build from Ears and taps on a monitor-only path; reference comparison is already on the roadmap. |
| 4 | **Dedicated clipper workflow** | Deliberate transient control before the final limiter | First inspect whether existing Drive/Polish modes are sufficient. A new DSP module is justified only by useful independent ceiling, oversampling, metering and listening behavior. |
| 5 | **Spectral freeze / spectral delay** | Suspended transitions, spectral echoes and evolving sound-design beds | Distinct from ordinary delay/reverb; higher CPU/latency scope, so start with resampled/offline results if needed. |
| 6 | **Convolution / user IR effect** | Personal spaces and unusual object/texture responses | Existing reverbs already cover normal ambience. IR import, provenance and partitioned processing make this a separate project. |
| Later | Dedicated comb/resonant delay network, granular effect, creative pitch processor | More unusual psytrance textures | Prototype recipes with Chain Canvas first; promote to a device when the recipe proves musically useful. |

For every new device: include a usable panel, audible presets, automation, bypass/tail behavior, CPU and memory measurements, latency declaration, save/reopen tests and a full-mix audition. A DSP file alone is an unfinished feature.

## 5. Connections that would make the system more powerful

### A. Make existing connections easier to understand

Keep the song and command envelopes as the only source of truth. A proposed connection should show source, target, units, range, smoothing, scope and when it updates. Distinguish stored knob value, modulation and final applied value. The system already has much of the readback needed.

Give a cable an audition/inspection view: “this is moving cutoff between these limits,” “this source is currently zero,” “another source overrides this,” or “this track is muted before the detector.” Add searchable incoming/outgoing connections and “show everything affected by this macro.”

Preserve your separate rules: parameter cables reject structural targets and cycles; audio graph feedback requires its explicit delay/safety contract. Never turn a macro into an unrestricted setter for tempo, assets or graph structure.

### B. Add a note/event processing layer

The roll has arp/chord stamps, but a reusable live note chain is a different feature: input → scale filter → arp → probability/ratchet → instrument. Add note splits/layers, channel filtering and a clear “record generated notes” operation.

Keep event cycles bounded, randomness seeded and seeks deterministic. Store the graph and settings in the song, with stable identities; do not build hidden communication between UI windows. Note-processing and modulation can coexist without forcing MIDI events through scalar parameter cables. [Bitwig's device-chain documentation](https://www.bitwig.com/userguide/latest/devices_modulators_and_other_signal_achievements/) is a useful reference for the audio/note distinction.

### C. Upgrade audio-derived modulation

The follower currently works from a strip peak with attack/release. Useful additions are selectable pre/post-insert sources, band-limited detection, RMS/peak modes, transient triggers and hysteresis. These enable “only the kick's low fundamental ducks this band” or “a snare transient restarts a texture envelope.”

Do not claim sample-accurate audio-rate modulation from a block-level meter. Declare update rate, latency and voice scope. Reuse analysis taps for inspection, but implement sound-critical detection at the appropriate DSP point. Pro Filter Stage C already proposes part of this work.

### D. Complete external hardware integration

Add MIDI output selection, clock/start/stop, timestamped note sending and calibrated audio return. Test an external synth round trip, reconnects and all-notes-off behavior. Keep clock synchronization separate from recorded note placement; the device's actual capabilities must be checked before promising remote control of its knobs.

Add audio input/output selection, capability detection and a clear supported-device setup. Web MIDI and output-device selection are browser-dependent APIs; feature-detect and qualify the supported setup rather than promising all browsers. See [Web MIDI](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API) and [AudioContext output selection](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId).

### E. Separate three plugin ambitions

| Ambition | Recommended order | What it actually requires |
|---|---|---|
| Use Creation Studio material in FL | First | Reliable stems/MIDI/tempo/routing handoff, with G04 addressed |
| Ship your instruments/effects as native plugins | Second | Native DSP wrapper, stable parameter IDs, state migration, automation/transport adapter, host tests and the existing shared UI |
| Host arbitrary native plugins inside Creation Studio | Later | A native process/bridge, plugin discovery, isolation, state restore, latency handling, audio/MIDI routing and crash recovery |

A shared web editor is a valuable start for the second ambition. It does not by itself implement either native plugin packaging or third-party plugin hosting. If native hosting becomes necessary, start with a narrow isolated host prototype instead of folding it into the browser engine.

## 6. Ideas beyond the usual DAW checklist

These are proposals derived from your architecture, not claims of industry novelty. Several extend ideas you already documented; those are identified explicitly.

### I01 — A kick/bass relationship editor

Your fit analysis, tempo-locked bass, ducking and deterministic renderer could form one musical editor for the relationship between kick and bass. Display the low-band waveforms across a beat and audition a small set of bounded alternatives: bass onset, envelope lengths, phase/polarity and duck release. Compare across the bass phrase's different pitches, not a single repeated note.

**What is new here:** making the relationship a reusable production object, rather than adding another bass synth or another fit lamp. Save an approved relationship as a recipe with assumptions about tempo, note range and kick. Never “align phase” automatically across an entire changing bassline. First experiment: three matched alternatives for one eight-bar passage, judged by you.

### I02 — “Why is this silent?” and “Why is this moving?”

Combine graph topology, applied values, execution taps and SAG to trace an observed problem. Highlight the first boundary where expected signal disappears, or list the sources controlling a parameter. Explain confidence: a closed gate may be intentional; a peak meter alone cannot establish musical correctness.

**Distinctive extension:** evidence follows the actual signal path and current song revision. This builds on Glassbox/Journeys, but adds causal audio inspection. First experiment: detect a muted bus, zero send, wrong key source and overriding automation without using an LLM.

### I03 — Musical gesture presets that adapt to a patch

Save “open brightness over eight bars, increase movement, reduce reverb before the drop” as a typed recipe over semantic roles. Map it onto the current patch's actual ports, show the mapping and limits, and commit ordinary shapes/cables. If a role has no destination, ask the producer to map it rather than guessing silently.

This extends your painted shapes, macro recipes and text-to-music ideas. The extra value is **reuse across instruments**: one gesture can work on an Acid lead, Wavetable pad or filtered audio while respecting their different ranges. First experiment: one build-up recipe on three different track types.

### I04 — A section energy sketch with musical locks

Let the producer draw desired energy across the arrangement. Translate it into a few reviewable changes in density, register, brightness, width and space, subject to locks such as “do not change the kick/bass groove.” Use measured proxies and producer judgment; energy is not simply RMS or LUFS.

This extends the existing AI producer/sections roadmap. Start with deterministic transformations and two audition candidates. The useful feature is structured editing with protected intent, whether or not an LLM proposes the changes.

### I05 — A sound-design family tree

A rendered phrase retains its source song revision, region, chain, tables, seed and processing recipe. A slice or granular patch remembers that parent. “Open source” takes you back to an editable version; “regenerate” creates a new child while preserving the old audio.

You already have `derivedFrom`, render identities and planned linked versions. Extend these into a visible tree of **your own sound-design decisions**, including resampling. First experiment: Psy FX phrase → bounce → slices → new drum pattern, with every step reversible and portable.

### I06 — Blind auditions attached to edits

Compare two candidate edits at matched loudness on the same passage, hide which is newer, and keep the choice with the version. This is already suggested by emergent insights T1/T4/T8 and the mix-assistant roadmap; it deserves priority because it turns your deterministic engine into a tool for better decisions.

Add one useful extension: test the same change at the build, drop and quiet section before accepting it globally. State the matching method; identical integrated loudness alone does not guarantee equivalent perceived balance.

### I07 — Opt-in “keep the last good moment” capture

Maintain a bounded rolling buffer of live MIDI and control events, with an optional audio buffer. A button retrieves the previous phrase after an unplanned jam. Store the audible clock/epoch so it lands correctly, and disclose duration and memory cost. MIDI capture can be cheap; continuous audio capture requires explicit opt-in and a clear active indicator.

The opportunity is your existing event/ride timing infrastructure. The first version can capture only keyboard notes and macro gestures. Do not imply that the edit journal already protects an uncommitted performance.

### I08 — A project-specific production inspector

Before delivery, produce a short list of actionable facts: missing dependency, stale freeze, unexpected master protection, clipped stem, truncated tail, stretch substitution, unresolved canvas compile, or expensive cold sound change. Each result links to its window and an audition or repair action.

This should become the user-facing result of the existing validation, analysis and graph systems. Distinguish errors from taste suggestions. First experiment: six deterministic checks on the qualification song; no generative model required.

## 7. A practical build order

| Stage | Work | Relative scope | Exit evidence |
|---|---|---|---|
| 1 — Trust the current sound | G01 freeze/MIDI, G02 stretch behavior, G03 cold preparation, dependency/recall audit | Medium to large | Focused regressions and a documented live cold-load test |
| 2 — Finish a track comfortably | G07 clip editing; G09 insertion/audition; bounce/resample; selected arrangement operations | Large | Producer completes a texture/vocal/fill workflow without leaving the DAW |
| 3 — Deliver and recover | G04 stem modes, G05 portable recall, G12 export clarity, backup/restore | Medium to large | Clean-install reopen and FL import reproduce the agreed deliverables |
| 4 — Qualify the production companion | G06 full song; device interruptions, memory, long session and current UI/ear gates | Medium, with fixes discovered during testing | Dated end-to-end acceptance record and supported configuration |
| 5 — Expand expression | G08 external recording, G10 expressive MIDI, event chains and better detectors | Large | Recorded hardware performance survives edit/reopen/export |
| 6 — Add a distinctive capability | Choose **one**: slicer/granular, kick/bass relationship editor, or causal routing inspector | Medium to large | Used successfully in an actual track, with audible or workflow benefit |
| Later — Broader platform | Native plugins, third-party hosting, advanced comping, performance launcher, remote phone surface | Separate large projects | Dedicated host/device/performance qualification |

This is a proposed order, not a replacement for your accepted Oracle plan or the parents project's priority. The immediate recommendation is to place a small correctness/qualification gate around new development and finish the already-open production workflows. A further large instrument expansion should earn its place through a demonstrated musical need.

## 8. What “ready” should mean for this project

**Ready as your psytrance production companion:** you can build a complete piece, edit its audio comfortably, perform and capture the needed controls, trust its save/recovery state, reopen it elsewhere, and deliver stems/MIDI/reference audio with known limitations. The approved reference song passes a long live session and an FL handoff. Your ears approve the key sounds and transitions.

**Ready as a broader DAW replacement:** add dependable external/multichannel recording, the expressive MIDI and hardware workflows you need, stronger take editing, a defined native-plugin strategy, and a supported installation/device lifecycle. It does not require every optional instrument above.

**Ready for other users:** add repeatable releases, migration/rollback tests, concise documentation and onboarding, accessibility checks, dependency/licence auditing and a support diagnostic bundle that omits keys and private media by default. The repository's sellable licence gate remains part of release verification; this review did not rerun it or make a legal assessment.

The most useful next milestone is a specific finished song with a reproducible project and a correct delivery package. That will expose the remaining friction more reliably than another module count or another broad architecture plan.

## 9. Review evidence and limits

- Reviewed repository rules, handoff, the superseded October 2 integration plan, current October 11 implementation plan, long-range Synth plan, architecture/index, relevant LABS findings through §117, future insights, and selected current schemas, UI, engine, persistence and export code.
- Enumerated all 40 shipped module descriptors at the reviewed revision.
- Reproduced G01 in a standalone Node/tsx process using an in-memory schema-valid fixture: MIDI source values `0.1` and `0.9`, same enabled cutoff cable, identical `channelFreezeHash`, no validation errors. No library/song files were changed.
- G02, G04 and the placement-model portion of G07 are directly visible code/contracts. G03 combines the recorded worker measurement with the current synchronous preparation call. G05's carried-preset issue and portions of the broader workflow table are audit leads or proposals, not reproduced failures.
- The server export worker already rejects unresolved library samples before rendering. Do not misread the tolerant low-level `loadSamples()` function as proof that every UI export silently drops missing media. Decode failures and CLI/MCP consistency still deserve targeted qualification.
- No full test suite, new CPU benchmark, browser interaction, hardware session or listening test was run for this document. Existing validation has not been revoked; it simply does not establish the new end-to-end acceptance criteria.
- External references are primary product/API documentation checked for this review and cited beside the relevant comparisons. They illustrate workflow requirements; they are not evidence about this repository's implementation.
