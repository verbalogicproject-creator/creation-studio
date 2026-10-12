// Vowel: a formant filter that makes a sound speak (task A15). Our own code (a TPT state-variable stage, as in eq3.dsp), no third-party DSP.
//
// Three band-passes in parallel, one per formant:
//   formant 1   `f1` x `mouth`
//   formant 2   `f2` x `mouth`
//   formant 3   follows the table loosely: mouth x (2350 + 0.15 x f2) Hz. The Csound bass and tenor tables put F3 at 2250 to 2800 Hz whatever the vowel,
//               rising a little with F2 (the "i" and "e" vowels), so one fixed-ish value with a mild F2 slope is within about 8 % of every row
//               and the module needs no third port. (The tables themselves, with F3 per vowel, are in packages/synth/src/vowels.ts.)
// Levels are fixed relative levels: formant 1 at 0 dB, formant 2 at -10 dB, formant 3 at -15 dB (the tables' F2 and F3 levels run from -6 to -30 dB
// and average about -14 / -15 dB; a single F2 value cannot follow the "i" row's -30 dB without losing the vowel's other rows).
//
// Bite sets the peak sharpness: Q = 1.2 x 13.33^bite, from a soft colour (Q 1.2) to a clear vowel (Q 16; the tables' bandwidths are Q 9 to 16). The band-passes
// are scaled by 1/sqrt(Q x 3) so the level on noise stays about even as Bite rises (the bandwidth, and so the noise energy, falls with Q).
//
// Click-free under fast sweeps: the three filter coefficients g = tan(pi f / fs) are computed once per block from the sliders and glide per sample
// (3 ms), Q glides (5 ms), and a TPT filter keeps its state when the coefficient moves, so a shape that moves f1 and f2 every 128 frames makes no step.
// Mix 0 is the input bit for bit when Level is 0 dB (x * 1 + wet * 0).
declare name "Vowel";
declare version "0.1.0";
import("stdfaust.lib");
import("vowel.lib");

// Defaults: a neutral "ah" (the bass table's a: 600 and 1040 Hz).
f1 = hslider("f1[unit:Hz][scale:log][plate:Formants][label:Formant_1]", 600, 200, 1000, 0.01);
f2 = hslider("f2[unit:Hz][scale:log][plate:Formants][label:Formant_2]", 1040, 500, 2500, 0.01);
mouth = hslider("mouth[plate:Mouth][label:Mouth_size]", 1, 0.5, 2, 0.01);
bite = hslider("bite[plate:Mouth][label:Bite]", 0.3, 0, 1, 0.01);
mix = vxl_glide(0.010, hslider("mix[plate:Output][label:Mix]", 1, 0, 1, 0.01));
lvl = vxl_glide(0.010, hslider("level[unit:dB][plate:Output][label:Level]", 0, -24, 12, 0.1) : ba.db2linear);

process = vxl_channel(f1, f2, mouth, bite, mix, lvl), vxl_channel(f1, f2, mouth, bite, mix, lvl);
