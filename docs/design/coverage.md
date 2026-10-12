# Design coverage: every surface and its design home (2026-10-11)

There are two design systems, and some surfaces belong to neither yet:
- **Workspace** (`workspace-spec.md`): the studio's chrome and views, with the `--bench`, `--face` and `--well` tokens.
- **Plugin family** (`plugins/`, decided after the PF1 bake-off): product faces that later ship as VSTs, scoped under `.pf`.

The user asked (2026-10-11) that the new frontend keep synths, macros and everything else in mind. This map is the checklist: **every surface has a home before Phase 2 step 4 moves it.** "Gap" means a design pass is still needed (PF2 or a short Phase 2 pass).

## Synth tab

| Surface | Today (`apps/web/src/pages/Synth/parts/`) | Home | Note |
|---|---|---|---|
| Transport, window bar, status bar | `TransportBar.tsx`, `Header.tsx` | Workspace | Spec §2 |
| Browser (project, samples and packs, Sounds, instruments and effects, takes) | `PackPanel.tsx`, `SoundSheet.tsx`, `SamplePicker.tsx` | Workspace | Spec §2 and §5.3; P5.1 later |
| Playlist, piano roll, drum roll | `PlaylistView.tsx`, `RollView.tsx`, `RollGrid.tsx`, `DrumRoll.tsx` | Workspace | Windows |
| Channel rack | `RackView.tsx` | Workspace | Window |
| Mixer, track inserts, sends | `MixerView.tsx`, `TrackFxSheet.tsx`, `HqFxView.tsx` | Workspace | P2.4; insert slots open plugin windows |
| **Pro EQ, Pro Filter** | `ProEqEditor.tsx`, `ProFilterEditor.tsx` | **Plugin family** | PF4 |
| Lite effects (EQ3, Comp, Limiter, Delay, Room, Space, Zita, Vowel) | `FxControls.tsx`, `VowelSection.tsx` | **Plugin family, AutoFace** (replan 2026-10-11) | Built from the face manifest (`how-it-works-2026-10-11.md` §7.6); Vowel may fold into the Pro Filter's Formant mode |
| Grind, Squash (planned) | — | Plugin family | PF5 with W6a and W6b |
| **Instruments:** Acid, PsyBass, Kick, FM, LiteSynth, Sample Synth, Drum Kit | `InstrumentPanel.tsx`, `FmFlow.tsx`, `DrumKitPanel.tsx`, `HitsPanel.tsx`, `SampleBlock.tsx` | **Plugin family, instrument face** (smoked tint `#4E4A5E`) | AutoFace for all, custom glass for Acid, FM and the Drum Kit (DK3, replan 2026-10-11) |
| Wob (planned) | — | Plugin family, instrument face | W3; PF5 |
| **Macros** | `MacroRow.tsx`, `MacrosView.tsx` | Workspace panel with the plugin kit's `Knob` | Decided in PF2 (`plugin-spec.md` §5): the same knob everywhere, and a patina cable count |
| **Modulators:** LFO, Envelope follower, Random; note ADSR (planned) | `ModulatorPanel.tsx`, `EnvelopeEditor.tsx` | Workspace panel with the plugin kit | Decided in PF2: a small glass for the shape, synced rates, and a cable count |
| Shapes, automation, the XY pad | `ShapeEditor.tsx`, `controls/XYPad.tsx` | Workspace window | The shape editor docks beside the Pro Filter (gap analysis) |
| Cables: the cable layer, the cable sheet, wiring mode | `Wire.tsx`, `CableSheet.tsx`, `MarkedSheet.tsx` | Workspace (spec §3) | Ports on plugin faces via `data-port` |
| Sounds and presets | `SoundSheet.tsx`, `MagicSheet.tsx` | Workspace browser, plus the plugin preset strip | One preset list per plugin; a Sound applies through `apply_sound` |
| Export sheet, add track, confirmations | `ExportSheet.tsx`, `AddTrackSheet.tsx`, `controls/ConfirmSheet.tsx` | Workspace dialogs | Sheets become dialogs or popovers on the desktop |
| Forge, Lyria designer | `ForgeView.tsx`, `PromptDesigner.tsx` | **Gap** | A window in the workspace style; its own layout pass in Phase 2 |
| Sing, the mouth pad (planned) | `SingSheet.tsx` | **Gap** | With W5 |
| Dev panel, live lamp, notices | `DevPanel.tsx`, `LiveLamp.tsx`, `SyncNotice.tsx`, `Unsupported.tsx` | Workspace status bar | — |
| 3D history | — | Workspace (spec §4) | Mixer History tab, detachable as a window |
| Routing view (new) | — | Workspace window | DK4; replaces the phone's Patch placeholder on the desk |
| **The desk shell** (window chrome, window bar, browser, status bar, palette, menus) | `apps/web/src/desk/` | Workspace | **Built in DK2** behind `?desk=1` (the user's look pending) |
| **Project window** (versions, recover, missing media, save and open `.csp`/`.cspz`) | `apps/web/src/desk/windows/ProjectWindow.tsx` | Workspace window | **Built in DK2** (content); the workspace-token pass and a dated version list in DK3 |
| **Utility modules:** Blend, Utility, Crossover, Mix | — | Plugin family, AutoFace | Added in DK2 (layouts placed, faces in DK3) |

## Other pages

| Page | File | Home | Note |
|---|---|---|---|
| Library | `pages/Library.tsx` | Workspace (browser tokens) | Merges into the browser later (P5.1); page style needed until then |
| Create (Lyria) | `pages/Create.tsx` | **Gap** | A desktop layout in workspace tokens |
| Edit, Studio, Voice, Projects, Costs | `pages/*.tsx` | **Gap** | Workspace tokens, one layout pass each; the `.csp` Open/Save lives in the File menu (P1.4, P2.2) |

## Rules

- A surface leaves "Gap" only with a design the user has seen (a mockup or a screenshot).
- Controls are shared. A knob, a segment selector or a latch looks the same wherever it appears inside one system. Where a workspace panel and a plugin face sit side by side (a macro beside a plugin window), PF2 decides whether the workspace adopts the plugin kit's controls.
- Phone (Q2: later, as a light version): not covered here. The Lite profile and the "On PC" chips stay.
