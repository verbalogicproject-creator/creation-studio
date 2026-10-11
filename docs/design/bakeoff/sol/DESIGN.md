# Sol: a calibrated workspace

Creation Studio is a bench for making a psytrance arrangement and handing its stems and MIDI to FL Studio. The instrument is the music: the repeated sixteenths, the Acid slides, the cutoff shape and the relationship between the kick and the rolling bass. The surrounding metal should feel dependable enough to disappear during a long session.

## Token system

Eight base colours; track variants and surface edges are mixtures of these, not another palette.

| CSS token | Hex | Job |
| --- | --- | --- |
| `--bench` | `#292D30` | Neutral graphite workspace; the lowest plane |
| `--face` | `#3A3F43` | Machined window frames and control faces |
| `--well` | `#22272B` | Recessed timeline, graphs, fields and meter trenches |
| `--paper` | `#E8ECEB` | Primary text, selection corners, focused title seam, cap highlights and peak holds |
| `--etched` | `#BCC4C7` | Secondary text and legible measurement scales |
| `--pulse` | `#E9BD67` | Play state, playhead, loop limits and kick/bass identity |
| `--pitch` | `#8EB9D4` | Acid identity, notes, EQ curve and keyboard focus |
| `--fault` | `#F1A091` | Missing assets, clipping and the record/panic family |

Clip faces mix 30–40% of a track colour into the well. Their bright top edges identify the part without turning the arrangement into a row of candy-coloured cards. Psy Bass uses a lighter pulse; Drums use etched aluminium; Texture mixes pitch and pulse into sage; shapes mix pitch and paper. Selection also has a double corner mark and an outline. Warning clips have diagonal hatching and explicit words. Colour never carries those states alone.

**Type:** IBM Plex Sans, one family, weights 400/500/600. Its open counters, distinct figures and compact spacing suit measurements and instrument names. At 1080p: 12 px for body, metadata and secondary controls; 13 px for window and track names; 18 px for the song name; 24 px for transport position. Measurement ticks and piano-key annotations use 11 px. Every number uses the UI face with tabular figures. No marker face: a producer's names remain editable, but handwriting is removed from this precision-oriented direction.

**Spacing:** a 4 px base, 8 px internal groups, 12–16 px window clearance. The browser starts at 264 px (240 px on smaller screens) and resizes between 240 and 320 px. Window title bars are 30 px; ordinary keys 26–28 px; small window keys 24 px. The playlist has 32 equal bar columns, heavier lines every four bars, and distinct beat divisions inside the piano roll's 1/16 grid. Grid strokes and meter ticks stay 1 CSS px. Fader travel uses a piecewise dB law; its printed tick positions and displayed values use that same mapping. The mixer allocates seven strips, a separately pinned master strip, then an analysis bay; it never pages between channels.

**Elevation:** wells are inset by a dark top/left seam; controls have a 1 px upper lip and a short lower shadow. Resting windows cast a 5/10 px shadow. The focused window has a neutral paper-coloured title seam and a 12/24 px shadow. A dragged window rises to 16/32 px. Menus sit above windows. Radii follow construction: 2 px for fields/clips, 3 px for keys, 6 px for window housings and circular knobs. There is no universal card treatment.

**Light:** upper left, roughly 10 o'clock. The upper and left edges catch light; lower and right edges fall into shadow. Knob faces, the transverse fader cap ridge and spectrum facets use the same direction. Linear gradients only describe material faces, never background washes. A very faint brushed finish is confined to the top rail.

## Layout concept

The default saved layout is Arrange. Positions are relative to the workspace, so 1440p gains longer fader travel and larger editing surfaces rather than bigger controls. All five windows remain open at 1080p and 1440p. The piano roll is initially focused, opened from the selected Acid clip at the drop. Its frame overlaps the playlist's bottom edge; the mixer has its own clear space below. Small offsets retain the freedom of floating windows without sacrificing the complete arrangement or the simultaneous mix.

```text
1920 × 1080
┌─────────────────────────────────────────────────────────────────────────────┐
│ Psy Roll   Play Stop Record  Loop   017:3:01   145.0  4/4   Engine / Budget │
│ Window launchers                         Tile   Layouts      Export stems  │
├────────────┬────────────────────────────────────────────────────────────────┤
│ Browser    │ ┌ Playlist ──────────────────────────────────────────────────┐ │
│            │ │ Intro 1–8   Build 9–16   Drop 17–28           Break 29–32 │ │
│ Project    │ │ Kick     ▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰                  │ │
│ Samples    │ │ Psy Bass     ▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰                    │ │
│ Sounds     │ │ Acid / Drums / Texture / Squelch         │ playhead      │ │
│            │ └───────────────────┬───────────────────────┴───────────────┘ │
│            │                     │ Piano roll: Acid                       │
│            │ ┌ Channel rack ──┐  │ notes / slides / accents ┌ Pro EQ ───┐ │
│            │ │ step buttons   │  │ velocity                 │ 8 bands  │ │
│ Instruments│ │ three macros   │  └──────────────────────────┤ spectrum │ │
│ & effects  │ └────────────────┘                            └──────────┘ │
│            │ ┌ Mixer ───────────────────────────────────────────────────┐ │
│ Lyria takes│ │ Kick Bass Acid Drums Texture Room Delay │ Master │ History│ │
│            │ │ pan / Details toggle                    │       │ 3D     │ │
│            │ │ eight stereo meters and faders          │       │ / Flat │ │
│            │ └──────────────────────────────────────────────────────────┘ │
├────────────┴────────────────────────────────────────────────────────────────┤
│ Control hint                                   48 kHz   72 ms   Underruns 0 │
└─────────────────────────────────────────────────────────────────────────────┘
```

```text
2560 × 1440                              1280 × 800
┌ browser ┬ larger playlist ────────┐    ┌ browser ┬ playlist ──────────────┐
│ search  │ more vertical lane room │    │ search  │ all 32 bars            │
│ scopes  ├ rack ┬ piano ┬ EQ ──────┤    │ scopes  ├────────────────────────┤
│         ├ full mixer ┬ history ───┤    │         │ eight mixer strips     │
└─────────┴────────────┴─────────────┘    └─────────┴────────────────────────┘

Edit notes (double-click an Acid clip, Enter, or Layouts)
┌ browser ┬ enlarged piano roll ────────┬ Pro EQ ──┐
│         │ four bars, notes, velocity │ rack     │
│         ├────────────────────────────┴──────────┤
│         │ eight mixer strips / optional history│
└─────────┴───────────────────────────────────────┘
On a laptop, the roll spans the workspace above the mixer.
```

Window positions, pointer/keyboard resizing, focus, minimise, maximise, close/reopen, edge snapping, Tile and four named layout presets work in the mockup. Save current… stores geometry and hidden windows for this page session. The detach affordance remains a placeholder. The pinned browser has a keyboard-operable resize separator. Below 1250 px of workspace width, Arrange prioritises the playlist and mixer; the window launchers restore other editors. No typography is scaled down to fit.

## Approved refinements (2026-10-11)

1. **Mixer visibility:** explicit grid rows reserve pan, fader and mute/solo space. Compact mode hides inserts/sends when the window is short. Details expands the mixer enough to expose them. All eight channels remain available together. The history canvas has a bounded grid row so it cannot push the channel controls out of the window.
2. **An editing layout:** double-clicking an Acid clip, or pressing Enter on it, opens Edit notes with that instance's bar numbers. The large roll retains the mixer; Back to Arrange restores the overview. Notes themselves remain a static drawing.
3. **Selection and focus:** clicking a clip or a track name links the lane, rack row and mixer strip. White corner marks identify the selected clip. A white title seam identifies the focused window. Track-coloured owner tags identify the instrument/FX editor independently: focusing Acid's EQ after selecting Kick does not silently reassign it.
4. **Library search:** a sticky search field filters All, Samples, Sounds or Effects. Empty Sounds results offer Search samples while retaining the query. Effects have selectable rows; Pro EQ opens an existing EQ owner. Catalog filtering is local snapshot data, not the user's library.
5. **EQ controls:** every band has editable frequency, gain, Q and filter type. One Bypass button controls a clearly labelled bypass state and flat response. Values and selection are retained separately for the Kick and Acid EQs for the page session. The response is an illustrative drawing, not the real Pro EQ equations; the actual DSP and its single equation source are untouched. The spectrum stays labelled Master output spectrum.
6. **Quieter surfaces:** minor grid strokes and button bevels recede. History is collapsible; the recovered width goes to the channel strips. On a laptop, opening History maximises the mixer and places the plot above all eight strips. Flat and 3D use the same synthetic data.

The proposed kick/bass waveform comparison is deferred; it needs engine data and was outside these six refinements.

## Review before building

- **First plan → changed to → because:** a dark DAW with a coloured accent on every active control → neutral control faces with colour concentrated in musical marks → a producer needs to find the Acid phrase and bass pulses before the window chrome.
- **First plan → changed to → because:** a big futuristic 3D analyser above the mixer → a compact, calibrated history bay beside the pinned master, with an equally available flat view → its job is to reveal persistent low-frequency energy across time, not advertise a renderer.
- **First plan → changed to → because:** an elaborate tape logo and handwritten strip on each channel → one sober song name and typeset track labels → repeated novelty would fight a 32-bar arrangement and make measurements harder to read.
- **First plan → changed to → because:** a conventional row of tabbed mixer targets → eight simultaneous strips with Room/Delay returns separated from the five sources and master pinned → the kick/bass balance and reverb energy need to be visible together in a psytrance drop.
- **First plan → changed to → because:** one “CPU” meter → distinct Engine load and phone-core Budget readouts → runtime duty and portable module cost are different facts in this engine.

## Principles

The drop at bar 17 connects the selected Acid pattern to its slide/velocity editor while the kick and tempo-locked rolling bass remain visible. The Squelch shape is a musical lane, and the two named cables live with the project rather than becoming decorative spaghetti across the screen. Stem export is a first-class action because this workspace lives beside FL Studio. The one bold idea is a **master spectrum history machined into the mixer**, a lit stack of measured ridges that makes the low-end's persistence visible without taking space from the eight strips.

## The history instrument

The mockup uses Canvas 2D with a small orthographic projection of frequency × age × level, not a library or network dependency. Its facets and ridge edges are lit from the upper left. Drag horizontally to change the viewing angle; keyboard arrows do the same. Frequency labels, a 2 s history label and dB guides make the third dimension interpretable. Flat draws the same synthetic frequency data as a conventional spectrum. The plot has a textual accessible description and no autonomous rotation, so reduced motion is also the default experience.

In React, use a lazy-loaded react-three-fiber implementation with the installed three.js 0.186. Keep one bounded history buffer and shared geometry, cap device pixel ratio, and update only when audio data arrives. A frame budget below 2 ms is a target to profile, not a result of this mockup. Preserve the canvas/flat fallback, pause drawing when hidden and release the renderer on detach/close. Do not label the EQ's spectrum as an Acid insert measurement: today's engine exposes final master output only, so the editor explicitly labels that source.

## React mapping

- `DesktopWorkspace` owns the layout, stacking order, snap preview and window registry. `StudioWindow` owns the title bar, resize handle and four window commands. Persist geometry independently of the song.
- `TransportBar`, `WindowLauncher`, `LayoutsMenu`, `LibraryBrowser` and `StatusBar` form the pinned shell. The budget tooltip explains phone-core estimates without mixing them with actual runtime load.
- `PlaylistWindow` contains `SectionRuler`, `LoopRegion`, `TrackLane`, `PatternClip`, `WaveformClip`, `ShapeClip` and the missing-asset action. The selected block opens `AcidPianoRollWindow`, with note slides, accent marks and `VelocityLane`.
- `ChannelRackWindow` reuses `StepButton` and a compact `MacroControl`. `MixerWindow` renders eight `ChannelStrip`s, `InsertList`, `SendControl`, `PanKnob`, `Fader`, `StereoMeter` and `MasterHistory`. `ProEqWindow` owns the curve/spectrum, eight-band strip and selected-band controls. Reuse the real Pro EQ response equations when integrating; never carry the illustrative response into the DAW.
- Move the eight base values, derived track colours, sizes, radii and four elevations into scoped `--sol-*` CSS variables. Use semantic control classes rather than type selectors that override spacing.
- Every musical edit goes through command envelopes into the one song. Cables remain rows of `song.connections`; windows do not send parameter values to each other. All quantities in this HTML are illustrative snapshot data, including Engine/Budget, meter peaks, frequency history and browser measurements.

## Self-critique and final subtraction

The first temptation was the familiar charcoal dashboard with generously padded cards and a dramatic bright analyser. The tight bar grid, discontinuous bass entrances, monophonic Acid slides, independent shape lane and eight exposed mix strips make this a production surface instead. The metal treatment can still become excessive; there are deliberately no screw heads, logo medallions or fake serial numbers.

**Accessory removed:** the decorative waveform monogram beside the song name. It repeated the idea of “audio” without representing this song; removing it makes the actual clips and measurements the first visual event. The three macros occupy one practical row in the channel rack rather than a duplicate overview above the arrangement. More time would go into testing real editing targets, window occlusion and spectrum legibility at both monitor sizes, especially during an actual kick/bass session. The current mix layout is a starting point rather than a proven ergonomic optimum.

## Verification boundary

The refinement was rendered and checked in Playwright Chromium at **1920×1080, 2560×1440 and 1280×800**. Arrange, Edit notes, Mix, Sound design and Tile were checked at all three sizes. Geometry checks confirmed that all eight faders, volume readouts and mute/solo buttons stay within the mixer, and that the EQ controls and editor footers fit their windows.

Interaction checks passed for clip-to-roll navigation and return, linked selection independent of window focus, scoped search and empty-state recovery, band frequency/gain/Q/type and bypass, per-owner EQ retention, fader keyboard increments, mute, history collapse/expand and Flat/3D, close/reopen/minimise, pointer dragging/resizing, keyboard resizing, the browser separator and saved layouts with hidden windows. No page JavaScript errors occurred. Inline JavaScript syntax and `git diff --check` also pass.

This is a silent HTML design study. Playback, real note editing, sample repair, effect insertion, export and detach are not implemented. Measurements, curves and spectrum history are synthetic. No audio engine, app bundle or DSP changed, so there is no audible render or CPU measurement to validate. Hand testing and real production-session ergonomics remain the user's next check.

Open `index.html` directly, or run `python3 -m http.server 5197 --bind 127.0.0.1 --directory docs/design/bakeoff/sol` from the repository and visit `http://127.0.0.1:5197/`.
