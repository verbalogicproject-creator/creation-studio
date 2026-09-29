// Psy bass voice: saw/square morph into a Moog ladder with a short filter envelope.
//
// Moving a control while a note sounds must not click (LABS 22): the continuous parameters glide
// (about 10 ms), and the envelope is an integrating ADSR whose attack, decay, sustain and release
// can change mid-note without a jump. Keep this block identical in psybass-tpt.dsp.
declare name "PsyBass";
declare version "0.1.0";
declare options "[midi:on][nvoices:16]";
import("stdfaust.lib");

freq = hslider("freq", 55, 20, 2000, 0.01);
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

// Parameter glide: y[n] = x[n] + pole * (y[n-1] - x[n]), a one-pole with time constant tSm seconds
// (ba.tau2pole makes the time the same at any sample rate; it is the same filter as si.smooth).
// While a note starts (snap = 1) the pole is 0, so every glide jumps to its target: a fresh or
// long-asleep voice never glides in from a stale value, and a note starts on its exact frame.
snap = gate > gate';
tSm = 0.010; // glide time constant, s
pole = ba.tau2pole(tSm) * (1 - snap); // one multiply per sample, shared by every glide
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

// A square x*x compiles (Faust wasm backend) to a powf(x,2) call into JavaScript, per sample and voice.
// Multiplying by a clamped copy gives the same number (the product of two f32 values is exact in
// double, so it rounds the same way) and Faust does not see that the two factors are one signal.
sq(x) = x * min(1e30, max(-1e30, x));

// os.square, which is os.pulsetrainN(2, freq, 0.5) (oscillators.lib, Julius O. Smith III, STK-4.3
// licence), written out with one change: its sawN polynomial x*x is sq(x), so the square wave makes
// no powf call per sample. Every other expression is the library's.
square(freq) = diffdel(saw2(freqC), del)
with {
  diffdel(x, d) = x - x@int(d) * (1 - ma.frac(d)) - x@(int(d) + 1) * ma.frac(d);
  delmax = 2047; // the library's DELPWR2 - 1
  freqC = max(freq, 96000.0 / float(2.0 * delmax));
  del = max(0, min(delmax, 0.5 * (float(ma.SR) / freqC)));
  // sawN(2, f): a zero-mean saw, squared, differenced once and scaled, with the start blanked.
  saw2(f) = (2 * os.lf_sawpos(fc) - 1) : sq : diff1 : /(2) : *(1@1)
  with {
    fc = max(20.0, abs(f));
    diff1(x) = (x - x') / (2.0 / (float(ma.SR) / fc));
  };
};

// Linear ADSR that INTEGRATES its segments: changing attack, decay or release while a note sounds
// only changes the slope from that moment, so the level never jumps. (en.adsr computes the level from
// the time since the note started, so any change of a time makes the level jump.) Same shape as
// en.adsr for constant settings: linear attack, linear decay to the sustain level, and a linear
// release from wherever the level is. Only the sustain, a level and not a slope, is glided.
adsrI(at, dt, sl, rt, gate) = max(0, min(a, max(d, sl)) * (1 - r))
with {
  an = max(1, at * ma.SR);
  dn = max(1, dt * ma.SR);
  adelta = 1 / an;
  ddelta = (1 - sl) * (1 / dn);
  rdelta = 1 / max(1, rt * ma.SR);
  // The attack ramp and the decay line advance while the gate is high and stay frozen in the release.
  a = loop ~ _ with { loop(y) = select2(snap, select2(gate, y, y + adelta), adelta); };
  d = loop ~ _ with { loop(y) = select2(snap, select2(gate, y, y - ddelta), 1 + (an - 1) * ddelta); };
  r = loop ~ _ with { loop(y) = select2(gate, y + rdelta, 0); }; // release ramp, 0 while the gate is high
};

wave = glide(hslider("wave", 0, 0, 1, 0.01));
cutoff = glide(hslider("cutoff[unit:Hz][scale:log]", 300, 40, 8000, 1));
reso = glide(hslider("reso", 0.35, 0, 0.95, 0.01));
envAmt = glide(hslider("env_amount[unit:Hz]", 1800, 0, 8000, 1));
fdecay = hslider("filter_decay[unit:s]", 0.09, 0.005, 1, 0.001);
attack = hslider("attack[unit:s]", 0.001, 0.0005, 0.5, 0.0005);
dec = hslider("decay[unit:s]", 0.12, 0.005, 2, 0.001);
sus = glide(hslider("sustain", 0.2, 0, 1, 0.01));
rel = hslider("release[unit:s]", 0.03, 0.002, 2, 0.001);
level = glide(hslider("level[unit:dB]", -6, -40, 6, 0.1) : ba.db2linear); // dB to linear at control rate, then glide

osc = os.sawtooth(freq) * (1 - wave) + square(freq) * wave;
fenv = adsrI(0.0005, fdecay, 0, 0.02, gate);
fc = min(18000, cutoff + envAmt * fenv);
amp = adsrI(attack, dec, sus, rel, gate);

// fi.tf2snp (filters.lib, Julius O. Smith III, STK-4.3 licence) written out with one change: its
// csq = c*c is sq(c), so it makes no powf call per sample. It still calls tan() per sample (the
// bilinear frequency warp); that is the cost the TPT variant (psybass-tpt.dsp) avoids.
tf2snp(b2, b1, b0, a1, a0, w1) = fi.tf2np(b0d, b1d, b2d, a1d, a2d)
with {
  c = 1 / tan(w1 * 0.5 / ma.SR); // bilinear-transform scale-factor
  csq = sq(c);
  d = a0 + a1 * c + csq;
  b0d = (b0 + b1 * c + b2 * csq) / d;
  b1d = 2 * (b0 - b2 * csq) / d;
  b2d = (b0 - b1 * c + b2 * csq) / d;
  a1d = 2 * (a0 - csq) / d;
  a2d = (a0 - a1 * c + csq) / d;
};

// ve.moog_vcf_2bn (vaeffects.lib, Julius O. Smith III, STK-4.3 licence) with one change: sq(k) where the
// library writes k^2. With the resonance gliding, k is a per-sample signal, and k^2 then costs a JS
// pow() call per sample and voice; sq(k) is the same number. tf2snp is the copy above.
moogVcf(res, fr) = tf2snp(0, 0, b0, a11, a01, w1) : tf2snp(0, 0, b0, a12, a02, w1)
with {
  s = 1; // minus the open-loop location of all four poles
  w1 = 2 * ma.PI * max(fr, 20); // frequency-scaling parameter for the bilinear transform
  k = sqrt(2) * 0.99999 * res; // fourth root of the ladder's feedback gain
  b0 = s * s;
  s2k = sqrt(2) * k;
  a11 = s * (2 + s2k);
  a12 = s * (2 - s2k);
  a01 = b0 * (1 + s2k + sq(k));
  a02 = b0 * (1 - s2k + sq(k));
};

process = osc : moogVcf(reso, fc) : *(amp * gain * level) <: _, _;
