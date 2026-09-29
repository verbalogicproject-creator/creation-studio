# Creation Studio: UI building blocks, modular UX and free sample sources

Research date: 2026-09-29. Stars and last-push dates come from the GitHub API on that date. npm versions and peer dependencies come from registry.npmjs.org, and gzip sizes from bundlephobia. **[UNVERIFIED]** marks anything I could not confirm from a primary source. No packages were installed and nothing was built or run.

Target: a phone-first React 19 + Vite PWA on Android Chrome with 3.5 GB RAM. The hard requirement is a **modular-synth / VST-style graph**: every component (osc, filter, env, EQ, FX, kick synth, sequencer…) is a self-contained module that can be added, removed and patched with **audio, modulation and note/event cables**. The user's SAG-synth already has Knob, EnvelopeCurve (AHDSR), XYPad and PianoRoll components, so this report focuses on what is missing.

---

## 1. Top recommendations (TL;DR)

| Need | Pick | Why | Licence |
|---|---|---|---|
| Patch canvas (advanced view) | **@xyflow/react 12.12** (React Flow) | Most mature React node editor. React ≥17 peer (works with 19). Tap-to-connect on touch (`connectOnClick`, default on). Typed ports via `isValidConnection`. Custom handles and edges for coloured cables. Reconnectable edges. ~60 kB gz. 38.5k★, pushed 2026-09-24 | MIT |
| Runner-up canvas | Rete.js v2 (`rete` + `rete-area-plugin` + `rete-react-plugin`) | Framework-agnostic, small (~13 kB gz core+area). Its zoom handler has real two-pointer **pinch** code (`zoom.ts` tracks `pointers[]`, source `'touch'`). React plugin allows React 19. Pulls in styled-components. 12.3k★, pushed 2026-09-27 | MIT |
| Gestures for custom widgets | @use-gesture/react 10.3 | Pinch/drag/wheel on any element, 8.9 kB gz. Useful for rack, step grid and EQ nodes | MIT |
| Step sequencer | Build it (CSS grid + pointer events) | No mature React library exists. Reference: codenickycode/sequencer64 (MIT, 238★) | — |
| EQ curve | Build it: `BiquadFilterNode.getFrequencyResponse()` → canvas/SVG path | Native API, no dependency. Draggable band nodes via use-gesture | — |
| Scopes/analyser | Build on `AnalyserNode` + canvas (~100 lines). audioMotion-analyzer is excellent but **AGPL-3.0** | AGPL is fine for private use but viral if the app is ever distributed | — |
| Sample editor / waveform | **wavesurfer.js 8.0.1** (Regions, Timeline, Zoom, Envelope, Minimap plugins). v8 fixes many leaks and a mobile double-tap bug in regions. 14 kB gz | BSD-3 |
| Pattern playlist / arranger | Build a light one, modelled on BeepBox's pattern grid (MIT) and openDAW (AGPL, read for ideas only). waveform-playlist v16 (MIT, React 18/19) is capable but heavy (Tone, dnd-kit, styled-components, WAM peers) | — |
| Piano roll reference (already have one) | ryohey/**signal** (MIT, 2.4k★, React 19.2, MobX, WebGL roll) | Good source for code to lift under MIT if SAG's roll needs more | MIT |
| Persistence | **Dexie 4.4** (+ dexie-react-hooks) or **idb 8** (tiny). Undo: **immer patches** or **zundo** (zustand) | Dexie 31 kB gz, idb ~1.2 kB gz [size from memory, UNVERIFIED] | Apache-2 / ISC / MIT |
| Graph DSP runtime idea | Compile the whole patch into **one AudioWorklet** (NoiseCraft's approach) instead of hundreds of AudioNodes | Better on low RAM/CPU. NoiseCraft (GPL-2) is a design reference only | — |
| Samples, zero legal risk | **Freesound API (CC0 filter)** (already integrated), **Sonic Pi samples (CC0)**, **VCSL (CC0)**, **Signature Sounds (CC0)**, **tidalcycles/Clean-Samples packs (per-pack metadata)**, Kenney audio (CC0) [UNVERIFIED for drums] | See Part B |

---

## 2. Patch-canvas libraries compared (touch weighting)

| Library | ★ / last push | Licence | React 19 | Touch on phones | Size | Verdict |
|---|---|---|---|---|---|---|
| **@xyflow/react** (React Flow 12) | 38.5k / 2026-09-24 | MIT | yes (peer `>=17`) | Pan by drag and pinch-zoom on the pane via d3-zoom. **Tap handle A, then tap handle B** to connect (`connectOnClick`), and dragging connections on touch works since v11. `connectionRadius` gives snapping and there is auto-pan while connecting. Known issue: the browser page-zoom can steal pinch unless the page disables it (#5066, #1914). Add `touch-action:none` on the pane and a `user-scalable=no` viewport [workaround UNVERIFIED as complete] | 188 kB min / 60 kB gz | **Pick.** Nodes are plain React components, so existing SAG Knob/XYPad drop straight into nodes. Mark inner controls `nodrag nopan` |
| **Rete.js v2** | 12.3k / 2026-09-27 | MIT | yes (`rete-react-plugin` 2.1.2 peers `^19`) | Area plugin uses Pointer Events and has pinch code. Needs custom zoom and drag tuning for phones | core 3 kB gz + area 10 kB gz + render plugins | Strong alternative. Has a dataflow/control-flow engine. Needs styled-components 5/6 for the default React render |
| LiteGraph.js (jagenjo) | 8.2k / 2024-08-01 | MIT | n/a (canvas2D, not React) | Weak: a pinch is detected only after the first finger has already started a drag/pan. The ComfyUI fork (`Comfy-Org/litegraph.js`) is **archived** and was merged into ComfyUI frontend | 3.2 MB unpacked | Avoid for phone |
| Flume | 1.6k / 2026-04-12 | MIT | **no** (peer `react ^18.2`) | mouse-oriented | 1.7 MB unpacked | Avoid |
| BaklavaJS | 2.1k / 2026-09-16 | MIT | Vue-based | not phone-focused [UNVERIFIED] | — | Wrong framework |
| Reagraph | 1.1k / 2026-06-25 | Apache-2 | yes | WebGL graph *visualisation*, not an editor | 385 kB gz | Wrong tool |
| jsPlumb (community ed. / @jsplumb/browser-ui 6.2) | 7.8k (old repo) / 374 (new) | MIT or GPL-2 | framework-agnostic | touch supported [UNVERIFIED on phones] | ~2 MB unpacked | Not worth it next to React Flow |

**Cable UX on a phone, implemented in React Flow:**
- Port types as colours, as in Bitwig Grid, where port colour = signal type. Suggested mapping in the console palette: **audio = tally red #E0452B, modulation/CV = amber #F2B33D, note/gate/event = tape #E6D6A2 (dashed), clock/sync = slate-light**. Enforce with `isValidConnection` (audio→audio in, mod→any param "mod" port, note→note in).
- Handles at least 32–44 px hit area with a smaller visible dot (React Flow's touch example enlarges handles). Use tap-tap connect as the primary method and drag as the secondary.
- Custom edge component: sagging bezier "cable" (VCV look) with opacity lowered when not selected. Tap an edge to show an inline "✕ / amount" chip. `reconnectable` edges let the user drag a cable end off to move or delete it.
- `onlyRenderVisibleElements` and memoised node components keep a low-RAM phone responsive. Keep parameter changes out of React state for audio. Write them straight to AudioParams or the worklet port.
- Use the minimap sparingly on a phone. "Fit view" and "jump to module" buttons help more.

---

## 3. Modular UX references: what to copy

| App | Model | Lesson for a phone |
|---|---|---|
| **VCV Rack / Cardinal** (GPL-3, 3.2k★) | Skeuomorphic Eurorack panels, cables everywhere | Great mental model, but on touch it gets fiddly. **miRack** (iPad port, BSD-3 fork) users report patching "difficult and slow", with accidental moves and zooms. Two-finger pan/zoom works well, and long cables are awkward by drag. Offer tap-tap and a port picker list |
| **Drambo** (iOS/Android) | **Cable-less columns**: modules stack in a rack column and connect automatically in order. Auto-connections can be overridden. Modulation knobs appear on demand. Modules can contain modules | **The best template for the "simple rack" view**. Order = signal flow, and modulation is assigned by drag or tap, not by cable |
| **Reason rack** | Front panel (controls) / **Tab flips to back** (cables). Auto-routing on insert. Shift-drag re-cables by position | Proves that one graph can have **two views**. Auto-route on insert, and let the advanced view override |
| **Bitwig** device chain + **The Grid** + modulators | Linear chain for most work, with a modular Grid inside a device. Modulator "grip" dragged onto a knob, and an **orange ring** shows depth. Port colour = signal type | Model the macro/mod editor on this |
| **Vital** | Drag a mod source onto any knob. A coloured ring shows depth, vertical drag sets amount, a modifier makes it bipolar, and all routes are listed in a **mod matrix** | Ring + matrix = two views of the same modulation edges |
| **Ableton racks / macros** | Map mode: click a param, then a macro. Each mapping has its own **min/max (inverted if min>max)**. Macro variations (snapshots) | Macro edge data = `{target, min, max, curve}` |
| **Audulus 4** (now free, iPhone support) | Node patcher with **performance mode**: multitouch on controls while patch editing is locked | Add an explicit **Edit ↔ Play lock** so knobs never move nodes by accident |
| **AUM** | Channel strips with **insert slots** ("+ in an empty slot → choose a node"), plus a MIDI routing *matrix* | The matrix is a great phone-sized fallback for note/event routing |
| **Zupiter / NoiseCraft** (web) | Pd-style node patchers in the browser. NoiseCraft compiles the graph to one AudioWorklet and does undo by storing model snapshots after each action | Architecture template. Both have weak mobile support |
| **Koala Sampler** | 3 tabs (Sample / Sequence / Perform), 4×16 pads, note grid | Phone-proven top-level navigation |
| openDAW (AGPL-3, 2.2k★, 1.0 on 2026-10-03), BeepBox (MIT), GridSound (AGPL) | Web DAWs | Arranger and pattern ideas. Read the AGPL code for ideas, do not copy it |

**Recommended structure: one graph, three views**
1. **Rack view (default, Drambo/AUM-like):** one column per track/voice with module cards stacked in signal order. Add a module with "+", reorder by drag (auto-rewire like Reason shift-drag), collapse or expand cards. Cards reuse SAG Knob/Envelope/XYPad.
2. **Patch view (advanced, React Flow):** the same nodes laid out on a canvas, showing every audio, mod and event edge with coloured cables. Editing here can break the linear chain. The rack view then shows a "custom routing" badge on affected cards.
3. **Mod/Macro view:** matrix list of all modulation edges (source → target, amount, bipolar), plus Vital/Bitwig-style drag-from-source-onto-knob with rings.

Single source of truth: `{modules: {id,type,params,pos}, edges: {id,from:{module,port},to:{module,port},kind:'audio'|'mod'|'event',amount?,min?,max?}}`. Rack order is derived from, and written back to, the audio edges.

**Macro editor specifics (knob → many params; note → actions)**
- A macro is a module with one knob output port of kind `mod`. Each outgoing edge carries `min,max,curve`, per Ableton. Map mode: tap "Map", then tap any params across modules. Show a ring on every mapped knob.
- **Note-press → actions**: an "Event Router" module with a `note` input and `event` outputs. Rules: `on note N (or range/velocity) → action` (trigger sample, retrigger envelope, set param, jump pattern, toggle mute). This is best edited as a rules list (AUM-matrix style) rather than cables, with the cable shown in the patch view.
- Macro "variations" = saved snapshots of macro values (Ableton 11+).

---

## 4. Controls, editors and visualisers (what's still missing)

| Component | Options found | Notes |
|---|---|---|
| Knobs/sliders (have SAG Knob) | **g200kg/webaudio-controls** (Apache-2, 372★, pushed 2025-10: web components, knobs/sliders/switch/keyboard, iOS/Android touch, **MIDI-learn**) · react-knob-headless 0.4 (MIT, 85★, **peer React ≤18**, so it needs an override) · precision-inputs (MIT, stale since 2023) · react-rotary-knob 3.0.3 (peer `react ^18`, 3.7 MB unpacked) · NexusUI 2.1.6 (`nexus-js/ui`, 874★, vanilla, touch-ok; the npm licence field says MIT but the repo has no licence file [UNVERIFIED]) · Tone-UI (GPL-3, dead since 2023) | Keep SAG Knob. Borrow webaudio-controls' MIDI-learn idea |
| Step sequencer grid | none mature. sequencer64 (MIT) as reference | CSS grid, one pointer-capture handler for "paint" drags, per-step p-locks (Drambo/Elektron) |
| EQ curve | none mature | `getFrequencyResponse` on a hidden BiquadFilterNode per band, summed in dB. Log-frequency x axis, draggable band dots (freq/gain), pinch = Q |
| Envelope | (have SAG EnvelopeCurve). wavesurfer Envelope plugin for volume automation | — |
| Oscilloscope/spectrum | audioMotion-analyzer 4.5 (**AGPL**, 952★) · react-audio-visualize (MIT, 184★, recorder-oriented) · MDN webaudio-examples (CC0) | Own `AnalyserNode` canvas at 30 fps, paused when off-screen |
| Waveform/timeline | **wavesurfer.js 8.0.1** (BSD-3, 10.4k★) · waveform-playlist v16 (MIT, 1.7k★, now React: `@waveform-playlist/browser`, peers react 18/19) · peaks.js 4.0 (**LGPL-3**, Konva peer, 3.4k★) | wavesurfer for the sample editor. waveform-playlist only if multitrack audio clips become central |
| Piano roll (have one) | signal (MIT) · g200kg/webaudio-pianoroll (Apache-2, 111★, web component) · WaveRoll (ISMIR 2025, visualisation) | — |
| Plugin standard | Web Audio Modules 2.0 (wam-examples MIT, ~40 community WAM2 plugins) · faustwasm (Faust → WASM worklets) · Elementary (MIT) | Worth matching WAM2's shape (DSP node + UI + params + state) for module definitions, even without loading 3rd-party WAMs |

---

## 5. Persistence, undo, file format

- **Dexie 4.4.6** (Apache-2, 14.6k★, 31 kB gz): schema versions, `liveQuery` + `dexie-react-hooks`, good for Blob samples. **idb 8.0.3** (ISC, 7.4k★) is the minimal promise wrapper if the app already has its own store.
- **Undo:** immer 11 `produceWithPatches` gives inverse patches, which are cheap for a graph store. **zundo** (MIT, 0.6 kB gz) if the app uses zustand. NoiseCraft stores whole model snapshots per action, which is simplest.
- **Yjs** (MIT, 22.9k★, 28 kB gz) + y-indexeddb only if multi-device or collaborative editing is wanted later. Its UndoManager is excellent but it is overkill for single-user.
- **File format:** a versioned JSON "project" (modules/edges/patterns) + samples as Blobs in IndexedDB keyed by content hash. Zip export via a pure-JS zip library. Use **DAWproject** (Bitwig/PreSonus, MIT spec, XML) as vocabulary reference or a future export target.

---

## 6. Part B: free / legally usable sample sources

"Private app" here means the single user's own installed PWA. **Bundling** samples in a public repo or deployed build is *redistribution*. **Downloading on the user's device from the original source**, or manual import by the user, is generally just *use*. Several licences also forbid use "in apps/software", which is flagged below.

| Source | Licence | Redistribution / in-app | API or bulk | Automated import? |
|---|---|---|---|---|
| **Freesound** (integrated) | per sound: CC0 / CC-BY / CC-BY-NC (older CC Sampling+ exists) | CC0 free. CC-BY needs credit. Avoid NC for anything commercial. **API is free for non-commercial use only**, and commercial use needs a licence from MTG. Original files need OAuth2 (previews do not). ~2000 req/day [figure from secondary source, UNVERIFIED] | Yes (APIv2) | **Yes.** Filter `license:"Creative Commons 0"`, store attribution metadata. https://freesound.org/docs/api/terms_of_use.html |
| **Sonic Pi bundled samples** | **CC0** (from Freesound; arovane_ and tbd_ donated CC0) | free | GitHub `sonic-pi-net/sonic-pi/etc/samples` (README lists sources) | **Yes.** Small, good drums/loops/ambient |
| **VCSL** (sgossner/VCSL) | **CC0** ("even make commercial software") | free | GitHub (~4 GB, SFZ included) | **Yes**, selectively (percussion/membranophones/idiophones). Acoustic, no 808s |
| **Signature Sounds** (signaturesounds.org) | **CC0**, "no credit required" | free | direct WAV zips | **Yes** (manual download → import). Organic percussion, foley, field recordings, "Burial styled kicks" |
| **tidalcycles/Clean-Samples** ecosystem | per-pack `.cleanmeta` (mostly CC0/CC-BY). The repo tooling itself is GPL-3 | follow each pack | GitHub | Yes, reading the metadata |
| **Strudel / dough-samples** (felixroos) | mixed: Salamander piano CC-BY 3.0, VCSL CC0, mridangam CC-BY-SA 4.0, Dirt-Samples subset (unclear), tidal-drum-machines (unclear) | depends on subset | JSON manifests (`strudel.json`) over raw GitHub URLs, which is very handy | Only the clearly licensed subsets (piano, VCSL, mrid) |
| **Dirt-Samples** (tidalcycles, 343★) | **No licence file. Provenance often "?"**, and the community built Clean-Samples because of this | risky | GitHub (has 808*, 909 folders) | **Avoid** for bundling. Personal experimentation only |
| **tidal-drum-machines** (geikha / ritchse, 189★, ~170 MB) | **No licence**. Samples of commercial drum machines of unknown origin | risky | GitHub | **Avoid** for bundling [UNVERIFIED origin] |
| **Hydrogen drumkits** | per-kit `<license>` in drumkit.xml: GPL (e.g. `TR808EmulationKit`, `GMRockKit` in core repo), CC-BY-SA, CC-BY… | copyleft kits need the same licence and credit when redistributed | .h2drumkit (tar.gz) from the Hydrogen repo / SourceForge; Debian `hydrogen-drumkits` | **Yes, reading the licence field.** Hydrogen shows licence dialogs. Good way to get a GPL 808-emulation kit |
| **Archive.org** | per item. e.g. *Beckstrom's Weird TR-808 pack* = **CC-BY**, *Mailbox Badger PD Drum Samples* = PD-labelled but asks for credit and altered use. The *drum-machines-collection* item has unclear licence | per item | Yes (IA API / `internetarchive` CLI, `licenseurl` metadata) | Only items with an explicit `licenseurl`. Skip "collections" of commercial ROM rips |
| **Wikimedia Commons** | per file (CC0/CC-BY/CC-BY-SA/PD). `Category:Drum sounds` | per file | MediaWiki API (`imageinfo` + `extmetadata` gives licence) | Yes, but small and uneven quality |
| **OpenGameArt** | per asset (CC0, CC-BY, GPL…) | per asset | **no official API** [UNVERIFIED], so no scraping | Manual CC0 picks only |
| **Kenney.nl audio** | CC0 [UNVERIFIED for any drum content, mostly game SFX/UI] | free | zips | FX/UI sounds |
| **99Sounds** | royalty-free for music/media. **No redistribution "even for free"**, and not allowed in noise/sleep apps | no bundling | manual zips | Manual import by the user is OK. **No bundling** |
| **MusicRadar SampleRadar** | royalty-free in music. "Don't re-distribute" | no bundling | manual zips (huge catalogue incl. 808/909, psytrance [UNVERIFIED specific packs]) | Manual import only |
| **Samples From Mars** (free packs e.g. Free 808 From Mars, Snacks From Mars) | royalty-free for **music only**. FAQ: *"you may not use these sounds in any website, application, or software"* and no redistribution | **no in-app use** without a paid licence | manual | **Do not import automatically.** A user making music with them locally is arguably fine, but not as app content |
| **Goldbaby freebies** (Tape606, TapeTR66, DMX606…) | licence **not stated on free page [UNVERIFIED]**. Likely "music use, no redistribution", as with commercial packs | assume no bundling | manual, one at a time | Manual only |
| **Reverb Drum Machines** (53 packs, 1.4 GB, 505/606/707/808/909…) | free with a Reverb login. **Licence text not reachable (403) [UNVERIFIED]**, typically royalty-free, no resale | assume no bundling | manual zip | Manual only |
| **Looperman** | royalty-free for derivative works. **No redistribution "as is"**. ToS **forbids robots/scrapers/bulk extraction and any algorithm training**. Uploader-guaranteed rights only | no bundling | **no API** | **No automated import.** Manual per-loop download by the user only |
| **Bedroom Producers Blog freebies** | aggregator; licence is the linked vendor's | varies | links | Check each (e.g. its Cassette 606/808/909 packs) [UNVERIFIED terms] |
| Psytrance free packs (Sonicspore *PRYZMA*, Outerverse *SINE.RGY* preview, Sample Focus) | vendor royalty-free EULAs, usually no redistribution [UNVERIFIED individually] | no bundling | manual | Manual only |
| **Splice** | subscription; royalty-free in music, no redistribution | no | — | Not free, skip |

**Practical plan for samples**
1. **Bundled starter kit (safe to ship):** CC0 only. Sonic Pi (drums, loops, ambient) + VCSL percussion + Signature Sounds + Freesound CC0 picks. For **808/909 flavour**, *synthesise* them with the app's own kick/snare/hat modules (classic 808 BD = sine + pitch envelope + click, hats = 6 square oscillators + band-pass). This is more "modular" and avoids licensing, plus the GPL Hydrogen TR808EmulationKit if GPL is acceptable.
2. **In-app online search:** Freesound (CC0 + CC-BY with stored credits), with the non-commercial API condition noted.
3. **User import:** "Import folder/zip" so the user can add 99Sounds, SampleRadar, Goldbaby, Reverb, Looperman and psytrance packs they downloaded themselves. *(Superseded 2026-09-29: the plan excludes Samples From Mars and Looperman from anything the app imports, bundles or exports; see PLAN.md → Modules → Samples.)* Keep a per-sample `source`/`licence` field and never re-export raw samples in shared projects.

---

## Sources

UI/libraries: https://github.com/xyflow/xyflow · https://reactflow.dev/examples/interaction/touch-device · https://github.com/xyflow/xyflow/issues/5066 · https://github.com/xyflow/xyflow/discussions/1021 · https://github.com/retejs/rete · https://github.com/retejs/area-plugin (src/zoom.ts) · https://github.com/jagenjo/litegraph.js · https://github.com/Comfy-Org/litegraph.js · https://github.com/chrisjpatty/flume · https://github.com/newcat/baklavajs · https://github.com/reaviz/reagraph · https://github.com/jsplumb/community-edition · https://github.com/g200kg/webaudio-controls · https://github.com/satelllte/react-knob-headless · https://github.com/hugozap/react-rotary-knob · https://github.com/jhnsnc/precision-inputs · https://github.com/nexus-js/ui · https://github.com/Tonejs/ui · https://github.com/katspaugh/wavesurfer.js/releases · https://github.com/naomiaro/waveform-playlist · https://github.com/bbc/peaks.js · https://github.com/hvianna/audioMotion-analyzer · https://github.com/ryohey/signal · https://github.com/g200kg/webaudio-pianoroll · https://github.com/crescent-stdio/wave-roll · https://github.com/codenickycode/sequencer64 · https://github.com/pmndrs/use-gesture · https://github.com/dexie/Dexie.js · https://github.com/jakearchibald/idb · https://github.com/immerjs/immer · https://github.com/yjs/yjs · https://github.com/bitwig/dawproject · https://www.webaudiomodules.com/docs/intro/ · https://github.com/webaudiomodules/wam-examples · https://github.com/grame-cncm/faustwasm · https://github.com/elemaudio/elementary

Modular/DAW UX: https://github.com/andremichelle/openDAW · https://bedroomproducersblog.com/2026/08/22/opendaw-review/ · https://github.com/DISTRHO/Cardinal · https://github.com/VCVRack/Rack · https://www.synthtopia.com/content/2019/09/20/mirack-vcv-rack-for-ipad-now-available/ · https://llllllll.co/t/patching-the-mirack-ios-synth/26161 · https://www.beepstreet.com/ios/drambo · https://docs.reasonstudios.com/reason13/routing-audio-and-cv · https://www.bitwig.com/userguide/latest/on_grid_signals/ · https://www.bitwig.com/learnings/an-introduction-to-modulators-45/ · https://davidmvogel.com/docs/Vital/UserGuide/Modulation · https://www.ableton.com/en/manual/instrument-drum-and-effect-racks/ · https://synthanatomy.com/2025/12/audulus-4-major-step-forward-for-the-ios-and-macos-modular-synth-with-auv3.html · http://kymatica.com/apps/aum · https://pointersgonewild.com/2019/10/06/zupiter-a-web-based-modular-synthesizer/ · https://github.com/maximecb/noisecraft · https://github.com/spectrome/patchcab · https://manual.koalasampler.com/mobile/2-general-overview/ · https://github.com/johnnesky/beepbox · https://github.com/gridsound/daw

Samples: https://freesound.org/docs/api/terms_of_use.html · https://freesound.org/help/tos_api/ · https://github.com/sonic-pi-net/sonic-pi/blob/dev/etc/samples/README.md · https://github.com/sgossner/VCSL · https://signaturesounds.org/ · https://github.com/tidalcycles/Clean-Samples · https://github.com/tidalcycles/Dirt-Samples · https://github.com/tidalcycles/Dirt-Samples/issues/20 · https://github.com/felixroos/dough-samples · https://github.com/geikha/tidal-drum-machines · https://strudel.cc/learn/samples/ · https://github.com/hydrogen-music/hydrogen/wiki/Drumkit-format · http://hydrogen-music.org/documentation/manual/manual_en_chunked/ch20.html · https://archive.org/details/808_variations · https://archive.org/details/mailboxbadgerdrumsamplesvolume2 · https://archive.org/details/drum-machines-collection · https://commons.wikimedia.org/wiki/Category:Drum_sounds · https://99sounds.org/license/ · https://www.musicradar.com/news/tech/free-music-samples-royalty-free-loops-hits-and-multis-to-download-sampleradar · https://samplesfrommars.com/pages/faq · https://samplesfrommars.com/collections/free · https://www.goldbaby.co.nz/freestuff.html · https://bedroomproducersblog.com/2020/08/26/reverb-drum-machines-free/ · https://www.looperman.com/help/terms · https://www.looperman.com/help/faq/loops · https://bedroomproducersblog.com/2021/07/02/free-drum-kits/ · https://sonicsporesounds.com/products/pryzma-free-psytrance-pack · https://outerverse.fm/products/free-psytrance-kick-samples-sinergy-preview-pack
