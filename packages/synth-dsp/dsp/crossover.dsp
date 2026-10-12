// Crossover (DK2 C): splits a stereo input into three bands with Linkwitz-Riley 4th-order filters (two cascaded
// Butterworth 2nd-order sections), for multiband work (W6b Squash) and parallel band processing. The low band also passes
// the high split's all-pass, so the three bands sum back to the input's magnitude exactly (flat, an all-pass in phase).
// Written from scratch with our own biquads (RBJ cookbook coefficients). Outputs: `out` low, `out2` mid, `out3` high.
declare name "Crossover";
declare version "0.1.0";
import("stdfaust.lib");

lowF = hslider("low_freq[unit:Hz][scale:log][label:Low_split]", 200, 40, 1000, 1);
highF = hslider("high_freq[unit:Hz][scale:log][label:High_split]", 2500, 1000, 12000, 1);

// One Butterworth 2nd-order section (Q = 1/sqrt 2), coefficients at control rate.
bq(b0, b1, b2, a1, a2) = fi.tf2(b0, b1, b2, a1, a2);
lp2(f) = bq(b0, 2 * b0, b0, a1, a2) with { w = 2 * ma.PI * f / ma.SR; c = cos(w); al = sin(w) / (2 * 0.7071067812); n = 1 + al; b0 = (1 - c) / 2 / n; a1 = -2 * c / n; a2 = (1 - al) / n; };
hp2(f) = bq(b0, -2 * b0, b0, a1, a2) with { w = 2 * ma.PI * f / ma.SR; c = cos(w); al = sin(w) / (2 * 0.7071067812); n = 1 + al; b0 = (1 + c) / 2 / n; a1 = -2 * c / n; a2 = (1 - al) / n; };
lr4lp(f) = lp2(f) : lp2(f);
lr4hp(f) = hp2(f) : hp2(f);
// The LR4 all-pass at f: what the low and high halves sum to.
ap(f) = _ <: lr4lp(f), lr4hp(f) :> _;

f1 = min(lowF, highF * 0.5);
split(x) = low, mid, high with {
  low = x : lr4lp(f1) : ap(highF);
  rest = x : lr4hp(f1);
  mid = rest : lr4lp(highF);
  high = rest : lr4hp(highF);
};

process(l, r) = split(l), split(r) : ro.interleave(3, 2);
