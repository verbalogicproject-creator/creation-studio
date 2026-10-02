# The Wob: what the sound needs, what we have, what we lack (B14, 2026-10-02)

Method as for the Acid: reference, then honest gaps, then tasks. Research only: no code was changed, nothing was spent.
Companion: `docs/future/wob-synth-draft.md` (the user's decisions), insight T16, `docs/future/notes-for-future.md`.

## 0. What could not be verified (read this first)

- **Web access was shallow.** Five pages were opened (Csound formants, the PMC bandwidth review, the Monosounds Serum 2 tutorial, the Faust OTT pull request, the Vital filter guide). Everything else below marked "listed" came from search-result summaries only and was not opened.
- **No source says how fast a vowel glide may be and still read as a syllable.** I found diphthong studies (transition durations tested from 0 to 140 ms; stop transitions 10 to 50 ms) but did not open them. The claim "a syllable is 100 to 250 ms" is background knowledge, not researched. At 140 BPM a 1/16 is 107 ms and a 1/8 is 214 ms, so the user's pattern sits in speech range, but only the ear can confirm that a synthetic path of that length says "yo".
- **No documented internals for Serum, Massive or Omnisphere formant filters.** Vital's guide gives controls (X, Y, transpose, peak, spread, vowel sets AOIE and AIUO) but not the number of formants or the filter structure. Surge's vowel filter source was not read (GPL: it must stay read-only anyway).
- **The Peterson and Barney numbers** in the draft's research log come from recall of the table (the Praat manual page confirms the table exists and which data it holds; the original PDF at ling.upenn.edu was not opened). Re-check them before they go in a test. The Csound table (below) was read in full and is the safer source.
- **FM ratios and index for the "yoy" and "wub"**: only tutorial claims (one source with numbers, others by title). No paper. Treat them as starting points for the ear.
- **Open-source licences were not read from the repositories' LICENSE files.** Vital and Surge XT are described as GPL-3 by their own sites and search results; Helm (GPL-3) is from memory and not checked. The Faust library licence of `co.xfer_ott` and of the vowel data in `physmodels.lib` was not seen (the file headers must be read before use).
- **Phase and crossover practice for layered bass** comes from generic mixing and subwoofer pages (listed, not opened) plus the Faust OTT code (which states its crossover type). Nothing measured on synth layers.
- **Our own side:** I read the schema, validator, shape reader, the bay runtime (first 260 lines of 484), the descriptors and the DSP headers. I did not read `compile.ts`, `core.ts` or the page code in detail, and I did not run anything. Where a claim below says "not found" it means a grep and a read found nothing, not a proof.

Tag legend: **MEASURED** (paper or measured data), **MODEL** (a published implementation or a synth's documented method), **FOLKLORE** (tutorial or forum claim), **OURS** (my reasoning from our code, not sourced).

## Part A. What the sound needs

### A1. Vowel formants on a bass

| Vowel | Csound bass F1 / F2 / F3 (Hz) | Csound tenor F1 / F2 / F3 (Hz) |
|---|---|---|
| a | 600 / 1040 / 2250 | 650 / 1080 / 2650 |
| e | 400 / 1620 / 2400 | 400 / 1700 / 2600 |
| i (the "ee" of Y) | 250 / 1750 / 2600 | 290 / 1870 / 2800 |
| o | 400 / 750 / 2400 | 400 / 800 / 2600 |
| u (the "oo" of W) | 350 / 600 / 2400 | 350 / 600 / 2700 |

- **MODEL** Csound's table also gives levels and bandwidths. Bass: F1 bandwidth 40 to 60 Hz, F2 70 to 90, F3 100 to 110; F2 level is 7 to 30 dB under F1 (loudest drop for i and u, the closed vowels), F3 9 to 32 dB under. Tenor: F1 40 to 80, F2 60 to 90. https://csound.com/manual/misc/formants/
- **MODEL** Faust's own `physmodels.lib` carries the same data (alto, bass, countertenor, soprano, tenor; a e i o u) and a `vocalEffort` function that lifts the upper formants as the pitch rises. https://faustlibraries.grame.fr/libs/physmodels/ (listed, not opened)
- **MEASURED** Real adult bandwidths: B1 about 50 to 140 Hz, B2 62 to 149, B3 67 to 223; Q about 8 to 30; women wider than men. https://pmc.ncbi.nlm.nih.gov/articles/PMC6002811/ A bandwidth of 40 to 90 Hz at F1 and F2 therefore means Q 5 to 15 for a band-pass at 400 to 1000 Hz: narrow, which is what makes a bass "talk" and also what makes a swept filter need to be click-free.
- **MODEL** Hawks and Miller 1995 (abstract only): bandwidth is a regression on the centre frequency, with two coefficient sets below and above 500 Hz. Not needed for a first version; fixed bandwidths per vowel are enough.
- **MODEL** Vital's formant filter has transpose of -12 to +12 semitones, an X and a Y position between vowel sets (AOIE, AIUO), "peak" (resonance, 30 to 100 %) and "spread" (formants further apart or converging to one). That is the same shape as the Wob's knobs: transpose is "Mouth size" (both formants by the same ratio), spread is a second one worth having. https://davidmvogel.com/docs/Vital/UserGuide/Filters
- **What a bass designer changes (FOLKLORE):** the "WOW" and "TalkWah" style presets are used with the formant shifted, not at human values; resonance 20 to 40 % so the vowels stay defined; the growl sits between 150 Hz and 2 kHz. https://monosounds.studio/serum-2-dubstep-growls/ and https://gearspace.com/board/electronic-music-instruments-and-electronic-music-production/1144312-dubstep-growl-scream-monster-vowel-bass-fm.html (second listed only). Reading of it (OURS): the bass note's harmonics are 40 to 100 Hz apart, so F1 at 250 to 700 Hz lands on harmonics 3 to 15 and the vowel is carried by which harmonics are lifted; low formants (the "oo", F1 about 300, F2 about 600) can fall on only a few harmonics. The Wob needs the table in Hz, a global scale ("Mouth size") and a floor, and a source that is rich between 150 Hz and 3 kHz. Test it by ear on saw plus drive first.
- **How fast a glide reads as a syllable:** not found (section 0). Stop-like transitions are 10 to 50 ms and diphthong studies vary the transition up to 140 ms, which says: the first 10 to 50 ms of a path decide whether it sounds like "w" or "y" (a start letter), and the rest is the vowel. https://pmc.ncbi.nlm.nih.gov/articles/PMC2809691/ and https://pubmed.ncbi.nlm.nih.gov/8207141/ (both listed only). Design consequence (OURS): the start letter is a short, fast leg (about 10 to 40 ms) and must not scale with the step length; the vowel and ending scale with it.

### A2. Formant filter designs

- **MODEL** Parallel band-passes with a level per band are the standard cheap vocal model (Csound's table is built for it; Faust's `physmodels` and the STK voice use it). https://faustlibraries.grame.fr/libs/physmodels/ (listed)
- **MODEL** The STK `FormSwep` class is a two-pole resonator whose centre and radius sweep between targets; the STK `Moog` instrument runs two of them. Licence: STK is MIT-style, which our build already records as STK-4.3 (LABS §25). https://ccrma.stanford.edu/software/stk/classstk_1_1FormSwep.html (listed)
- **MODEL** Morphing "vowel" filters in Vital, Serum and Surge interpolate between stored vowels; Surge's vowel type is a formant bank in the GPL sst-filters library. Read-only for us. https://github.com/surge-synthesizer/surge/issues/2885 (listed)
- **FOLKLORE** Serum's formant filter types turn cutoff into a vowel selector. https://www.edmprod.com/serum-2-filters (listed)
- **OURS** For us: two parallel band-passes (F1, F2) plus a fixed or slow third (F3), built from the TPT state-variable stage we already have (`litesynth.dsp` has the band-pass output; the TPT stage is stable under fast sweeps and passes its gain, LABS §21 and §26). A comb or "vowel" comb filter is the wrong tool: a comb's peaks follow the pitch, a formant's do not. A morphing between two filters (crossfade) costs double and clicks less but gives no true glide. Cost is one TPT stage per formant (a Lite Synth voice with its two stages costs 1.36 % of a core).

### A3. The growl source

- **FOLKLORE** The source order in the draft (saw and pulse with drive, FM, wavetable, sample) matches the tutorials: the "talk" comes from the formant filter and the movement of a harmonically rich source; FM at 15 to 25 % gives rasp, past 40 % it turns metallic, with the modulator one octave under the carrier (ratio 1:2 or 2:1). https://monosounds.studio/serum-2-dubstep-growls/
- **FOLKLORE** "Sine FMing a sine at 2:1 with the amount automated" is the classic low-end movement. Whole-number ratios keep the sound locked to the sub's pitch (the draft's rule). https://gearspace.com/board/electronic-music-instruments-and-electronic-music-production/1144312-dubstep-growl-scream-monster-vowel-bass-fm.html (listed)
- **FOLKLORE** A wavetable position LFO plus overdrive 40 to 60 % is the Serum recipe. We have no wavetable (PC work, see section 4).
- **FOLKLORE** "Distortion needs harmonics to work on: a soft clip on a sine is not a growl." Sound built from stacked or FM oscillators first, distortion to push existing harmonics. Source: tutorial pages by title (kansamples.com and vi-control.net, listed, not opened). This agrees with the draft's order: distortion before the vowel filter (makes the harmonics the filter picks from) and a lighter one after.
- **MODEL** OTT-style multiband compression: three bands split by series fourth-order Linkwitz-Riley at 88.3 Hz and 2.5 kHz, per band an upward compressor (about 4:1) plus a downward limiter, thresholds near -23 dB, a "time" control for release. https://github.com/grame-cncm/faustlibraries/pull/257 (opened; whether it was merged and under which licence: not seen). Is it essential? **FOLKLORE:** producers use it on nearly every growl because it flattens the movement of the formant and brings the quiet parts up. **OURS:** it is a finishing, not a source; a first Wob sounds like a Wob without it, and its crossover at 88 Hz sits where our contract wants the sub untouched (see gap 9).

### A4. The low end

- **FOLKLORE** Keep everything under 100 to 150 Hz mono and unmoved, high-pass the growl at 120 to 150 Hz over a clean sine; layers that overlap in frequency sound phasey. https://monosounds.studio/serum-2-dubstep-growls/ ; https://www.weaponsounds.com/blogs/production-tips/mono-sub-stereo-body-bass-techno and https://paths.grasp.study/modules/84bfc7d4-73f4-4ab2-b62a-28ec51558f6a/lessons/89c5cd8a-4e16-471a-b6ff-d2af03f7f6cf (both listed only).
- **MODEL** The Faust OTT uses LR4 crossovers: the two halves sum with flat magnitude and a pure all-pass phase change, which is the textbook way to split without a hole at the crossover. For a sine sub that never passes the filter, the phase relation between the sub and the high-passed layers matters only for notes whose harmonics reach the crossover; there, test by polarity inversion (as one does with subwoofers: https://sonavyx.com/en/insights/subwoofer-alignment-demystified, listed). **OURS:** fix the crossover as one 4th-order high-pass on bass and mid, a constant of the module, and let the sub restart its phase at every note.
- **Why producers resample (FOLKLORE):** the moving filter, distortion and multiband produce a different sound each pass; bounce, then process the audio again (chop, pitch, a second formant). https://monosounds.studio/serum-2-dubstep-growls/ (resample at least twice). **OURS:** the studio has render and the Sample Synth, so a "bounce the Wob into a Sample Synth" step may be buildable from existing parts; I did not check that path in code.

### A5. The wobble

- **FOLKLORE** The main wobble is the half-note to quarter-note sync; inner syllables at 1/8; triplets at 1/4 for bounce; LFO shape mostly sine or triangle on the cutoff, square for "stepped" talk. https://monosounds.studio/serum-2-dubstep-growls/ and https://edmtemplates.net/blogs/edm-templates-blog/how-to-make-dubstep-growls-in-serum-2 (listed).
- **FOLKLORE** Restart the LFO on each note ("retrigger") for repeatable syllables, free-running for a drifting growl. The Lite Synth already has `lfo_retrig` and a note-value `lfo_sync` (0 free, 1/4, 1/4 dotted, 1/8, 1/8 dotted, 1/16, 1/16 dotted, 1/8 triplet, 1/4 triplet, 1/2, 1/16 triplet), so the idea exists in our code.
- **OURS** The user's pattern does not need an LFO: six 1/8 "wow", four 1/16 "yo", two 1/16 "yaw" a tone up, two 1/16 "wo" a tone down is sixteen notes with a syllable and a pitch each. Each syllable path restarts with its note (a note clock). The timbre layer (macros, shapes, LFOs) moves on top.

### A6. Open-source implementations worth reading

| What | Why | Licence | How we may use it |
|---|---|---|---|
| Vital (https://davidmvogel.com/docs/Vital/UserGuide/Filters) | Formant filter controls, wavetable and FM oscillator in one synth | GPL-3 by its project (not read from the repository) | Read only; do not copy |
| Surge XT (https://surge-synthesizer.github.io/) and its sst-filters library | Vowel filter, FM2 and FM3 oscillators, Formula LFOs | GPL-3 (stated on its site) | Read only |
| Csound formant table (https://csound.com/manual/misc/formants/) | The data above, with levels and bandwidths | Csound manual; the numbers are facts, but record the source | Use the numbers, cite |
| Faust `physmodels.lib` and `co.xfer_ott` | Vocal formant data; an OTT in Faust | Per-file declarations in faustlibraries (not read; most are STK-4.3 or LGPL) | Check the header before use; the OTT is a pull request, not seen merged |
| STK `FormSwep` and `Moog` (https://ccrma.stanford.edu/software/stk/classstk_1_1FormSwep.html) | A sweepable two-pole formant resonator in two lines of filter | STK licence (MIT-style, we record STK-4.3) | Permissive; fine to learn from and write our own |
| Helm | A free synth with FM and a sub (memory only) | GPL-3 (not checked) | Read only |

### A7. What people get wrong, ranked (all FOLKLORE, from tutorials; ranking is mine)

1. No clean sub under the growl, or a sub that moves with the wobble: huge in headphones, weightless on a club system.
2. Low end not mono, or layers overlapping in frequency: phase cancellation.
3. Distortion on a plain sine or after the vowel filter only: noise, not growl.
4. Everything loud before the mix (clipping channels): the uncontrolled distortion hides the sound design.
5. Too much formant resonance: the vowels sound like a whistle; 20 to 40 % is the usual range.
6. Not resampling or not settling the movement: the patch sounds good once and changes on every note.
Sources: https://kansamples.com/blogs/learn/sound-design-dnb-dubstep , https://vi-control.net/community/threads/dubstep-bass-sound-design-principles.134888/page-2 , https://edmtemplates.net/blogs/edm-templates-blog/how-to-mix-a-dubstep-drop (all listed, summaries only).

## Part B. What we have and lack

Facts from our code (master merged into this branch): `packages/synth/src/schema/{bay,song,patch,sound,module}.ts`, `shape.ts`, `validate.ts`, `engine/bay.ts`, `apps/web/public/wam/*/descriptor.json`, `packages/synth-dsp/dsp/{litesynth,psybass,acid,comp}.dsp`, `LABS.md` §25 to §28.

| Needed for the Wob | What we have (file, module, parameter) | Gap | Size | Who |
|---|---|---|---|---|
| Growl source with whole-number FM, locked to the sub | Lite Synth (`litesynth.dsp`): two oscillators (saw, pulse, others via `osc1_wave`, `osc2_wave`), `osc2_octave` -2..2, `osc2_detune`, `sub`. Psy Bass: saw/pulse (`wave`), `sub`, `drive`. Acid: being rebuilt, not touched | No FM and no wavetable. The ratio of osc2 is octaves only, not 1:2, 3:2, 1:3 | medium (2 to 4 operators, one carrier locked to the sub's frequency) | Worker A |
| Two or three parallel formants, glide-able, scaled by "Mouth size" | A TPT state-variable stage with a band-pass output exists in `litesynth.dsp` (`stage`, 2 per voice), a low-pass in `psybass.dsp`; `reso` mapping and `resoComp` solved the level problem for a low-pass | No formant filter, no vowel table, no mouth scale, no formant level or bandwidth parameters | medium | Worker A |
| Syllable as a painted path (y = F1, z = F2) on the note clock | `schema/bay.ts`: `ShapeLayer` has `points` (y) and `z`; `Shape.clock` is `song` (loop or once) or `note` (every note of a channel restarts it); `shape.ts` `layerValue`; `engine/bay.ts`: shapes run per voice for voiced Faust instruments (`ShapePlan.voices`, `voiceOut`), evaluated at block edges (128 frames, under 3 ms), the converter maps 0..1 to each target's own range per cable | Works for ONE syllable shape per instrument (one note-clock shape fires on every note). The draft's three-letter picker has nothing that writes a path; the vowel table has no home | small to medium for the generator (a pure function `syllable(start, vowel, ending) -> ShapeLayer`), the table as data | Worker B (picker), coordinator or Worker A (table in `packages/synth`, a new file, not schema) |
| A different syllable per note ("lane + note override") | `Note` (`schema/song.ts`): pitch, start, duration, velocity, `slide`, `accent`, `sourceSpan`, `expressionRef`. Cable sources from notes: `velocity`, `pitch`, `accent`, `accent_build` | A cable cannot address a per-note syllable: there is no note field for it and no note source that selects among shapes. Stuffing it into `velocity` or `accent` would corrupt those | small schema (`Note.syllable?: Id or index`), medium engine (a note source `syllable`, per voice, as `velocity` and `pitch` already are), medium page | coordinator (schema), Worker A (engine, module), Worker B (roll) |
| A lane type for syllables, with an editor | Lanes hold blocks of patterns (`Lane`, `Block`); patterns are `midi`, `audio`, `automation` | **OURS:** no new lane type is needed. The user's example is sixteen notes, each with a syllable and a pitch (a tone up, a tone down = pitch). A normal MIDI pattern with `Note.syllable` is the "wob lane"; the playlist, the roll and the 1/12 grid are reused. What is new is the roll's way of showing and editing the letters on a note | medium (roll: letter on the note, a picker, colours, copy with the note) | Worker B |
| Tempo-synced rate per step | Note start and duration are beats (1/960 grid), triplets exist; the Psy Bass `sync` ties its envelope to a 1/16 (`15000 / bpm` ms); Lite Synth `lfo_sync` has 11 note values; `bpm` reaches modules as a host-written parameter | A syllable should last the note: the module is told the note-on but not the note's duration (the Psy Bass cuts at a fixed step instead). Without the duration the vowel and ending cannot stretch to the step | small to medium (send the duration, or a step length, with the note-on; or the syllable restarts by its own beats and the next note cuts it) | Worker A |
| Three layers in one module: sub (mono sine, phase restart per note), bass (growl + vowel), mid (wider, distortable); fixed crossover at about 100 Hz | One-voice precedent: Acid (`voices 1`), Lite Synth has 6 voices with a `sub` mix | No module with three internal layers, a crossover, a mono-below-150 rule, mono voice with glide and legato (`slide` flag exists in `Note`, Psy Bass has hardware-style legato, LABS §26) | large (the module) | Worker A |
| Ports no cable can reach (the sub, the crossover) | `ParamSpec.automatable` exists in `schema/module.ts` but nothing reads it (grep of `packages/synth/src`); `layouts.ts` skips `gate`, `gain`, `freq`, `bpm`, `retrig`, `song_time` by name and `hidden` by flag (page only). `validate.ts` rules today: references exist, no self-target, no cycles among controls and macros, shapes inside their length; a target is only a `param: string` with no descriptor lookup (`validateSong` has no module descriptors) | A cable written as JSON or sent by MCP can target any parameter of the instrument, including a hidden one; the draft's "not switchable" is not enforced anywhere. Strongest option: the module exposes no parameter for what must not move (fixed crossover, sub phase are constants in the DSP; only a sub level exists). Next: a descriptor flag (`cable: false`) read by the compiler (the cable is skipped) and by `validateSong` (a clear error) | small to medium | coordinator (`validate.ts`, descriptor flag), Worker A (compiler, module), Worker B (panel hides it) |
| Distortion before and after the vowel filter | Psy Bass `drive` and Acid `drive` (cubic soft clip, exactly bypassed at 0, level normalised: `acid.dsp` lines 158 to 162); Worker A is adding more kinds to the Acid | Each module carries its own copy; there is no shared Faust include for distortion in `packages/synth-dsp/dsp` (all `.dsp` files are single files). A second drive stage after the formant, different kinds, is new | small to medium once Worker A's kinds exist (extract to an include or copy) | Worker A |
| Multiband (OTT-style) | `comp.dsp`: one band, soft knee, 0.54 % of a core. The EQ is three parallel bands (`eq3`) | No crossover, no upward compression, no multiband. **Contract risk:** a channel insert after the Wob sees the sub too; an OTT with a band at 88 Hz would pump it. Multiband must live inside the module on the bass and mid layers only, or run with its low band at depth 0 | medium (LR4 crossovers plus three compressors; the Faust OTT pull request is a model, licence unchecked) | Worker A |
| The mouth pad (XY) carried by a Sound | `SurfaceControl` type `xy` has `value` and `value2`; `Sound` carries `macros` and `connections` (macro sources to the track's targets) but no surface controls (`schema/sound.ts`) | A Wob Sound can ship two macros (mouth x and mouth y), the macro cables and the macro names, but not the pad: the user adds an XY pad by hand. A schema field `Sound.surface?` fixes it; a smaller helper "make a pad for these two macros" does not touch schema | small (schema field) or small (page helper) | coordinator (schema) or Worker B (helper) |
| CPU budget for three layers on the phone | Measured per voice in the descriptors (not to be pinned): Psy Bass 0.96 %, Lite Synth 1.36 %, Acid 1.62 % of one core; comp 0.54 %, a typical Lite song 9.4 % (LABS §27) | **OURS, rough:** one mono Wob voice with a sub, an FM pair, three band-passes, two drives and a mid layer is probably 2 to 3 times an Acid voice (3 to 5 %), plus 2 % for an in-module multiband. Fits the phone for a single bass; it must be measured when built | none now; measure at the end of each step | Worker A |
| Tests from the draft (sub purity, nothing under the crossover from the bass layer, mono under 150 Hz, formants within 5 % of the table, Mouth size ratio, rates at 140 BPM, click-free change, determinism across chunk sizes, cost) | Golden and chunk-size tests exist for the other modules (LABS §26, §28); `packages/analysis` has DSP | The formant check needs a source whose spectrum shows the filter (a pulse train at a low frequency, or noise), not the growl itself; a measuring helper for "level under X Hz" and "L minus R under 150 Hz" is not known to exist | small to medium | Worker A, with the coordinator's list |

## The ten things we are missing, ranked

1. **The Wob module itself** (three layers, fixed crossover, mono voice with legato). Large, Worker A. Everything else serves it.
2. **A two-formant (plus fixed third) filter** with a vowel table, Mouth size and glide-able F1 and F2. Medium, Worker A. It also works as an effect on the Lite Synth today.
3. **FM growl source with whole-number ratios locked to the sub.** Medium, Worker A (the same FM that notes-for-future plans).
4. **Un-cablable ports and the contract enforced** (no parameter for the crossover, a descriptor flag for the sub, a validator rule). Small to medium, coordinator and Worker A.
5. **A syllable on each note** (`Note.syllable`, a note source, the module reads it). Small schema, medium engine, coordinator then Worker A.
6. **The syllable generator and the three-letter picker** (start x vowel x ending to a path), plus the vowel table. Small to medium, Worker B (table with the coordinator).
7. **The roll shows and edits letters on notes** (the wob "lane" is a MIDI pattern). Medium, Worker B.
8. **The note's length reaches the module** so the vowel and ending stretch to the step, while the start letter stays short. Small to medium, Worker A.
9. **Distortion kinds as a shared piece, before and after the vowel filter, and a sub-safe multiband** inside the module. Medium, Worker A, after the Acid work.
10. **Sound carries the mouth pad and its macros** (and the measuring helpers for the contract tests). Small, coordinator (schema) and Worker B.

Not on the list on purpose: wavetables (PC), a sample growl source (PC), a bounce-and-resample path (probably buildable from render plus the Sample Synth; verify later).

## Proposed build order (each step is audible)

Phone, now:
1. **Vowel filter as an effect** (Worker A, one new Faust module, band-passes in parallel, vowel table, Mouth size). Audible today: put it on a Lite Synth bass, cable a painted shape layer (y to F1, z to F2) on a song loop. The bass talks "oo-ee". This tests the table, the Q, the click-free sweep, and the cables, with no schema change.
2. **Syllable generator and picker** (Worker B): the three letters write a shape layer; a note-clock shape on the channel gives one syllable per note. Audible: a "yoy" bass line, the same syllable on every note.
3. **Wob module v0** (Worker A): sub plus a growl from saw or pulse, crossover fixed, mono, legato, the formant filter inside, one drive. The contract tests (sub purity, mono, crossover, determinism) go in here, not later. The un-cablable sub goes in here too (coordinator).
4. **FM growl** (Worker A): two operators, whole-number ratios, locked to the sub. Audible: the rasp and the "yoy" bite before any formant. This is also the first step of the notes-for-future FM synth, built once.
5. **Per-note syllable** (coordinator schema, Worker A engine, Worker B roll): the user's own pattern (6 x "wow", 4 x "yo", 2 x "yaw", 2 x "wo") plays. The note length reaches the module.
6. **Distortion kinds and an in-module multiband, the Wob Sound with its macros and mouth pad** (Worker A, Worker B, coordinator). Audible: the finished sound.

Wait for the PC: wavetable source (position sweeps), the sample growl source, comparison against Serum and Vital presets by ear, heavy measurement (spectra, CPU under load), and the resample workflow.

## Open questions for the user (by ear or by choice)

1. **Which vowel table first: the Csound bass table or the tenor table?** Bass F1 values are a little lower (i: 250 vs 290, a: 600 vs 650). Answer by ear when step 1 plays both on the same bass line, or say "bass".
2. **Should the start letter stay fast (about 10 to 40 ms) whatever the step length, while the vowel stretches?** Or should the whole syllable scale with the step (a 1/8 "yo" sounds like a 1/16 "yo" slowed down)? Ear, in step 2.
3. **Glide between formants: straight in Hz, or straight in pitch (octaves)?** Ear again; pitch-straight is usually smoother on the way down.
4. **Where does a letter live: on the note (the syllable is part of the note, shown in the roll) or in a separate wob lane beside the notes?** I recommend on the note, because your example is notes with pitches and it reuses the playlist and the roll. Choice.
5. **Multiband inside the module (protects the sub, fixed) or as an ordinary insert that you can place anywhere (more freedom, can pump the sub)?** Choice. I recommend inside, with the insert version later as an advanced option.
6. **First growl: build the two-operator FM on the phone now, or wait for the PC and wavetables?** The FM is small and is planned anyway; the wavetable is not. Choice.
