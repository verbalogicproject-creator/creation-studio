// Psytrance kick: phase-reset sine with a pitch envelope, a noise click and drive.
//
// Moving a control while a note sounds must not click (LABS 22): the continuous parameters glide
// (about 10 ms), and the amplitude and pitch envelopes integrate, so decay and pitch_decay can
// change mid-note without a jump.
declare name "Kick";
declare version "0.1.0";
declare options "[midi:on][nvoices:2]";
import("stdfaust.lib");

freq = hslider("freq", 60, 20, 2000, 0.01); // required by the poly host; the kick has its own tune
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

// Parameter glide: y[n] = x[n] + pole * (y[n-1] - x[n]), a one-pole with time constant tSm seconds
// (ba.tau2pole makes the time the same at any sample rate; it is the same filter as si.smooth).
// While a note starts (trig = 1) the pole is 0, so every glide jumps to its target: a fresh or
// long-asleep voice never glides in from a stale value, and a note starts on its exact frame.
trig = gate > gate';

// A square x*x compiles (Faust wasm backend) to a powf(x,2) call into JavaScript, per sample and voice.
// Multiplying by a clamped copy gives the same number (the product of two f32 values is exact in
// double, so it rounds the same way) and Faust does not see that the two factors are one signal.
sq(x) = x * min(1e30, max(-1e30, x));
tSm = 0.010; // glide time constant, s
pole = ba.tau2pole(tSm) * (1 - trig); // one multiply per sample, shared by every glide
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

// Attack-release envelope that INTEGRATES: changing the release time while a note sounds only changes
// the slope from that moment, so the level never jumps. (en.ar computes the level from the time since
// the trigger, so any change of a time makes the level jump.) Same shape as en.ar for constant
// settings: a linear attack, then a linear release that starts at the trigger.
arI(at, rt) = max(0, min(a, d))
with {
  an = max(1, at * ma.SR);
  adelta = 1 / an;
  rdelta = 1 / max(1, rt * ma.SR);
  a = loop ~ _ with { loop(y) = select2(trig, select2(y > 0, 0, y + adelta), adelta); };
  d = loop ~ _ with { loop(y) = select2(trig, y - rdelta, 1 + (an - 1) * rdelta); };
};

tune = glide(hslider("tune[unit:Hz]", 48, 30, 90, 0.1));
pitchAmt = glide(hslider("pitch_amount[unit:st]", 40, 0, 72, 0.1));
pitchDecay = hslider("pitch_decay[unit:s]", 0.04, 0.003, 0.3, 0.001);
decay = hslider("decay[unit:s]", 0.32, 0.05, 2, 0.001);
clickLvl = glide(hslider("click", 0.35, 0, 1, 0.01));
driveRaw = hslider("drive", 2, 1, 12, 0.01);
level = glide(hslider("level[unit:dB]", -3, -40, 6, 0.1) : ba.db2linear); // dB to linear at control rate, then glide

phasor(f) = (*(1 - trig) : +(f / ma.SR) : ma.frac) ~ _;
penv = arI(0.0001, pitchDecay);
aenv = arI(0.0005, decay);
f = tune * ba.semi2ratio(pitchAmt * sq(penv));
body = sin(2 * ma.PI * phasor(f)) * aenv * sqrt(aenv); // aenv^1.5 without a pow() call per sample
click = no.noise : fi.bandpass(1, 2500, 6000) * en.ar(0.0001, 0.004, gate) * clickLvl;
// The normaliser 1/tanh(drive) is computed at control rate and glided on its own, so gliding the
// drive adds no second per-sample tanh (a JS import call).
drive = glide(driveRaw);
norm = glide(1 / ma.tanh(driveRaw));
shape(x) = ma.tanh(x * drive) * norm;

process = (body + click) : shape : *(level * gain) <: _, _;
