// EQ3: a stereo 3-band EQ for the Lite mixer (task A3b): a low shelf, a mid peak and a high shelf.
//
// Each band is an "additive" filter: y = x + k * band(x), where band(x) is one output of a TPT
// (Zavalishin) state-variable filter fed with the input, and k = 10^(dB/20) - 1:
//   low shelf   k * lowpass(x)          gain 1 + k = the dB setting below the corner, 1 far above it
//   mid peak    k * bandpass(x)         gain 1 + k = the dB setting at the centre (the band-pass is
//                                       scaled to a peak of 1), Q about 0.7 (damping 0.714)
//   high shelf  k * highpass(x)         gain 1 + k above the corner
// The shelves are 2nd order with damping 0.707 (a Butterworth shape). The bands are parallel, so their
// skirts add a little where they overlap.
//
// Why this form. Only k changes with a gain knob, and k glides per sample, so a gain never clicks and
// no coefficient is recomputed per sample. The corner frequencies set the filter coefficient g =
// tan(pi f / fs) at control rate (once per block) and glides per sample, so moving a corner is smooth. With all three gains
// at 0 dB, k is exactly 0 and the output is the input bit for bit (x + 0 * band = x).
declare name "EQ3";
declare version "0.1.1";
import("stdfaust.lib");

// Parameter glide (see kick.dsp). On the first sample after init the pole is 0, so a fresh instance
// starts at its targets.
first = 1 - 1';
tSm = 0.010;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

lowF = hslider("low_freq[unit:Hz][scale:log]", 120, 40, 400, 1);
midF = hslider("mid_freq[unit:Hz][scale:log]", 1000, 200, 5000, 1);
highF = hslider("high_freq[unit:Hz][scale:log]", 7000, 2000, 16000, 10);
kLow = glide(hslider("low_gain[unit:dB]", 0, -15, 15, 0.1) : ba.db2linear : -(1));
kMid = glide(hslider("mid_gain[unit:dB]", 0, -15, 15, 0.1) : ba.db2linear : -(1));
kHigh = glide(hslider("high_gain[unit:dB]", 0, -15, 15, 0.1) : ba.db2linear : -(1));

// TPT state-variable filter: outputs (highpass, bandpass, lowpass). g = tan(pi f / fs), r = damping.
svf(g, r) = ((core ~ (_, _)) : (!, !, _, _, _))
with {
  h = 1 / (1 + 2 * r * g + g * g);
  core(s1, s2, x) = s1n, s2n, hp, bp, lp
  with {
    hp = (x - (2 * r + g) * s1 - s2) * h;
    bp = g * hp + s1;
    lp = g * bp + s2;
    s1n = g * hp + bp;
    s2n = g * bp + lp;
  };
};
warp(f) = glide(tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR)); // tan once per block (f is a slider), then the coefficient glides so a moved corner never steps

gLow = warp(lowF); gMid = warp(midF); gHigh = warp(highF);
RSHELF = 0.7071;
RMID = 0.714; // Q = 0.7
channel(x) = x + kLow * lp1 + kMid * (2 * RMID * bp2) + kHigh * hp3
with {
  lp1 = x : svf(gLow, RSHELF) : (!, !, _);
  bp2 = x : svf(gMid, RMID) : (!, _, !);
  hp3 = x : svf(gHigh, RSHELF) : (_, !, !);
};

process = channel, channel;
