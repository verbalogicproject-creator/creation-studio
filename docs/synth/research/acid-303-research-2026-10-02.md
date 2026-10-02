<!-- Research by a web-research agent on 2026-10-02, at the user's request. Unreviewed against the primary sources by the coordinator; the agent's own list of what it could not verify comes first. Tags: MEASURED, MODEL, FOLKLORE. -->

# TB-303 "acid" sound: research report for tuning the Acid module

Tags: MEASURED = circuit analysis, schematic or measurement of real units. MODEL = published emulation or paper. FOLKLORE = forum claim without evidence.

## What I could not verify (read first)

- **Devil Fish manual:** the PDF could not be parsed on this machine (custom font encoding, no poppler; archive.org and manualzz refused). The 200 ms to 2 s decay and 60 ms slide figures come from search-result summaries of that manual, not from my own reading of it.
- **ElectroSmash (DS-1, RAT):** the site did not resolve. All pedal numbers are from search snippets and should be re-checked before anyone tunes by them.
- **Gearspace distortion threads:** 403. Distortion advice below is from search snippets only.
- **Zavalishin and Pirkle AN-6:** not opened. Only their existence and the "k = 17" figure (via the Csound manual snippet) are confirmed.
- **Open303 source:** read directly (downloaded and grepped), so those constants are exact.

## 1. Filter

- **Topology (MEASURED).** It is a 4-pole, 24 dB/oct diode ladder. Stinchcombe: calling it anything else "is at best misleading". Roland marketed it as 18 dB; it only behaves like 18 dB over much of the audible range. https://www.timstinchcombe.co.uk/index.php?pge=diode
- **Capacitor ratio (MEASURED).** One of the four ladder capacitors is half the value of the other three, which are equal (example 33 nF and 16.5 nF). The page summary calls it the "bottom" capacitor; a search snippet said "top" at first, so check the schematic for which end.
- **Core transfer function, normalised (MEASURED).** H(s) = −1 / (s⁴ + 6.727s³ + 14.142s² + 9.514s + 1). The poles are all real and widely spread: −3.24, −2.33, −1.04, −0.13. With equal capacitors they would be −3.53, −2.35, −1.00, −0.12.
- **Cutoff law (MEASURED).** f_c = I_f / (8π·C·V_T).
- **Stage coupling (MEASURED/MODEL).** The stages are bidirectionally coupled, unlike a Moog cascade. Open303's TB_303 mode shows it compactly (MODEL, MIT): https://github.com/maddanio/open303 (Source/DSPCode/rosic_TeeBeeFilter.h)
  ```
  y0 = in - feedbackHighpass(k * shape(y4));
  y1 += 2*b0*(y0 - y1 + y2);
  y2 +=   b0*(y1 - 2*y2 + y3);
  y3 +=   b0*(y2 - 2*y3 + y4);
  y4 +=   b0*(y3 - 2*y4);
  out = 2*g*y4;
  ```
  - The `2*b0` on the first stage is the half-value capacitor.
  - `shape(x)` = x − x³/6, clipped to ±√2, in the feedback path only.
  - k ≈ 17·r at low cutoff (polynomial constant 16.998792), rising with cutoff.
  - g compensates passband loss: g = ((k/17 − 1)·r + 1)·(1 + r).
  - Resonance knob skew: (1 − e^(−3r)) / (1 − e^(−3)).
  - The code credits "mystran & kunn (page 40 in the kvr-thread)".
- **Self-oscillation (sources disagree).**
  - The ideal diode ladder self-oscillates at k = 17 (MODEL; Pirkle AN-6 via the Csound manual): https://csound.com/manual/opcodes/diode_ladder/
  - "Does not self resonate at all" (FOLKLORE; tripledot, electro-music): https://electro-music.com/forum/viewtopic.php?highlight=303&t=11244
  - Open303 caps k at about 17·r, so it sits at the edge. In practice, treat a stock 303 as reaching the brink at maximum resonance without clean self-oscillation.
- **Resonance versus cutoff.**
  - There is less resonance at low cutoff, giving "unmuddied low and lower midrange while still screeching at the top" (FOLKLORE; tripledot, same thread). His C18 "first pole one octave higher" explanation is disputed by Stinchcombe, who says the capacitor "affects all the other pole positions".
  - The mechanism the evidence supports is the high-pass in the feedback loop (below): the loop gain falls at low frequencies.
- **High-pass elements (MEASURED).**
  - Five sets of coupling capacitors add about six poles and zeros clustered near 10 Hz, with a second resonant peak there. https://www.timstinchcombe.co.uk/index.php?pge=diode2
  - Full model numerator: 1.06·s³(s+109.9)(s+34.0)(s+7.41), in rad/s. Feedback gain term 18.7·k.
  - a1k0n's resynthesis found the filter "works almost exactly like the theoretical model says it should, except for a high-pass filter in the resonance feedback loop", plus further bass loss between filter and VCA. https://github.com/a1k0n/303
- **Open303's values for these (MODEL).** Feedback high-pass 150 Hz; pre-filter high-pass 44.486 Hz; post-filter high-pass 24.167 Hz; allpass 14.008 Hz; notch at 7.5164 Hz, bandwidth 4.7.
- **Other models.**
  - Zavalishin, "The Art of VA Filter Design", diode ladder chapter: https://www.native-instruments.com/fileadmin/ni_media/downloads/pdf/VAFilterDesign_2.1.0.pdf
  - Pirkle AN-6: http://www.willpirkle.com/Downloads/AN-6DiodeLadderFilter.pdf
  - KVR diode ladder thread (karrikuh's zero-delay version, one tanh at the input; antto: "very important to take into account the HPF effect inside the feedback"): https://www.kvraudio.com/forum/viewtopic.php?t=346155
  - Karlsen: not found.
  - DAFx 2024 "Differentiable all-pole filters" is not 303-specific: https://arxiv.org/abs/2404.07970

## 2. Oscillator

- **Square duty cycle (MEASURED, secondhand).** The square is shaped from the saw. Duty is about 71% at the lowest pitches and about 45% at high pitches, and the two waves look like high-passed versions of each other (Whittle, cited at https://olney.ai/ct-modular-book/tb-303.html).
- **Open303's square (MODEL).** −tanh(gain·saw + 4.37) with gain = 36.9 dB, phase-shifted 180°. Duty is fixed in that model. The oscillator output is inverted and passed through the 44.5 Hz high-pass before the filter.
- **Levels.** Saw versus square level: not found.

## 3. Envelopes and accent

- **Main envelope, MEG (MEASURED).** Sharp attack, exponential decay. Decay is 200 ms to 2 s on normal notes and fixed at 200 ms on accented notes (the Decay pot is shorted to its minimum). Attack about 3 ms. https://www.firstpr.com.au/rwi/dfish/Devil-Fish-Manual.pdf, https://www.firstpr.com.au/rwi/dfish/303-unique.html, https://www.firstpr.com.au/rwi/dfish/
- **VCA envelope, VEG (MEASURED).** "Sharp attack, exponential decay, fixed decay and rather long time". A 47k + 0.033 µF RC softens the attack. Exact decay in ms: not found in Whittle.
- **Open303's VCA values (MODEL).** Attack 0, decay 1230 ms, sustain 0, release 1 ms normal and 50 ms accented, then a 200 Hz 2-pole de-click low-pass. While the gate is on, the amp gets `+ (0.45 + 4·accentGain)·mainEnv`, so the filter envelope leaks into loudness on every note.
- **Gate (MEASURED).** A normal 1/16 note is high for 3.5 of 6 clock pulses (about 58%). https://www.firstpr.com.au/rwi/dfish/303-slide.html
- **Accent (MEASURED, Whittle 303-unique).** Three things happen:
  1. MEG decay is forced to minimum.
  2. MEG is added to the VCA control ("primary reason for loudness").
  3. MEG feeds the cutoff through the accent sweep circuit: diode + 47k into a 100k pot (the second gang of the Resonance pot), 1 µF to ground, 100k mixing resistor.
  - At full resonance the pulse is smoothed through 147k × 1 µF (τ ≈ 147 ms by arithmetic), giving a "quick, smooth curve".
  - The capacitor does not fully discharge between notes, so on consecutive accents "second and subsequent response curves go higher".
  - At low resonance the accent is nearly unsmoothed extra envelope.
  - Open303 simplifies this to a 15 ms RC (rc2), without the resonance dependence.
- **Env Mod (MEASURED/MODEL).**
  - It cannot be turned to zero (Whittle).
  - The envelope is biased: cutoff ≈ knob + envmod·(EG − about 1/3), so raising Env Mod also lowers the resting cutoff (mystran and xhunaudio citing the service manual p. 8). https://www.kvraudio.com/forum/viewtopic.php?t=562991
  - Open303 measured mapping (rosic_Open303.cpp):
    - c0 = 313.8 Hz, c1 = 2394 Hz (lowest and highest nominal cutoff).
    - e = envMod as 0 to 1; c = cutoff's log position between c0 and c1.
    - scaler = (1−c)(3.774e + 0.737) + c(4.195e + 0.864), in octaves.
    - offset = 0.0483c + 0.294.
    - f = cutoff · 2^(scaler·(env − offset) + accentGain·rc2).

## 4. Slide

- **Time (MEASURED/FOLKLORE mix).** 60 ms (Devil Fish manual). The circuit is 100k into 0.22 µF, so τ = 22 ms (modwiggler: https://www.modwiggler.com/forum/viewtopic.php?t=120397). The two figures agree if 60 ms is read as roughly 3τ settling. Open303 uses 0.2 × 60 = 12 ms as the slew τ with a "todo: tweak" note, so it disagrees.
- **Type (MEASURED).** It is an RC lag, so constant-time and exponential, not constant-rate.
- **Gate (MEASURED).** The gate stays high into the next note, the envelopes do not retrigger, and the glide starts at the beginning of the target note (Whittle 303-slide). Open303's `slideToNote` likewise does not retrigger, but it does re-evaluate accent and decay.

## 5. Knob ranges

| Knob | Value | Tag and source |
|---|---|---|
| Cutoff | about 314 Hz to 2394 Hz nominal, before envelope; Open303 floors the instantaneous cutoff at 200 Hz | MODEL (Open303, measured) |
| Cutoff tuning point | knob 50%, resonance 100% gives a 500 Hz resonant peak | MEASURED (Roland manual, via search snippet) |
| Resonance | k from 0 to about 17, exponential skew | MODEL |
| Decay | 200 ms to 2 s; accented 200 ms | MEASURED |
| Env Mod | about 0.74 to 4.5 octaves at low cutoff, about 0.86 to 5.1 at high (computed from the Open303 constants) | MODEL |
| Accent | 0 to 1 scaling of the VCA boost and sweep; volts: not found | MODEL |

Our 30 Hz to 8 kHz knob range is far wider than the real one. The real knob sits in a narrow band and the envelope does the travelling.

## 6. Common emulation mistakes, ranked (my synthesis from the sources above)

1. No high-pass in the resonance feedback, so the lows resonate and boom instead of the top squelching.
2. Accent treated as "louder + more envelope" rather than the resonance-dependent smoothed sweep that accumulates.
3. Env Mod without the roughly 1/3 negative bias, and a cutoff range that is too wide.
4. A Moog-style cascade (complex poles, bass drops with resonance) instead of coupled stages with real spread poles and gain compensation.
5. Amp envelope: a gate with a soft tail instead of a long exponential decay cut by the gate, plus MEG leaking into the VCA.
6. Missing output-chain high-passes (about 44 Hz before the filter, about 24 Hz after).
7. Slide retriggering the envelopes, or constant-rate glide.
8. Fixed 50% square.
9. Accent not forcing decay to minimum.

## 7. Distortion

- **Pedals (FOLKLORE).** ProCo RAT ("Hardfloor used the ProCo Rat"), DS-1, MXR Distortion+. https://gearspace.com/threads/what-is-the-distortion-pedal-for-303-acid.569639/
- **TD-3.** Its distortion is DS-1 based and loses bass. https://futuremusic.com/2021/05/review-behringer-td-3-analog-bass-line-synthesizer/
- **Placement.** Always after the filter: the resonant peak is the loudest component, so it clips first and "screams". High-passing before the clipper matters (FOLKLORE). https://gearspace.com/board/electronic-music-instruments-and-electronic-music-production/745173-what-distortion-use-acid-techno.html
- **DS-1 (MEASURED, snippet).** Transistor booster up to 35 dB with treble emphasis; op-amp gain; 1N4148 pair to ground (hard clip at ±0.7 V); Big-Muff-style tone with a scoop near 500 Hz. https://www.electrosmash.com/boss-ds1-analysis
- **RAT (MEASURED, snippet).** LM308 with up to 67 dB gain, slew-limited at 0.3 V/µs (which darkens the highs); 1N914 hard clip at about ±0.65 V; then a low-pass "Filter" control. https://www.electrosmash.com/proco-rat The 60 Hz and 1539 Hz gain-stage corners are from my memory of that page, unverified.
- **Simple digital models (my suggestions, not sourced).**
  - Overdrive: high-pass around 700 Hz, gain, tanh or asymmetric soft clip, one-pole low-pass tone.
  - Distortion (DS-1/RAT style): high-pass at 60 to 150 Hz, pre-emphasis shelf, gain of 20 to 60 dB, hard clip or steep tanh, then a low-pass tone (RAT) or tilt with 500 Hz scoop (DS-1).
  - Fuzz: very high gain, asymmetric bias before the clip, low-pass/high-pass crossfade tone.
  - All need 2 to 4× oversampling.

## 8. Reference implementations and licences

| Project | Licence | Use |
|---|---|---|
| Open303 / rosic (Robin Schmidt), https://github.com/maddanio/open303, https://sourceforge.net/projects/open303/ | MIT (License.txt read) | Permissive; safe to learn from and adapt with attribution |
| JC303 (midilab), https://github.com/midilab/jc303 | GPLv3 (LICENSE read) | Read for understanding only, do not copy. Includes the Pirkle diode ladder PR #33 with "Diode Octave" mode |
| Faust `ve.diodeLadder` (Eric Tarr, after Pirkle/Zavalishin), https://faustlibraries.grame.fr/libs/vaeffects/ | `LicenseRef-STK-4.3` (MIT-style), read from the .lib | Permissive; already Faust. No feedback high-pass, and its input cubic is not the 303's |
| a1k0n/303, https://github.com/a1k0n/303 | No licence (GitHub API: null) | All rights reserved: read only, do not copy |
| Csound `diode_ladder`, https://csound.com/manual/opcodes/diode_ladder/ | LGPL (Csound; not checked per file) | Read only |
| schwung-303, https://github.com/charlesvestal/schwung-303; nt_303, https://github.com/thorinside/nt_303 | Not checked | Treat as read only |
| Stinchcombe, Zavalishin, Pirkle papers | Documents, not code | Equations are free to implement |

## 9. Recipe, in priority order

1. Put a one-pole high-pass (about 150 Hz) inside the resonance feedback path. Keep the saturator there, not at the output.
2. Use the coupled diode-ladder equations with the doubled first-stage rate, k from 0 to 17, and passband gain compensation g. `ve.diodeLadder` or the Open303 TB_303 form are permissive starting points.
3. Narrow the cutoff knob to about 300 Hz to 2.4 kHz and adopt the biased Env Mod mapping (offset about 0.3, 0.75 to 5 octaves, never zero).
4. Rebuild accent: force decay to 200 ms; add MEG to the VCA; feed MEG through a diode-charged 1 µF smoother whose resistance follows the resonance knob (47k to 147k), which does not reset between notes.
5. VCA: about 3 ms attack, a long exponential decay (Open303 uses 1.23 s) cut by the gate with a 1 to 50 ms release, plus MEG leakage (0.45 normal).
6. Gate length about 58% of a step. Slid notes hold the gate and do not retrigger.
7. Slide as an RC lag with τ ≈ 20 ms (settles in about 60 ms). Compare against the TD-3, because the sources disagree.
8. Add high-passes at about 44 Hz before the filter and about 24 Hz after.
9. Square from the saw through a biased tanh, with duty varying from about 71% (low notes) to 45% (high notes).
10. Resonance knob skew (1 − e^(−3r)) / (1 − e^(−3)).
11. Distortion after the filter: high-pass, gain, hard clip, tone, oversampled.
12. A/B each step against the planned TD-3 takes. The decisive tests are accented runs at high resonance, and an Env Mod sweep at fixed cutoff.
