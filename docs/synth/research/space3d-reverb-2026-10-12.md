# Space 3D: a professional 3D spatial reverb (research of 2026-10-12, Sonnet, read-only web)

**Unverified items:** items marked [unverified] come from background knowledge, not a source checked in the session. Confirm them before relying on them, and never use them for a licence decision.

## The algorithms to build on

- **The late tail: a feedback delay network (Jot and Chaigne, AES 90, 1991).** A shelving or lowpass absorption filter after each line, its gain set by the line's length, gives a per-band RT60.
  - Schlecht and Habets: time-varying feedback matrices remove modal ringing; delay feedback matrices give density (WASPAA 2019); scattering FDNs.
  - Velvet noise at the input and output raises echo density with half the lines (DAFx).
- **Plate: Dattorro, "Effect Design Part 1", JAES 1997.** A figure-8 tank of modulated allpasses after input diffusers.
- **Early reflections: the image-source method (Allen and Berkley, JASA 1979)** for a shoebox room: a delay per image, 1/r gain and per-wall absorption.
- **What sounds "pro":**
  - smooth delay modulation (no chorusing);
  - per-band decay with a crossover;
  - input diffusion;
  - decorrelated stereo taps (left and right fed from different lines);
  - pre-delay and early reflections;
  - low and high cuts in the wet path;
  - no zipper noise.
  - Read Costello's Valhalla "Getting started with reverb design" Parts 1–4 directly.
- **Shimmer, freeze and ducking** [unverified]:
  - shimmer: a pitch shifter in the feedback path, with a gain below 1 and a lowpass;
  - freeze: loop gain 1 and the input muted;
  - ducking: a sidechain envelope on the wet level.

## 3D

- **Encoding:**
  - early reflections encoded by direction into first-order (or second-order) Ambisonics;
  - the late field as decorrelated diffuse channels (4 or 9), or FDN taps with fixed directions;
  - `zita_rev1_ambi` (Faust, STK) shows an Ambisonic output pattern.
- **Stereo decode:**
  - a virtual microphone pair, plus M/S width;
  - the lows kept mono below about 150 Hz (the kick and bass stay centred);
  - "height" in stereo is a perceptual trick (spectral tilt, a 6–8 kHz cue). True height exists only in binaural.
- **Binaural:** decode to 8–12 virtual speakers and convolve with HRIRs, using partitioned FFT with 128–256 taps. About a few % of a core [unverified], to benchmark.
- **HRTF data:**

| Dataset | Licence | Use |
|---|---|---|
| SADIE II | Apache-2.0 (confirm on the Zenodo record); Resonance Audio ships it | Yes, after a re-read |
| HUTUBS | CC BY 4.0 | Yes, with attribution |
| CIPIC, MIT KEMAR, ARI | Not established | Not until their licence texts are read |

- **Bake the chosen HRIRs** into a small table at build time; no C library is needed. libmysofa (BSD-3) could read SOFA files if ever wanted.

## The licences

| Status | Items |
|---|---|
| **Safe to use** | Faust `jpverb`, `greyhole`, `valhallaSupermassive` (MIT); `jcrev`, `satrev`, `fdnrev0`, `zita_rev1_*`, `dattorro_rev` (STK-4.3, keep the notice); CloudSeed (MIT: verify its LICENSE file); DaisySP (MIT); Airwindows (MIT); Resonance Audio and Steam Audio (Apache-2.0); the SAF core (ISC); libmysofa (BSD-3) |
| **Learn only** (GPL or LGPL: read, never port) | IEM Plug-in Suite (FdnReverb, RoomEncoder: GPLv3; the reference design for this); Dragonfly Reverb (GPL-3); Surge XT (GPL-2+); Faust `vital_rev` and `kb_rom_rev1` (GPL-3.0-only); DaisySP-LGPL `reverbsc` (Csound-derived) |
| **Avoid until checked** | SPARTA; SAF's optional modules (GPLv2); Faust `springreverb` (no licence stated); Omnitone; Signalsmith's article code |
| **Closed, listen only** | Valhalla, FabFilter Pro-R, Liquidsonics, Eventide, dearVR, Waves Nx, Spat |

## The recommended architecture

**The blocks, in signal order:**
1. **Input:** HP and LP, pre-delay (0–500 ms, syncable), duck.
2. **Early reflections in TypeScript:** an image-source shoebox (width, depth, height, per-wall absorption, listener and source positions), order 2–3. Taps (delay, gain, direction) are recomputed only when a parameter moves, and smoothed.
3. **Diffusion:** 4 lightly modulated input allpasses.
4. **The FDN tail:** 16 lines (8 in a light mode), Householder or Hadamard mixing, mutually prime lengths scaled by size, per-line shelving absorption (a per-band RT60 with a crossover), slow random delay modulation, an optional velvet-noise input.
5. **Shimmer and freeze.**
6. **The spatial output:** directional ER encoding plus the diffuse tail, then the stereo decode (virtual mics, width, height tilt, mono lows), or binaural (virtual speakers with baked SADIE II or HUTUBS HRIRs).

**Parameters:**

| Parameter | Range |
|---|---|
| Pre-delay | 0–500 ms |
| Room width / depth / height | 2–80 m / 2–30 m / 2–40 m |
| Decay | 0.2–30 s, plus freeze |
| Low and high decay multipliers | 0.25–2× |
| Crossover | 200–4000 Hz |
| Wall absorption | per wall |
| Diffusion | 0–100 % |
| Modulation depth and rate | 0.05–3 Hz |
| ER level, tail level, ER-to-tail balance | — |
| Listener X / Y / Z | inside the room |
| Width | 0–200 % |
| Height | ±100 % |
| Shimmer amount and interval | ±12 semitones, or octave/fifth |
| Duck amount and release | — |
| Mix | 0–100 % |
| Output | stereo or binaural |

**The split:**
- **Faust:** the FDN, the diffusers, the decay filters, the duck and shimmer's non-FFT parts.
- **TypeScript / WASM:** the image-source maths, the partitioned-FFT binaural, and any phase-vocoder pitch shift.

**The staged build (CPU targets are estimates, to be measured in phone units by the project rule):**

| Stage | What | Target |
|---|---|---|
| Spike | `jpverb` and `greyhole` (MIT) through our pipeline as a baseline | under 2 % |
| MVP | our 8-line FDN, per-band decay, modulation, diffusers, pre-delay, width, freeze | under 3 % |
| 3D | ER engine, directional encoding, 16 lines, stereo decode with height and width | under 6 % |
| Binaural | baked HRIRs and the virtual-speaker decode; the HRTF licence re-read | under 8 % |

## Sources (checked 2026-10-12)

- AES 5663 (Jot)
- the CCRMA RealSimple FDN pages
- FAU publications 212195437 and 331845291 (Schlecht)
- AudioLabs WASPAA 2019 DFM-FDN
- DAFx velvet noise
- Dattorro PDF (CCRMA)
- the Valhalla reverb design series
- Allen and Berkley (JASA 1979)
- grame-cncm/faustlibraries `reverbs.lib`
- the repos named above (IEM, SAF, Resonance Audio, Steam Audio, libmysofa, CloudSeed, DaisySP, Airwindows, Dragonfly, Surge)
- the SADIE II Zenodo record, and HUTUBS at TU Berlin
