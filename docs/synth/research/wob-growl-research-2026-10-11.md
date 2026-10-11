# Growl and wobble bass: what makes it, what we lack, what we may ship (2026-10-11)

Research by a read-only Claude agent for the coordinator. It builds on `docs/future/wob-synth-draft.md` (the approved Wob plan) and `wob-gap-report-2026-10-02.md`. Unverified points are listed at the end.

## Bottom line

A wavetable oscillator alone does not make the wob. The sound is a chain:
1. a rich source, moved by a modulator;
2. distortion;
3. the vowel filter;
4. OTT (multiband up/down compression);
5. resampling.

All of it sits over a clean mono sub.

We already have the vowel side: Vowel, syllable shapes, synced LFOs, and the FM source. The gaps are:
- a distortion suite;
- multiband OTT;
- a wavetable oscillator;
- a note envelope;
- a resample path.

Make the wavetables ourselves with a script. Of the outside sources, only AKWF has a licence confirmed for shipping.

## How modern growls are made

- **Wavetable position:** swept by an LFO or envelope.
- **Warp/FM:** from a second oscillator. A ratio of 1:2 or 2:1 gives rasp at 15–25 % depth and turns metallic past about 40 % (tutorial lore).
- **The talk:** a band-pass, formant or comb filter moved by a synced LFO at 1/4–1/32, with the rate switched per beat. Riddim uses a plain saw or square, 1/8 and triplet rates, and heavy OTT.
- **Chain:** distortion, formant, OTT, EQ. Then **resample**: bounce, pitch, stretch, distort again, repeat.
- **Low end:** unison and width on the mid layer only; everything below about 100–120 Hz is a mono sine.
- **Pitch envelope:** a "zap" of 12–24 semitones down over about 30–80 ms at note start.

## Formants (Hz; Peterson & Barney male / Csound bass, the latter in `packages/synth/src/vowels.ts`)

| Vowel | F1 | F2 | F3 |
|---|---|---|---|
| ah | 730 / 600 | 1090 / 1040 | 2440 / 2250 |
| eh | 530 / 400 | 1840 / 1620 | 2480 / 2400 |
| ee | 270 / 250 | 2290 / 1750 | 3010 / 2600 |
| oh | 570 / 400 | 840 / 750 | 2410 / 2400 |
| oo | 300 / 350 | 870 / 600 | 2240 / 2400 |

## Words as vowel paths (one LFO cycle or one note = one word)

| Word | Path | Timing |
|---|---|---|
| wow | oo → ah → oo | about 15 % in oo, a fast open, ah held to about 60 %, then close |
| yay | ee → eh → ee | the ee start is short (about 25 ms); the tail rises back to ee |
| yow | ee → ah → oo | ee short, ah in the middle, oo on the last third |
| wew | oo → eh → oo | like wow, but F2 jumps high |
| wa / ya | oo → ah / ee → ah | the open vowel holds to the end |

Rules:
- Use an asymmetric curve: a quick attack into the vowel, a slower release. A sine LFO says "wah", not "wow".
- Move F1 and F2 together; "w" versus "y" is mostly F2.

## Wavetables and presets: licences

| Source | Licence | Ship? |
|---|---|---|
| AKWF (Adventure Kid) | **CC0** (adventurekid.se) | Yes. These are single cycles: stack them into tables with a script and credit them |
| Vital factory content | Code GPL-3; presets prohibit redistribution; trademark | No |
| Surge XT `wavetables_3rdparty` | Repo GPL-3; no per-folder licences found | No (GPL or unclear) |
| WaveEdit Online banks | Said to be CC0; site down | Not until confirmed |
| Galbanum | Commercial | No |
| BVKER, Psymbionic and other "free" packs | No open licence | Only as the user's own imports, never shipped |

**Format:** a WAV of concatenated 2048-sample frames, with a `clm ` chunk (for example `<!>2048 01000000 wavetable (www.xferrecords.com)`). Vital also uses 2048-sample frames. okwt (MIT) parses the chunk.

**Safer path:**
- Our own generator script (additive, formant-shaped, FM-derived, PWM, folded tables), under our licence.
- An importer for the user's own Serum tables, recorded as "user-owned".
- Do not use Faust `compressors.lib` (marked GPL-3.0-only); write OTT from LR4 crossovers ourselves.

## Gaps

| Need | Exists / planned | Build | Cost | CPU risk |
|---|---|---|---|---|
| Wavetable oscillator | None (INV-033) | Mip-mapped tables; position; warp (bend, sync, FM-from-B); unison 1–7 on the mid layer only | L | High with unison |
| Distortion suite | Acid's four types; Pro Filter drive; Stage C `style` | A "Grind" insert: soft, hard, fold, bitcrush, rectify, pre/post tone, 2× oversampled; shares code with Acid | M | Medium |
| OTT / multiband | Single-band `comp`; Squash planned inside the Wob | 3-band LR4 up/down compressor, also a bus insert | M | Medium–high |
| Formant filter | Vowel exists; Formant mode in Stage B+ | Formant shift and per-formant gain | S | Low |
| Synced LFO | No 1/32, 1/1 or custom curve | Add 1/32 and 1/1; check that `sync` takes a cable | S | None |
| Note envelope | `retrig`, note-clock shapes | Stage C note ADSR | S | None |
| Mono sub | Sub ports, no crossover | Wob layer / "Keep lows" | S–M | Low |
| Resample | Sample Synth plus offline render | "Bounce selection to sample", then slice | M | None |
| Audio-rate FM | FM synth | Wob FM pair locked to the sub | M | Medium |
| Comb | Stage B+ | Delay follows note pitch | S | Low |
| Growl Sounds | None | 6–10 Sounds with Growl, Bite and Mouth macros | S | None |

## What the Pro Filter can do for vowels

- **Stage B+ Formant mode** sweeps a→e→i→o→u on one port. On that fixed axis, "wow" passes through e, i and o.
- **The A→B morph pair** fixes that: set A = u, B = a, and the morph port says "wow" cleanly. Likewise "yay" is i/e and "wew" is u/e. "Yow" needs three vowels: either re-set A/B per note, or use the Vowel module's two-axis syllable shape.
- **Rhythm:** a synced LFO at 1/8 or 1/8 triplet with `retrig`, or a note-clock shape (one word per note).
- **Stage C:**
  - the note ADSR gives accent-driven openings;
  - the transient trigger restarts shapes on the kick or snare;
  - the "Talk" recipe writes the shape and its cables in one click;
  - drive `style` before the formant keeps it readable.

**Where it falls short:**
- one vowel axis, not independent F1/F2;
- no formant shift ("Mouth size") separate from the vowel;
- no 3–5 formant bank with per-formant gain;
- comb and formant cannot run at once;
- no consonants.

The Vowel module (F1, F2, mouth) is the better talker today; the Wob carries the full version.

## Unverified

- the WaveEdit Online CC0 claim;
- Surge third-party per-folder licences;
- all CPU estimates;
- the tutorial percentages;
- whether `sync` can take a cable;
- the Peterson & Barney values (from the 2026-10-02 draft and memory).

## Sources

- https://www.adventurekid.se/akrt/waveforms/adventure-kid-waveforms/
- https://github.com/mtytel/vital
- https://github.com/surge-synthesizer/surge
- https://github.com/AndrewBelt/WaveEdit
- https://rekkerd.org/galbanum-architecture-waveforms-2010-collection-of-over-25000-wavetables/
- https://www.kvraudio.com/forum/viewtopic.php?p=7266111
- https://github.com/drzhnn/okwt
- https://github.com/grame-cncm/faustlibraries
- https://www.adsrsounds.com/serum-tutorials/making-a-skrillex-growl-in-serum/
- https://bassgorilla.com/serum-tutorial-super-growl-bass-in-ableton-live/
- https://blog.waproduction.com/how-to-create-virtual-riot-bass
- https://sonicstate.com/news/2020/04/06/100-free-serum-wavetables/
- https://csound.com/manual/misc/formants/
