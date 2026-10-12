// Compressor (task A3b; 2.0 in DK2 C): feed-forward, stereo-linked, soft knee, make-up gain and a parallel mix, with a
// sidechain key: inputs 3–4 are the `key` port. When the graph wires a key, the host sets `key_on` (hidden) and the
// detector listens to the key instead of the input; without one the key inputs are silence and are ignored.
// Written from scratch; no library compressor is used.
//
// Signal path. The detector follows max(|L|, |R|) with a peak follower (a one-pole that uses the attack
// time while the level rises and the release time while it falls). The gain computer works in dB, like
// a hardware unit: over = 20 log10(level / threshold); the reduction is
//   slope * (t^2 / (2 knee) + max(over - knee / 2, 0)),  t = clamp(over + knee / 2, 0, knee),  slope = 1 / ratio - 1
// (the usual quadratic knee), and the gain is 10^(reduction / 20).
//
// No log or exp call per sample. Both conversions are done with square roots and short polynomials:
//   ln(r)  = 8 ln(r^(1/8)): three square roots bring r (0.25 to 1000) to 0.84 to 2.4, where
//            ln(u) = 2 z (1 + z^2/3 + z^4/5 + z^6/7 + z^8/9), z = (u - 1) / (u + 1), is good to 2e-5 (0.002 dB)
//   exp(y) = (exp(y / 16))^16: a 5th-degree Taylor polynomial for y / 16 in [-0.43, 0], then four squarings;
//            good to 1e-5, 0.0001 dB
// A square x*x would compile (Faust wasm backend) to a powf(x,2) call into JavaScript per sample (LABS 25),
// so squares are written x * max(0, x) where x is known to be positive, and sq(x) elsewhere.
// The threshold, slope, knee, make-up and mix glide (10 ms), so moving them never steps the gain.
// At ratio 1 the slope is 0 and the gain is exactly 1; with make-up 0 dB and mix 1 the output is the
// input bit for bit.
// `reduction` is a meter (a bargraph): the gain taken off, linear, 0 = none; the level in dB is
// 20 log10(1 - reduction), computed by the reader.
declare name "Comp";
declare version "0.1.0";
import("stdfaust.lib");

first = 1 - 1'; // 1 on the first sample only
tSm = 0.010;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };
sq(x) = x * min(1e30, max(-1e30, x));
sqp(x) = x * max(0, x); // the square of a value that is >= 0: one operation cheaper than sq

invThr = glide(hslider("threshold[unit:dB]", -18, -60, 0, 0.1) : *(-1) : ba.db2linear);
slope = glide(1 / hslider("ratio", 3, 1, 20, 0.1) - 1);
knee = glide(max(0.001, hslider("knee[unit:dB]", 6, 0, 24, 0.1)));
makeup = glide(hslider("makeup[unit:dB]", 0, 0, 24, 0.1) : ba.db2linear);
mix = glide(hslider("mix", 1, 0, 1, 0.01));
keyOn = hslider("key_on[hidden:1]", 0, 0, 1, 1);
attPole = ba.tau2pole(hslider("attack[unit:ms][scale:log]", 10, 0.1, 100, 0.1) * 0.001);
relPole = ba.tau2pole(hslider("release[unit:ms][scale:log]", 120, 10, 1000, 1) * 0.001);

ln(r) = 8 * 2 * z * (1 + z2 / 3 + z4 / 5 + z2 * z4 / 7 + z8 / 9)
with { u = sqrt(sqrt(sqrt(r))); z = (u - 1) / (u + 1); z2 = sq(z); z4 = sqp(z2); z8 = sqp(z4); };
expm(y) = e4
with {
  x = y / 16;
  e0 = 1 + x * (1 + x * (1 / 2 + x * (1 / 6 + x * (1 / 24 + x / 120))));
  e1 = sqp(e0); e2 = sqp(e1); e3 = sqp(e2); e4 = sqp(e3);
};

comp(l, r, kl, kr) = (mixed(l), mixed(r)) with {
  level = select2(keyOn > 0.5, max(abs(l), abs(r)), max(abs(kl), abs(kr)));
  env = loop ~ _ with { loop(y) = level + select2(level > y, attPole, relPole) * (y - level); };
  over = 8.685889638 * ln(max(0.25, min(1000, env * invThr))); // dB over the threshold (-12 dB at the floor)
  t = max(0, min(knee, over + knee / 2));
  reduction = slope * (sqp(t) / (2 * knee) + max(over - knee / 2, 0));
  gain = expm(reduction * 0.1151292546);
  meter = 1 - gain : hbargraph("reduction", 0, 1);
  mixed(x) = x * (1 - mix) + x * attach(gain, meter) * makeup * mix;
};

process = comp;
