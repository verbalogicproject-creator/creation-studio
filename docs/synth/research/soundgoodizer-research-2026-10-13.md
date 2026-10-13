# A Soundgoodizer-like master plugin: research (Sonnet, 2026-10-13)

The user asked for this on 2026-10-13: "Soundgoodizer by Image-Line… presets for their Maximus maximizer. On the master, tuned a bit, the whole song's sound 'pops out'. Research it and find any similar open source we can use to build our own."

Method: read-only on the repo; web sources fetched on 2026-10-13. **UNVERIFIED** marks anything not confirmed. Image-Line names are used here only to describe behaviour; our module never uses them.

## 1. Soundgoodizer and Maximus

### Soundgoodizer
- **What it is:** a stereo "maximizer-enhancer" built on the Maximus engine, credited to Didier Dambrin.
- **Controls:** one big knob (0 % "bad" to 100 % "good") and four modes, A to D. Each mode loads a hand-made Maximus preset.
- **What the knob does:** it drives Maximus's **LMH MIX**, the balance between the input and the summed Low, Mid and High compressor outputs. So it is a **parallel dry/wet blend** of a fixed multiband compressor, with saturation and stereo shaping. It is not a gain-riding macro. Sources: the manual and slooply.
- **What the modes do:** Image-Line doesn't describe the modes. The only description is third-party (slooply):

  | Mode | Description |
  |---|---|
  | A | Lows down; mids and highs up, highs most; saturation and compression on lows and highs; lows to mono; mids slightly wider. Suits kick, 808 and sub |
  | B | Mostly saturation (described as extreme in lows and highs) and stereo, little compression. Suits synths |
  | C | Compression on all bands; all much louder, mids most |
  | D | Essentially a compressor into a master limiter; no stereo or saturation |

  A hotter input means more saturation and compression.
- **No published measurements:** there is no null test, frequency-response analysis or parameter dump of the four presets. Exact thresholds, ratios, times and saturation are **UNVERIFIED**. The only real reference is the user opening Maximus presets A to D in their own FL Studio and reading the settings, for reference by ear only.

### Maximus (manual: Maximus.htm, Maximus_Controls.htm)
- **Purpose:** the last effect on the master: compressor, limiter, gate, expander, ducker and de-esser in one.
- **Bands:** three bands (Low, Mid, High) plus a **Master** stage on the sum, so four compressor/limiters. The crossover is set by the LOW and HIGH knobs, 12 or 24 dB/oct. IIR is the default; a linear-phase option adds about 2 ms.
- **Per band:** PRE gain into compression and POST makeup.
- **Envelope:** a drawn input-to-output curve, with no threshold knob. Controls are ATT, CURVE (1 to 8), REL (accelerating), REL2 (decelerating) and SUSTAIN (RMS window 0 to 1000 ms). Detection is PEAK or RMS.
- **Look-ahead:** LMH DEL delays all bands together. Master ATT also sets the total look-ahead.
- **LMH MIX:** dry vs processed, which the manual compares to NY parallel compression.
- **Saturation per band:** THRES (types A and B) and CEIL, a soft ceiling.
- **Stereo separation:** wider to one side of centre, narrower to the other, off at centre.
- **Also:** oversampling for inter-sample peaks, Master Mid mode, and LOW CUT (20 Hz default).
- **Not found:** the oversampling factor, the crossover filter family, and the details of the noise gate (UNVERIFIED).

## 2. Why it makes a mix "pop"
1. **Band-wise compression:** each band is compressed on its own, so no band ducks the others. Quiet detail comes up and peaks are held. Upward plus downward compression gives density.
2. **More loudness:** pre-gain and makeup raise the average level, and look-ahead limiting catches the peaks. Higher RMS at the same peak sounds "bigger".
3. **Harmonic density:** soft saturation adds low-order harmonics, so bands read louder and brighter. Saturating the highs gives "air"; saturating the lows helps them carry on small speakers.
4. **Stereo shaping:** mono lows give a tight, centred bass; slightly wider mids give space.
5. **Parallel blend:** blending with the dry signal keeps the transients and avoids obvious pumping.
6. **The loudness trap:** louder sounds better. An A/B that isn't loudness-matched (BS.1770 LUFS or equal short-term RMS) is biased toward the processed version, and much of "pops out" is gain. Our numbers come from DSP.

## 3. Open-source and permissive building blocks
Our rule: shipped code is permissive; GPL goes only into separate GPL packs or helper processes.

**Airwindows: MIT, usable as code.** It needs a port from C++ to Faust, and the attribution stays in the file header.
- **Confirmed in `plugins/LinuxVST/src`:**
  - Density, Density2 and Density3;
  - Loud;
  - Pressure4 to Pressure6;
  - Dynamics, Dynamics2 and Dynamics3;
  - Compresaturator;
  - Channel4 to Channel9 and ChannelX;
  - Console0 to Console9, ConsoleH, ConsoleX2 and others, including Console8BussHype;
  - BussColors4;
  - ADClip7 to ADClip9, FinalClip and ClipOnly;
  - Focus, Pop, Pop2 and Pop3;
  - the Slew family, Tape and TapeHack, Thunder, DubSub, Mackity, Elation, Pyewacket, Logical4 and StereoFX.
- **Not yet read:** what each one does (UNVERIFIED until a worker reads the sources).

**Faust `compressors.lib`:** the file is LGPL-2.1 with an exception that frees the compiled output. Some functions carry their own licence:
- **GPL-3.0-only, so never in shipped code:**
  - `ratio2strength` and `strength2ratio`;
  - `peak_compression_gain_*` and `RMS_compression_gain_*`;
  - `FF`, `FB` and `FBFF` `compressor_N_chan`, `RMS_FBFFcompressor_N_chan` and `RMS_FBcompressor_peak_limiter_N_chan`;
  - the linear-output gain variants;
  - `peak_expansion_gain_*`, `expander_N_chan` and `expanderSC_N_chan`;
  - `limiter_lad_*`.
- **STK-4.3, permissive:** `compressor_lad_mono`, `compressor_mono`, `compressor_stereo`, `compression_gain_mono` and `limiter_1176_R4_*`.
- **`xfer_ott` is MIT** (declared in the file at lines 1896–1897, author David Braun). One automated summary called it GPL; that summary is wrong.

| Project | Licence | Verdict |
|---|---|---|
| LSP Plugins | LGPL-3.0, read | Reference only (no Faust-style exception) |
| Calf | LGPL-2.1, read | Reference only |
| ZamAudio | GPL-2.0 | Reference only |
| x42 | GPL-3.0 (UNVERIFIED repo) | Reference only |
| Vital | GPL-3.0 | Reference only |
| Dragonfly | GPL-3 (UNVERIFIED) | Not relevant (reverb) |
| Xfer OTT, Melda free plugins | Closed, free | Reference by ear only; never decompile |
| DISTRHO-Ports | GPL-3.0 | Reference only |
| Tal | Mixed (UNVERIFIED) | Reference only |

## 4. What we already have

| Module | Files | Version | CPU (phone-core %) | Latency |
|---|---|---|---|---|
| Pro Multiband `promb` | `promb.dsp`, descriptor | 0.2.0 | 7.49 (worst case) | 0 |
| `procomp` | `procomp.dsp` | 0.1.0 | 1.94 | 240 frames |
| `limiter` | `limiter.dsp` | 0.2.0 | 0.416 | 96 frames |
| `drive` | `drive.dsp`, `driveos.lib` | 0.1.0 | 7.16 HQ (4×), about 2.2 Eco | 7 |
| `proeq` | `proeq.dsp` | 0.2.0 | 4.335 (the reference) | 0 |
| `crossover` | `crossover.dsp` | 0.1.0 | 0.51 | 0 |

**Shared libraries:**
- `dyn.lib`: soft knee, dB-domain attack and release, ln/exp without JS math.
- `xover.lib`: LR4 with all-pass compensation.
- `drive.lib`: ADAA shapers, our own work from DAFx papers.

`promb` and `dyn.lib` are Apache-2.0. The limiter was written from scratch because the Faust limiter is GPL.

**`promb` already has most of the structure:**
- 3 LR4 bands at 120 Hz and 2.5 kHz;
- downward and upward gain computers with a soft knee and stereo-linked RMS detection;
- makeup, solo and bypass;
- ADAA drive per band;
- an OTT mode (`mode = 1`) with depth, time, upward and downward macros;
- `mix` through the same all-pass network, so the blend doesn't comb, and settled `mix = 0` is the bit-exact input;
- a −1 dBFS soft ceiling.

**What's missing compared with Soundgoodizer:**
1. A stereo stage (mono lows, wider mids).
2. A master compressor and limiter inside one program (the separate `limiter` exists).
3. Look-ahead and oversampling inside `promb`.
4. An Amount macro tied to the characters.
5. True-peak safety: the limiter's own note says it can go about 3 dB over on extreme material.
6. Auto loudness compensation.
7. Peak detection (we have RMS only).

**`promb`'s OTT mode vs Soundgoodizer:** the multiband up/down compression and saturation core match modes A and C. The stereo stage, master limiter and the four characters are missing. Mode D is already `procomp` into `limiter`. OTT is aggressive by design, while mode D is gentle: the difference is range, not structure.

## 5. Recommended design (Sonnet's proposal; the name is to be chosen)
Suggested names: Polish, Glaze, Lacquer, Luster, Shine. Never Soundgoodizer, Maximus, Image-Line or FL.

**Build both, in order:**
1. **A Chain Canvas factory chain as the prototype** (input trim → `promb` → `drive` Eco → a stereo stage → `limiter`), with an Amount macro. It needs no new DSP, so the user can hear and tune it first.
2. **Then a dedicated Faust module, `polish`,** built from our own Apache-2.0 libraries. It coordinates Amount across bands, saturation and gain compensation sample-accurately, with one latency figure and one oversampling stage.

**Signal flow:**
1. Input trim.
2. Low cut (20 Hz, optional).
3. LR4 split at 120 Hz and 2.5 kHz.
4. Per band: down and up gain computer, makeup, ADAA saturation.
5. Sum.
6. Stereo stage: mono below about 120 Hz, slightly wider mids.
7. Gentle master compressor, 2:1 and slow.
8. Look-ahead limiter with a true-peak guard.
9. Output.

The dry path goes through the **same all-pass network**, blended by Amount.

**Parameters:**
- **Main:** Amount (0–100 %), Mode (A to D), Output (auto-compensated by default), Bypass.
- **Advanced:** crossover frequencies; per band threshold, ratio, up ratio, attack, release, drive and type; low-mono frequency and mid width; master ratio; ceiling; oversampling (1×, 2× or 4×); true peak; match loudness.

Parameter names are plugin IDs: freeze them before shipping.

**Amount:** a macro, not just a blend. At 0 it is a bit-exact bypass. Suggested starting curves (UNVERIFIED, tune by ear):
- mix = Amount;
- band depth = Amount^1.5;
- drive in dB = 12 × Amount².

**Characters (ours, inspired by the descriptions above):**

| Mode | Character |
|---|---|
| A Tight | Mono lows, gentle down-compression on the low band, upward compression and soft saturation on the highs |
| B Warm | Little compression, tube drive on lows and highs, wider mids |
| C Dense | Compression and upward compression on all bands, mids most |
| D Clean | Master compressor into the limiter only |

All final values are set by level-matched listening.

**Oversampling, latency and CPU:**
- ADAA drive needs no oversampling. The master clip and limiter need 2× or 4× for true peak, offered as Eco/HQ like `drive`.
- Latency is the 96-frame limiter look-ahead plus the oversampling filters, measured by impulse.
- CPU estimate: about 10–13 phone-core units (UNVERIFIED; measure against Pro EQ 0.1.0 per CLAUDE.md).

**Quality bars:**
- Amount 0 is a bit-exact null.
- Level-matched A/B (LUFS from our DSP).
- No pumping on a kick-heavy psytrance master: the low-band gain reduction is checked against the kick envelope, soloed and measured against bypass.
- True peak below the ceiling on a +12 dB burst and a clipped sine.
- Mono sum: no loss beyond 1 dB below 120 Hz, and the mid widening survives the mono sum.
- No NaN or denormals over 60 s of silence and of full-scale noise.
- Tests never pin measured numbers.

## 6. Risks
- **Loudness bias** is the biggest risk. Build level matching into the UI (auto-compensation) and into the test harness.
- **No ground truth** exists for the four presets: we claim "inspired by", never "equivalent to".
- **Trademarks:** no Image-Line names in the module, descriptor, UI or user docs.
- **Licences:** none of the GPL functions listed above; no LSP, Calf, Zam, x42 or Vital code. Copying preset values is a grey area; our own values found by ear are safe.
- **Stereo:** making the lows mono can shift the phase of a kick's stereo layers. Test on real material.
- **True peak** is new work.
- **The canvas prototype** depends on lane CC-E, the Faust engine.

## Recommendation
1. The user reads Maximus presets A to D in their own FL Studio. That is the only real reference data.
2. A Chain Canvas factory chain as the prototype, once CC-E lands.
3. A worker brief for the Faust module `polish`: `promb`'s structure plus a stereo stage, a gentle master compressor and a true-peak limiter, with Amount and modes A to D. `promb` stays unchanged.
4. Gate on the quality bars, with level-matched listening as the final test.

## Sources
- Image-Line, Soundgoodizer: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/Soundgoodizer.htm
- Image-Line, Maximus: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/Maximus.htm
- Image-Line, Maximus controls: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/Maximus_Controls.htm
- slooply (third party): https://slooply.com/blog/fl-studios-soundgoodizer-explained-how-it-works/ and https://slooply.com/blog/soundgoodizer-vs-maximus-the-hidden-truth-every-producer-should-know/
- Faust `compressors.lib`: https://raw.githubusercontent.com/grame-cncm/faustlibraries/master/compressors.lib
- Airwindows licence: https://raw.githubusercontent.com/airwindows/airwindows/master/LICENSE; source listing: https://github.com/airwindows/airwindows/tree/master/plugins/LinuxVST/src
- LSP: https://github.com/LSP-plugins/lsp-plugins; Calf: https://github.com/calf-studio-gear/calf; Zam: https://github.com/zamaudio/zam-plugins
- Repo: `promb.dsp`, `dyn.lib`, `drive.lib`, `limiter.dsp`, module descriptors, the Oracle plan, LABS headings
