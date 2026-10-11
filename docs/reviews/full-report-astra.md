# Creation Studio: full desktop DAW review

**Reviewed:** `master`, commit `23d7fa8`, 11 October 2026.  
**Evidence:** repository source, project documentation, and the supplied 1920×1080 screenshots.

This was a read-only review. I did not build the application, run tests, start servers, measure desktop performance, or audition audio. “Implemented” below means supported by the source; it does not mean verified in a running desktop session. Performance targets and proposed behavior are recommendations, not measurements.

## 1. Where it stands

Creation Studio has a substantial music engine and several useful production tools. Its main weakness is the distance between those tools and a continuous production workflow. A producer can design sounds, program patterns, arrange them, connect modulation, and export audio. Moving between those tasks still involves separate pages, hidden controls, incomplete editing operations, and some unsafe persistence boundaries.

The right next investment is a dependable desktop workspace around the existing engine. More instruments will not solve the present difficulty of browsing, arranging, mixing, saving, and returning to the same musical context.

### The documentation does not consistently describe this checkout

The current code includes the Pro Filter and a working export sheet, although the handoff still describes work on those areas as pending. Older documentation also retains phone assumptions and superseded feature status. The source takes precedence in this report. Historical validation in `LABS.md` is useful evidence, but it is not a desktop acceptance test performed during this review. Sources: `HANDOFF.md`, `index.md`, `LABS.md` §§59, 62–63, `apps/web/src/pages/Synth/parts/HqFxView.tsx`, `apps/web/src/pages/Synth/parts/ExportSheet.tsx`.

### The outer application

| Area | What exists today | Limits and unfinished work |
|---|---|---|
| **Create** | Brief entry, prompt drafting, editable variants, model selection, cost estimates, generation jobs, take comparison, and judging. | Results do not have a general “insert into the current song” action. Prompt drafting itself is billed, despite the page saying nothing is charged until generation. Sources: `apps/web/src/pages/Create.tsx`, `packages/prompt/src/index.ts`. |
| **Studio** | Lyria RealTime streaming, weighted prompts, character controls, scene morphing, and recording the generated stream into library assets. | These faders weight prompts; they are not isolated audio stems or DAW channels. This is a separate playback system and clock. Sources: `apps/web/src/pages/Studio.tsx`, `LABS.md` §7. |
| **Voice** | Script-based narration, generated takes, delivery controls, and selection of the take used by the story application. | It is not microphone recording. The page is tied to `scene-01`; the screenshot shows a missing script at the old project location. Sources: `apps/web/src/pages/Voice.tsx`, `apps/server/src/app.ts`. |
| **Edit** | A separate audio arrangement editor with source trims, movement, splitting, gain, fades, stretch/pitch settings, effects, rendering, and a small sampler. | Its seconds-based edit document is separate from the Synth song. Browser preview does not execute the complete rendered effects/stretch path. Sources: `apps/web/src/pages/Edit.tsx`, `packages/edit/src/schema.ts`, `packages/edit/src/render.ts`. |
| **Library** | Search, favourites, ratings, waveforms, playback, descriptions, similarity search, loop finding, MIDI extraction, exports, and deletion. | No persistent DAW browser, general song insertion, or shared drag-and-drop workflow. Semantic search can make billed calls after typing. Sources: `apps/web/src/pages/Library.tsx`, `apps/web/src/components/TakeRow.tsx`, `packages/labs/src/index.ts`. |
| **Projects** | Preset cue sheets with descriptions and links to generating their required takes. | This is not a browser for Synth songs, project folders, backups, or missing media. Source: `apps/web/src/pages/Projects.tsx`. |
| **Costs** | Daily and model-based ledger summaries and the daily spending limit. | Useful administration, but not integrated with a song’s assets or generation history. Source: `apps/web/src/pages/Costs.tsx`. |
| **Images** | Job-based image generation, reference inputs, provenance, library registration, and CLI access. | There is no image workspace in the application navigation. Sources: `packages/image/src/index.mjs`, `apps/web/src/App.tsx`. |

The outer shell is explicitly capped at 980 pixels. That explains the narrow central column in the supplied desktop screenshots. Its large headings and bottom navigation remain suitable for a small standalone tool, but use a desktop production screen poorly. Source: `apps/web/src/styles.css`.

### The Synth workspace

| View | What exists today | What is incomplete |
|---|---|---|
| **Rack** | Tracks, mute/solo, volume, instrument panels, Sounds, track effects, Add Track, Lyria Designer, Forge, and a descriptor-based resource estimate. | Opening an instrument replaces the rack. There is no persistent track list beside the editor. Source: `apps/web/src/pages/Synth/parts/RackView.tsx`. |
| **Playlist** | Reusable MIDI, audio, and modulation patterns; placement, movement, repetition, resizing, multiselection, duplicate, mute, make unique, deletion, lanes, snapping, seeking, and loop handles. | Audio editing is shallow. The audio settings sheet exposes looping, not a full clip editor. Split, slip, editable fades, crossfades, consolidation, and comping are absent from this workflow. Sources: `apps/web/src/pages/Synth/parts/PlaylistView.tsx`, `apps/web/src/pages/Synth/playlist.ts`. |
| **Piano roll** | Note drawing and movement, resizing, selection, copy/paste, duplication, quantization, transposition, split/merge, velocity, slide, accent, scale tools, ghost notes, and stamps. | The foundations are considerably stronger than the desktop presentation. Toolbars, row sizes, focus, and access to surrounding arrangement context need work. Sources: `apps/web/src/pages/Synth/parts/RollView.tsx`, `apps/web/src/pages/Synth/roll.ts`. |
| **Drums** | Eight-pad kit editing, sample selection, pad parameters, macros, processing, and a drum roll with rhythmic editing tools. | Finger-drumming capture, note-repeat controls, MIDI device input, and recorder integration are not completed in the page. Sources: `apps/web/src/pages/Synth/parts/DrumKitPanel.tsx`, `apps/web/src/pages/Synth/parts/DrumRoll.tsx`, `apps/web/src/pages/Synth/droll.ts`, `packages/synth/src/host/record.ts`. |
| **Mixer** | Channel volume/pan/mute/solo, return controls, master controls, meters, and access to effects. | It renders one selected strip at a time. Full insert management and groups are explicitly left for the fuller mixer. Sources: `apps/web/src/pages/Synth/parts/MixerView.tsx`, `apps/web/src/pages/Synth/parts/TrackFxSheet.tsx`. |
| **FX** | Pro EQ and Pro Filter insertion on tracks, buses, and master; selection, removal, ordering controls, and dedicated editors. Parameter wiring is integrated. | “High-quality FX” and the Lite effects sheet divide one signal chain into separate workflows. Pro Filter currently provides Clean and Ladder; later characters are not implemented. Sources: `apps/web/src/pages/Synth/parts/HqFxView.tsx`, `apps/web/src/pages/Synth/parts/ProEqEditor.tsx`, `apps/web/src/pages/Synth/parts/ProFilterEditor.tsx`, `LABS.md` §63. |
| **Macros** | A configurable surface with controls, cable editing, modulation sources, shapes, and parameter connections. | The empty screenshot is an empty surface, not evidence that the feature is missing. Recording a performed control movement still lacks its completed page workflow. Sources: `apps/web/src/pages/Synth/parts/MacrosView.tsx`, `apps/web/src/pages/Synth/parts/SurfaceControls.tsx`, `packages/synth/src/ride.ts`. |
| **Patch** | Patch and cable data structures, validation, modulation execution, and cable editors exist elsewhere. | The Patch view itself is a placeholder. Furthermore, the audio compiler does not yet implement every arbitrary graph implied by the patch schema. Sources: `apps/web/src/pages/Synth/parts/EmptyView.tsx`, `packages/synth/src/schema/patch.ts`, `packages/synth/src/engine/compile.ts`. |
| **Sing** | Local pitch, segmentation, quantization, and transcription code exists. | The visible Sing sheet is a future-feature notice. There is no completed microphone capture-to-notes workflow. Sources: `packages/synth/src/sing/`, `apps/web/src/pages/Synth/parts/SingSheet.tsx`. |
| **Transport/export** | Play, pause, stop, loop, panic, position, tempo, and WAV/MP3/stems/MIDI export. | Record is disabled; the transport CPU readout is a placeholder. Export operates on the saved server song, even when newer edits remain unsaved. Sources: `apps/web/src/pages/Synth/parts/TransportBar.tsx`, `apps/web/src/pages/Synth/parts/ExportSheet.tsx`. |

The screenshots named `synth-playing` and `synth-view-rack` show the Sing overlay above Macros. They do not establish that playback was running or that a Rack transition succeeded. The transport position shown in those images is unchanged.

### Instruments, Sounds, samples, and Forge

Instrument panels are generated from module descriptors, with layout maps providing useful grouping and controls. This is a valuable foundation: adding a parameter does not require inventing another bespoke panel. The existing family includes Kick, Psy Bass, Acid, Lite Synth, FM, Sample Synth, and Drum Kit support. Acid is the melody instrument; Psy Bass owns the tempo-locked bass workflow. Sources: `apps/web/src/pages/Synth/layouts.ts`, `apps/web/src/pages/Synth/modules.ts`, `LABS.md` §§28, 47, 52, 61.

Sounds carry more than knob values: they can include sample references, macros, and relevant connections. Factory and user Sounds, matching, filtering, saving, and application are implemented. They should become first-class browser objects rather than remain primarily inside instrument sheets. Source: `apps/web/src/pages/Synth/sounds.ts`.

Sample packs are indexed in place. Using a sample copies a converted asset into the library, while forgetting a pack preserves its files and already-created assets. Pack filename claims are distinguished from measured properties. This is a sound starting point for a desktop browser, although registration, scanning, and asset management need a broader project workflow. Sources: `apps/server/src/packs.ts`, `apps/server/src/packnames.ts`, `apps/web/src/pages/Synth/parts/PackPanel.tsx`.

Forge already joins useful pieces: source selection, processing recipes, waveform inspection, tempo-sized grab windows, audition, sample replacement, pad assignment, new Sample Synth tracks, and saving Sounds. Its 1/16 window follows the song tempo. This is one of the application’s clearest producer-specific strengths. Sources: `apps/web/src/pages/Synth/parts/ForgeView.tsx`, `apps/web/src/pages/Synth/forge.ts`.

The Synth Lyria Designer already provides an integration path that the outer Create page lacks: generated results can become an audio channel, pattern, lane, and block in one command envelope. However, insertion is always at the song start, and tempo conforming is tape-style playback-rate conversion. Sources: `apps/web/src/pages/Synth/designer.ts`, `apps/web/src/pages/Synth/parts/PromptDesigner.tsx`.

### Song, commands, and engine

The song model supports reusable patterns, separate arrangement lanes, channels, buses, tempo and meter maps, sections, takes, analysis records, shapes, and connections. Pattern placement and channel routing are distinct concepts. Preserving that distinction matters: a pattern can contain notes for multiple channels. Sources: `packages/synth/src/schema/song.ts`, `packages/synth/src/schema/bay.ts`.

Command envelopes, inverse commands, stable IDs, revision checks, and gesture-sized edits are implemented. The browser keeps an undo stack of 200 entries. This is a credible editing foundation and should remain the only route for committed musical changes. Sources: `packages/synth/src/commands.ts`, `apps/web/src/pages/Synth/store.ts`.

The engine combines Faust WASM modules with TypeScript units. Playback uses a worker and shared buffers, while the offline renderer runs a persistent `EngineCore` through the song in chunks. The architecture is designed to keep audio computation independent of React and to reuse rendering behavior offline. That is a strong reason to retain it. Sources: `packages/synth/src/engine/core.ts`, `packages/synth/src/host/browser/transport.ts`, `packages/synth/src/node/render.ts`.

Routing already includes inserts, pre/post sends, return and group buses, note-triggered ducking, and audio sidechain sources. These are not all exposed by the current mixer. Channel insert latency is compensated, but bus-path latency is not included in the same calculation. That is a correctness concern before exposing arbitrary group and parallel processing. Source: `packages/synth/src/engine/compile.ts`.

There are two relevant input/playback paths. The ordinary worker path retains a phone-derived minimum render-ahead policy of 200 ms. A separate live path plays an armed instrument with lower scheduling delay, but builds a reduced graph: it keeps channel inserts while omitting sends, buses, sidechain/duck context, and master inserts. Low-latency audition therefore does not necessarily sound like the eventual mix. Sources: `packages/synth/src/host/ahead.ts`, `packages/synth/src/engine/live.ts`, `packages/synth/src/host/live.ts`.

The engine-owned parameter handover has recently been addressed, but display timing still deserves care: applied parameter readback can describe the render cursor ahead of the audible cursor. A moving indicator is not automatically evidence of the value currently reaching the speakers. Sources: `apps/web/src/pages/Synth/audio.ts`, `LABS.md` §62.

### Analysis, persistence, and export

DSP-based key, tempo, loudness, peak, and other measurements exist. The separate release report measures loudness range, true peak, clipping, DC, balance, low-band correlation, and tail behavior. LLM descriptions are intended for qualitative interpretation; the description path supplies key and BPM from signal analysis. Sources: `packages/analysis/src/index.ts`, `packages/analysis/src/report.ts`, `packages/labs/src/index.ts`.

Server song storage uses temporary files, synchronization, atomic replacement, last-good copies, and periodic versions. However, browser edits waiting to sync are not durably journaled, and a rejected/conflicting envelope can reload the server song and discard the local pending state. The available server versions do not recover edits that never reached it. Sources: `packages/synth/src/node/store.ts`, `apps/web/src/pages/Synth/sync.ts`, `apps/web/src/pages/Synth/store.ts`.

Export is already substantial: 24-bit WAV, MP3, channel/return stems, MIDI, bar ranges, tails, measurements, and a provenance sidecar. Group processing is explicitly omitted from the individual stems. Selected-range rendering starts a fresh engine rather than reconstructing all preceding musical state. Those semantics need to be visible and tested before exports are treated as reliable interchange with FL Studio. Sources: `packages/synth/src/node/export.ts`, `packages/synth/src/node/render.ts`.

The future documents contain useful directions, but they are not a reliable feature inventory. In particular, older notes still list FM as missing, and Wob and multi-provider generation remain separate future work. Sources: `docs/future/notes-for-future.md`, `docs/future/wob-synth-draft.md`, `docs/future/multi-provider-music-generators.md`, `LABS.md` §61.

## 2. Gaps against a real DAW

The useful comparison is the producer’s working loop: find material, hear it in context, edit it, record an idea, mix it, recover mistakes, and deliver the result.

FL Studio provides a relevant pattern-oriented reference: its Playlist supports independent placement and routing, with clip operations such as slicing, slipping, and consolidation. Ableton provides a useful reference for audio warping and take comping. Bitwig is especially relevant to a system built around modulation. Reaper demonstrates the value of flexible routing, recording, and project management without requiring a single prescribed workflow. Sources: [FL Studio Playlist](https://www.image-line.com/fl-studio-learning-content/fl-studio-online-manual/html/playlist.htm), [Ableton warping](https://www.ableton.com/en/live-manual/12/audio-clips-tempo-and-warping/), [Ableton comping](https://www.ableton.com/en/live-manual/12/comping/), [Bitwig modulation](https://www.bitwig.com/userguide/latest/the_unified_modulation_system/), [Reaper capabilities](https://www.reaper.fm/about.php).

**Severity definitions:** a blocker prevents trusting or completing an essential workflow; a major gap repeatedly forces a workaround or another application; a minor gap is a useful improvement that can wait.

### Arrangement and clip editing

| Gap | Severity | Cost to the producer | Code home |
|---|---|---|---|
| Audio split, slip, left/right source trimming, clip gain, editable fades, and crossfades are not available as a complete Synth workflow. | **Blocker** for substantial audio arrangement | A vocal, generated texture, or transition cannot be edited naturally beside the synth parts. | `apps/web/src/pages/Synth/playlist.ts`, `parts/PlaylistView.tsx`; `packages/synth/src/schema/song.ts`, `commands.ts`, `engine/audioplayer.ts`. |
| Tempo fitting changes pitch; there is no pitch-preserving warp workflow. | **Major** | A usable loop can become harmonically wrong when fitted to 145 BPM. | `packages/synth/src/engine/audioplayer.ts`, `apps/web/src/pages/Synth/designer.ts`; add an explicit conform/render service. |
| No arrangement consolidation or freeze workflow. | **Major** | Repeated edits stay cumbersome; expensive or finished parts cannot be committed conveniently to audio. | `packages/synth/src/node/render.ts`, `node/export.ts`, Synth playlist command builders. |
| No take lanes, comping, punch workflow, or crossfaded comp assembly. | **Major**, becoming a **blocker** for recording-led work | The producer must assemble performances elsewhere. | Extend the existing takes and analysis model in `packages/synth/src/schema/song.ts`; add capture and arrangement views. |
| Sections and tempo maps are modeled but lack a complete arrangement editing surface. | **Major** | Building and rearranging an intro, breakdown, build, and drop requires too much low-level manipulation. | `schema/song.ts`, `apps/web/src/pages/Synth/parts/PlaylistView.tsx`. |
| Mouse double-click follows the same deletion gesture as double-tap. | **Major** | A familiar “open this clip” action can remove it. Undo helps, but does not make the interaction appropriate. | `apps/web/src/pages/Synth/playlistgesture.ts`. |
| Arrangement lanes do not offer the full organizational workflow of reorder, mute, grouping, and useful context. | **Major** | Long songs become difficult to navigate and manage. | `parts/PlaylistView.tsx`, `playlist.ts`; `schema/song.ts`. |

The engine already applies short edge fades to audio regions. Those prevent some discontinuities; they are not editable musical fades or crossfades. Source: `packages/synth/src/engine/audioplayer.ts`.

### Piano roll and drums

| Gap | Severity | Cost to the producer | Code home |
|---|---|---|---|
| The roll loses surrounding arrangement and instrument context. | **Major** | Repeated switching interrupts melodic and rhythmic decisions. | `apps/web/src/pages/Synth/index.tsx`, `parts/RollView.tsx`. |
| No completed MIDI input and recording UI. | **Blocker** when the MIDI keyboard arrives | Ideas must be drawn instead of played. | `packages/synth/src/midi/`, `host/record.ts`; add a browser device adapter and recording controller. |
| Drum recording, repeat, and tap-tempo foundations are not exposed. | **Major** | The pads act mainly as audition/edit controls rather than a practical performance input. | `host/record.ts`, `host/repeat.ts`, `host/tap.ts`, `parts/DrumKitPanel.tsx`. |
| No clear desktop workflow for MIDI CC lanes, sustain, pitch bend, and recorded expression. | **Major** for expressive performance | Imported or played parts lose essential musical intent or require separate editing. | `packages/synth/src/midi/`, `schema/song.ts`, `parts/RollView.tsx`. |
| Dense desktop editing needs smaller adjustable rows, consolidated tools, and consistent focus. | **Major** | Too few notes and too little musical context fit on screen. | `parts/RollView.tsx`, `parts/RollGrid.tsx`, `synth.css`. |

The roll should not be replaced wholesale. Its note operations and pure editing logic are already valuable. Rebuild its presentation and interaction boundaries around those operations. Sources: `apps/web/src/pages/Synth/roll.ts`, `apps/web/src/pages/Synth/parts/RollView.tsx`.

### Mixer, routing, and monitoring

| Gap | Severity | Cost to the producer | Code home |
|---|---|---|---|
| Only one mixer strip is visible. | **Major** | Balancing kick, bass, drums, returns, and master requires serial inspection instead of comparison. | `parts/MixerView.tsx`, `synth.css`. |
| General send creation, group assignment, sidechain selection, and unified insert management are not exposed together. | **Major** | Existing engine capabilities remain impractical to use. | `parts/MixerView.tsx`, `parts/TrackFxSheet.tsx`, `fx.ts`; existing channel/bus fields in `schema/song.ts`. |
| Bus latency is not included in full path compensation. | **Blocker** before enabling latency-bearing parallel/group routes | Parallel signals can be combined with incorrect timing. This is a static code concern, not a measured failure in the supplied song. | `packages/synth/src/engine/compile.ts`. |
| Meter presentation reduces stereo peaks to one displayed level; live mastering and stereo diagnostics are incomplete. | **Major** | Clipping, imbalance, stereo trouble, and loudness are harder to judge while working. | `apps/web/src/pages/Synth/meters.ts`, `parts/FxControls.tsx`; reuse `packages/analysis/src/report.ts` for exports. |
| Live audition uses a reduced processing graph. | **Major** | The sound being played can differ from the recorded/arranged result. | `packages/synth/src/engine/live.ts`, `host/live.ts`. |
| No explicit audio-input, monitor-mode, and cue-output workspace. | **Major** | External recording and dependable monitoring cannot be configured clearly. | `apps/web/src/pages/Synth/audio.ts`; new audio settings and capture adapter. |

Do not present note-triggered ducking as interchangeable with audio sidechain compression. Both are useful, but they respond to different sources and should have distinct labels and controls. Sources: `packages/synth/src/schema/song.ts`, `packages/synth/src/engine/compile.ts`.

### Automation and recording

| Gap | Severity | Cost to the producer | Code home |
|---|---|---|---|
| No completed Touch/Latch/Write recording workflow. | **Major** | A filter sweep or macro performance must be drawn after the fact. | `packages/synth/src/ride.ts`, `schema/bay.ts`, `parts/ShapeEditor.tsx`. |
| Automation ownership and audible timing are difficult to inspect. | **Major** | “Why does this knob move?” and “why did my movement not stick?” remain difficult questions. | `bay.ts`, `bayui.ts`, `audio.ts`, `LABS.md` §62. |
| Microphone/line-input capture is not connected to the page. | **Blocker** for external audio recording | Vocals, hardware instruments, and resampling require another application. | Existing takes model; new browser capture host and asset ingestion path. |
| Record remains disabled despite recorder helpers being present. | **Major** | Implemented foundations do not translate into a usable feature. | `parts/TransportBar.tsx`, `packages/synth/src/host/record.ts`. |

Use shapes and connections for recorded automation. Do not introduce a second independent parameter automation system.

### Browser, projects, undo, and export

| Gap | Severity | Cost to the producer | Code home |
|---|---|---|---|
| Browsing Library or Create unmounts Synth and disposes its audio session. | **Blocker** for browsing in musical context | The loop stops while the producer looks for the next sound. | `apps/web/src/App.tsx`, `pages/Synth/index.tsx`, `pages/Synth/audio.ts`. |
| No unified browser or universal “send to playlist.” | **Major** | Similar assets have different insertion paths and require repeated navigation. | `Library.tsx`, `parts/SamplePicker.tsx`, `parts/PackPanel.tsx`, `designer.ts`, `forge.ts`. |
| No normal Synth project manager, collect-media workflow, or missing-media relinking. | **Blocker** for dependable project ownership | Songs cannot be managed, moved, archived, and recovered with confidence. | `packages/synth/src/node/store.ts`, `apps/server/src/synth.ts`, `parts/Header.tsx`; new project workspace. |
| Pending edits can be discarded on sync conflict or lost with the page. | **Blocker** | Work can disappear despite local undo having worked moments earlier. | `apps/web/src/pages/Synth/sync.ts`, `store.ts`. |
| Asset deletion does not check song references. | **Blocker** | Cleaning the library can break saved songs or versions. | `packages/core/src/library.ts`, `apps/server/src/app.ts`. |
| Export can use an older saved revision. | **Blocker** | Delivered audio can omit the producer’s latest decisions. | `parts/ExportSheet.tsx`, `apps/server/src/synth.ts`. |
| Group processing is absent from stems; export ranges lack full prior-state reconstruction. | **Major** | FL Studio handoff may not preserve the intended mix or section entrance. | `packages/synth/src/node/export.ts`, `node/render.ts`. |
| No durable, visible edit history with recovery choices. | **Major** | The existing undo system cannot serve as a clear session recovery tool. | `store.ts`, `sync.ts`, `node/store.ts`. |

### Latency, performance, and plugins

| Gap | Severity | Cost to the producer | Code home |
|---|---|---|---|
| Desktop latency and sustained-session behavior have not been established by this review. Phone buffering remains the default. | **Major** | Fast hardware may still feel slow, and safe track counts are unknown. | `host/ahead.ts`, `host/browser/transport.ts`, `apps/web/src/pages/Synth/audio.ts`. |
| Descriptor budget and actual runtime load are not clearly separated in the product. | **Major** | “6.1%” can be mistaken for measured Ryzen utilization. | `budget.ts`, `parts/RackView.tsx`, `parts/TransportBar.tsx`. |
| Export executes synchronous rendering in the API process. | **Major** | Long renders can delay other server work, including saves. | `apps/server/src/synth.ts`, `packages/synth/src/node/render.ts`. |
| No native plugin hosting or native plugin product is implemented. | **Major** for replacing FL Studio; **minor** for a companion workflow | Existing plugin collections remain outside Creation Studio. | `packages/synth/src/engine/compile.ts`, `docs/future/notes-for-future.md`. |

A native shell is not the first solution to these gaps. Electron would not automatically fix clip editing, data recovery, browser integration, or the mixer. Exporting selected instruments as VST3/CLAP is also a separate undertaking from hosting arbitrary third-party plugins.

## 3. The desktop GUI: UI, UX, and layout

### The central change: one persistent workspace

Keep one song session alive while panels open, close, dock, and change focus. The transport and audio engine belong to that session, not to the currently mounted editor.

The current page switch and disposal behavior must change before Library can become a useful in-context browser. Sources: `apps/web/src/App.tsx`, `apps/web/src/pages/Synth/index.tsx`, `apps/web/src/pages/Synth/audio.ts`.

Musical state still belongs in the song. Panel sizes, focused editor, selected IDs, scroll positions, and workspace presets belong in a separate UI workspace store. That store may tell panels which object is selected; it must not duplicate notes, routing, parameters, or cables.

### Proposed main layout

```text
+------------------------------------------------------------------------------------+
| Project ▾  Save status  Undo/Redo | Play Stop Rec Loop | Bar:Beat BPM | Export | Load |
+-----------------+--------------------------------------------------+---------------+
| BROWSER         | ARRANGEMENT                                      | INSPECTOR     |
| Search          | Markers / sections / loop / overview              | Selection     |
| Project media   | Kick   [pattern][pattern][pattern]                | Clip / track  |
| Samples / Packs | Bass   [pattern][pattern][pattern]                | Timing        |
| Sounds / Kits   | Acid          [melody................]             | Source        |
| Instruments /FX | Audio              [texture....]                  | Routing       |
| Generated takes | Automation     /----------------\                  | Parameters    |
|                 +--------------------------------------------------+---------------+
| Preview         | DETAIL: Piano Roll / Audio / Device / Automation / Forge          |
| Sync / Level    | Selected editor, resizable vertically                            |
+-----------------+------------------------------------------------------------------+
| MIXER: Kick | Bass | Drums | Acid | Audio | Group | Reverb | Delay | pinned Master   |
+------------------------------------------------------------------------------------+
| Hover value / action hint | Selection summary | Jobs | Buffer / underruns / warnings |
+------------------------------------------------------------------------------------+
```

At 1080p, use a compact mixer dock that expands when needed; do not require the arrangement, a large piano roll, and full-height mixer simultaneously. At 1440p, allow the detail editor and taller mixer to coexist.

Suggested starting dimensions are a 240-pixel browser, 280-pixel inspector, and adjustable bottom detail area. These are design starting points, not fixed requirements. Provide collapse buttons and a “focus this panel” action.

The transport, project identity, save state, and master overload indication should remain visible. The browser, inspector, and mixer should remain immediately available and remember their state.

### Major view layouts

**Playlist and Rack**

```text
+----------------------+----------------------------------------------------+
| TRACK / LANE LIST    | Sections: Intro | Groove | Break | Build | Drop     |
| Name  M S Arm Route  | Timeline, overview, loop, tempo                     |
| Kick                 | [A][A][A][A]                                       |
| Bass                 | [B][B][B][B]                                       |
| Acid                 |       [C........]                                  |
| Audio                |             [waveform with fades]                  |
+----------------------+----------------------------------------------------+
| Pattern pool: Notes / Audio / Shapes | Linked copies: 4 | Make unique       |
+--------------------------------------------------------------------------+
```

Rack becomes a compact track overview and device selector, not a separate full-screen obstacle. Offer a default lane-to-channel association for convenience, but preserve free arrangement lanes and multichannel patterns. The existing schema deliberately separates those concepts. Source: `packages/synth/src/schema/song.ts`.

**Piano roll**

```text
+----------------------------------------------------------------------------+
| Pattern ▾  Channel ▾ | Draw Select Slice | Grid ▾ | Scale ▾ | Quantize       |
+------+---------------------------------------------------------------------+
| Keys | Notes, ghosts, loop boundary, selected-note readout                  |
|      | Adjustable row height; zoom anchored to cursor                      |
+------+---------------------------------------------------------------------+
|      | Velocity / Slide / Accent / Expression                              |
+----------------------------------------------------------------------------+
| Start | Length | Pitch | Velocity | Applies to selection                    |
+----------------------------------------------------------------------------+
```

Keep the current note operations, ghosting, and Acid slide/accent features. Reduce repeated toolbar rows, and expose numerical editing in the inspector. Sources: `apps/web/src/pages/Synth/roll.ts`, `parts/RollView.tsx`.

**Drums**

```text
+----------------------+-----------------------------------------------------+
| 8 pads               | Drum roll / step grid                               |
| Snare Clap CH OH     | Row names + M/S + pattern steps                      |
| Crash Ride Rim Zap   | Velocity lane                                        |
+----------------------+-----------------------------------------------------+
| Selected pad waveform | Start End Tune Filter Envelope Choke Reverse       |
+--------------------------------------------------------------------------+
| Sample source / licence | Replace | Forge | Record | Repeat rate            |
+--------------------------------------------------------------------------+
```

The pads should have a useful bounded size. The current full-width plates scatter related controls across the screen. Sources: supplied `synth-nav-drums` screenshot, `apps/web/src/pages/Synth/parts/DrumKitPanel.tsx`.

**Mixer**

```text
+---------------------------------------------------------------------------+
| Filters: All / Instruments / Audio / Groups / Returns | Follow selection   |
+-------+-------+-------+-------+-------+-------+-------+---------------------+
| Kick  | Bass  | Drums | Acid  | Group | Verb  | Delay | MASTER              |
| Input | Input | Input | Input |       |       |       | Stereo / LUFS       |
| FX    | FX    | FX    | FX    | FX    | FX    | FX    | FX                  |
| Sends | Sends | Sends | Sends |       |       |       | Correlation         |
| Pan   | Pan   | Pan   | Pan   | Pan   | Pan   | Pan   | Peak hold           |
| M S R | M S R | M S R | M S R | M S   | M S   | M S   |                     |
| || [] | || [] | || [] | || [] | || [] | || [] | || [] | || []               |
| Route | Route | Route | Route | Route | Route | Route | Output              |
+-------+-------+-------+-------+-------+-------+-------+---------------------+
```

Show several strips at once. Pin master, permit strip width adjustment, and keep the selected channel’s full device chain in the detail dock. Returns and groups need clear visual identities.

**Instrument and FX editor**

```text
+---------------------------------------------------------------------------+
| Bass > Psy Bass | Sound ▾ | Save Sound | Compare | Selected parameter       |
+---------------------------------------------------------------------------+
| Device chain: Instrument -> EQ3 -> Compressor -> Pro EQ -> Pro Filter       |
+---------------------------------------------------------------------------+
| Selected device editor: response / envelope / operator diagram             |
| Related controls grouped within a readable maximum width                  |
+---------------------------------------------------------------------------+
| Modulation: Base value | Applied value | Sources | Range | Automation       |
+---------------------------------------------------------------------------+
```

All effects should appear in their actual signal order. “Lite” and “High-quality” can remain descriptions in the device browser; they should not split the producer’s understanding of the chain.

**Macros and automation**

```text
+----------------------+----------------------------------------------------+
| Controls / Shapes    | Performance surface                                |
| Macro 1              | [XY] [Cutoff] [Drive] [Gate]                         |
| Cutoff rise          |                                                    |
| Vowel movement       +----------------------------------------------------+
|                      | Selected shape: timeline, layers, curve editor      |
+----------------------+----------------------------------------------------+
| Source -> Target | Range | Curve | Depth | Mode | Enabled | Record mode     |
+---------------------------------------------------------------------------+
```

A knob’s context menu should offer “Show automation,” “Show connections,” and “Record movement.” The connection table remains the exact, searchable representation even if a visual patch view is open.

**Patch**

```text
+----------------------+----------------------------------------------------+
| Search / graph scope | Audio: Instrument -> Inserts -> Strip -> Group      |
| Audio / Modulation   |                                \-> Return           |
| Selected node ports  | Modulation overlay: Shape -----> Filter cutoff      |
+----------------------+----------------------------------------------------+
| Selected cable: source, target, units, range, curve, depth, enabled          |
+---------------------------------------------------------------------------+
```

Audio routing and modulation must be visually distinct. Do not draw arbitrary audio cables as editable until the compiler can execute their semantics. Today, the patch schema is more general than the serial-chain compilation path. Sources: `packages/synth/src/schema/patch.ts`, `packages/synth/src/engine/compile.ts`.

**Browser, Library, and generation**

```text
+-------------------+-------------------------------------------------------+
| Sources / filters | Name | Type | BPM | Key | Duration | Level | Licence    |
| Project / Packs   | Search results, favourites, recent items               |
| Sounds / Takes    +-------------------------------------------------------+
|                   | Waveform / preview / measured facts / provenance       |
+-------------------+-------------------------------------------------------+
| Preview: Original / In song | Level match | Insert at cursor | New track   |
+---------------------------------------------------------------------------+
```

```text
+------------------------------+--------------------------------------------+
| Generate                     | Results                                    |
| Target role / song context   | Take A / Take B / comparison                |
| Editable prompt              | Measured BPM, key, level, confidence         |
| Model / count / stated cost  | Preview in song / Insert / Forge / Sound    |
| Generate                     |                                            |
+------------------------------+--------------------------------------------+
| Jobs continue while the producer returns to the arrangement                |
+---------------------------------------------------------------------------+
```

RealTime Studio can occupy the same generator workspace, clearly labeled as a generated stream. It must not masquerade as a mixer of separable stems.

**Audio Edit and Forge**

```text
+---------------------------------------------------------------------------+
| Source ▾ | Original / Processed | Selection time | Recipe | Render          |
+---------------------------------------------------------------------------+
| Waveform: source range, fades, transients, loop points, grab window          |
+----------------------------+----------------------------------------------+
| Processing recipe          | Selected operation controls                  |
+----------------------------+----------------------------------------------+
| Send to playlist | Replace sample | Assign pad | Save Sound                |
+---------------------------------------------------------------------------+
```

Retain the quick seconds-based editor for preparing source assets. Its rendered result enters the song as an asset; it should not become a second competing arrangement model.

**Projects, Voice, Images, and Costs**

```text
+----------------------+----------------------------------------------------+
| Projects / recent    | Song name | Modified | Duration | Media | Status     |
| Versions / recovery  | Open / Duplicate / Collect / Relink / Restore       |
+----------------------+----------------------------------------------------+
| Selected project: songs, assets, cue sheets, generation jobs, costs         |
+---------------------------------------------------------------------------+
```

```text
+----------------------+----------------------------------------------------+
| Scene / script / job | Voice: script lines -> takes -> selected take        |
|                      | Images: job -> references -> candidates              |
+----------------------+----------------------------------------------------+
| Preview | Provenance | Explicit generation cost | Export / Use              |
+---------------------------------------------------------------------------+
```

Costs should be an administrative view or drawer. It does not need equal visual weight with Playlist and Mixer during production.

**Export**

```text
+---------------------------------------------------------------------------+
| Export song: Psy Roll | Exact revision: r42 | All media resolved             |
| Range / whole song | Tail policy | Format / sample rate / bit depth         |
| Mix / channel stems / group stems / returns / MIDI                          |
| Destination | Render                                                   |
+---------------------------------------------------------------------------+
| Progress | Cancel | Measurements | Warnings | Open folder / Download        |
+---------------------------------------------------------------------------+
```

### Mouse behavior, menus, and selection

Use one desktop interaction contract across Playlist, roll, waveforms, and automation:

- Single-click selects; Ctrl-click toggles membership; Shift-click extends a range where meaningful.
- Dragging empty space makes a selection box. Dragging an object moves it. Edges expose trim or resize handles with distinct cursors.
- Double-click opens the appropriate detail editor. Deletion belongs to Delete or an explicit erase tool.
- Alt temporarily bypasses snap. Shift constrains movement when dragging.
- Right-click opens an anchored menu. Keep long-press sheets for touch.
- Esc cancels a gesture before changing the selection.
- Numeric values support direct entry, fine adjustment, reset, copy, and paste where units are compatible.
- Wheel scrolling over an unfocused knob must not accidentally alter the mix.

The current controls already include context-menu logic and some keyboard access; the Playlist and roll already implement mouse-wheel behavior. Standardize and extend those mechanisms rather than treating desktop interaction as absent. Sources: `apps/web/src/pages/Synth/contextmenus.ts`, `controls/longpress.ts`, `parts/PlaylistView.tsx`, `parts/RollView.tsx`.

Maintain separate selections for arrangement blocks, notes, channels, devices, and cables, with one visibly focused editor deciding which commands apply. A selected lane is not automatically a selected mixer channel because patterns can be multichannel.

Hover readouts should show the exact parameter, units, base value, applied value, modulation source, and any limiting range. For clips, show source offset, song position, length, and whether copies share a pattern.

### Proposed keyboard map

This is a proposed default, not a description of current support. Use a command registry with editable bindings, visible menu hints, and scope-aware dispatch. FL Studio’s familiar view keys are useful as an optional preset, but several collide with browser functions. Source for the FL conventions: [FL Studio shortcuts](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/basics_shortcuts.htm).

| Scope | Keys | Proposed action |
|---|---|---|
| Global | Space | Play/stop from the transport start marker |
| Global | Shift+Space | Pause/resume at the current position |
| Global | Home | Move edit cursor to song start |
| Global | R | Record toggle after recording is implemented; never while typing |
| Global | L | Toggle loop |
| Global | Shift+L | Set loop to selected time or objects |
| Global | Ctrl+H | Panic; intercept only with DAW focus |
| Global | Ctrl+S | Save/checkpoint and report success or failure |
| Global | Ctrl+Shift+S | Save project copy |
| Global | Ctrl+Z | Undo |
| Global | Ctrl+Shift+Z / Ctrl+Y | Redo |
| Global | Ctrl+Shift+E | Export |
| Global | Ctrl+Shift+P | Command palette |
| Global | Ctrl+F | Focus browser search |
| Global | F1 | Context help and shortcut search |
| Global | Esc | Cancel gesture, close popup, then clear selection |
| Workspace | Alt+1 | Focus arrangement |
| Workspace | Alt+2 | Focus Rack/devices |
| Workspace | Alt+3 | Focus piano roll |
| Workspace | Alt+4 | Focus mixer |
| Workspace | Alt+5 | Focus automation/macros |
| Workspace | Alt+6 | Focus patch view |
| Workspace | Alt+B / Alt+I / Alt+M | Toggle browser / inspector / mixer |
| Workspace | Shift+Tab | Switch the detail dock between clip and device editor |
| Workspace | Ctrl+Shift+Enter | Maximize/restore focused panel |
| Focused editor | Ctrl+A | Select all objects in that editor |
| Focused editor | Ctrl+C / X / V | Copy / cut / paste |
| Focused editor | Ctrl+D | Duplicate selection |
| Focused editor | Delete / Backspace | Delete selected objects |
| Focused editor | F2 | Rename selected named object |
| Focused editor | Ctrl+E | Split at edit cursor or selected boundary |
| Focused editor | Ctrl+J | Consolidate selected range; show options before rendering |
| Focused editor | B / V / C | Draw / select / slice tool |
| Focused editor | G | Toggle snap |
| Focused editor | Ctrl+1 / Ctrl+2 / Ctrl+3 | Finer grid / coarser grid / triplet grid |
| Focused editor | `+` / `−` | Horizontal zoom |
| Focused editor | Z / Shift+Z | Zoom to selection / restore previous zoom |
| Arrangement | 0 | Toggle selected block mute |
| Arrangement | Ctrl+Shift+U | Make selected pattern placement unique |
| Arrangement | Left/Right | Move selected blocks by one grid step |
| Piano roll | Up/Down | Transpose one semitone |
| Piano roll | Shift+Up/Down | Transpose one octave |
| Piano roll | Left/Right | Move notes by one grid step |
| Piano roll | Shift+Left/Right | Adjust note lengths by one grid step |
| Piano roll | Q / Shift+Q | Quantize / open quantize settings |
| Piano roll | 0 | Toggle selected note mute when the model supports it |
| Mixer | M / S | Mute/solo selected channel |
| Mixer | Left/Right | Select previous/next strip |
| Browser | Up/Down | Select previous/next result |
| Browser | Enter | Preview selected item |
| Browser | Shift+Enter | Insert at edit cursor using the shown insertion mode |
| Browser | Esc | Stop preview |
| Parameter | Shift+drag | Fine adjustment |
| Parameter | Double-click | Enter exact value |
| Parameter | Context menu | Reset, connect, automate, MIDI learn |
| Recording settings | Assignable | Metronome, count-in, tap tempo, input monitoring |
| Optional FL preset | F5 / F6 / F7 / F9 | Playlist / Rack / roll / mixer where browser handling permits |

Avoid browser-reserved shortcuts such as Ctrl+W, Ctrl+T, and Ctrl+L as defaults. Shortcut handling must stop when a text field, dialog, or editable numerical value owns focus.

For timeline views, wheel scrolls vertically, Shift+wheel scrolls horizontally, Ctrl+wheel zooms time at the pointer, and Ctrl+Shift+wheel changes vertical scale. Preserve two-axis trackpad scrolling. Apply these overrides only inside the editor surface.

### Drag and drop

Use typed payloads containing IDs and intent:

| Drag | Drop target | Result |
|---|---|---|
| Audio asset | Playlist | Create/place an audio pattern at the snapped position |
| One-shot | Drum pad | Replace the pad’s sample in one envelope |
| One-shot | Instrument area | Create or replace a Sample Synth, with a clear preview of the action |
| Sound | Track | Apply Sound; preserve track identity and placement |
| Sound | Empty Rack space | Create a track using that Sound |
| MIDI file/pattern | Roll or Playlist | Preview channel mapping, then import in one envelope |
| Effect | Mixer/device chain | Insert at the shown position |
| Effect instance | Another chain | Move; Ctrl-drag copies |
| Shape/control | Parameter | Open connection range settings, then create a cable |
| Existing clip | Another lane | Move placement without silently changing its channel routing |

External file drops first ingest an immutable asset, then perform the musical insertion. Undo removes the insertion; it should not immediately delete shared media.

### Multi-monitor

Start with a docked single-window workspace and saved layouts. Then allow a mixer, FX editor, or reference browser to detach.

Detached windows must be clients of one session owner. They send command envelopes and receive song revisions and meter snapshots; they do not start another audio engine or maintain an independent mutable song. Focus shortcuts should apply to the active window, and closing a detached panel must not stop playback.

### What carries over and what needs rebuilding

| Keep and adapt | Rebuild or add |
|---|---|
| Pure note, drum, playlist, and gesture logic | Persistent desktop workspace shell |
| Command envelopes and inverse history | Focus/selection service and command registry |
| Descriptor-driven parameter layouts | Resizable docking and panel persistence |
| Knob/fader parameter specifications and numeric entry | Simultaneous mixer strips and unified routing inspector |
| Envelope, shape, Pro EQ, Pro Filter, and FM editors | Full audio clip detail editor |
| Sound, sample, and pack services | Unified browser and typed drag/drop |
| Existing cable logic and table editing | Project manager, recovery, and missing-media workflow |
| Engine, offline rendering, and analysis | Complete recording orchestration and capture UI |

Sources for the reusable layer: `apps/web/src/pages/Synth/roll.ts`, `droll.ts`, `playlist.ts`, `layouts.ts`, `controls/logic.ts`, `sounds.ts`, `parts/EnvelopeEditor.tsx`, `parts/ShapeEditor.tsx`, `packages/synth/src/commands.ts`.

## 4. An interconnected, content-aware workflow

### One flow, with clear data ownership

The library should own immutable media and its provenance. Analysis should own versioned measurements of that media. The song should own references, placements, musical decisions, parameters, and routing. Workspace state should own selection and presentation.

```text
Pack / Upload / Recording / Lyria / Edit / Forge
                         |
                         v
              Immutable library asset
                         |
                  Local DSP analysis
                         |
                         v
Browser result -> Preview in song -> Explicit insertion command
                                         |
                                         v
                       Channel + Pattern + Block + AssetRef
                                         |
                            Mixer / FX / Connections
                                         |
                              Revision-bound export
```

The current `AssetRef` already provides useful fields for hash, provider, model, licence, credit, parent asset, sensitivity, and retention. Preserve those through every insertion and derivation. Source: `packages/synth/src/schema/common.ts`.

Do not reuse the current Lyria-specific insertion helper unchanged for arbitrary imports: it hardcodes Lyria provenance and song-start placement. Generalize it into a DOM-free insertion builder. Source: `apps/web/src/pages/Synth/designer.ts`.

### The browser’s shared content model

Each result should expose:

| Data | Purpose |
|---|---|
| Asset/Sound/kit ID and content hash | Stable references, deduplication, cache identity |
| Kind and intended role | Distinguish a loop, one-shot, whole take, Sound, or MIDI pattern |
| Measured duration, rate, and channels | Correct placement and resource estimates |
| DSP BPM, beat/downbeat information, confidence | Tempo fitting and synchronized preview |
| DSP key/root, confidence, pitched/unpitched status | Transposition suggestions |
| Loudness and peaks | Level-matched preview and headroom decisions |
| Filename/vendor claims, separately labeled | Useful hints without pretending they are measurements |
| Provider, licence, credit, parent, sensitivity | Provenance and permitted processing |
| Analysis algorithm/version/settings | Explain stale or changed measurements |
| User tags, favourites, overrides | Preserve the producer’s judgment |

Existing analysis and pack metadata cover parts of this, but the library needs a coherent record rather than scattered measurements and filename hints. Sources: `packages/analysis/src/index.ts`, `apps/server/src/packnames.ts`, `packages/core/src/library.ts`.

For example, “145 BPM, F minor” should be filterable, but low-confidence results should remain visible as uncertain. Provide half/double-tempo corrections and user overrides without replacing the original measured value. Do not infer a musical key for an unpitched kick or noise effect merely because a detector returns a candidate.

### Preview in time with the song

Offer three explicit preview modes:

1. **Original:** play the source unchanged.
2. **In song:** start at the next chosen beat/bar boundary and use the song’s clock.
3. **Fit preview:** apply the displayed tempo/pitch treatment.

Preview should use a dedicated monitor path with its own gain and optional level matching. It should not alter the song or its export. Scheduling belongs in the host, not in a React timer.

Until pitch-preserving conforming is implemented, label tempo fitting as tape-style and show its pitch consequence. The existing audio player changes rate and pitch together. Source: `packages/synth/src/engine/audioplayer.ts`.

For psytrance, synchronized one-bar and four-bar auditions against kick and bass are more valuable than a sophisticated semantic search that stops playback.

### “Send to playlist” from anywhere

Use the same insertion service from Library, Create, Studio recordings, Voice, Edit, Forge, and pack results.

A placement should accept the asset reference, destination channel/lane, insertion beat, selected source range, and explicit fitting policy. Its command envelope can use the existing primitives:

```text
add channels                         if a new audio channel is needed
add patterns                         audio pattern with AssetRef and source range
add lanes                            if a new lane is needed
add lanes/<laneId>/blocks             snapped placement
```

One envelope means one undo step. These operations already underpin the Lyria Designer’s insertion path; the improvement is generality, destination control, and consistent provenance. Sources: `apps/web/src/pages/Synth/designer.ts`, `packages/synth/src/commands.ts`.

Resolve asset ingestion and required analysis before committing the song edit. Display a cancellable job while that happens. Recheck the current song revision when the result arrives.

### Make analysis useful without making decisions silently

Suggestions should be concrete and reversible:

- “This loop is probably 72.5 BPM; treat it as 145 BPM?”
- “Transpose this pitched one-shot down two semitones to the song root.”
- “Preview at a matched level.”
- “This source clips; reduce clip gain before further processing.”
- “This four-bar selection has a plausible loop boundary.”
- “This sample is unpitched; leave key fitting off.”

The producer accepts a suggestion; the application writes the resulting musical settings through an envelope. Analysis itself does not move notes, change the song key, or add effects.

Keep qualitative LLM suggestions separate from DSP facts. The existing labs description implementation already follows this distinction more closely than some of the UI wording suggests. Sources: `packages/labs/src/index.ts`, `apps/web/src/components/TakeRow.tsx`.

### Connect Sounds, automation, and routing

Applying a Sound should use the existing `apply_sound` path or its established command builder. It must remap relevant internal connections to the destination track and preserve unrelated song objects. Sources: `packages/synth/src/commands.ts`, `apps/web/src/pages/Synth/sounds.ts`.

“Automate this parameter” should create a shape, an automation pattern, a placement, and a connection from the selected shape layer to the target. Existing shape-placement helpers already establish much of this pattern. Sources: `apps/web/src/pages/Synth/playlist.ts`, `packages/synth/src/schema/bay.ts`.

A context-aware inspector should then answer:

- Which source asset or Sound produced this object?
- Which other placements share this pattern?
- Which channel plays it?
- Where does that channel route?
- Which controls, shapes, or modulators affect this parameter?
- Is the displayed value the saved base, rendered value, or audible value?

These are queries against shared state and telemetry. Panels do not need to call each other.

### Close the spending and provenance gaps

The outer Library debounces semantic queries into a billed embedding call. Its “index new takes” flag also stays active after the first indexing click. Make local text/tag search the automatic path; give paid semantic search and indexing separate buttons with bounded scope and a stated estimate. Sources: `apps/web/src/pages/Library.tsx`, `apps/server/src/app.ts`, `packages/labs/src/index.ts`.

The outer Create page must state that “Write prompts” can cost money. The Synth Designer’s local prompt construction is a better default where it fits the task. Sources: `apps/web/src/pages/Create.tsx`, `packages/prompt/src/index.ts`, `apps/web/src/pages/Synth/designer.ts`.

Asset creation currently writes Google/model-generated provenance defaults unless metadata overrides them. That is unsuitable as a universal default for imported and locally rendered assets. Derive provenance from the actual ingest operation, and preserve it through exports. Source: `packages/core/src/library.ts`.

## 5. 3D design ideas: three.js and react-three-fiber

3D should earn its place by revealing relationships or changes that are difficult to see in a flat editor. It should remain optional and should follow the desktop workflow work.

### Libraries and licences

| Library | Role | Licence |
|---|---|---|
| `three.js` | Scene, geometry, materials, rendering | [MIT](https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE) |
| `@react-three/fiber` | React integration for Three.js | [MIT](https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/LICENSE) |
| `@react-three/drei` | Selected scene and interaction helpers | [MIT](https://raw.githubusercontent.com/pmndrs/drei/master/LICENSE) |
| `postprocessing` | Optional GPU effects pipeline | [zlib](https://raw.githubusercontent.com/pmndrs/postprocessing/main/LICENSE.md) |
| `@react-three/postprocessing` | React wrapper for that pipeline | [MIT](https://raw.githubusercontent.com/pmndrs/react-postprocessing/master/LICENSE) |

These licences fit the permissive runtime direction, with attribution retained. Check the exact versions and any additional assets or dependencies before shipping. Postprocessing is not required for the useful views below.

### Useful candidates

| Idea | What it shows and reads | Producer value | Cost and recommendation |
|---|---|---|---|
| **Layered patch view** | Audio routes on one plane, modulation on another; selected paths highlighted from the song graph and `song.connections`. | Trace “what controls this?” without losing the audio route. | Low-to-moderate GPU cost with instanced nodes and simple lines; layout/picking can burden the main thread. Start with orthographic 2D/2.5D. Optional. |
| **Spectrum history** | Frequency × time × magnitude from timestamped FFT summaries. | See kick/bass overlap, resonant build-ups, and evolving sweeps over several bars. | FFT work belongs outside React; use a bounded texture history. Moderate GPU and memory cost. Optional analyzer. |
| **Stereo-field history** | Actual L/R relationship, correlation, and band-limited stereo behavior. | Identify unstable low end or changing stereo width. | Requires signal measurements, not merely pan values. Moderate analysis cost; compact GPU geometry. Optional, with a useful 2D mode. |
| **Modulation trajectory** | Time, shape value, and the existing second layer axis; overlays selected parameter response. | Understand coupled vowel/formant or XY movements. | Cheap for one selected shape, less useful for hundreds of cables. Preserve a precise flat editor. Optional. |
| **Performance surface** | A deliberately arranged set of macro and XY controls with restrained depth cues. | Helps spatial memory during performance. | Low visual complexity, but input latency is critical. Depth must never obscure hit targets. Optional; no physics or decorative camera movement. |

The current engine exposes strip peak information and stem taps, while shapes already support two value axes. Those are useful starting points, but they are not a complete live spectrum or stereo-analysis API. New timestamped analysis taps would be required. Sources: `packages/synth/src/engine/core.ts`, `packages/synth/src/schema/bay.ts`, `apps/web/src/pages/Synth/meters.ts`.

A “mix space” must not imply that placing a track farther away measures or creates acoustic distance. Pan and level can position a representation, but depth, width, and perceived distance need explicit meanings.

### Performance rules for optional 3D

Load the entire 3D feature on demand. The initial arrangement screen should not download Three.js, helpers, and effects just because a future view may use them.

Use fixed-size histories, limited draw calls, capped device pixel ratio, and a 30 fps analysis display unless smoother motion has a demonstrated benefit. Update GPU buffers directly for meters; do not put every sample or FFT frame through React state. Stop rendering hidden views, and provide a flat fallback after WebGL context loss.

A reasonable provisional acceptance target is under 2 ms of main-thread work per visible visualization frame, with a separate GPU budget. These numbers are proposed budgets, not measured capabilities. Measure them while the audio engine is under realistic load.

Bundle cost depends on imports and build output. Expect a material addition and measure compressed bytes, parse time, and first-open delay; do not promise that tree shaking makes the cost negligible.

## 6. Efficiency

### Fewer clicks and less hunting

The largest efficiency gain comes from preserving context. Selecting a clip should reveal its editor and routing without stopping the song or replacing every other useful panel.

The next gains are:

- A persistent browser with synchronized preview.
- One selected-channel inspector shared across Playlist, Rack, and Mixer.
- One device chain showing every insert in order.
- Direct access from a parameter to its automation and connections.
- Insertion at the edit cursor from every asset-producing tool.
- Searchable commands and consistent context menus.
- Background jobs that do not hold the producer inside a modal.
- Workspace presets for composing, arranging, mixing, and sound design.

The current single-view mounting, instrument replacement page, and separated FX surfaces are the principal places to change. Sources: `apps/web/src/pages/Synth/index.tsx`, `parts/RackView.tsx`, `parts/TrackFxSheet.tsx`, `parts/HqFxView.tsx`.

### Main-thread work

Keep ordinary editing responsive while meters, waveforms, analysis, and generation jobs update.

Use narrow Zustand subscriptions to stable IDs and primitives. Avoid rebuilding every clip or mixer strip when one parameter changes. Keep pointer previews local to the gesture, then commit one envelope at gesture end. Preserve the existing separation between live parameter preview and committed edits. Sources: `apps/web/src/pages/Synth/store.ts`, `parts/RackView.tsx`.

The Playlist already rejects horizontally off-screen blocks during rendering, but it still traverses the placement collection and mounts all lanes. Add lane virtualization, indexed time queries, and cached waveform/mini-note representations before claiming support for large arrangements. Source: `apps/web/src/pages/Synth/parts/PlaylistView.tsx`.

For the piano roll, render only visible rows and notes. A canvas or hybrid canvas/DOM implementation may help at scale, but switching renderer should follow profiling. Keep text fields, focus targets, menus, and accessibility semantics in DOM.

### Audio performance

Do not replace the phone CPU unit in descriptors with PC measurements. Keep it as a clearly labeled reference estimate, and add separate runtime telemetry: render duration relative to audio produced, buffer depth, underruns, live-path overloads, and memory use. Sources: `CLAUDE.md`, `apps/web/src/pages/Synth/budget.ts`, `parts/TransportBar.tsx`.

The Pro Filter’s phone figure is explicitly an estimate derived from PC measurements and the Pro EQ reference. That must not become a claimed Ryzen runtime percentage. Source: `LABS.md` §63.

Add desktop audio profiles only after measuring the current host:

- **Playback stability:** larger buffering.
- **Interactive editing:** smaller render-ahead where reliable.
- **Recording/performance:** explicit live monitoring and latency calibration.

Do not equate render-ahead, output latency, input latency, and round-trip latency. They are separate measurements. The current live path and worker path also execute different processing graphs. Sources: `packages/synth/src/host/ahead.ts`, `host/browser/transport.ts`, `engine/live.ts`.

The Ryzen’s core count does not mean the current song renderer automatically spreads a graph over those cores. The browser transport creates one rendering worker. Parallelizing a graph would require dependency scheduling, buffer ownership, and deterministic summing rules. Source: `packages/synth/src/host/browser/transport.ts`.

### Long audio and memory

The Synth Designer currently caps unique audio takes at 16 because decoded PCM is held in memory. Replace that fixed count only after adding a measured memory budget and cache policy. A long recording matters more than the number of assets. Source: `apps/web/src/pages/Synth/designer.ts`.

For scale, keep peak pyramids and metadata independently from decoded audio. Use bounded decode caches and investigate windowed audio delivery for long files. Preserve deterministic source positions and keep storage/network waits out of the audio callback.

### Server jobs

Move song rendering to an isolated worker or process with job IDs, progress, cancellation, bounded concurrency, and immutable revision snapshots. The current synchronous render loop executes inside the API request path. Source: `apps/server/src/synth.ts`, `packages/synth/src/node/render.ts`.

Use unique render directories per job. Stream large completed files safely instead of reading the whole export into memory. The current download handler reads the complete file, and exports use a default per-song destination. Sources: `apps/server/src/synth.ts`, `packages/synth/src/node/export.ts`.

Pack scanning also uses synchronous filesystem traversal. Large collections should be indexed as background jobs, with incremental updates and persistent metadata. Source: `apps/server/src/packs.ts`.

### Bundle size and start time

Synth is lazy-loaded, which helps the outer application, but the desktop workspace should also split expensive editors and optional tools by actual use. Load Pro FX editors, Forge, transcription, and 3D only when needed; preload likely next actions after the song is ready. Sources: `apps/web/src/App.tsx`, `apps/web/src/pages/Synth/index.tsx`, `parts/HqFxView.tsx`.

Measure cold load, warm load, first audio, first instrument audition, first browser search, and first editor opening separately. A small initial download is not a success if the first musical action stalls.

## 7. What to fix before adding more

Effort is relative: **S** is a narrow change, **M** crosses several established components, and **L** changes architecture or introduces a substantial workflow. These are planning estimates, not delivery promises.

### Fix or finish what exists

| Rank | Work | Why it belongs here | Effort | Dependencies | Main risk |
|---:|---|---|:---:|---|---|
| **1** | Durable local edit journal; conflict recovery; recoverable copies | No production workflow is acceptable if unsaved work can disappear. | L | `store.ts`, `sync.ts`, server revisions | Incorrect replay or recovery could duplicate or overwrite edits. |
| **2** | Protect referenced assets; missing-media preflight; correct provenance | Library cleanup and exports must not break songs silently. | M | Asset reference inventory across songs, versions, Sounds, kits, and edit documents | Incomplete reference traversal. |
| **3** | Bind export to an exact acknowledged revision; isolate render jobs | The delivered result must match the intended song and must not block saves. | M | Durable sync acknowledgment, job storage | Race conditions between save, render, and download. |
| **4** | Fix paid search/indexing scope and prompt-writing cost language | Spending must follow a clear, bounded user action. | S–M | Existing billing gate and estimates | Cached work and new work being confused. |
| **5** | Correct stale status documentation and expose current feature state | Prevent duplicate work and misleading tests of placeholders. | S | Source inventory from this review | Documentation drifting again. |
| **6** | Persistent session shell and docked desktop panels | Browsing, editing, and mixing need one uninterrupted session. | L | Defined session owner and workspace state | Accidental duplicate audio sessions; lifecycle regressions. |
| **7** | Desktop input contract, command registry, selection, and menus | Establish predictable behavior before adding more editors. | M | Workspace focus model | Shortcut conflicts and destructive gesture regressions. |
| **8** | Full mixer presentation and routing correctness | Existing buses, sends, sidechains, and effects need a usable and correct surface. | L | Path-latency correction and routing tests | Phase errors, solo semantics, and graph rebuild behavior. |
| **9** | Unified browser and generalized insertion commands | Most existing content tools become more valuable immediately. | L | Session shell, asset safety, selection model | Provenance loss or ambiguous replacement behavior. |
| **10** | Essential Synth audio edits: split, slip, trim, gain, fades, crossfades | Finish ordinary arrangement before adding unusual production features. | L | Clip-instance semantics, commands, offline/live parity | Shared-pattern edits affecting unintended placements. |
| **11** | Finish MIDI/pad recording, repeat, tap tempo, and automation rides | Much of the pure foundation already exists but cannot be used from the page. | L | Clock calibration, session arming, record state | Timing drift and differences between monitor and rendered sound. |
| **12** | Project browser, versions, collect/relink, and portable project package | The producer needs ownership of complete projects, not only the current song ID. | L | Asset manifest and recovery design | Broken references and incompatible migrations. |
| **13** | Desktop performance qualification and clearer telemetry | Establish real limits before raising caps or adding heavier processing. | M | Representative full songs and runtime instrumentation | Optimizing synthetic benchmarks instead of production work. |
| **14** | Export/stem/range qualification with FL Studio handoff | Prove that a finished piece can leave the application reliably. | M | Routing, media preflight, revision-bound jobs | Group processing, tails, and section state differing from playback. |

Primary implementation homes: `apps/web/src/pages/Synth/`, `packages/synth/src/schema/song.ts`, `commands.ts`, `validate.ts`, `engine/compile.ts`, `node/store.ts`, `node/render.ts`, `apps/server/src/synth.ts`, `packages/core/src/library.ts`.

Schema and command changes need coordinator ownership and deliberate migrations, consistent with `AGENTS.md`. Keep each finished step independently reviewable and committed when implementation work begins.

### New capability after the foundation

| Rank | Capability | Why then | Effort | Dependencies | Main risk |
|---:|---|---|:---:|---|---|
| **15** | Pitch-preserving conforming and practical warp controls | Becomes useful once clip editing and browser context are dependable. | L | Analysis records, source ranges, render jobs | Transient damage, bass phase changes, and licensing. |
| **16** | Audio recording, input monitoring, punch, and calibration | Requires trustworthy persistence and session timing. | L | Capture adapter, assets, record state, latency measurement | Lost takes, incorrect alignment, feedback. |
| **17** | Take lanes and comping | Build on functioning recording and clip fades. | L | Audio recording, clip-instance edits | Complex take ownership and crossfade behavior. |
| **18** | Consolidate/freeze with dependency-aware invalidation | Helps larger songs and interchange after render correctness is established. | L | Render jobs, routing/stem semantics, complete dependency identity | Reusing stale renders. |
| **19** | Better analysis views, then optional 3D history/patch views | Add insight after basic monitoring and routing are clear. | M–L | Timestamped analysis taps, performance budget | Visual load disturbing interaction or audio. |
| **20** | Selected native instrument/effect plugins from Faust sources | Strong companion value once presets and DSP behavior are stable. | L | Native wrapper, state/version contract, licence audit | Host differences, parameter IDs, packaging, recall. |
| **21** | Electron shell and Android packaging | Packaging should follow a stable web product. | L each | Workspace persistence, platform testing | Maintaining multiple lifecycle, device, and filesystem behaviors. |
| **22** | Additional synth families and music providers | They should enter an already coherent workflow. | M–L each | Browser, Sounds, insertion, billing/provenance | Expanding unfinished surfaces and ongoing support obligations. |

A native plugin built from the same Faust equations still needs its own parameter/state contract, preset migration, host automation, sample packaging, and validation. Shared DSP reduces duplication; it does not remove those tasks.

### The acceptance gate before another major feature

Use one representative psytrance project rather than a collection of isolated demonstrations:

1. Build a full arrangement with Kick, tempo-locked Psy Bass, Acid melody, drums, audio textures, returns, and a group.
2. Browse and audition material while the arrangement keeps playing.
3. Insert, split, slip, fade, duplicate, and make clips unique.
4. Record a short MIDI phrase and a macro movement.
5. Navigate between roll, mixer, and effects without changing the armed target unexpectedly.
6. Recover from a server interruption and a deliberately created revision conflict without losing edits.
7. Reopen the project with all media resolved.
8. Export the exact revision, including documented stem choices and tails.
9. Import the agreed deliverables into FL Studio and check timing, levels, and missing processing.
10. Repeat under a realistic long-session load.

This review does not establish that the current build passes that gate.

## 8. Risks and open questions for the owner

**The main product decision is whether this should replace FL Studio or work beside it.** A companion focused on psytrance sound creation, deterministic patterns, modulation, and useful stems has a much shorter path to being valuable. A primary DAW also needs dependable recording, deep audio editing, project portability, and broader interoperability. The recommended foundation serves both directions.

**Pattern identity needs an explicit editing rule.** Shared patterns are valuable, but clip-specific fades, transposition, gain, and warp changes need defined ownership. The current model separates patterns from placements but keeps most audio source settings on the pattern. Decide which edits affect every copy and which affect only one placement before extending the schema. Source: `packages/synth/src/schema/song.ts`.

**The visible patch bay must match the engine.** The existing patch schema permits richer structures than the compiler currently realizes through its serial chain construction. A graphical editor must initially restrict operations to executable graphs, or the compiler must be extended first. Sources: `packages/synth/src/schema/patch.ts`, `packages/synth/src/engine/compile.ts`.

**Recording priority depends on the intended hardware.** The first concrete target should name the audio interface, monitoring arrangement, MIDI keyboard, and typical buffer settings. This review did not measure them. Browser MIDI access also has permission and compatibility requirements that need testing on the intended browser. Source: [Web MIDI API](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API).

**The live monitoring contract is unresolved at product level.** Is a responsive reduced graph acceptable while playing, or must the performer hear sends, sidechains, groups, and master processing? The current live path intentionally omits those parts. That choice must be visible before recording is enabled. Source: `packages/synth/src/engine/live.ts`.

**Desktop capacity must be measured, not inferred from the PC specification.** The application still contains phone-derived limits, buffering, and descriptor units. More RAM and cores help, but do not remove worker deadlines, UI stalls, or decoded-audio growth. Sources: `packages/synth/src/host/ahead.ts`, `apps/web/src/pages/Synth/designer.ts`, `CLAUDE.md`.

**Sound quality remains a listening task.** The Pro Filter notes explicitly distinguish numerical checks from an actual listening judgment. Its nonlinear Ladder response also cannot be represented fully by a small-signal curve. Desktop readiness should include controlled auditions of gain changes, modulation, bypass, and resonant extremes. Source: `LABS.md` §63.

**Project recovery deserves a written policy.** Specify what survives a tab crash, browser restart, server restart, missing disk, concurrent agent edit, and interrupted export. The present server backups and browser undo cover only parts of that story. Sources: `packages/synth/src/node/store.ts`, `apps/web/src/pages/Synth/sync.ts`.

**Licensing must cover media and helpers as well as application code.** Keep runtime dependencies permissive; keep GPL/AGPL processing outside the shipped runtime where required by project policy; preserve pack terms and credits. Unknown pack terms should remain unknown. Run the existing sellable-profile audit during implementation validation rather than assuming this review establishes compliance. Sources: `apps/server/src/packs.ts`, `packages/analysis/src/index.ts`, `packages/cli/src/licence-audit.ts`.

**Privacy and cost controls must survive workflow integration.** Connecting Library, Voice, Images, and generation should not make local preview trigger a cloud request. Sensitive media needs per-use handling, and paid work needs an explicit operation with an estimate and bounded scope. Endpoint-specific retention behavior must not become a blanket privacy claim. Sources: `packages/synth/src/schema/common.ts`, `packages/labs/src/index.ts`, `LABS.md` §§10, 20.

**Keep the visual identity, but make the work easier to read.** Tape labels, restrained hardware controls, and track colours can remain. The desktop problem is mostly empty space, scattered relationships, and hidden context—not a lack of visual decoration.

**The next milestone should be finishing one full piece without losing context or confidence.** The source already contains enough instruments and processing to pursue that milestone. Save recovery, media safety, continuous browsing, ordinary clip editing, a real mixer, and exact exports are the work that makes the existing features feel like a DAW.