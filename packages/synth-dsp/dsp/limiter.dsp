// Limiter for the master (task A3b): a look-ahead brickwall limiter on the SAMPLE peak, stereo-linked.
// Written from scratch (the Faust co.limiter_lad_* functions are GPL and are not used).
//
// How it works. The input is delayed by LA = 96 frames (2 ms at 48 kHz); a side path sees the input
// without the delay. For each frame it needs a reduction r = 1 - ceiling / peak (0 below the ceiling).
//   1. h = the largest r over the last LA + 1 frames (a "hold", built from 7 doubling maxima)
//   2. G = 1 - (mean of h over the last LA frames)   (a moving average, so the gain eases in over LA frames)
//   3. the output frame is x[n - LA] * G[n]
// The output frame at n - LA falls inside the hold window of every h that the average uses, so
// G[n] <= 1 - r[n - LA]: its gain is always low enough for its own peak. That is the proof of the
// ceiling; the test renders a +12 dB burst and checks it. Inter-sample (true) peaks are NOT handled: a
// reconstructed waveform can exceed the sample peak by up to about 3 dB on extreme material.
// 0.3.0 adds optional true_peak through truepeak.lib; the above describes the default/off path.
//   4. release: G is not allowed to rise faster than a one-pole with the release time,
//      Gf = min(G, Gf' + (1 - Gf') * (1 - pole)), which never makes the gain higher than G.
// Below the ceiling G is exactly 1, so the output is the delayed input bit for bit.
// The moving-average sum is kept exact: it is reset to 0 whenever the hold has been 0 for LA + 1 frames,
// so rounding never accumulates.
//
// Latency: LA frames, declared in the descriptor. The hold windows are written for LA = 96, that is
// 2 ms at 48 kHz; at another sample rate the look-ahead is 96 frames of that rate.
// 0.2.0 (2026-10-12): `gain` (0 to +18 dB) drives the input into the limiter, for the master's loudness target ("Match
// loudness" sets it from a measured render). At its default 0 dB the factor glides to exactly 1.0, so 0.1.0 songs are
// bit-identical; the ceiling and the proof above are unchanged (the gain is applied before the peak side path).
// `reduction` is a meter (a bargraph): the gain taken off, linear, 0 = none. The level in dB is
// 20 log10(1 - reduction), which the reader computes (no log per sample here).
declare name "Limiter";
declare version "0.3.0";
declare compatible_versions "0.1.0,0.2.0";
import("stdfaust.lib");
import("truepeak.lib");

first = 1 - 1'; // 1 on the first sample only
tSm = 0.010;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

// The working ceiling is 0.9999 of the setting (0.0009 dB), a margin for float rounding in the moving average.
ceiling = glide(hslider("ceiling[unit:dB]", -1, -12, 0, 0.1) : ba.db2linear) * 0.9999;
releasePole = ba.tau2pole(hslider("release[unit:ms]", 100, 10, 1000, 1) * 0.001);
gain = glide(hslider("gain[unit:dB]", 0, 0, 18, 0.1) : ba.db2linear);

LA = 96;
// Doubling maxima: m(k) covers 2^k frames. Then 97 frames = 64 + a copy of the 64 delayed by 33.
dbl(w, x) = max(x, x@w);
hold97(x) = m6 : (\(m).(max(m, m@33)))
with {
  m1 = dbl(1, x); m2 = dbl(2, m1); m3 = dbl(4, m2); m4 = dbl(8, m3); m5 = dbl(16, m4);
  m6 = dbl(32, m5);
};

limiter(l, r) = (l@LA * gf, r@LA * gf)
with {
  pk = max(abs(l), abs(r));
  need = select2(pk > ceiling, 0, 1 - ceiling / max(pk, 1e-9));
  h = hold97(need);
  zeros = loop ~ _ with { loop(c) = select2(h == 0, 0, min(1000000, c + 1)); };
  s = loop ~ _ with { loop(y) = select2(zeros >= LA + 1, y + h - h@LA, 0); };
  g = 1 - s / LA;
  gfRaw = loop ~ _ with { loop(p) = min(1, min(g, select2(first, p, 1) + (1 - select2(first, p, 1)) * (1 - releasePole))); };
  gf = attach(gfRaw, select2(truePeak, 1-gfRaw, 1-tp_activeGain(l,r)) : hbargraph("reduction", 0, 1));
};

// Appended permanent ID. Off selects the original arithmetic verbatim.
// Both modes delay audio 96 frames; the FIR detector fits inside that lead.
truePeak = hslider("true_peak[hidden:1]", 0, 0, 1, 1);
tp_activeGain(l,r)=tp_gain(ceiling,releasePole,l,r):control(truePeak>0);
process(l, r) = select2(truePeak, oldL, newL), select2(truePeak, oldR, newR) with {
  il=l*gain; ir=r*gain;
  oldL=limiter(il,ir):(_,!); oldR=limiter(il,ir):(!,_);
  g=tp_activeGain(il,ir);
  newL=tp_zero(il@LA*g); newR=tp_zero(ir@LA*g);
};
