# Design bake-off brief: the Creation Studio desktop workspace (2026-10-11)

Four designers (GPT-6.1 Sol, Grok 4.7, Gemini 3.8, Claude Opus 5.5) each build **one static HTML mockup** from this same brief. The user and the coordinator then compare the three and merge the best parts into the Phase 2 design. Work alone; do not look for the other mockups.

## 1. The subject, the audience, the job

- **Subject:** Creation Studio's Synth tab, a private psytrance production studio in the browser. It has an engine of Faust/WASM modules, a playlist, a piano roll, a drum roll, a mixer, insert effects, macros, and "cables" that let any modulation source drive any parameter. It works **beside FL Studio**: you build sounds, patterns and modulation here, then hand stems and MIDI to FL.
- **Audience:** one producer, alone, in long evening sessions on a 1920×1080 or 2560×1440 monitor, with a mouse and keyboard (no touch). They know FL Studio well. They want precision and calm, not spectacle.
- **The job of the screen:** arrange a 145 BPM psytrance track, shape its sounds and see the mix, all without switching pages. Several windows are open at once.

## 2. Where the look comes from

Today's identity is "studio hardware with tape labels" (`apps/web/src/styles.css`). The user wants a **new direction inspired by it**: modernised, professional, desktop-optimised, with real depth. The existing tokens are raw material, not a palette to copy:

| Today | Hex | Its role today |
|---|---|---|
| slate | `#33404a` (deep `#2a353d`, lift `#3d4b56`, seam `#232c33`, well `#1c2429`) | panel faces, wells |
| aluminium | `#c5cbcf` (dim `#8e979d`) | keys and caps |
| masking tape | `#e6d6a2` (shadow `#b9a978`), ink `#1f2a33` | handwritten labels (Permanent Marker) |
| amber | `#f2b33d` | LED readouts, the active state |
| tally red | `#e0452b` | record, panic, clip |
| cap colours | red `#d9483b`, yellow `#e8c547`, blue `#4a7fc1`, white `#eef0f1`, green `#5ba67a` | track and instrument identity |

Fonts today: Archivo Variable (UI) and Permanent Marker (tape). You may keep, replace or demote either. The handwritten tape must not survive as a gimmick on every label; if it stays, give it one deliberate job (for example the user's own names for tracks and patterns).

## 3. Hard constraints

- **No neon, no glow-for-its-own-sake, no generic "AI design".** Avoid every one of these defaults unless you can say why the subject needs it:
  - the warm cream background with a serif and a terracotta accent;
  - near-black with one acid-green or vermilion accent;
  - identical rounded cards with the same soft grey shadow;
  - gradient washes;
  - tracked-out ALL-CAPS eyebrow labels above everything (today's UI does this: fix it);
  - meta strings joined with middle dots;
  - a monospace face for small labels (use tabular figures of the UI face for numbers instead);
  - `→` appended to buttons;
  - labels built as "WORD — fragment";
  - a tinted near-black (`#0B0B0B`, `#111`) standing in for a designed dark;
  - one border-radius and one shadow on everything regardless of hierarchy;
  - a broadsheet look of hairline rules and zero radius used as decoration.
- **What the eye meets first is the music, not the chrome.** The most characteristic things in this world are clips on a timeline, waveforms, notes, meters moving and a playhead. Give them the colour, contrast and detail; the frames around them recede.
- **Typography:** one family, or two clearly distinct ones, chosen for this product, not a default (not Inter, Roboto, SF/system UI, or Archivo used plainly). Set a real scale (for example 11/12/13/15/18 px at 1080p) with deliberate weights. Labels are in sentence case. Numbers (positions, BPM, dB, Hz) use tabular figures so they don't jitter.
- **Structure is information.** Borders, dividers, numbering and labels must each say something. Bar numbers are a real sequence; "01 / 02 / 03" on panels is not.
- **Words:** plain verbs, sentence case, the user's vocabulary ("Save", "Export stems", "Add to playlist"), and an action keeps its name through the flow. Show one empty state (a browser search with no results: say what to try) and one error (a missing sample in the playlist: say what happened and how to fix it).
- **Motion:** only what answers an action (a window opening, a snap highlight) or carries information (the playhead, meters, the 3D view). No entrance animations, no hover transitions on every element.
- **Professional DAW density.** Small but legible type (body ≥ 12 px at 1080p), 1 px precision on grids and meters, nothing sized for a thumb. Every control looks clickable and draggable without hover.
- **Colour has jobs.** Track identity, selection, play/record state, clip and warning. Keep the chrome neutral so that the colours of the clips and meters carry the information.
- **Accessible:** visible keyboard focus, contrast ≥ 4.5:1 for text, and `prefers-reduced-motion` respected.

## 4. Layout: FL-style floating windows (decided by the user)

- **Pinned:** the **transport bar** across the top, and the **browser** docked on the left (resizable, about 240–300 px).
- **Everything else is a floating window** over a workspace background. Show at least these open at once, overlapping realistically:
  1. **Playlist** (the largest): lanes for Kick, Psy Bass, Acid, Drums, Texture (an audio clip with a waveform), and an automation/shape lane; 32 bars; a loop region; the playhead mid-song; a selected clip; section markers (Intro, Build, Drop, Break).
  2. **Piano roll** for the Acid pattern: notes with slides and accents, a velocity lane, a 1/16 grid at 145 BPM.
  3. **Mixer** showing **all strips at once**: Kick, Psy Bass, Acid, Drums, Texture, two returns (Room, Delay) and a pinned master. Each strip has an insert list, sends, pan, a fader and a stereo meter with peak hold. The master has a limiter.
  4. **Channel rack** (FL users expect it): the instruments with step buttons for the kick and drums.
  5. **One effect editor:** Pro EQ (8 bands, a curve over a spectrum) or Pro Filter (cutoff/reso XY, a curve).
- **Window behaviour to show** (static is fine, light interaction welcome):
  - a title bar with the window's name;
  - minimise, maximise, close;
  - a **detach** button ("open in its own window", for a second monitor);
  - a **snap** affordance (an edge highlight while a window is dragged near another or the edge);
  - a **Tile** command;
  - a **Layouts** menu with saved layouts ("Arrange", "Mix", "Sound design", "Save current…").
  - The focused window is clearly distinguished from the others.
- **The transport** contains:
  - play, stop, record (disabled with a tooltip: recording comes later), loop, metronome;
  - position `017:3:01`, BPM 145.0, meter 4/4;
  - a CPU readout that distinguishes the engine's real load from the budget;
  - the save state ("Saved r294");
  - undo/redo;
  - Export;
  - panic.
- **The browser** has tabs or sections: Project, Samples and Packs, Sounds (presets), Instruments and Effects, Generated takes (Lyria). Each item shows its measured BPM, key and length, and the item under the mouse shows a preview button.
- **A status bar** at the bottom: the hint for the control under the mouse, the sample rate, latency (72 ms), and underruns (0).

## 5. Depth and the one 3D view

- **Depth in the chrome:** real light, not decoration. Panels, knobs, faders and window frames should read as physical objects lit from one consistent direction: bevels, inner shadows, a subtle material grain or brushed metal if it fits. Windows cast a shadow on the workspace that grows with elevation (the focused window is highest). Do it in CSS (gradients, `box-shadow`, `filter`, layered borders).
- **One 3D view:** inside the mixer (or as a small floating window), a **3D spectrum history** or **stereo-field history** of the master. Frequency × time × level as a lit surface or ridges, rotating slowly or draggable.
  - In the app it will be **react-three-fiber** (three.js 0.186 is installed), lazy-loaded, under 2 ms of main thread per frame, with a flat fallback.
  - For the mockup, use **three.js from a CDN** (`https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.module.js` via an import map) with fake but plausible data, **or** a canvas 2D sketch.
  - Also show the **flat fallback** (a toggle or a second small state).
- Spend the boldness in one place. The 3D view or the depth of the hardware can be that place; everything around it stays quiet.

## 6. Real content (use it; no lorem ipsum)

- **Song:** "Psy Roll", 145 BPM, 4/4, key F♯ minor, 32 bars, sections Intro 1–8, Build 9–16, Drop 17–28, Break 29–32.
- **Instruments:** Kick, PsyBass (tempo-locked rolling bass), Acid (303-style), Drum Kit, Sample Synth (the texture), LiteSynth, FM.
- **Effects:** EQ3, Pro EQ, Pro Filter, Comp, Limiter, Delay, Room, Space, Zita (reverb), Vowel.
- **Modulators:** LFO, Envelope Follower, Random.
- **Cables:** "LFO 1 → Acid cutoff", "Kick env → PsyBass duck".
- **Macros:** "Squelch", "Space", "Drive".
- **Browser items** (examples): `kick_punchy_F#.wav` (145 BPM, F♯, 0.4 s), `goa_texture_loop.wav` (145, F♯m, 8 bars), the Sounds "Rolling Bass 1" and "Acid Squelch".
- **Generated take:** "Psy dawn pad", Lyria 3, 30 s.

## 7. Deliverables (in your own folder only)

`docs/design/bakeoff/<your-id>/`, where `<your-id>` is `sol`, `grok`, `gemini` or `claude`:

1. **`index.html`**: one self-contained file. Inline CSS and JS. Fonts may come from Google Fonts. three.js only from the CDN above. No other network.
   - It renders correctly at 1920×1080 and 2560×1440.
   - Window dragging, focus, the Layouts menu and the 3D toggle may work; nothing else needs to.
2. **`DESIGN.md`**:
   - **The token system:**
     - Colour: 5–8 named hex values, with each one's job.
     - Type: the faces, their roles, and the scale in px for 1080p.
     - Spacing and grid.
     - Elevation levels.
     - The light direction.
   - **The layout concept**, with ASCII sketches.
   - **Principles:** 3–5 sentences on what makes this design specific to *this* product, and where you spent the boldness.
   - **A self-critique:** which generic defaults you were tempted by, and what you changed.
   - **How it maps to React components:** windows, panels, controls, tokens as CSS variables.

Process (from the frontend-design guide):
1. Write the token system and layout concept first, in `DESIGN.md`.
2. Review them against this brief. Ask: "Would I produce this for any dark DAW or dashboard?" Revise every part that would be the same. **Record the revision in `DESIGN.md`** as "First plan → changed to → because", at least three entries.
3. Then build. Watch CSS specificity: no type selectors fighting class selectors over padding and margin.
4. Before finishing, look at your work critically and remove one accessory. Name it in the report.
5. The floor, without announcing it: visible keyboard focus, `prefers-reduced-motion`, text contrast ≥ 4.5:1, and nothing broken at 1280×800 (it may scroll).

**Your starting lens** (each designer has a different one, so the three proposals diverge; interpret it freely and never copy a brand):
- **sol:** precision instrument. Machined surfaces, exact light, the calm of measuring equipment.
- **grok:** the studio room. The console and furniture of a real recording studio at night: materials, warmth, depth.
- **gemini:** the field recorder and tape. Worn, tactile hardware that has been used for years: legible, honest, a little rough.
- **claude:** the patch bay. A modular synthesizer's panel logic: signal flow you can see, cables and modulation as first-class visual elements, every port honest about what it carries.

## 8. Rules

- Write only inside `docs/design/bakeoff/<your-id>/`. Do not touch the app code, other docs, or the other designers' folders. Do not install packages.
- No external images. Draw waveforms, meters and curves with SVG or canvas.
- Commit your two files with your Co-Authored-By trailer; never push.
- End with a short report: the files, the one bold idea, and what you would change with more time.

## 9. How the four are judged (the coordinator's rubric, shared so you know)

The coordinator is also a contender (`claude`), so the four are shown to the user blind, as A–D, with the coordinator's scores; authorship is revealed after the user picks.


1. **Subject fit:** could this only be a psytrance studio beside FL Studio, or could it be any dark app?
2. **Hierarchy:** the music first, chrome second; the focused window is unmistakable; the mixer is readable at a glance.
3. **Density and precision** for long mouse sessions at 1080p and 1440p.
4. **Depth:** one consistent light; elevation means something; the 3D view earns its place and has a flat fallback.
5. **Type and words:** a deliberate scale, tabular numbers, sentence case, plain verbs, a useful empty state and error.
6. **Tells avoided** (§3), and the honesty of the "First plan → changed to" record.
7. **Buildability:** tokens map cleanly to CSS variables and React components; nothing needs a heavy library.
8. **The one bold idea:** is there one, and is everything around it quiet?
