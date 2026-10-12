# Free wavetables and licence-safe FX DSP (research of 2026-10-12, read-only web; every source checked that day)

## Wavetables

**What may ship in the product:**
- **AKWF-FREE**: CC0. About 4,300 single cycles of 600 samples; we resample them and stack them into 2048-sample tables ourselves. https://github.com/KristofferKarlAxelEkstrand/AKWF-FREE
- **Tables we generate in code.**
- **Kimura Taro Free Wavetables** (about 1,600 tables, 2048 samples): **only after** the creator confirms CC0 in writing, or a licence file in the download says so. The creator's own pages state no licence; CC0 is claimed only by a third party (atsushieno/open-vital-resources). https://kimurataro.com/products/wt-free/

**Fine in the user's music, never shipped:** offered as **in-place import** of the user's own downloaded files, indexed like sample packs.

| Pack | Terms | Psy fit |
|---|---|---|
| FM Legacy Collection, Mayer EMI (128 tables, 2048 samples) | "commercial releases … No attribution required. You may not resell the wavetable files or repackage them" | FM bells, metallic |
| BVKER 100 Free Serum Wavetables | Not stated | Growls, FM, hyper: the best psy fit |
| KRC Mathwaves (wavetables.lol) | Not stated | Mathematical, digital |
| Chiqui-Audio free Vital soundset (254 tables) | "100% royalty free" | General |
| Psymbionic Shapeshifter | Not stated (behind an email sign-up) | Eurorack digital |
| The user's own Vital and Serum folders | Vital EULA: usable in music, no redistribution; Serum factory tables are proprietary (flagged in the `clm ` chunk) | — |

**Never:**
- Surge XT tables: the repo is GPL-3 with no separate content licence.
- Galbanum: paid, and redistribution needs their licence.

**The format:**
- Serum's `clm ` chunk is `<!>2048 01000000 wavetable (www.xferrecords.com)`.
- The first flag is the interpolation type; the second is "Serum Factory WT".
- A file holds up to 256 frames of 2048 samples.
- The importer reads `clm ` and falls back to 2048 samples per frame.

## Faust library licences (grame-cncm/faustlibraries master, checked 2026-10-12)

- **Libraries checked:** `filters`, `misceffects`, `phaflangers`, `vaeffects` and `oscillators`.
  - Per function: 159 STK-4.3 (MIT-style), 43 MIT, 3 LGPL with the Faust exception, 1 BSD-3, 1 ISC.
  - **No GPL** in these five.
- **GPL-3.0-only exists in:**
  - `reverbs.lib`: `vital_rev` and `kb_rom_rev1`;
  - most of `compressors.lib`.
  - Never use these.
- **Safe to use** (STK, MIT, or LGPL with the exception: the compiled output is ours):
  - `pf.phaser2_*`, `pf.flanger_*`, `ve.mxrPhase90`;
  - `fi.allpassn*`, the comb filters, `fi.hilbert`;
  - `fi.svf`, `fi.SVFTPT`;
  - `ve.moogLadder`, `diodeLadder`, `korg35LPF`, `oberheim*`, `sallenKey*`;
  - `pm.formant*`;
  - the reverbs other than the two GPL ones.

## What to write ourselves

| What | How |
|---|---|
| **Through-zero flanger** | Two delay lines, one fixed and one swept across it; negative feedback for cancellation |
| **Juno-style chorus** | BBD-like modulated delays, a triangle LFO, anti-phase L/R; mode I+II at about 1 Hz |
| **Frequency shifter** | An analytic signal (polyphase-IIR Hilbert) times a quadrature oscillator. Permissive reference: HIIR by Laurent de Soras (WTFPL) |
| **The mip-mapped wavetable oscillator** | Per-octave FFT band-limiting, Hermite within a frame, linear between frames, 2× oversampling for warps. Warps: bend (phase remap), sync, FM, PWM (squeeze), mirror (fold) |

- **Do not read Vital or Surge source (GPL) while writing these.**
- **Permissive code to crib from:** DaisySP (MIT) and HIIR (WTFPL).
- The EarLevel wavetable articles are for the concepts only (no licence on their code).
