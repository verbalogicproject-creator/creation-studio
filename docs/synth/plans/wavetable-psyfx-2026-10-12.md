# Two new engines: the Wavetable synth (track WT) and the Psy FX engine (track FX), plan of 2026-10-12

## What the user asked for (2026-10-12)

- **Sounds:** "bells, pads, plucks, lazers, psychedelick sounds" (a Sound pack on the existing engines is already running), and two new kinds of synthesis.
- **Wavetables from:**
  - built-in generated tables;
  - imported WAV wavetables;
  - drawn and edited tables;
  - any sound resampled into a table;
  - "search for free psytrance wave tables online as well" (a research agent is running; licences decide shipping versus local import).
- **Psy FX:**
  - risers and downlifters;
  - zaps, lasers and impacts;
  - psychedelic textures;
  - a tempo-synced FX sequencer;
  - "it will need crazy filter, phaser, flanger, chorus, vox, FX and macro modulation. all high quality."
- **Timing:** "both now, in parallel". This pulls W7 (the wavetable oscillator of the Wob track) forward. The Wob shares it later.

## Decisions (coordinator; the user can overrule any)

| Topic | Decision | Why |
|---|---|---|
| Where the wavetable oscillator runs | **A native engine unit** (TypeScript in the render Worker, like `sampler.ts` and `samplesynth.ts`), not Faust | Tables change at run time (imported, drawn, resampled), and Faust's tables are fixed at compile time. A spike (WT0) measures the cost first; if TypeScript is too slow, the same code moves to a small WASM unit |
| Alias-free tables | **Mip-mapped:** each table is band-limited per octave by FFT (an inverse FFT with harmonics cut above Nyquist / note), 2048 samples per frame, up to 256 frames. Cubic interpolation within a frame, linear between frames | The standard Serum/Vital method. One shared `wt.ts` builds the mips once per table, in the Worker |
| The psychedelic effects | **One shared library of our own modulation effects** (`packages/synth-dsp/dsp/modfx.lib`): phaser (4 to 12 stages, feedback, stereo spread, tempo sync), flanger (through-zero, feedback, negative), chorus (multi-voice, Juno-style, a dimension mode), comb (plus and minus), ring modulator, frequency shifter (Hilbert), and the vox (formant) filter from `vowel` | Used twice: inside the Psy FX engine and as **four new plugin effects** (Phaser, Flanger, Chorus, Shifter), so every track gets them too. Faust's own library functions are used only where their licence is permissive (the research agent lists each one) |
| The "crazy" filter | **One multimode filter** for both engines: a zero-delay-feedback SVF (LP, HP, BP, notch, peak), a ladder (12/24 dB), comb, formant, phaser-as-filter; drive before or after; filter FM from the oscillator; key tracking; its own envelope | It shares Pro Filter's Stage B+ work (comb, formant, phaser), already planned (P3.4), so it is built once |
| Modulation | **An internal mod matrix in each engine:** 2 envelopes, 2 LFOs (tempo-synced shapes, plus a drawable one), a step sequencer (FX only), velocity, key and the 4 macros, as sources; any knob as a target, with depth. **Per voice and sample-accurate.** The patch bay's cables (block rate) still reach every knob from outside | Psy movement needs per-voice, audio-rate modulation; the bay is too coarse for that |
| Note-length FX | **In Psy FX, a sweep's length is the note's length** (or a fixed number of bars, tempo-locked). Its curves are drawn shapes: start, end and curve per parameter | A riser drawn over 8 bars in the playlist is one long note |
| Tables as data | **A wavetable is a library asset** (WAV with frame size), with its licence recorded like a sample. The node's `data.table` references it. Factory tables ship as generated data; imported packs are **indexed in place** like sample packs, never copied or committed | The existing asset and pack rules (`CLAUDE.md`) |
| CPU | Measured in phone-core units with `measure.ts`. Budget per engine instance: below the FM synth's cost at 8 voices, with a voice-count and quality setting | The rule from LABS |
| Licences | Our own code, MIT-style. No GPL table or DSP ships; a GPL or non-commercial table pack is only ever the user's local import | The sellable licence profile |

## The tracks

**Track WT (the Wavetable synth):**

| Step | Who | What |
|---|---|---|
| **WT0** spike | Sol `xhigh` (DSP) | `packages/synth/src/engine/wt.ts`: mip-map builder, a voice with frame position, cubic interpolation, 8 voices × 4 unison measured in the Worker (phone units). Ends with a go or no-go on TypeScript versus WASM, and LABS numbers |
| **WT1** engine | Sol `high` | The `wavetable` instrument: 2 table oscillators (position, warp: bend, sync, FM from osc 2, PWM, mirror, quantise), a sub, noise, unison (voices, detune, spread), the shared multimode filter (FX0), 2 envelopes, 2 LFOs, the mod matrix, glide and mono. Schema: `data.table` per oscillator (coordinator) |
| **WT2** tables | Sonnet | **Generated factory tables** (about 40: analog morphs, harmonic sweeps, vowel/formant morphs, FM-made, digital, metallic, psy growl seeds). **WAV import** (`clm ` chunk or frame size given). **Resample** any asset or render into frames (ffmpeg, then zero-crossing alignment per frame). Server routes and an import UI in the Samples window |
| **WT3** face and editor | Coordinator designs (frontend-design, the user looks first); a Sol or Sonnet lane builds | The glass: the table as a 3D frame stack with the position line, a live morph of the current frame, warp drawn. **The table editor:** draw a frame, harmonic sliders, morph between frames, normalise, export |
| **WT4** Sounds | Sonnet | About 30 Sounds (psy leads, pads, growl seeds, plucks, bells), auditioned soloed and measured |

**Track FX (the Psy FX engine):**

| Step | Who | What |
|---|---|---|
| **FX0** effects library | Terra `xhigh` (DSP, careful) | `modfx.lib` (phaser, flanger, chorus, comb, ring, shifter, vox) and `mfilter.lib` (the multimode filter). **The four new plugin effects** (Phaser, Flanger, Chorus, Shifter) built from it, each with descriptor facts, CPU measured, golden renders and presets. **These are needed by WT1 and FX1** |
| **FX1** engine | Sol `high` | The `psyfx` instrument. **Sources:** noise (white, pink, crackle), a tone oscillator (sine to saw, with a pitch sweep), the wavetable oscillator from WT0 when it lands, a ring mod. **Note-length curves:** pitch, filter, level, pan, FX depth, each a start/end/curve (tempo-locked or the note's length). **Modes:** Riser, Downlifter, Zap/Laser, Impact (with a sub drop), Texture (free-running). The multimode filter and the modfx chain inside, the mod matrix, 4 macros |
| **FX2** FX sequencer | Sol `medium` | A per-step sequencer (16 to 64 steps, tempo-synced, swing): per step pitch, filter, gate, FX depth, probability. It drives the engine's parameters inside the voice. It is a mod-matrix source |
| **FX3** face | Coordinator designs; a lane builds | The glass: the note's sweep curves drawn over time (pitch, filter, level), editable; the FX sequencer lane; the macro row |
| **FX4** Sounds | Sonnet | About 40 FX Sounds (risers 4/8/16 bars, downlifters, lasers, zaps, impacts, gurgles, alien chatter, water, cosmic sweeps), auditioned soloed and measured |

**Coordinator throughout:**
- the schema (`data.table`, the mod matrix in node data, the new module ids);
- the bridge (table and curve actions);
- the engine registration;
- merges;
- Chrome and ear checks;
- LABS.

## Order and parallelism (at most 3 Codex + 1 Sonnet)

| Wave | Codex 1 | Codex 2 | Codex 3 | Sonnet |
|---|---|---|---|---|
| **E1 (now)** | WT0 spike: Sol `xhigh` | FX0 effects library and 4 plugins: Terra `xhigh` | (DK5 token pass, Sol `medium`) | the psy Sound pack (running) |
| **E2** | WT1 engine: Sol `high` | FX1 engine: Sol `high` | FX0 fix pass or DK5 | WT2 tables, import and resample |
| **E3** | FX2 sequencer: Sol `medium` | WT3 and FX3 faces: Sol `high` (after the coordinator's designs) | — | WT4 then FX4 Sounds |

The coordinator works through E1 and E2:
- the schema and contracts first;
- then designs the WT and FX faces (frontend-design) for the user's look;
- then merges.

## Gates

- **Every DSP step:**
  - golden renders (deterministic);
  - CPU in phone units (logged in LABS);
  - no denormals or NaN;
  - the licence audit;
  - stable alias measurements (a 10 kHz note's spectrum shows no folded partials above −80 dB at the mip boundary).
- **Every face:** the state matrix, and the Chrome check while playing.
- **Every Sound set:** soloed auditions measured against each other before the user hears them (`memory: audition-renders`).
- **The user's ear:** WT0 (a raw table sweep), FX0 (the four effects on a loop), WT4 and FX4 (the Sound sets).

## Open for the user

- Which free wavetable packs to import, once the research reports their licences.
- Whether the Wob keeps its own engine, or becomes a wavetable preset with its vowel chain (decided after WT1).
