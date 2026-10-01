// Psytrance kick, v2: phase-reset sine with a pitch envelope, a noise click, drive and a clipper.
//
// v2 (task A3a) keeps every v1 parameter address and meaning, and adds:
//   hold        the amplitude stays at full level this long before the decay starts, so the body can be
//               longer without a longer tail (0 = the v1 shape)
//   click_tone  centre frequency of the click's noise band (v1 had a fixed band, 2.5 to 6 kHz)
//   clip        a soft clipper after the drive: amount 0 is bypassed exactly; higher raises the level
//               of the body while the peak stays where it was (a cubic soft clip, no per-sample call)
// The defaults changed to a short psytrance kick (decay 0.12 s, tune 55 Hz, click tone 3.5 kHz; LABS 21:
// a 0.32 s kick masks the rolling bass, 0.12 s is clean).
//
// Moving a control while a note sounds must not click (LABS 22): the continuous parameters glide
// (about 10 ms), and the amplitude and pitch envelopes integrate, so decay, hold and pitch_decay can
// change mid-note without a jump.
declare name "Kick";
declare version "0.2.0";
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

// Attack-(hold-)release envelope that INTEGRATES: changing the release or hold time while a note
// sounds only changes the slope from that moment, so the level never jumps. (en.ar computes the level
// from the time since the trigger, so any change of a time makes the level jump.) Same shape as en.ar
// for constant settings: a linear attack, then a linear release that starts at the trigger.
// The hold is a flag, "fewer than at + hd seconds since the trigger": the release line only moves while
// the flag is down. A longer hold that arrives after the release began freezes the line where it is
// (the level stays), it never jumps back to full.
arI(at, rt) = max(0, min(a, d))
with {
  an = max(1, at * ma.SR);
  adelta = 1 / an;
  rdelta = 1 / max(1, rt * ma.SR);
  a = loop ~ _ with { loop(y) = select2(trig, select2(y > 0, 0, y + adelta), adelta); };
  d = loop ~ _ with { loop(y) = select2(trig, y - rdelta, 1 + (an - 1) * rdelta); };
};
ahrI(at, hd, rt) = max(0, min(a, d))
with {
  an = max(1, at * ma.SR);
  adelta = 1 / an;
  rdelta = 1 / max(1, rt * ma.SR);
  since = loop ~ _ with { loop(y) = select2(trig, min(1e7, y + 1), 0); }; // frames since the trigger
  holding = since < an + hd * ma.SR;
  a = loop ~ _ with { loop(y) = select2(trig, select2(y > 0, 0, y + adelta), adelta); };
  d = loop ~ _ with { loop(y) = select2(trig, y - rdelta * (1 - holding), 1 + (an - 1) * rdelta); };
};

tune = glide(hslider("tune[unit:Hz]", 55, 30, 90, 0.1));
pitchAmt = glide(hslider("pitch_amount[unit:st]", 40, 0, 72, 0.1));
pitchDecay = hslider("pitch_decay[unit:s]", 0.04, 0.003, 0.3, 0.001);
decay = hslider("decay[unit:s]", 0.12, 0.05, 2, 0.001);
hold = hslider("hold[unit:s]", 0, 0, 0.1, 0.001);
clickLvl = glide(hslider("click", 0.35, 0, 1, 0.01));
// The click tone moves a filter design, recomputed once per block from the slider (control rate); the
// click lasts 4 ms, so a move during a note reaches an already silent click.
clickTone = hslider("click_tone[unit:Hz][scale:log]", 3500, 1000, 8000, 10);
clipRaw = hslider("clip", 0.3, 0, 1, 0.01);
driveRaw = hslider("drive", 2, 1, 12, 0.01);
level = glide(hslider("level[unit:dB]", -3, -40, 6, 0.1) : ba.db2linear); // dB to linear at control rate, then glide

phasor(f) = (*(1 - trig) : +(f / ma.SR) : ma.frac) ~ _;
penv = arI(0.0001, pitchDecay);
aenv = ahrI(0.0005, hold, decay);
f = tune * ba.semi2ratio(pitchAmt * sq(penv));
body = sin(2 * ma.PI * phasor(f)) * aenv * sqrt(aenv); // aenv^1.5 without a pow() call per sample
click = no.noise : fi.bandpass(1, clickTone / 1.55, clickTone * 1.55) * en.ar(0.0001, 0.004, gate) * clickLvl;
// The normaliser 1/tanh(drive) is computed at control rate and glided on its own, so gliding the
// drive adds no second per-sample tanh (a JS import call).
drive = glide(driveRaw);
norm = glide(1 / ma.tanh(driveRaw));
shape(x) = ma.tanh(x * drive) * norm;


// Soft clipper after the drive. z = gain * x is clipped by the cubic 1.5 (z - z^3 / 3), which reaches
// exactly 1 at z = 1 and stays there, so a full-scale input still peaks at 1 whatever the amount and
// the body gets louder (a 4x gain at full amount). Mixed in by the amount: 0 is x itself, bit for bit.
clipAmt = glide(clipRaw);
clipGain = 1 + 3 * clipAmt;
clipper(x) = x + clipAmt * (1.5 * (z - z * sq(z) / 3) - x) with { z = max(-1, min(1, x * clipGain)); };

// Accent (task A13): the engine sets `accent_on` to 1 on the voice of an accented note (and 0 on any other) before its gate; the note is
// louder by `accent_gain` dB. A note's velocity stays free: it is the accent flag that does this, not velocity 127.
accentOn = hslider("accent_on[hidden:1]", 0, 0, 1, 1); // not "accent": the Acid module has a knob of that name
accentGain = hslider("accent_gain[unit:dB]", 4, 0, 8, 0.1);
accentMul = 1 + accentOn * (ba.db2linear(accentGain) - 1);
process = (body + click) : shape : clipper : *(level * gain * accentMul) <: _, _;
