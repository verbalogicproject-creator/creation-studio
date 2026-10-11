# Creation Studio: synth / DAW engine stack research

> **Status (2026-10-11): Superseded by LABS §18.**
> The WAM2 module recommendation was replaced by Creation Studio's own shared-memory WASM engine (`packages/synth/src/engine/core.ts`) running Faust-compiled modules in a render-ahead Worker with bit-identical offline rendering (LABS §18).

Date: 2026-09-29. Scope: open-source engines and libraries for adding a **modular, VST-style** synth/DAW layer to Creation Studio (React 19 + Vite PWA, Hono/Node 22 server, ffmpeg render engine driven by a zod edit list, Tone.js planned for the sampler, Google Lyria for AI music). Target device: Android phone, Termux proot Ubuntu 26.04 arm64, 3.5 GB RAM, Chrome.

Method: GitHub API (`gh api repos/...`) for stars, licence and last push; npm registry for version, licence and unpacked size; PyPI JSON for arm64 wheels; project docs and READMEs; web search for arXiv and for performance reports. Nothing was installed or benchmarked (memory limit). Anything marked **UNVERIFIED** comes from docs or reasoning, not from a test.

---

## 1. Hard requirement: a modular / plugin architecture

Every instrument, effect and component (oscillator, filter, envelope, LFO, EQ, kick synth, psy bass, arp, sequencer, effects) must be a self-contained module that can be added, removed and patched to other modules through audio, modulation (CV) and note/event connections, the way VST instruments and effects work. The patch must serialize to a nodes-plus-edges JSON validated by zod. Parameters must be exposed for macros and modulation, and the offline render must match the live preview.

This requirement decides most of the stack. The question is less "which synth library" and more "which **module contract**".

### 1.1 Module contract candidates

| Contract | What a module is | Audio ports | Event/note ports | Params exposed to host | State save/load | Modulation | Offline render | Verdict |
|---|---|---|---|---|---|---|---|---|
| **WAM2 (Web Audio Modules 2)** | `WebAudioModule` + `WamNode` (an AudioWorkletNode) + optional GUI; descriptor JSON | Standard Web Audio `connect()` | Yes: `wam-midi`, `wam-automation`, `wam-transport`, `wam-sysex`, `wam-mpe`, `wam-osc`; `connectEvents()` between plugins; descriptor flags `hasMidiInput/Output`, `hasAutomationInput/Output` | `getParameterInfo()` (min/max/default/type/units), `getParameterValues`, automation via `scheduleEvents` (sample-timestamped) | `getState()` / `setState()` (any serializable object) | Modulation extension (`wam-extensions`: one WAM controls another's params); control-rate, not audio-rate | Should work in `OfflineAudioContext` since it is AudioWorklet-based (**UNVERIFIED**, not documented) | **Best fit for "VST-like"**. Open standard (ACM WWW'22 paper), ~58 community plugins, Faust → WAM generator exists. API repo quiet since 2023 (stable/frozen), SDK 2024. |
| **Faust-per-module (faustwasm nodes, own contract)** | One compiled Faust DSP = one `FaustAudioWorkletNode` / poly node | Web Audio `connect()`; Faust inputs can be used as audio-rate CV | None built in: you send `keyOn/keyOff/midiMessage` or `setParamValue` yourself | JSON UI description from the compiler (`getJSON()`: every slider with min/max/step/path) | You write it (param map) | Anything, because CV can be audio inputs | `createOfflineProcessor` in browser **and Node** from the same WASM | Excellent DSP and param metadata, but you invent the event/state contract. Best used **inside** WAM2. |
| **Elementary Audio graph** | Declarative JS function returning a node tree; the runtime diffs and reconciles it | Implicit in the tree | None (you rebuild the graph or use refs) | Refs/`el.const` keys | The graph *is* the state | Everything is a signal, so audio-rate modulation is natural | `@elemaudio/offline-renderer` runs the same engine in Node or browser | Elegant "graph = serializable data" and good preview==render story, but **stagnant**: last release v4.0.3 on 2024-12-21, develop branch last push 2026-01-19. Small DSP library compared with Faust. Fallback only. |
| **Tone.js wrappers** | `ToneAudioNode` subclasses built from native nodes | `connect()` | Transport/Part callbacks on the main thread | `Param`/`Signal` wrap AudioParams, so audio-rate modulation works for native params | You write it | Native AudioParam modulation, LFO class | `Tone.Offline` (OfflineAudioContext) in the browser only | Fast to prototype but not a plugin contract: no descriptor, no event ports, main-thread scheduling. Keep for the sampler and as a helper library, not as the module boundary. |
| **VCV Rack / Cardinal WASM** | Rack module (C++), 1382 modules in Cardinal | Rack cables, 16-channel polyphony | Rack CV/gate | Rack params | Rack patch file | Full modular | Cardinal can run headless natively | Web build is explicitly "experimental", "playground", single-threaded, no AudioWorklet, crashes from 32-bit WASM ([Cardinal README](https://github.com/DISTRHO/Cardinal), [issue #287](https://github.com/DISTRHO/Cardinal/issues/287)). GPL-3. Not viable on a phone. |
| **openDAW devices** | Device inside a Rust/WASM engine with its own box-graph model | Internal | Internal | Internal | openDAW project format | Internal | `OfflineEngineRenderer` (mixdown/stems) | A full DAW (AGPL-3 or commercial). You would adopt its model and UI rather than own your zod graph. Strongest "whole alternative stack". |
| **Web modular projects** (web-synth, patchcab, BlokDust) | Project-specific | | | | | | | Good references; none is a reusable contract. web-synth (Ameobea, 572★, custom licence) is the closest to a node-graph DAW with WASM modules. |

### 1.2 Conclusion on the contract

- Use **WAM2 as the module/plugin boundary** (the VST equivalent). It already defines exactly the needed surfaces: audio ports, event ports (notes, automation, transport), parameter metadata, state, and a plugin descriptor.
- Write DSP modules in **Faust** and wrap them as WAM2 via faustwasm / faust2wam. Write event modules (arp, step sequencer, LFO-as-automation, macro) as small JS WAMs.
- Own a thin **host**: a zod patch-graph schema, a builder that instantiates WAMs and wires edges, a macro/mod-matrix layer, and one deterministic event scheduler.
- WAM2 parameters are **not AudioParams**. Automation is sample-timestamped events, delivered per 128-frame block. So:
  - **Control-rate modulation** (macros, LFOs up to a few tens of Hz, envelopes-to-param) goes as `wam-automation` events or through the modulation extension.
  - **Audio-rate modulation** (FM, filter FM, audio-rate CV, sidechain) must be designed as **audio input ports** on the Faust module (for example input 2 = cutoff CV, input 3 = sidechain key).

---

## 2. Engine and library comparison

Stars, licence and last push come from the GitHub API on 2026-09-29. npm sizes are "unpacked size" from the registry, which is not the same as the gzipped bundle.

| Candidate | Licence | Stars | Last push | npm / size | AudioWorklet | Offline render | Phone CPU fit | Fit for Creation Studio |
|---|---|---|---|---|---|---|---|---|
| [Tone.js](https://github.com/Tonejs/Tone.js) 15.1.22 | MIT | 14,748 | 2026-09-27 | `tone` 5.4 MB unpacked (~tree-shakable) | Mostly native nodes; a few internal worklets | `Tone.Offline` (browser) | Good if native nodes are used; `Convolver` and HRTF are expensive ([Perf wiki](https://github.com/Tonejs/Tone.js/wiki/Performance)) | Sampler, helpers, quick FX. Not the module contract. |
| [Faust](https://github.com/grame-cncm/faust) 2.89 + [faustwasm](https://github.com/grame-cncm/faustwasm) 0.18.5 | Compiler GPL; faustwasm LGPL-3 (npm); [faustlibraries](https://github.com/grame-cncm/faustlibraries) LGPL with an exception that lets **compiled output** use any licence (STK-4.3 for some files) | 3,168 / 51 | 2026-09-28 / 2026-09-22 | `@grame/faustwasm` 31.6 MB unpacked (includes libfaust compiler); precompiled DSPs need only the small runtime | Yes (mono and poly worklets, MIDI) | `createOfflineProcessor`, **runs in Node 16+ and browser** | WASM, no GC in the audio loop. Good. | **Core DSP language.** Libraries cover the wish list (see §4). |
| [Web Audio Modules 2](https://www.webaudiomodules.com/) ([api](https://github.com/webaudiomodules/api), [sdk](https://github.com/webaudiomodules/sdk)) | api: none declared; sdk MIT on npm; [wam-examples](https://github.com/webaudiomodules/wam-examples) MIT | 207 / 24 | 2023-03 / 2024-07 | `@webaudiomodules/sdk` 384 KB | Yes (everything in worklets; SharedArrayBuffer ring buffers between worklet WAMs) | In principle via OfflineAudioContext (**UNVERIFIED**) | Per-module worklet overhead; fine for tens of modules (**UNVERIFIED** on this phone) | **Module contract.** |
| [wam-community](https://github.com/boourns/wam-community) ([plugins.json](https://www.webaudiomodules.com/community/plugins.json)) | per plugin | 45 | 2024-03 | CDN | Yes | as WAM2 | varies | 58 plugins, including Piano Roll, Step Sequencer, Function Sequencer, DRM-16 drum computer, Synth-101, Soundfont Player, Simple EQ, GraphicEqualizer, PingPongDelay, KBVerb, Grey Hole reverb, Big Muff, TS9, Temper, ThruZeroFlanger, StonePhaser, Envelope Follower, Randomizer, MIDI In/Out, Oscilloscope/Spectrogram. **No OB-Xd/Dexed/Pro54 in the WAM2 catalogue**: those were WAM v1 ports (**UNVERIFIED** whether any WAM2 port exists). |
| [faust2wam](https://github.com/Fr0stbyteR/faust2wam) | not declared | 8 | 2026-03 | CLI | Yes | as WAM2 | as Faust | Faust → WAM2 generator ([docs](https://www.webaudiomodules.com/docs/usage/generate-with-faust/)); also exported by the Faust IDE. |
| [Elementary](https://github.com/elemaudio/elementary) 4.0.x | MIT | 515 | main 2024-12, develop 2026-01 | core 100 KB, web-renderer ~1 MB | Yes | `@elemaudio/offline-renderer` (Node + browser) | Good (C++ → WASM) | Fallback engine; development has slowed. |
| [Cmajor](https://github.com/cmajor-lang/cmajor) | GPLv3 or commercial (free personal licence tier); generated code is yours | 754 | 2026-09-28 | — | WASM/WebAudio export | Native CLI render | Good | Strong language, but the compiler/runtime is GPL or commercial; Faust has a richer ready-made library. |
| RNBO (Cycling '74) | Generated code: Cycling '74 licence **or** GPLv3; engine MIT; commercial sale needs a licence unless under $200k revenue ([FAQ](https://support.cycling74.com/hc/en-us/articles/10730637742483-RNBO-Export-Licensing-FAQ)) | — | — | — | Web export target | — | Good | Requires a paid Max + RNBO to author. Private use is allowed, but it is not open source authoring. Skip. |
| [Csound](https://github.com/csound/csound) / `@csound/browser` 7.0.0-beta35 | LGPL-2.1 (npm says Apache-2.0) | 1,508 | 2026-09-28 | 7.2 MB | Yes | Csound runs offline natively and in WASM | Heavy-ish | Powerful, but a second DSP language. Only one WAM uses it (pitch shifter). |
| [WebPd](https://github.com/sebpiq/WebPd) | LGPL-3 | 999 | 2026-07 | — | Compiles Pd patches to JS/WASM | — | OK | Nice for Pd users. Subset of Pd objects. |
| [Glicol](https://github.com/chaosprint/glicol) | MIT | 3,000 | 2025-04 | 2.3 MB | Yes (Rust → WASM) | — | Good | Live-coding language, not a plugin contract. Slowing. |
| [Strudel](https://codeberg.org/uzu/strudel) | AGPL-3 | 3,032 (GitHub archived; moved to Codeberg) | — | `@strudel/core` 574 KB | — | — | — | Pattern language. A source of ideas for gallop and rolling patterns, not the engine. |
| [SuperSonic](https://github.com/samaaron/supersonic) (scsynth in AudioWorklet) | AGPL-3 or commercial | 229 | 2026-09-28 | `supersonic-scsynth` 592 KB | Yes | Native headless mode | Good ("mobile resilient") | Alpha. scsynth synthdefs are a real modular model, but this is AGPL and alpha. Watch it. |
| [openDAW](https://github.com/andremichelle/openDAW) | AGPL-3 or commercial | 2,161 | 2026-09-28 | `@opendaw/studio-core` 7 MB | Rust → WASM engine | `OfflineEngineRenderer` | **UNVERIFIED** on mobile | Whole-DAW alternative (see §6). |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) | MIT | 559 | 2026-09-25 | — | Has a WASM/worklet build | Yes | OK | Time-stretch and pitch-shift for samples and Lyria stems. |
| [waveform-playlist](https://github.com/naomiaro/waveform-playlist) | MIT | 1,679 | 2026-09-28 | — | — | Has its own export via OfflineAudioContext | — | Timeline UI for audio clips (reference or partial reuse). |
| [wavesurfer.js](https://github.com/katspaugh/wavesurfer.js) | BSD-3 | 10,421 | 2026-09-24 | — | — | — | Light | Waveform display and regions. |
| [BeepBox](https://github.com/johnnesky/beepbox) / [JummBox](https://github.com/jummbus/jummbox) | MIT | 1,186 / 187 | 2026-08 / 2025-09 | — | ScriptProcessor-era synth | Own export | Light | Good reference for a compact song/pattern model and FM synth; monolithic, not modular. |
| [GridSound](https://github.com/gridsound/daw) | AGPL-3 | 1,871 | 2026-07 | — | — | — | — | Reference UI only. |
| [web-synth](https://github.com/Ameobea/web-synth) | custom (NOASSERTION) | 572 | 2026-08 | — | Rust → WASM worklets | — | — | Reference for a node-graph DAW with a mod matrix. |
| [xyflow / React Flow](https://github.com/xyflow/xyflow) | MIT | 38,530 | 2026-09-24 | — | n/a | n/a | UI only | **Patch-cable editor UI** for React 19. |
| [Rete.js](https://github.com/retejs/rete) | MIT | 12,279 | 2026-09-27 | — | n/a | n/a | UI | Alternative node editor. |
| [webmidi.js](https://github.com/djipco/webmidi) 3.3.1 | Apache-2.0 | 1,715 | 2026-09-24 | 4.9 MB unpacked | n/a | n/a | Light | Web MIDI in/out. |
| [@tonejs/midi](https://github.com/Tonejs/Midi) | MIT | 1,005 | 2023-07 | 288 KB | n/a | n/a | — | Read and write .mid files (import/export, basic-pitch output). |
| [smplr](https://github.com/danigb/smplr) 1.1.0 | MIT | 324 | 2026-09-28 | 1.1 MB | — | — | Light | Alternative sampler (soundfonts, drum machines). |
| [webaudio-pianoroll](https://github.com/g200kg/webaudio-pianoroll) | Apache-2.0 | 111 | 2024-04 | — | — | — | — | Piano-roll web component (stale); the WAM "Piano Roll" is an alternative. |
| [DAWproject](https://github.com/bitwig/dawproject) | MIT | 1,031 | 2025-07 | — | — | — | — | Open DAW exchange schema: a model reference for the arrangement JSON and a future export path. |
| [node-web-audio-api](https://github.com/ircam-ismm/node-web-audio-api) 2.2.0 | BSD-3 | 263 | active | 42 MB (native, napi-rs) | AudioWorkletNode supported (CHANGELOG) | OfflineAudioContext supported | Native Rust | Runs Tone.js in Node, but it is a **different implementation from Chrome**, so it is not bit-identical. It is a native `.node` addon, and native code does not load from the noexec SD card in this environment (it would have to be installed in the proot home). Fallback only. |

### 2.1 Python and native offline alternatives (server side, arm64)

| Tool | Licence | arm64 Linux wheels? | Notes |
|---|---|---|---|
| [DawDreamer](https://github.com/DBraun/DawDreamer) 0.9.0 | GPL-3 | **Yes**: `manylinux_2_34_aarch64` for cp311 to cp314 (PyPI) | Faust (native LLVM/interp backend) + VST hosting + an automatable graph. Offline Faust render from **the same `.dsp` source**, but a different backend from WASM, so results are near-identical, not bit-identical (**UNVERIFIED** size of difference). VST hosting is useless on arm64 Linux (few arm64 Linux VSTs). |
| [Spotify pedalboard](https://github.com/spotify/pedalboard) 0.9.25 | GPL-3 | **Yes**: `manylinux_2_27/2_28_aarch64` and musllinux | JUCE-based effects (reverb, compressor, chorus, delay, distortion, EQ-ish filters, limiter). Good for **mastering** a mixdown. Not the same DSP as the live preview. |
| [pyo](https://github.com/belangeo/pyo) 1.0.5 | LGPL-3 | No Linux aarch64 wheels (macOS arm64 only); build from source | Rich DSP, but a different engine. |
| [SuperCollider](https://github.com/supercollider/supercollider) | GPL-3 | apt packages on arm64 | NRT (non-real-time) mode renders scores. A different engine from the browser, unless SuperSonic is used on both sides. |
| [Csound](https://github.com/csound/csound) | LGPL-2.1 | apt on arm64; `ctcsound` 6.17.1 | Same language native and WASM, so preview==render is feasible, but it means adopting Csound everywhere. |
| [Pure Data](https://github.com/pure-data/pure-data) | BSD-3 | apt on arm64 | `pd -batch` renders offline. Browser via WebPd (a subset). |

---

## 3. Keeping the live preview identical to the offline render

Rule: **one DSP binary, one scheduler, one patch JSON.** Differences between preview and render come from three sources: (a) different DSP code, (b) different event timing (main-thread `setTimeout` versus sample-accurate), and (c) nondeterminism (unseeded `Math.random`, `Date.now`, and uninitialised state).

Options, best first:

1. **Render in the browser with `OfflineAudioContext`, same page, same modules** (recommended primary). Rebuild the patch graph from the same JSON into an `OfflineAudioContext`, instantiate the same WAM/Faust worklets (same WASM bytes), feed the same timestamped event list, then `startRendering()`, encode WAV and upload it to the Hono server. ffmpeg then treats the result as a normal audio input in `filter_complex`. Chrome runs the exact same engine, so output is identical apart from float effects of block alignment (**UNVERIFIED**: WAM2 inside OfflineAudioContext needs a host-environment init per context; test it first).
   - Memory: 5 min stereo float32 at 48 kHz is about 115 MB. Render long songs in chunks (for example 30 s, with effect tails carried over by rendering from a pre-roll) or render per stem.
   - Offline rendering runs faster than real time and is not bound by the audio-thread deadline, so a render never glitches even if the live preview did.
2. **Headless render in Node with faustwasm** (fallback, and for background jobs). faustwasm's `createOfflineProcessor` runs the **same compiled WASM** in Node, so it is bit-identical per module (WASM float semantics are deterministic apart from NaN bit patterns). The cost: you must reimplement graph mixing and event dispatch in JS (small for a DAG of Faust modules, larger for arbitrary WAMs and JS modules). Works on the SD card because it is pure WASM, no native addon.
3. DawDreamer (native Faust) on the server: same source, different backend. "Sounds the same", not guaranteed bit-identical.
4. node-web-audio-api running Tone.js in Node: a different Web Audio implementation. Not identical. Avoid for the fidelity guarantee.

Determinism checklist for the host:
- All musical events (notes, automation, macro moves, transport) live in the zod song model and are scheduled **by sample time** (`wam-*` events with `time` in context seconds, computed from bars/beats with a fixed tempo map). No `Tone.Transport` callbacks on the main thread for audible events.
- Seeded PRNG for randomizers, humanize and noise seeds, stored in the patch.
- Modules must reset state on `setState` and on (re)initialisation (Faust `instanceClear`).
- The same sample rate for preview and render (the phone's AudioContext is usually 48 kHz; force `sampleRate: 48000` on both).
- A golden test: render 4 bars offline twice and compare hashes; render live through a `MediaStreamDestination` and compare the spectrum (not bit-exact because of output resampling).

---

## 4. Wish-list mapping (what is reused, what is written)

| Wish | Reuse | Write ourselves |
|---|---|---|
| Oscillators incl. wavetable/FM/supersaw | Faust `oscillators.lib` (`os.polyblep_saw`, `os.sawN`, `os.square`, `os.CZ*` phase-distortion, `os.osc`, wavetable via `rdtable`/`os.osci`), `synths.lib` `sy.fm`, `sy.dubDub`, DX7 library in faustlibraries (`dx7/`) | Supersaw = 7 detuned `os.sawN` voices + spread (a ~10-line Faust module) |
| Parametric EQ | Faust `fi.peak_eq`, `fi.low_shelf`, `fi.high_shelf`; `vaeffects.lib` `peaking2Matched`, `lowshelf2Matched`, `highshelf2Matched`; WAM Simple EQ / GraphicEqualizer | Band layout |
| Advanced envelopes (AHDSR, curves, looping, multi-stage) | Faust `envelopes.lib`: `en.ahdsre`, `en.ahdsr_bias`, `en.ahdsrf_bias` (curve bias), `en.adsre`, `en.asre`, `en.arfe` | Looping/multi-stage (MSEG): a JS WAM emitting automation, or a Faust breakpoint `ba.` table module |
| Filters (ladder/SVF, resonance, key tracking) | `vaeffects.lib`: `ve.moogLadder`, `ve.moog_vcf_2bn`, `ve.diodeLadder`, `ve.korg35LPF/HPF`, `ve.oberheim*`, `ve.sallenKey*`; `fi.svf.*` | Key tracking = note frequency × amount into the cutoff port |
| Psytrance kick | `sy.kick(pitch, click, attack, decay, drive, gate)` as a starting point | A dedicated Faust kick: exponential pitch envelope (for example 1 kHz → 45–55 Hz in 30–80 ms), click layer (short noise/impulse, filtered), sub sine with its own decay, drive/clip. About 40 lines of Faust. |
| Rolling bass with sidechain, "gallop" | Faust bass voice (saw/square + `ve.moogLadder` + `en.ahdsre`); `co.*` compressors | Pattern module (JS WAM): 16ths with the on-kick 16th muted (psy "rolling" = kick + 3 bass per beat), gallop = triplet or 1-e-a variants; **deterministic sidechain** as a gain-envelope module triggered by the kick's note events (preferred over detector-based ducking because it renders identically); an optional keyed compressor via a Faust sidechain audio input |
| Arpeggiator | WAM "Function Sequencer" (scriptable) | Small JS event WAM (up/down/random-seeded/octaves/gate/swing) |
| Step sequencer / drum machine | WAM Step Sequencer, DRM-16 DrumComputer | Our own if the WAM UI does not fit the phone |
| Piano roll | WAM Piano Roll (Sequencer Party), webaudio-pianoroll | Likely a custom React/canvas roll for touch; the data model is ours |
| Song/timeline (arrangement, clips, patterns) | waveform-playlist and wavesurfer for audio clips; DAWproject as a schema reference | The arrangement model (zod) and clip launcher. This is core product code. |
| Effects | Faust `reverbs.lib` (`re.zita_rev1_stereo`, `re.dattorro_rev`, `re.jpverb`), `delays.lib`, `phaflangers.lib`, `misceffects.lib`, `compressors.lib` (FF/FB, N-channel, limiter), `tubes.lib`; WAM effects (KBVerb, Grey Hole, PingPongDelay, Temper, Big Muff, TS9) | Parameter layouts |
| Persistence and undo | WAM `getState/setState`; the zod patch JSON | Undo = immutable snapshots or JSON patches of the patch/song model (for example Immer patches; **not researched in depth**) |
| Macro / modulation / mod matrix / LFO / node graph | React Flow for the patch UI; WAM modulation extension; Faust LFOs (`os.lf_*`) | The macro layer: `macro → [{node, param, min, max, curve}]` emitting `wam-automation` events; audio-rate mods as audio ports |
| MIDI in/out | webmidi.js; WAM MIDI Input/Output plugins; @tonejs/midi for files | Mapping (MIDI learn → macro) |
| Offline render == preview | faustwasm offline processor; OfflineAudioContext | The host's graph builder, used for both contexts |

---

## 5. Phone CPU and memory limits

- An AudioWorklet on Android Chrome runs on a thread that is not always real-time priority. Glitches come mostly from **GC and allocation in the audio callback** and from missed ~2.7 ms deadlines. The fix is pre-allocation, no per-sample allocation and no logging in `process()` ([videocall.rs write-up](https://engineering.videocall.rs/posts/how-to-make-javascript-audio-not-suck/), [Chromium 40133762](https://issues.chromium.org/issues/40133762), [padenot perf notes](https://padenot.github.io/web-audio-perf/)). Faust/WASM DSP avoids GC entirely, which is a strong argument for Faust over JS DSP.
- Use `latencyHint: "playback"` for arrangement playback and "interactive" only for live keyboard play ([Tone perf wiki](https://github.com/Tonejs/Tone.js/wiki/Performance)).
- **Every AudioWorkletNode has fixed per-quantum overhead** (a JS↔WASM call per 128 frames, plus buffer copies). A fine-grained patch of 60 tiny worklets (one per oscillator, filter or envelope) costs far more than a handful of bigger modules. Mitigation, and the main architectural idea of this report:
  - **Two levels of modularity.** Level 1 = WAM modules (instrument, effect, event generator), patched by the host. Level 2 = inside a "Faust Rack" module, the user patches oscillator/filter/envelope/LFO sub-modules in the same React Flow UI, and the host **generates Faust code from the sub-graph and compiles it into one WASM worklet** (libfaust in the browser, or precompiled on the Hono server with the Faust CLI, which avoids shipping the ~several-MB compiler to the phone; exact size **UNVERIFIED**). This gives VCV-style patching at the cost of one node.
  - Pre-compile the stock module library at build time (the Faust CLI or faustwasm in Node on the server), and ship `.wasm` + JSON metadata. Compile in the browser only for user-built racks.
- Memory (3.5 GB device, about 1 GB free during development): avoid decoding many long samples at once. Stream Lyria stems. Render long songs in chunks. Keep the libfaust compiler out of the default bundle (lazy load).
- Polyphony budget: **UNVERIFIED**; benchmark on the phone. Expect tens of Faust voices, not hundreds. Use Faust `poly` nodes (one worklet for all voices) instead of one node per voice.
- WAM2 uses SharedArrayBuffer between worklet plugins when possible. That requires cross-origin isolation (COOP/COEP headers) from the Hono server (**UNVERIFIED** whether WAM falls back cleanly to postMessage without it).

---

## 6. Whole alternative stacks

| Stack | Pros | Cons |
|---|---|---|
| **A. Own thin host + WAM2 contract + Faust DSP + React Flow** (recommended) | VST-like modules; open standard; best DSP library; same WASM live and offline; we own the zod graph and UI; permissive enough (compiled Faust output can use any licence) | We write the host, scheduler, macro layer, timeline and piano roll UI |
| **B. openDAW (SDK/headless)** | Most features already exist: 40+ devices, piano roll, timeline, offline stems, a Rust/WASM engine | AGPL-3 (fine for private use, but it is a whole foreign model, not our zod graph); mobile unverified; heavy; its device model is not WAM |
| **C. Faust-only, no WAM** | Lightest; every module compiles to Faust; the Node offline render is trivially bit-identical | We invent the event/param/state contract; third-party plugins are harder to add |
| **D. Elementary graph** | Graph-as-data, one runtime, Node offline renderer | Stagnant since Dec 2024; thin library |
| **E. Csound everywhere / SuperSonic everywhere** | The same engine native and WASM | A new language (Csound) or AGPL alpha (SuperSonic) |
| **F. Cardinal / VCV WASM** | 1,382 modules | Experimental, single-threaded, no worklet, crashes. Rejected. |

---

## 7. RECOMMENDED STACK

**Primary: WAM2 module contract + Faust DSP (faustwasm) + a thin in-house host + React Flow patch UI + browser OfflineAudioContext render → ffmpeg.**

1. **Module contract: WAM2** (`@webaudiomodules/api` + `sdk`). Every instrument, effect and event generator is a WAM, with a descriptor (`isInstrument`, `hasMidiInput/Output`, `hasAutomationInput/Output`), `getParameterInfo`, `scheduleEvents`, `connectEvents`, and `getState/setState`.
2. **DSP: Faust** via `@grame/faustwasm` and faust2wam. Stock modules are precompiled at build time: osc/supersaw/FM/wavetable, ladder/SVF/diode filters, AHDSR with curves, psy kick, psy bass voice, parametric EQ, zita/dattorro reverb, delay, chorus, drive, compressor with a sidechain input, limiter. A "Faust Rack" module compiles user sub-patches into one worklet.
3. **Event modules in JS as WAMs:** arpeggiator, step sequencer, rolling-bass/gallop pattern generator, LFO-to-automation, MSEG, macro, deterministic sidechain ducker trigger.
4. **Host (ours, small):** a zod `Patch` = `{ nodes: [{ id, module: {url|builtin, version}, state }], edges: [{ kind: 'audio'|'event'|'mod', from: {node, port}, to: {node, port|param} }], macros: [{ id, targets: [{node, param, min, max, curve}] }], seed }` plus a zod `Song` (tempo map, tracks, clips, patterns, automation lanes). One builder function turns the JSON into a graph in **any** BaseAudioContext, so live and offline share code.
5. **Reuse:** wam-community plugins (Piano Roll, Step Sequencer, DRM-16, EQ, reverbs, MIDI I/O); **Tone.js only for the sampler** (wrap `Tone.Sampler` as a WAM-compatible composite node, or use smplr); webmidi.js; @tonejs/midi; waveform-playlist and wavesurfer for audio clips; Signalsmith Stretch for time-stretching Lyria stems; React Flow for patching.
6. **Render:** `OfflineAudioContext` in the same Chrome page, driven by the same patch JSON, the same WASM and the same sample-timestamped events. Encode WAV, then upload; the stem becomes an input in the existing ffmpeg `filter_complex`. Chunked for long songs.

**Fallback (headless / if WAM2-in-OfflineAudioContext fails or the phone must render in the background):** the same Faust modules rendered in **Node on the Hono server with faustwasm's offline processor** (pure WASM, SD-card safe, bit-identical per module), with a small JS graph-and-event interpreter that reads the same zod patch and song. Pedalboard (arm64 wheels) is optional for final mastering only. If owning a DAW UI becomes too much work, evaluate **openDAW** (AGPL, private use) as the whole-stack alternative.

**Rejected for the core:** RNBO (proprietary authoring), Cardinal WASM (experimental), Strudel and SuperSonic (AGPL; SuperSonic is alpha), node-web-audio-api as the renderer (not the same engine, and a native addon).

---

## 8. AI + DAW hybrid research (for Lyria integration)

| Work | What it offers | Link |
|---|---|---|
| Live Music Models (Lyria RealTime / Magenta RealTime), 2025 | Streaming generation in 2 s chunks with text/audio style control; Magenta RT has open weights (750M params) | [arXiv 2508.04651](https://arxiv.org/abs/2508.04651), [magenta-realtime](https://github.com/magenta/magenta-realtime) |
| JASCO: joint audio + symbolic conditioning | Text-to-music conditioned on chords, melody and drums with time control, so a DAW's MIDI can steer generation | [arXiv 2406.10970](https://arxiv.org/abs/2406.10970) |
| MusicGen-Stem | Multi-stem generation and editing (bass/drums/other) | [arXiv 2501.01757](https://arxiv.org/abs/2501.01757) |
| STAGE | Stemmed accompaniment generation, prefix-conditioned on existing stems | [arXiv 2504.05690](https://arxiv.org/abs/2504.05690) |
| Diff-A-Riff | Accompaniment co-creation via latent diffusion | [arXiv 2406.08384](https://arxiv.org/abs/2406.08384), [follow-up 2410.23005](https://arxiv.org/abs/2410.23005) |
| DARC | Drum accompaniment with fine-grained rhythm control | [arXiv 2601.02357](https://arxiv.org/abs/2601.02357) |
| Break-the-Beat | Controllable MIDI-to-drum-audio synthesis | [arXiv 2605.14555](https://arxiv.org/abs/2605.14555) |
| MIDI-RWKV | Symbolic infilling (fill bars inside a MIDI clip); small RNN-style model, plausible on-device | [arXiv 2506.13001](https://arxiv.org/abs/2506.13001) |
| Anticipatory Music Transformer | Infilling and accompaniment conditioned on MIDI events (TMLR 2024) | [arXiv 2306.08620](https://arxiv.org/abs/2306.08620) |
| NotaGen, Amadeus | Symbolic generation with LLM-style training | [2502.18008](https://arxiv.org/abs/2502.18008), [2508.20665](https://arxiv.org/abs/2508.20665) |
| AI-assisted production user study | How producers actually use text-to-music (in favour of stems and editability) | [arXiv 2509.23364](https://arxiv.org/abs/2509.23364) |
| Audio-to-MIDI: Spotify basic-pitch | Apache-2.0; a TS port exists ([basic-pitch-ts](https://github.com/spotify/basic-pitch-ts), stale since 2023) to turn Lyria stems into editable MIDI clips. The PyPI wheel has no aarch64 build (0.4.0) | [basic-pitch](https://github.com/spotify/basic-pitch) |
| Source separation on device | HT-Demucs exported to ONNX and run with onnxruntime-web (WebGPU/WASM) in the browser, or numpy+onnxruntime on the server; Demucs itself is archived (MIT) | [demucs-onnx](https://github.com/StemSplit/demucs-onnx), [demucs-web](https://github.com/timcsy/demucs-web), [real-time separation on a low-power DSP, arXiv 2609.12201](https://arxiv.org/abs/2609.12201) |

Practical hybrid for Creation Studio: Lyria generates a stem, then optionally Demucs-ONNX separates it and basic-pitch converts it to MIDI clips, which drive WAM/Faust instruments in the patch graph. The AI audio stays a clip on the timeline and the MIDI is editable, and both go through the same offline render.

---

## 9. Unverified items (test first on the phone)

1. WAM2 plugins inside `OfflineAudioContext` (host init per context, and whether GUI-less instantiation works).
2. WAM2 without cross-origin isolation (SharedArrayBuffer fallback).
3. Faust poly voice count and total module count before glitches on this phone at 48 kHz with `latencyHint: "playback"`.
4. The size of the libfaust WASM compiler download (npm unpacked is 31.6 MB for the whole package; the runtime-only path is much smaller).
5. Whether any WAM2 ports of OB-Xd, Dexed or Pro54 exist (the WAM2 community catalogue lists none; those were WAM v1).
6. Numerical difference between DawDreamer (native Faust) and faustwasm output.
7. Web MIDI over USB-OTG on this Android/Chrome build.
8. openDAW performance and usability on a phone.

## 10. Sources

- Tone.js: https://github.com/Tonejs/Tone.js , https://github.com/Tonejs/Tone.js/wiki/Performance
- Faust: https://github.com/grame-cncm/faust , https://github.com/grame-cncm/faustwasm , https://github.com/grame-cncm/faustlibraries , https://faustdoc.grame.fr/manual/deploying/
- faust2wam: https://github.com/Fr0stbyteR/faust2wam , https://www.webaudiomodules.com/docs/usage/generate-with-faust/ , https://zenodo.org/records/6767596
- WAM2: https://www.webaudiomodules.com/docs/intro/ , https://github.com/webaudiomodules/api , https://github.com/webaudiomodules/sdk , https://www.webaudiomodules.com/docs/usage/extensions/ , https://github.com/boourns/wam-extensions , https://github.com/boourns/wam-community , https://www.webaudiomodules.com/community/plugins.json , https://dl.acm.org/doi/fullHtml/10.1145/3487553.3524225
- Elementary: https://github.com/elemaudio/elementary , https://www.elementary.audio/docs/packages/offline-renderer
- Cmajor: https://github.com/cmajor-lang/cmajor , https://cmajor.dev/docs/Licence
- RNBO: https://support.cycling74.com/hc/en-us/articles/10730637742483-RNBO-Export-Licensing-FAQ , https://rnbo.cycling74.com/learn/the-web-export-target
- Csound: https://github.com/csound/csound ; WebPd: https://github.com/sebpiq/WebPd ; Glicol: https://github.com/chaosprint/glicol ; Strudel: https://codeberg.org/uzu/strudel
- SuperSonic: https://github.com/samaaron/supersonic ; SuperCollider: https://github.com/supercollider/supercollider
- openDAW: https://github.com/andremichelle/openDAW , https://www.npmjs.com/package/@opendaw/studio-sdk
- Cardinal: https://github.com/DISTRHO/Cardinal , https://github.com/DISTRHO/Cardinal/issues/287 , https://news.ycombinator.com/item?id=35794758
- node-web-audio-api: https://github.com/ircam-ismm/node-web-audio-api
- DawDreamer: https://github.com/DBraun/DawDreamer , https://pypi.org/project/dawdreamer/ ; pedalboard: https://github.com/spotify/pedalboard ; pyo: https://github.com/belangeo/pyo
- UI/libs: https://github.com/xyflow/xyflow , https://github.com/retejs/rete , https://github.com/djipco/webmidi , https://github.com/Tonejs/Midi , https://github.com/danigb/smplr , https://github.com/naomiaro/waveform-playlist , https://github.com/katspaugh/wavesurfer.js , https://github.com/g200kg/webaudio-pianoroll , https://github.com/bitwig/dawproject , https://github.com/Signalsmith-Audio/signalsmith-stretch , https://github.com/johnnesky/beepbox , https://github.com/gridsound/daw , https://github.com/Ameobea/web-synth , https://github.com/spectrome/patchcab , https://github.com/BlokDust/BlokDust
- Mobile performance: https://engineering.videocall.rs/posts/how-to-make-javascript-audio-not-suck/ , https://issues.chromium.org/issues/40133762 , https://padenot.github.io/web-audio-perf/ , https://web.dev/articles/profiling-web-audio-apps-in-chrome
- AI: https://arxiv.org/abs/2508.04651 , https://github.com/magenta/magenta-realtime , https://arxiv.org/abs/2406.10970 , https://arxiv.org/abs/2501.01757 , https://arxiv.org/abs/2504.05690 , https://arxiv.org/abs/2406.08384 , https://arxiv.org/abs/2410.23005 , https://arxiv.org/abs/2601.02357 , https://arxiv.org/abs/2605.14555 , https://arxiv.org/abs/2506.13001 , https://arxiv.org/abs/2306.08620 , https://arxiv.org/abs/2502.18008 , https://arxiv.org/abs/2508.20665 , https://arxiv.org/abs/2509.23364 , https://github.com/spotify/basic-pitch , https://github.com/spotify/basic-pitch-ts , https://github.com/StemSplit/demucs-onnx , https://github.com/timcsy/demucs-web , https://arxiv.org/abs/2609.12201
