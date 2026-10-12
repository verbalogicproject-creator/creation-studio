# Serum and Vital, and what our Wavetable synth needs to come close (research, 2026-10-12)

Status: research and proposal. Nothing here is built. Author: research worker for the coordinator. Every claim carries a tag:
**ESTABLISHED** (read in a source, or read in our code today), **DIRECTIONAL** (several sources point one way, or it is a reasoned estimate), **NOT_ESTABLISHED** (not confirmed; verify before relying on it).

## 1. Summary and recommendation

**The user's request.** In FL Studio the user does most synthesis in Xfer Serum and loves its LFOs, macros, envelopes, modulation, connectivity, and above all the way a filter can be linked to envelopes and LFOs. Vital is the nearest open-source synth. The task: upgrade our Wavetable synth toward that level.

**The honest finding: we are closer than the face suggests.** Our native Wavetable (`packages/synth/src/engine/wavetable.ts`) already has, in the engine, the hard architectural part of Serum-class modulation. An internal matrix of 8 slots runs **per voice and per sample** (ESTABLISHED, `render()` in `wavetable.ts`). Sources: a mod envelope, 2 LFOs, velocity, key, mod wheel, 4 macros. Targets: 51 parameters including oscillator position, warp amount, pitch, unison, filter cutoff, resonance and drive. The oscillators have mip-mapped tables, 7 warp modes, unison to 8 voices, a sub and a noise source. The gap to Serum and Vital is therefore **not** "per-voice audio-rate modulation does not exist". The gap is mostly:

1. **Too few and too fixed modulators.** One free envelope (the mod envelope), 2 LFOs with 5 fixed shapes, no drawable shape, no rise/delay/smooth, no envelope-mode LFO, no random sources besides S&H. Serum 2 has 4 envelopes and 10 LFOs; Vital has 6 envelopes, 8 LFOs and 4 random sources.
2. **A thin matrix.** No per-route curve, no bipolar/unipolar flag, no second ("aux") source that scales a route, no amount in a unit the user can read, only 8 slots, and the amp envelope and `env1` cannot be a source.
3. **A filter that is a single stage.** One filter per voice, five modes, one dedicated "Mod envelope" depth knob. Serum 2 and Vital both have two filters (series, parallel, per-oscillator routing) with many more models (comb, formant, phaser, flanger, scream).
4. **Discoverability.** The modulation lives on a "Routes" tab as rows of source/target/depth. Serum and Vital are loved because you **drag a modulator onto a knob** and the knob wears a ring showing the range. Our desk already has a knob ring (`Knob.tsx` reads `v.modulation.range`) and "right-click a knob to modulate it", but it is the song-level patch bay (block rate), not the in-instrument per-voice matrix.
5. **No FX rack inside the instrument.** In our system that is deliberate (effects are separate plugin modules on the track), and I recommend keeping it that way.

**Recommendation.** Do **not** replace our modulation with a new system and do **not** move per-voice modulation into the patch bay. Extend the in-instrument matrix (it is the right shape: stored in the node state and parameter IDs, per voice, sample-accurate) in five worker-sized phases, W1 to W5 (section 8):

- **W1** more envelopes and a real filter-envelope story (the user's headline wish), plus two filters.
- **W2** LFO upgrade: drawable shapes (reusing our painted-shape curve reader), modes (free/trig/env/one-shot), rise, delay, smooth, more LFOs.
- **W3** the matrix and the drag-to-knob UX: curve per route, bipolar flag, aux source, 16 slots, rings on every knob, drag from a source chip onto any knob.
- **W4** more warps, a third oscillator slot, spectral warps, and noise/sub polish.
- **W5** unison polish, random sources (Perlin, Lorenz), per-voice vs global flag, and a macro/FX hand-off.

The patch bay stays as the **outer** system: any song-level modulator can still cable into any instrument port at block rate, and any new in-instrument parameter automatically becomes such a port. The two layers answer different questions, as section 6 shows.

**Licence guardrail.** Vital is GPL-3.0. Its code, and (to be safe) reading its modulation or warp source while implementing ours, is off the table; this document uses only public descriptions, forum posts and review articles. Serum is closed source: features and UX only. The permissive references we may study are already named in `docs/synth/plans/wavetable-psyfx-2026-10-12.md` (DaisySP MIT, HIIR WTFPL). Section 9 has the licence table.

## 2. What we have today (ESTABLISHED, read from the code on 2026-10-12)

### 2.1 The Wavetable instrument

Native TypeScript unit in the render Worker: `packages/synth/src/engine/wavetable.ts` (455 lines), tables and warps in `wt.ts` (553), import in `wtimport.ts` (147). Descriptor `apps/web/public/wam/wavetable/descriptor.json` (identifier `studio.synth.wavetable`, version 0.1.0). Face `packages/plugin-ui/src/instruments/wavetable/` (WavetableFace.tsx, model.ts, css).

| Area | What exists |
|---|---|
| Oscillators | 2 table oscillators (`osc1_*`, `osc2_*`): `pos` (table position 0..1), `warp` (none, bend, sync, pwm, mirror, fm, quantise), `warp_amt` (-1..1), octave/semi/fine, level, pan, `unison` 1..8, `detune`, `spread`, `blend`. Oscillator 2 is the FM source for oscillator 1 (one-sample feedback the other way) |
| Tables | Mip-mapped per octave by FFT, 2048-sample frames, up to 256 frames; cubic within a frame, linear between frames. 16 factory tables (analog, harmonic, formants, FM, digital, pwm, metallic, four growls, sine). Import (`wtimport.ts`) reads the `clm ` chunk; drawing/resample tools are the WT2/WT3 plan |
| Sub and noise | `sub_shape` (sine or square-ish), `sub_octave` -3..0, `sub_level`; `noise_level`, `noise_colour` (a one-pole tilt) |
| Filter | One per voice: `filter_mode` (LP, HP, BP, Notch, Ladder 24), cutoff, resonance, drive, keytrack, and `filter_env_amt` (-8..8 octaves from the **mod envelope**) |
| Envelopes | Two ADSRs: `amp_*` and `mod_*` (each attack/decay/sustain/release, 1 ms to 10 s). Linear/exponential shape fixed in code; no curve parameter, no hold, no delay |
| LFOs | Two: `lfo1_*`, `lfo2_*`: shape (sine, triangle, saw, square, S&H), rate 0.01..40 Hz or beat-synced cycle length (0.0625..32 beats), phase, retrigger (Free or Note). Free LFOs are global, retriggered LFOs are per voice |
| Macros | `macro1..4`, plain parameters 0..1; sources of the matrix |
| Matrix | 8 slots `mod1..8_{source,target,depth}`. Sources (11): off, env2 (mod envelope), lfo1, lfo2, velocity, key, mod_wheel, macro1..4. Targets (52 incl. off): oscillator pos/warp amount/pitch/level/pan/detune/spread/blend, sub and noise, filter cutoff/resonance/drive/keytrack/env amount, all envelope times and sustains, LFO rate/beats/phase, glide, level, velocity, mod_wheel, macros. Depth is bipolar, a fraction of the destination's range (log parameters scale exponentially) |
| Voicing | `mono`, `legato`, `voices` 1..8, `glide` (exponential approach to the target pitch), velocity sensitivity, `bpm` |
| Output | `level` dB. No FX inside |
| Cost | `descriptor.cpu` 2.83 % of a phone core per voice (one copy per oscillator, LP). Whole-instrument measurements (LABS section 72): 8 voices, 1 copy: 22.6 % phone units; 8 voices x 4 unison with bend, ladder and the LFO matrix: 55.8 % phone units. LABS says the full engine exceeds the FM synth's budget and proposes a WASM voice as the next decision |

### 2.2 How modulation inside the instrument runs

From `render()` in `wavetable.ts`:

- The loop is **per sample**. For each sample and each sounding voice: advance the mod envelope, tick the two LFOs, set the 11 source values, accumulate `offsets[target] += source * depth` for each active slot, then smooth each modulated parameter with a 5 ms one-pole (`smoothing = 1/(sr*0.005)`), and write the result into the voice's own parameter copy `q`. (ESTABLISHED)
- Therefore modulation is **per-voice and sample-accurate**, but **smoothed at 5 ms**, so it is not true audio-rate modulation (a 5 ms one-pole lets about 30 Hz through). Per-voice oscillator phase-style modulation (FM) goes through the dedicated `fm` warp path instead. (ESTABLISHED for the smoothing; DIRECTIONAL for the "about 30 Hz" figure, which is the one-pole cutoff 1/(2 pi 0.005))
- Sources are evaluated "once before destinations, using the previous-sample per-voice control values"; there is **no recursive matrix evaluation** (descriptor `modulation.ordering`). So mod-of-mod works only through one-sample-delayed targets such as `lfo1_rate`, `macroN`, and is not a general chain.
- Oscillator setters (position, warp, pitch, unison) are called only when the modulated value changed (`controls` cache), so a still voice costs nothing extra; a moving one pays a setter per sample. (ESTABLISHED)
- Free-running LFOs are shared across voices (`globalLfos`); retriggering LFOs are per voice (`v.lfos`). (ESTABLISHED)

### 2.3 The patch bay (the other modulation layer)

- `packages/synth/src/engine/modulators.ts`: three song-level modulator modules: `lfo` (sine, triangle, saw up/down, square, S&H, with sync table, phase, retrigger, smooth ms), `envfollow` (attack, release, floor dB) and `random` (rate, sync, glide). They have no audio. Once per engine block (`BLOCK`, 128 frames in `core.ts`, 128/48000 = 2.7 ms), the bay runtime (`bay.ts`) asks each for a 0..1 value. (ESTABLISHED)
- Cables are rows of `song.connections`: source (macro, note, shape, control, modulator) to a target port, through the one shared converter `convert.ts` (range, curve). No structural targets, no cycles (`validate.ts`). (ESTABLISHED by `CLAUDE.md` and `schema/bay.ts`)
- **Painted shapes** (`schema/bay.ts` `Shape`, `shape.ts` `curveAt`): layers of curves over a length in beats, points with a curve leaving each, loop flag, clocks (song, note, blocks). A shape can be a cable source; the bay can apply "per-voice shape rows" at block edges using the voice's note clock, velocity and pitch (`bay.ts` comments). (ESTABLISHED)
- Per-voice in the bay is therefore possible for shapes on a **note clock**, but at block rate (2.7 ms), not per sample. (ESTABLISHED)
- The desk's parameter menu (`kit/ParamMenu.tsx`) is "right-click a knob to modulate it"; `Knob.tsx` shows a cable count and a range ring when the bridge reports `modulation.range`; wiring mode lets you drag cables on the desk. (ESTABLISHED)
- The face already reads the native matrix into the same ring: LABS section 86 says `appliedParam()` reads voice 0 so the face shows the moving value, "polls native matrix destinations as well as song cables". (ESTABLISHED)

### 2.4 The summary in one table

| Question | Today |
|---|---|
| Per-voice modulation exists? | Yes, inside the Wavetable (8 slots). Outside, only note-clock shape rows at block rate |
| Rate | Per sample, with 5 ms smoothing on every modulated parameter |
| Count | 1 free envelope + amp, 2 LFOs, 4 macros, velocity, key, mod wheel |
| Drawable LFO | No (a painted shape exists in the bay, not as a per-voice LFO) |
| Curves per route | No |
| Rings on knobs | Yes for song cables and for the native matrix's voice 0 read-back; no per-source colour, no depth drag on the knob |
| Drag a source onto a knob | No for the in-instrument sources |

## 3. Serum, feature by feature

Sources are marketing pages, reviews, tutorials and forum posts (the closed manual page returned 404 on 2026-10-12), so counts are firm where several sources agree and tagged otherwise.

### 3.1 Serum 1 (2014) and Serum 2 (released 2025-03-21)

Serum 2 was released on March 21, 2025 at an introductory $189 (regular $249), a free upgrade for owners (ESTABLISHED: RouteNote, Synthtopia). It ships with over 600 presets and 288 wavetables (ESTABLISHED: Synthtopia). Formats VST3, AU, AAX; no CLAP (ESTABLISHED: Dubspot).

| Area | Serum behaviour | Tag |
|---|---|---|
| Oscillators | Serum 1: 2 wavetable oscillators + sub + noise. Serum 2: three oscillator slots, each of five engine types: Wavetable, Sample, Multisample, Granular, Spectral, plus sub and noise | ESTABLISHED |
| Wavetable features | Position, unison (voices, detune, blend, "stack" styles), phase and random phase, level, pan, coarse/fine, "smooth interpolation" between frames (Serum 2), each oscillator has WARP knobs (two in Serum 1: warp1 and warp2) | ESTABLISHED (counts from reviews; unison styles DIRECTIONAL) |
| Warp modes | Serum 1: about 30 modes across warp, filter and distortion style slots, plus FM, AM, RM and PD (phase distortion); named ones include Sync, Bend, PWM, Asym, Mirror, Flip, Remap (a waveshaper), Quantize, FM. Serum 2 adds more | ESTABLISHED for the named ones; exact count DIRECTIONAL |
| Wavetable editor | Draw, spectral editing (FFT view), formula/ "Process" menu (additive/ FFT tools, morph), import of audio and of wavetable WAVs (via `clm ` chunk), per-frame editing, generate from audio | DIRECTIONAL (tutorials; already addressed by our WT2/WT3 plan) |
| Filter | Serum 1: one filter with many types (low/high/band/peak/notch, comb, flange, phaser, formant, "scream", "L/H/B/N with 12/24 dB", "Ladder"), routed to osc A, B, noise, sub independently (checkbox per source). Serum 2: **two** filters, series or parallel, each with its own output, and a drawable pole-zero SVF mode (PZSVF) where you draw the filter shape | ESTABLISHED (Serum 2: RouteNote, Dubspot, MusicTech) |
| Envelopes | Serum 1: 3 (amp, env 2, env 3) with attack, hold, decay, sustain, release and drag-able curves for A/D/R segments. Serum 2: 4 envelopes with BPM sync and a "Legato inversion" mode | ESTABLISHED for Serum 2 count; Serum 1 count and hold DIRECTIONAL |
| LFOs | Serum 1: 4 drawable LFOs with modes **Trig** (restart on note), **Env** (play once and stop, optionally looped), **Off** (free-running), plus **Anchor** (keep in sync with the song), Dot (dotted rate), BPM sync and grid divisions, **Rise** (fade-in time), **Delay**, **Smooth**, Retrigger. Serum 2: **10 LFOs** with new modes: Chaos shapes, S&H, Path mode (XY path-tracing) and 2D LFOs with separate X/Y outputs | ESTABLISHED (Trig/Env/Off, Rise, Smooth, Anchor: Cymatics, Sleepfreaks-style tutorials, Serum 2 count: RouteNote, Dubspot) |
| Macros | Serum 1: 4. Serum 2: 8 | ESTABLISHED for 2; 4 for Serum 1 DIRECTIONAL |
| Mod matrix | A tab listing every route: **Source, Amount, Destination, Aux Source, Aux Amount, Curve, Type (unipolar/bipolar direction)**. Routes show a curve slope you drag, a direction arrow to toggle unidirectional/bidirectional, a Shift+Alt click on a modulated knob toggles direction. Serum 2 adds drag-and-drop reordering, instant bypass/remove, and visual feedback for active modulation | ESTABLISHED (Cymatics, Creativelive snippets, RouteNote) |
| Drag-and-drop | Drag from a modulator's handle (LFO, ENV, Velocity, Note, macro) onto any knob or slider. Alt+drag a knob changes the depth. Right-click a parameter to add a source from a menu | ESTABLISHED (Cymatics) |
| Sources | LFOs, envelopes, macros, velocity, note, aftertouch (channel pressure), pitch wheel, mod wheel, plus the "Aux" source that can scale another route's amount | DIRECTIONAL (several tutorials) |
| Voicing | Poly 1..32 voices, Mono, Legato, portamento with "Always"/"Scaled" and a curve (up and down time), Serum supports MPE in 2. | DIRECTIONAL |
| FX rack | Serum 1: 10 effects in a fixed rack (hyper/dimension, distortion, flanger, phaser, chorus, delay, compressor, reverb, EQ, filter) with reorder. Serum 2: 13 effects (adds frequency shifter "Bode", convolution reverb, distortion with Overdrive, three new reverbs: Vintage, Nitrous, Basin), multiple instances, reordering and **two FX buses** (series or parallel) | ESTABLISHED for Serum 2 |
| Other | Built-in arpeggiator with 12 pattern slots and a clip sequencer (Serum 2). Undo/redo history. Granular and spectral engines are CPU heavy (MusicTech) | ESTABLISHED |

### 3.2 What makes Serum feel good (the UX, ESTABLISHED/DIRECTIONAL)

1. **A modulator is a handle you drag.** It has a coloured dot per source; you drop it on a knob. The knob then shows a coloured arc from the base value to the modulated extreme, with live motion. (ESTABLISHED: tutorials)
2. **Depth is edited on the target.** Alt+drag the knob, or drag the coloured arc, or open the matrix for precision. (ESTABLISHED: Cymatics)
3. **One list shows everything** (the matrix) so a patch can be audited. Right-click gives the menu route. (ESTABLISHED)
4. **The LFO is drawn.** A grid with snap, a pen, a "stepper" mode (Shift) for sequences, a preset menu of shapes. (ESTABLISHED: Cymatics)
5. **The filter is a first-class target.** The cutoff knob takes a drag from an envelope or LFO exactly like any other, with the ring visible on the filter's frequency response display. The user's praise ("the way the filter can be linked to envelopes and LFOs") is this: the display, the ring and one gesture. (DIRECTIONAL: the praise is the user's; the mechanism is tutorials)

## 4. Vital, feature by feature

Vital is by Matt Tytel. Source: GPL-3.0 on GitHub (ESTABLISHED: GitHub). The maker states that the iOS App Store is excluded as GPLv3-incompatible, that trademark terms ("Vital", "Vital Audio", "Tytel", "Matt Tytel") may not be used in derivative distributions, that derivatives may not connect to official web services, that the included preset packages may not be redistributed, and that alternative commercial licensing is available. He takes no pull requests. (ESTABLISHED: the repository README as fetched 2026-10-12)

| Area | Vital behaviour | Tag |
|---|---|---|
| Oscillators | 3 wavetable oscillators (one is also a sample mode) with "efficient unison", very low noise floor and a sharp Nyquist cutoff | ESTABLISHED (vital.audio) |
| Warps | "Spectral warping" (acts on the harmonics) and "wave" warping: about 15 spectral morph modes and 6 wave morph modes, plus FM and ring mod; examples: harmonic stretch, time skew, bend | DIRECTIONAL (reviews) |
| Wavetable tools | Editor; "pitch splice" and "vocode" converters from samples; **text-to-wavetable** (cloud service, limited daily on the free tier) | ESTABLISHED (vital.audio) |
| Filters | Two voice filters in series, parallel or split with analog and digital models, and 32 morphable filter options (as reviewed) | ESTABLISHED (Sonicstate, MusicTech) |
| Envelopes | **6** ADSR envelopes with an added Hold; curve "power" per segment; envelopes can be modulated, with custom curves | ESTABLISHED (Sonicstate, search results) |
| LFOs | **8** LFOs with editable shapes (draw or presets), trigger modes (about 7: trigger, sync, envelope, one-shot, looping variants), smooth mode, tempo sync, keytracked rate, **stereo split** (left and right modulation offset, "stereo" parameter), delay and fade-in | ESTABLISHED for count and stereo; mode list DIRECTIONAL |
| Random sources | **4** randoms: Perlin noise, Lorenz attractor, sample-and-hold, sine interpolation, each with stereo options | ESTABLISHED (search results) |
| Other sources | Velocity, note, pitch wheel, mod wheel, aftertouch, lift, "Stereo" and **MPE** support | ESTABLISHED/DIRECTIONAL |
| Matrix and routing | Drag-and-drop modulation with **preview** (hold the drag to see where the modulation would land before committing); a matrix tab; each modulation has amount, bipolar toggle, power curve, stereo and "bypass"; modulation sources can modulate other sources' parameters | ESTABLISHED for drag/preview (Sonicstate, MusicTech); details DIRECTIONAL |
| Audio rate | Modulation can run at audio rate (advertised) | ESTABLISHED (vital.audio) |
| Effects | Eight (Sonicstate) to nine (MusicTech) routable effects incl. multiband compressor, multi-mode phaser, 16-voice chorus, delay, reverb, distortion, EQ, flanger, filter | ESTABLISHED |
| Display | Animated oscilloscope, spectrum, spectrogram, filter response, animated control feedback at 60 fps | ESTABLISHED (vital.audio) |
| Known limitation | LFOs are not free-running when no voice is active (forum thread, so true free-running global LFO is a feature request) | DIRECTIONAL (one forum thread, 2026) |

**Where Vital is better than Serum** (MusicTech, DIRECTIONAL): more envelopes (6 vs 4) and LFOs (8 vs 4 in Serum 1, 10 in Serum 2), stereo modulation, preview-before-commit, the easy-to-program feel. **Where Serum is better:** filter variety and clarity, oscillator engines (granular, spectral, multisample in Serum 2), effects count and routing, 288 vs 25 factory wavetables in the free tier, built-in arpeggiator.

**Source structure, reference only.** The repository has `src/`, `plugin/`, `standalone/`, `third_party/`, tests, tunings. Its internal design (a synth engine of "modules" with processor routers and a modulation-connection list, with per-voice and global ("poly" and "mono") processors) is publicly discussed in forums, but I did **not** read the source and our implementation must not follow it line by line. The idea of "poly vs mono signals" is generic (every polyphonic synth has it).

## 5. Gap analysis

Effort scale: S under 1 day of worker time, M 1 to 2 days, L 3 to 5 days, XL more. Value is for **psytrance and this user's stated love**: filter linked to envelopes and LFOs, macros, modulation connectivity.

| Feature | Serum | Vital | Ours today | Effort | Value for psytrance / the user | Phase |
|---|---|---|---|---|---|---|
| Free envelopes as sources | 3 (S1), 4 (S2) | 6 | 1 (mod); amp not a source | S | High: rolling bass filter movement, pluck | W1 |
| Envelope curves (per segment) and hold | yes | power curve, hold | fixed shape, no hold | M | High: snappy pluck decays | W1 |
| Dedicated filter env amount | yes (via matrix) | via matrix | `filter_env_amt` knob | S | High | W1 (keep ID; add env choice) |
| Second filter, series/parallel, per-osc routing | S2 yes | yes | no | L | High: serial LP into a formant/comb | W1 |
| More filter models (comb, formant, phaser, flange, ladder variants, scream) | yes | 32 morphable | LP/HP/BP/Notch/Ladder24 | L | High (user wants a "crazy filter"; shared work with the FX0 multimode filter) | W1 or later, shared with FX0 |
| Drawable LFO shape | yes, grid + pen | yes | no | M | High | W2 |
| LFO modes: trig / env (one-shot) / off (free) | yes | ~7 modes | Free or Note only | S | High | W2 |
| LFO rise / delay / smooth | yes | yes (delay, fade, smooth) | no | S | Medium-high | W2 |
| LFO count | 4 (S1), 10 (S2) | 8 | 2 | M | High | W2 (to 4), W5 (to 8) |
| LFO BPM sync with note divisions, dotted, triplet, anchor | yes | yes | beat cycle length, sync flag, no anchor | S | Medium: psy needs sync at 1/16 etc. | W2 |
| LFO stereo offset (L/R) | via unison tricks | yes | no | M | Medium | W5 |
| Random sources (Perlin, Lorenz, S&H with glide) | Serum 2 "chaos", S&H | 4 types | S&H shape only (global bay random is block rate) | M | Medium: organic movement | W5 |
| Macros | 4 (S1), 8 (S2) | 4 | 4 | S | Medium | W3 (to 8) |
| Mod matrix with aux source, curve per route, bipolar flag | yes | yes | depth only | M | High: connectivity | W3 |
| Matrix slot count | unlimited-ish | many | 8 | S | Medium | W3 (to 16) |
| Drag from source to knob, rings | yes | yes + preview | rings exist for cables; no in-instrument drag | L | **Highest**: the praised feel | W3 |
| Mod-of-mod / modulate a modulator's parameters | yes | yes | one-sample delayed through a few targets | M | Medium | W3 |
| Aftertouch / pitch bend / MPE sources | yes | yes + MPE | none (mod wheel only) | M | Low-medium (depends on controller) | W3 |
| Third oscillator slot, sample/granular/spectral engines | S2 yes | sample osc | 2 table osc | XL | Medium: sample osc useful; granular is a separate project | W4 (3rd osc), later |
| More warp modes (asym, flip, remap, PD, AM, RM, spectral set) | 30+ | 15+6 | 7 | L | High for psy (FM, sync, bend, remap/fold) | W4 |
| Warp modulated per-voice | yes | yes | yes (`warp_amt` target) | done | | |
| Sub, noise | yes | yes | yes | done (polish in W4) | | |
| Phase and random phase per osc, "smooth interpolation" frames | yes | yes | seeded random per voice; no phase param | S | Medium: punchy kicks and plucks need phase control | W4 |
| Unison styles, stacking | yes | yes, efficient | 1..8, detune, spread, blend | M | Medium-high (supersaws) | W5 |
| Wavetable editor | yes | yes + text-to-wavetable | WT2/WT3 plan | planned | High | the WT2/WT3 lanes, not here |
| Voicing: portamento curve, scaled glide, legato | yes | yes | glide, legato, mono | S | Medium | W5 |
| Built-in FX rack | 13, 2 buses | 8 to 9 | none (track effects exist) | n/a | Handled by track effects and the Psy FX engine; no work here | out of scope |
| Arpeggiator / clip sequencer | yes (S2) | no | the DAW sequences notes | n/a | not needed | out of scope |
| Per-voice / global switch per modulator | implicit (LFO trig vs off) | explicit | `retrigger` | S | Low | W2 |
| Undo/redo history | yes | yes | the desk's command history | n/a | have it | n/a |

## 6. Architecture proposal fitted to our engine

### 6.1 Principle: two layers, one naming rule

- **Layer A, inside the instrument (new work):** per-voice, per-sample sources and a matrix whose state is **plain parameters of the node** (like today's `mod1_source`). It lives in the node state, saved with the song, rendered by the Worker.
- **Layer B, the song's patch bay (unchanged):** block-rate cables from any song-level source to any parameter port, including every new in-instrument parameter. "The song is the bus" stays true: the instrument never reaches into another node; it only reads its own parameters and the note/velocity events it is given. A cable can still drive `macroN`, `lfoN_rate`, `modN_depth`.

Reason to keep both: Layer B is the only layer that can drive **other** nodes (effects, the mixer), is already validated (no cycles, no structural targets), and is already drawn in the desk. Layer A is the only layer that can give each note its own envelope and LFO phase. Serum and Vital's modulation is per-voice, so Layer A must do that. (ESTABLISHED for what each layer does; the choice is a recommendation.)

### 6.2 What must be per-voice and what must be audio-rate

| Modulation target | Per-voice? | Rate needed | Why |
|---|---|---|---|
| Filter cutoff (envelope, LFO, key, velocity) | **Yes** (each note has its own envelope phase) | Per sample, or every 8 to 16 samples interpolated (see 6.4) | A filter sweep stepped at 2.7 ms sounds zipper-like at fast envelopes or high resonance. We already smooth per sample |
| Oscillator position (wavetable scan) | Yes | Per sample at fast LFO rates; a per-block position is acceptable for slow scans | The position morph is the soul of the sound. Stepping gives audible stair noise on fast sweeps (a morph at 20 Hz covers frames quickly) |
| Pitch (vibrato, pitch envelope, dive) | Yes | Per sample | Pitch steps alias and click; pitch envelopes are core to psy basses and kicks |
| Warp amount | Yes | Per sample or 8-sample subblock | FM-like warps are sensitive |
| Unison detune/spread, level, pan | Yes | Block rate is fine | Slow-moving |
| Amp | Yes | Per sample | Already so |
| Filter resonance / drive | Yes | Subblock | |
| Macros | Global (one value per instrument) | Block | They are knobs |
| Song-level cables via the bay | Per instrument (global), except note-clock shape rows | Block (2.7 ms) | Fine for knobs and automation, the wrong rate for fast LFOs on cutoff |

This is exactly the split the existing code makes. The upgrade is not "make it per-voice" (it is) but "make more of it, make it cheaper, make it controllable".

### 6.3 The in-instrument design

All append-only (rule: a parameter name is a permanent plugin ID; never rename; version through the descriptor).

**Modulators (sources), numbered families:**

- The amp envelope (`amp_*`) and mod envelope (`mod_*`) keep their names. New free envelopes use numbered families `env3_{attack,hold,decay,sustain,release,curve_a,curve_d,curve_r,sync}` and `env4_*`. In the face, amp is envelope 1, mod is envelope 2, then 3 and 4; the mapping lives in the descriptor `modulation.sources`, which is append-only.
- `lfo3_*`, `lfo4_*` follow the existing `lfoN_{shape,rate,sync,beats,phase,retrigger}` and gain new members for **all** LFOs: `lfoN_mode` (trig, env, free), `lfoN_rise`, `lfoN_delay`, `lfoN_smooth`, `lfoN_loop` (for env mode), `lfoN_curve` (a reference to a drawn shape stored in node `data`, not a parameter; a `shape` index of 5 means "drawn"). Existing `lfoN_retrigger` stays and maps: Free=off, Note=trig, so that old songs sound the same (migration rule, tested).
- `rand1_*` (type, rate, sync, smooth) from W5.

**Matrix:**

- Keep `modN_{source,target,depth}` as they are for N = 1..8. Append `modN_curve` (-1..1, 0 = linear), `modN_bipolar` (0 or 1, default 1 = today's behaviour so old songs unchanged), `modN_aux_source`, `modN_aux_depth`. Append `mod9..mod16` with the same members. Sources and targets are index lists in the descriptor, append only: new sources are added at the end of `WT_MOD_SOURCES` (after `macro4`), new targets after `macro4` in `WT_MOD_TARGETS`.
- Evaluation order stays "sources, then destinations, previous-sample values". To give **mod-of-mod** without recursion, allow a route to target another route's `depth` (`modN_depth`) and an LFO's `rate` with a one-sample delay, as now. A general chain is not needed (DIRECTIONAL).

**The drawn LFO and envelope curve:**

- Reuse `packages/synth/src/shape.ts` (`curveAt`) as the curve **model** (points with beat positions and per-point curve) but compile a drawn LFO into a 1024-entry table in the Worker when it changes, and read it by phase with linear interpolation per sample. The shape data is stored in the node `data.lfo<N>Shape` (like `data.osc1Table`); changing it is one command envelope, so it is part of "the song is the bus". A second reason for the table: a painted-shape reader in the audio loop would be too heavy (it searches points). (DIRECTIONAL: sizing is an estimate.)

**Filter:**

- Second filter stage as new parameters `filter2_*` (mode, cutoff, resonance, drive, keytrack) with `filter_routing` (single, serial, parallel) and per-source routing flags `osc1_filter`, `osc2_filter`, `sub_filter`, `noise_filter` (0 = bypass). `filter_env_amt` stays. In the matrix, `filter2_cutoff` becomes a target.
- The filter models should come from the shared multimode filter the plan already schedules (FX0 / Pro Filter Stage B+, `docs/synth/plans/wavetable-psyfx-2026-10-12.md`), written by us. Do not copy Vital's filters.

### 6.4 CPU estimates (phone-core units)

Baselines from LABS section 72 (ESTABLISHED): 2.83 % of a phone core per voice for the cheapest case; 8 voices x 1 copy = 22.6 %; 8 x 4 with bend, ladder, LFO matrix = 55.8 %. Everything below is a **DIRECTIONAL estimate** from operation counts; each lane must measure with `measure.ts` and the Pro EQ reference and log in LABS, as the repo rule says.

| Addition | Estimate per voice (phone units) | Notes |
|---|---|---|
| Two more envelopes | +0.05 % to +0.15 % | A few arithmetic ops per sample each; curve segments need a `pow`-free shaper (precomputed curve table per segment, the repo's `sq()`-style rule: no per-sample `powf`) |
| Two more LFOs (table read) | +0.05 % each when used | Computed only when used (the `usedLfos` pattern already exists) |
| Drawn LFO table | about the same as a sine read | |
| 8 more matrix slots | +0.02 % per active slot | Slots are skipped when source or target is off |
| Curve per route | +0.05 % per active slot | Curve shaping of the source before depth; use a lookup, not `pow` |
| Second filter, serial | +0.8 to +1.5 % | The ladder is the heaviest model; a TPT SVF is cheap |
| Subblock interpolation (modulate controls every 8 samples) | **minus** 0.5 to 1 % | Cuts the number of setter calls and exp2 per sample. It is the one change that makes room for the rest. The existing 5 ms smoothing already hides steps; interpolating over 8 samples is inaudible (DIRECTIONAL) |
| Oscillator setters moved to subblock | minus, see above | |

LABS says the full engine already exceeds the FM synth's budget and proposes a WASM voice; W1 should **start** with the subblock cut, and the W-lanes should keep a "CPU budget" gate (heavy scenario below 60 % phone units, DIRECTIONAL target) so the matrix growth does not push the 8x4 case out of reach. A WASM voice is the follow-up decision; the matrix changes are independent of it (parameter IDs and the descriptor are the contract).

### 6.5 What must not change (compatibility)

- No rename of any current parameter. New songs must reproduce old sound: defaults for new parameters equal the old behaviour (bipolar = 1, curve = 0, aux off, `lfoN_mode` mapped from `retrigger`).
- Matrix indices of sources and targets are stored as numbers in songs: append only. The face must show names, not numbers.
- The 5 ms smoothing stays on every modulated parameter (it prevents clicks; it is also why audio-rate modulation is limited). A real audio-rate path (filter FM by an oscillator, position modulation by an audio source) is a separate, explicit "audio-rate" flag per route in W4, applying only to a few destinations (pitch, position, warp amount) with no smoothing. (DIRECTIONAL; the smoothing is the reason Vital's "audio-rate modulation" is a differentiator.)

## 7. UX proposal

All in the desk face, using `kit/` and ParamBridge. The goal: the feel the user praises, on top of what already exists.

1. **Source chips.** A strip below the glass (or in a rail) with one chip per modulator: ENV 2, ENV 3, LFO 1..4, RAND, MACRO 1..8, VEL, KEY, WHEEL. Each chip has a colour and a live mini-readout (the voice-0 value, as `appliedParam()` already supplies). Chips are drag sources.
2. **Drag to modulate.** Dragging a chip over the face lights every knob that can take a source (all knobs: every parameter with a spec is a port, per the repo rule). Dropping creates a matrix route (one command envelope: set the next free `modN_source/target/depth`, default depth 0.5, bipolar for LFOs, unipolar for envelopes). The knob wears a **ring** in the chip's colour from the base value to the modulated extreme (the ring component exists; extend it to multiple rings per knob, one per source, with the strongest on top).
3. **Edit the depth on the knob.** Alt-drag a modulated knob (or drag the ring handle) edits the depth of its newest route; Shift+Alt toggles bipolar (both are Serum's gestures; the gestures are generic and not protectable, DIRECTIONAL). Right-click the knob opens the existing `ParamMenu` with a new "Modulate with..." submenu listing the sources, and shows routes with depth sliders and a remove button.
4. **Preview.** While dragging a chip near a knob, preview the range as a ghost ring (Vital's preview idea).
5. **The matrix tab.** Rename "Routes" into "Matrix": a table of source, amount, destination, aux source, aux amount, curve (small drag-able curve), bipolar toggle, bypass, and the live value. Drag to reorder is cosmetic (the evaluation order does not matter). Sort by destination, filter by source. Slots 9 to 16 appear on demand.
6. **Filter display.** The Filter tab gets a response graph (cutoff and resonance shape) where a modulated cutoff is drawn as a moving band, exactly the linkage the user admires: you see the cutoff move with the envelope. Reuse `kit/Spectrum.tsx` and `Glass.tsx`.
7. **LFO editor.** A grid editor (pen, snap, stepper mode with Shift, presets menu) whose model is our painted shape (`schema/bay.ts` `Shape` points and curves); loop flag, length in beats; plus the rise/delay/smooth/mode controls. The Painted-shape editor of the desk can be reused as a component; the difference is that the LFO shape is one cycle on the phase axis (0..1), not a place on the song timeline. A shape saved to the library can feed both an in-instrument LFO and a patch bay cable (a small "third knowledge" win to log in `docs/future/future-upgrades-emergent-insights.md` when built).
8. **Wiring mode and the Copilot.** In-instrument routes are already ports of the node, so wiring mode and the Copilot see them through the parameter list; no new code beyond the labels.

Discoverability: first-run hint text on the chips; the Routes tab count badge (exists: `count: routesOn(bridge)`) becomes the Matrix tab badge.

## 8. Phased plan (one worker lane each)

Each phase lists the scope, files the lane owns (coordinator edits schema and validate as the repo rule requires), the tests, and the audition. Sizing is DIRECTIONAL. Acceptance tests follow the repo rule: never pin measured numbers; use fixtures for arithmetic and structural checks.

### W1: envelopes and the filter story (the user's headline)

- **Scope:** envelopes 3 and 4 (`env3_*`, `env4_*`) with hold and curve per segment; envelopes as matrix sources; `filter2_*`, `filter_routing`, per-source filter flags; subblock control interpolation to pay for it; the filter response display with the modulated cutoff band.
- **Owns:** `wavetable.ts`, a new `wtmod.ts` (envelope maths), the descriptor, `WavetableFace.tsx` and layouts.
- **Acceptance:**
  1. Parameter compatibility: every old parameter name still exists with the same range and default; a fixture song renders sample-identical to a stored structural expectation (sample-exact for the old defaults) until a new parameter is touched.
  2. Envelope: attack/hold/decay/sustain/release segments reach their targets within 1 sample of the computed time; curve 0 equals the old shape; no NaN; release from any stage is click-free.
  3. Filter serial/parallel: with the second filter at neutral (bypass mode), output equals single filter.
  4. Panel tests: new parameters have a place in `packages/plugin-ui/src/layouts/` (repo rule).
  5. CPU: measured in phone units against the Pro EQ 0.1.0 reference, logged in LABS; the old heavy scenario must not grow beyond the recorded number by more than 10 %.
- **Audition (soloed, measured against bypass before sending):** a rolling psy bass with the filter envelope on env 3 with a short decay; a pluck with a fast env 4 on pitch for a "dive"; serial LP into the ladder with resonance. Check the cutoff envelope has no zipper at fast decay.

### W2: LFOs per voice with drawable shapes

- **Scope:** `lfo3`, `lfo4`; `lfoN_mode` (trig, env, free), rise, delay, smooth, loop; the drawn-shape table in node `data`; sync divisions with dotted and triplet; "anchor" (phase locked to the song bar, which our bay already supports in its beat clock); the LFO editor component.
- **Owns:** `wavetable.ts` LFO code, `lfoshape.ts` (table compile from `shape.ts` points, no new maths in the schema), the face LFO tab; the coordinator adds the `data.lfoShapes` schema entry and the command to set a shape.
- **Acceptance:** mode mapping from old `retrigger` is bit-identical for sine/triangle/saw/square; env mode runs exactly one cycle then holds the last value; rise reaches full depth at the configured time within 1 sample; drawn shape equals `curveAt` at 64 sample points within a small tolerance; delay holds at zero until it ends; a seek or offline render equals live (determinism, like the bay: no wall-clock).
- **Audition:** a half-time wobble on the cutoff with a drawn LFO, a one-shot LFO "kick drop" on pitch; compare the same patch rendered with the old 5-shape LFO.

### W3: the matrix and the drag UX

- **Scope:** `modN_curve`, `modN_bipolar`, `modN_aux_source/aux_depth`, slots 9..16, macros 5..8, aftertouch and pitch-bend sources; the source chips, drag-to-knob with ring rendering and preview, the "Modulate with..." submenu, the matrix tab.
- **Owns:** `wavetable.ts` matrix section, `packages/plugin-ui/src/kit/` (ring extension, `ModChip`), `WavetableFace.tsx`, and the ParamBridge extension for "add route" (coordinator reviews the contract change, since ParamBridge v1 has a published contract).
- **Acceptance:** Playwright script in `~/pw` against the "Browser checks" song only: drag a chip onto cutoff creates a route in the node state and a ring appears; undo removes it; a keyboard path exists for every drag action (accessibility; the repo's no-loose-ends gates apply); curve 0 and bipolar 1 reproduce old depth behaviour exactly; aux source scales a route by its value; a cable from the patch bay to `modN_depth` still works (layer B unaffected); `wording.test.ts` passes.
- **Audition:** a macro that opens the filter and brightens the position at once (two routes from one macro); velocity to cutoff with a curve; compare the sound of a curve of 0 versus 0.6 for a velocity-to-level route.

### W4: oscillator depth (more warps, a phase control, sub and noise polish)

- **Scope:** warp modes added after the current seven (append-only list in `WT_WARPS`): asymmetric, flip, remap/fold-style waveshape, AM, ring mod, phase distortion, plus a small set of spectral warps (harmonic stretch, harmonic shift, low-pass/high-pass in the spectrum) done on mip data we already compute with FFT; `osc1_phase`, `osc2_phase`, `osc1_rand_phase`; optional third oscillator slot (`osc3_*`) if CPU allows; the explicit audio-rate flag for a few destinations.
- **Owns:** `wt.ts` (warps), `wavetable.ts`, the descriptor, face oscillator tab.
- **Acceptance:** alias test (the existing `wavetable.test.ts` style: energy above the audible band at high notes under a stored threshold, no pinned dB); each new warp is finite for all inputs in range, continuous at amount 0 (equals none); the spectral warps are implemented from the published idea (operate on harmonic amplitudes), which the lane documents, with a note that no GPL source was read.
- **Audition:** FM bell, a sync sweep lead, a remapped growl; each rendered with and without warp for the user to compare.

### W5: unison polish, random sources, voicing, stereo modulation

- **Scope:** `rand1/rand2` (Perlin-like smooth noise by our own interpolated value-noise, Lorenz attractor by the published equations, S&H with glide), LFO stereo offset (left and right voices get a phase offset), unison styles (detune law, centre-heavy blend), portamento curve and scaled glide, LFO count to 8.
- **Owns:** `wavetable.ts`, a new `wtrandom.ts`, face tabs.
- **Acceptance:** determinism for random sources (seeded per voice as today); the Lorenz source stays bounded; stereo offset 0 equals mono modulation exactly; glide curve 0 equals old behaviour.
- **Audition:** a drifting pad with Perlin on position and pan; a wide unison psy lead with a stereo-offset LFO on cutoff.

### Order and dependencies

W1 first (it also buys back CPU), then W2, then W3. W3 depends on W1 and W2 only for the sources it lists; it can start its UX on the existing sources. W4 and W5 are independent of one another. W1 to W3 are the answer to the user's wish; W4 and W5 are depth. Each lane merges through the coordinator (schema, `commands.ts`, `validate.ts` are the coordinator's files). The Sounds pack (30 factory Sounds in `apps/web/public/sounds/wavetable/`) must keep sounding as it does; add a regression that applies each factory Sound and checks its structural content (the same parameters set), not the rendered numbers.

## 9. Licence table

| Subject | Licence / status | What we may do | Source |
|---|---|---|---|
| Vital source code (github.com/mtytel/vital) | GPL-3.0 | Nothing from the code. Do not copy, port, or read it while implementing. We may use public descriptions of features and UX in general terms | GitHub README, fetched 2026-10-12 (ESTABLISHED) |
| Vital name, trademark, web services | Restricted by the maker | Do not use "Vital" in the product; do not connect to its services | GitHub README (ESTABLISHED) |
| Vital factory presets and wavetables | Not redistributable (README says preset packages may not be redistributed; plan says EULA forbids redistribution) | The user may import their own local Vital tables for private use; never ship, never commit | README + our plan doc (ESTABLISHED) |
| Vital text-to-wavetable | A cloud service of the maker | Not usable; if we want text-to-wavetable, build our own with permissive code | vital.audio (ESTABLISHED) |
| Serum 1/2 (closed source) | Commercial EULA | Features and UX ideas only; do not decompile, copy artwork or names of presets | NOT_ESTABLISHED for exact EULA; assumed standard commercial |
| Serum factory wavetables | Carry a factory flag in the `clm ` chunk | Local-only import (existing rule: never leave the machine) | `docs/synth/plans/wavetable-psyfx-2026-10-12.md` (ESTABLISHED) |
| DaisySP (MIT), HIIR (WTFPL) | Permissive | May be read and used as references for our own implementations (per the plan) | plan doc (ESTABLISHED) |
| Faust libraries (filters, oscillators, etc.) | STK-4.3, MIT, or LGPL with exception; deny list: `re.vital_rev`, `re.kb_rom_rev1`, compressors.lib | Allowed where the scanner passes; the three GPL ones banned | plan doc (ESTABLISHED) |
| Perlin noise, Lorenz attractor, ADSR, wavetable synthesis, FM, PD, hard sync, spectral FFT processing | Mathematical or textbook techniques (published; patents on classic techniques long expired) | Free to implement from the published description | DIRECTIONAL: no patent search was done; verify before shipping anything exotic (e.g., a specific 2D LFO path algorithm) |
| UI gestures (drag a source onto a knob, Alt+drag for depth) | Generic interaction patterns | OK to reuse the idea; do not copy Serum's artwork | DIRECTIONAL |

## 10. Open decisions for the coordinator and the user

1. **WASM voice or stay in TypeScript?** LABS section 72 already says the full engine exceeds the FM synth's budget. W1's subblock change may recover some; if W1 plus a more modest estimate still fails the budget, decide on a WASM voice before W3 so that the matrix is not rewritten twice. (Recommendation: do the subblock cut first and re-measure.)
2. **Third oscillator slot** (Serum 2, Vital have three) versus CPU. Could instead be a "sample oscillator" later.
3. **Numbering vocabulary:** keep "Mod envelope" as UI name for `mod_*` and call new ones "Envelope 3, Envelope 4", or rename the UI labels (labels are not IDs and can change; IDs cannot).
4. **Drag chips live in the instrument face only, or in the desk-wide wiring mode too?** Recommendation: face first, wiring mode picks them up through the parameter list.
5. **Aux source semantics:** multiply (Serum's behaviour as described: an aux source scales a route's amount) versus add. Recommendation: multiply, labelled "Scaled by".
6. **Should a drawn LFO shape be a library asset** shared with the patch bay painted shapes (one editor, two uses), or private to the node? Recommendation: library asset referenced from node `data`, since it gives the bay "shape as LFO" for free.
7. **MPE:** out of scope until the user says they use an MPE controller (DIRECTIONAL value: low).

## 11. Claims register (what to trust)

| Claim | Tag |
|---|---|
| Our matrix is per-voice, per-sample with 5 ms smoothing, 8 slots, 11 sources, 51 targets | ESTABLISHED (code and descriptor) |
| The bay evaluates at block edges (128 frames) | ESTABLISHED (`bay.ts`, `modulators.ts` comments) |
| Serum 2 has 10 LFOs, 4 envelopes, 8 macros, 3 oscillator slots with 5 engine types, two filters (series/parallel), 13 effects, released 2025-03-21 | ESTABLISHED (RouteNote, Synthtopia, Dubspot) |
| Serum LFO modes Trig/Env/Off, Rise, Smooth, Anchor, drag-and-drop, aux source, per-route curve, direction toggle | ESTABLISHED (tutorial pages) |
| Serum 1 has 4 LFOs, 4 macros, 3 envelopes, 10 effects | DIRECTIONAL (not re-verified this session) |
| Vital has 6 envelopes, 8 LFOs, 4 random sources (Perlin, Lorenz, S&H, sine interpolation), stereo-splittable LFOs, drag-and-drop with preview, audio-rate modulation, two filters, 8 to 9 effects | ESTABLISHED (vital.audio, Sonicstate, MusicTech, search results) |
| Vital warp counts (15 spectral, 6 wave) | DIRECTIONAL (one aggregator result) |
| Vital LFO "about 7 trigger modes" | DIRECTIONAL |
| Vital GPL-3.0 with the listed restrictions | ESTABLISHED (README) |
| CPU estimates in section 6.4 | DIRECTIONAL (to be measured by each lane) |
| Subblock interpolation is inaudible at 8 samples | DIRECTIONAL (audition to confirm) |
| The user's "filter linked to envelopes and LFOs" praise comes from the drag gesture plus visible ring plus filter display | DIRECTIONAL (interpretation) |
| Serum's exact EULA | NOT_ESTABLISHED |
| Serum manual wording (the manual URL returned 404) | NOT_ESTABLISHED; counts above come from reviews and tutorials |

## 12. Sources (accessed 2026-10-12)

- Xfer Records Serum manual page `xferrecords.com/serum_manual/`: HTTP 404, not used.
- Vital home page, https://vital.audio/ (features, tiers). Accessed 2026-10-12.
- Vital repository and licence, https://github.com/mtytel/vital (GPL-3.0, restrictions). Accessed 2026-10-12.
- Sonicstate, "Vital: a spectral warping wavetable synth", https://sonicstate.com/news/2020/11/10/vital-a-spectral-warping-wavetable-synth/ (LFO, envelopes, effects, drag-and-drop preview). Accessed 2026-10-12.
- MusicTech, "Serum 2 vs Vital: do you need to pay for pro-grade synthesis", https://musictech.com/reviews/software-instruments/serum-2-vs-vital-do-you-need-to-pay-for-pro-grade-synthesis/ (comparison). Accessed 2026-10-12.
- RouteNote, "Serum 2: everything you need to know", https://create.routenote.com/blog/serum-2-everything-you-need-to-know/ (specs, release date, price). Accessed 2026-10-12.
- Synthtopia, "Serum 2 gets massive update", https://synthtopia.com/content/2025/03/17/serum-2-gets-massive-update-and-its-free-for-existing-users (oscillator types, presets, wavetables). Accessed 2026-10-12.
- Dubspot, "Xfer Records releases Serum 2", https://blog.dubspot.com/xfer-records-releases-serum-2 (oscillators, filters, modulation, FX, arpeggiator). Accessed 2026-10-12.
- Cymatics, "Serum tutorial: 25 tips", https://cymatics.fm/blogs/production/serum-tutorial-25-tips (Alt+drag depth, direction toggle, LFO drawing, rise). Accessed 2026-10-12.
- Web search results on Serum LFO modes and matrix (Creativelive lessons, Sleepfreaks, Xfer forums, KVR), query "Serum manual LFO modes Trig Env Off ... mod matrix aux source curve drag drop". Accessed 2026-10-12.
- Web search results on Vital modulation (routenote.com review, forum.vital.audio threads), and the Vital forum thread https://forum.vital.audio/t/envelope-1-retriggers-all-lfos/14676 (LFO sync versus trigger, free-running limitation). Accessed 2026-10-12.
- Web search results on warp modes (KVR "Wavetable Manipulation Guide", Vital forum "Achieving Serum's Remap warp mode"). Accessed 2026-10-12.
- Our code and docs read: `CLAUDE.md`; `packages/synth/src/engine/wavetable.ts`, `wt.ts`, `modulators.ts`, `bay.ts`; `packages/synth/src/shape.ts`; `packages/synth/src/schema/bay.ts`; `apps/web/public/wam/wavetable/descriptor.json`; `packages/plugin-ui/src/instruments/wavetable/WavetableFace.tsx`; `packages/plugin-ui/src/kit/Knob.tsx`; `LABS.md` sections 72 and 86; `docs/synth/plans/wavetable-psyfx-2026-10-12.md`.
