// Acid: a one-voice acid bass (task A12), after the sound of the Roland TB-303 (a trademark of its owner; this module is our own
// design and uses no code from that instrument or from any plugin that models it).
//
//   oscillator  saw / square toggle (`wave`). The saw is the anti-aliased saw of psybass (os.sawtooth, written out with sq()). The
//               square is SHAPED FROM THE SAW, as in the original: a comparator with a threshold th and a soft edge acts on the saw,
//               so it is not a perfect 50 % square, and th rises with pitch (the duty cycle falls from 0.5 at 55 Hz to about 0.37 at
//               440 Hz, the way the original's square narrows up the keyboard). Its mean (-th) is added back.
//   filter      a four-stage low-pass ladder with coupling between neighbouring stages (the diode ladder's character: a gentle knee,
//               about 20 dB/oct between cutoff x2 and x4, towards 24 dB/oct above), solved with the zero-delay-feedback method
//               (trapezoidal integrators, the tridiagonal system solved in closed form each sample, so the resonance stays in tune
//               at any cutoff) and a saturating feedback path. Not the Faust library's ve.diodeLadder: that one saturates its input
//               with a cubic that costs a powf call per sample and its feedback is linear.
//   envelopes   one decay envelope on the filter (3 ms attack, exponential decay `decay`), swept by `env_mod`; the amplifier is
//               gate-shaped: 1.5 ms attack, held while the gate is up (with a slow 3 s droop, like the original's VCA), and an
//               8 ms exponential tail after the gate falls. No ADSR, and velocity does not change loudness.
//   accent      the engine sends an accented note at velocity 127 (gain 1.0): `gain` >= 0.99 means accent. Unaccented notes are sent at
//               their velocity (about 0.8 at most) and that never changes the loudness. On an accented note, by the `accent` knob:
//               louder (up to +4 dB), more filter envelope (up to x2), the filter decay forced to its minimum (0.2 s), and the
//               ACCENT BUILD-UP: a value that jumps toward 1 by half of the way on each accented note-on and falls back with a 200 ms
//               time constant, so consecutive accents push the cutoff higher (up to +1.5 octaves) each time. Same model as the patch
//               bay's `accent_build` source (engine/bay.ts), so a cable and the knob agree.
//   slide       the engine's slide (a note that arrives while the gate is up changes `freq` with no new gate edge): the pitch glides
//               with a fixed RC in Hz, time constant 20 ms (95 % of the interval after 60 ms), whatever the interval; the filter
//               envelope and the amplitude do not restart.
//   drive       a cubic soft clip after the filter (the pedal after the box), exactly bypassed at 0, level normalised at control rate.
//
// Quick list for a panel (Worker B): cutoff, reso, env_mod, decay, accent, drive. Plates: Osc (wave), Filter (cutoff, reso), Envelope
// (env_mod, decay), Accent and Slide (accent), Drive (drive), Output (tune, level). freq, gain and gate are the voice inputs (the engine writes them).
// No per-sample JavaScript math: every exp, pow and tan is computed once per block from the sliders, or is a polynomial.
declare name "Acid";
declare version "0.1.0";
declare options "[midi:on][nvoices:1]";
import("stdfaust.lib");

freq = hslider("freq", 55, 20, 2000, 0.01);
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

// Glide of the knobs (10 ms one-pole; on a new note the pole is 0 so a note starts at its own values).
snap = gate > gate';
pole = ba.tau2pole(0.010) * (1 - snap);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

// A square x*x compiles (Faust wasm backend) to a powf call into JavaScript, per sample: multiply by a clamped copy instead.
sq(x) = x * min(1e30, max(-1e30, x));

// ---------- pitch ----------
tuneKnob = hslider("tune[unit:st][plate:Output][label:Tune]", 0, -12, 12, 0.01);
tuneRatio = glide(ba.semi2ratio(tuneKnob));
SLIDE_TAU = 0.020; // s: 95 % of the interval after 60 ms
spole = ba.tau2pole(SLIDE_TAU) * (1 - snap);
pitch = (loop ~ _ with { loop(y) = freq + spole * (y - freq); }) * tuneRatio;

// ---------- oscillator ----------
delmax = 2047;
fq = max(96000.0 / float(2.0 * delmax), abs(pitch));
period = float(ma.SR) / fq;
// sawN(2, f) (oscillators.lib, Julius O. Smith III, STK-4.3) with its x*x written sq(x): the same saw as psybass.
saw = (2 * os.lf_sawpos(fq) - 1) : sq : diff1 : /(2) : *(1@1) with { diff1(x) = (x - x') * period / 2; };
// The comparator on the saw: duty = (1 - th) / 2, th from 0.02 at 55 Hz by 0.08 per octave (0..0.4); an edge 1/EDGE wide.
th = glide(max(0, min(0.4, 0.02 + 0.08 * 1.442695 * log(max(20, freq * ba.semi2ratio(tuneKnob)) / 55.0)))); // from the note, at control rate
EDGE = 6;
square = max(-1, min(1, (saw - th) * EDGE)) + th;
wave = glide(hslider("wave[plate:Osc][label:Saw_Square]", 0, 0, 1, 1));
osc = saw * (1 - wave) + square * wave;

// ---------- accent ----------
accentRaw = hslider("accent[plate:Accent_and_Slide][label:Accent]", 0.5, 0, 1, 0.01);
accentAmt = glide(accentRaw); // for the per-sample uses; anything that feeds exp or pow at control rate takes accentRaw
isAccent = gain >= 0.99; // velocity 127 is the accent convention
accFlag = glide(isAccent);
ACC_STEP = 0.5;
ACC_TAU = 0.2;
accPole = exp(-1 / (ACC_TAU * ma.SR));
trig = snap * isAccent;
// The build-up: the leaky integrator jumps toward 1 on each accented note-on and falls back.
accBuild = loop ~ _ with { loop(y) = ydec + trig * (1 - ydec) * ACC_STEP with { ydec = y * accPole; }; };

// ---------- the filter envelope ----------
since = loop ~ _ with { loop(y) = select2(snap, min(1e7, y + 1), 0); };
decayRaw = hslider("decay[unit:s][scale:log][plate:Envelope][label:Decay]", 0.5, 0.2, 2.5, 0.01);
DECAY_MIN = 0.2;
decayEff = decayRaw + accentRaw * isAccent * (DECAY_MIN - decayRaw) * (decayRaw > DECAY_MIN);
dpole = exp(-1 / (decayEff * ma.SR));
dcy = loop ~ _ with { loop(y) = select2(snap, y * dpole, 1); };
fenv = dcy * min(1, since / (0.003 * ma.SR));

// 2^x for x in [0, 8) without a powf: exp(z), z = x ln2 / 8, by a degree-6 series (error 2e-5), squared three times.
exp2p(x) = sq(sq(sq(e))) with { z = x * 0.0866433976; e = 1 + z * (1 + z * (0.5 + z * (0.16666667 + z * (0.041666667 + z * (0.008333333 + z * 0.001388889))))); };
ENV_OCT = 4.5; // env_mod 1 = a sweep of 4.5 octaves above the cutoff
ACC_ENV = 1.0; // an accented note sweeps (1 + accent) times as far
ACC_OCT = 1.5; // the build-up adds up to 1.5 octaves
envMod = glide(hslider("env_mod[plate:Envelope][label:Env_mod]", 0.5, 0, 1, 0.01));
octaves = ENV_OCT * envMod * fenv * (1 + ACC_ENV * accentAmt * accFlag) + ACC_OCT * accentAmt * accBuild;

cutoffRaw = hslider("cutoff[unit:Hz][scale:log][plate:Filter][label:Cutoff]", 400, 30, 8000, 1);
cutoff = glide(cutoffRaw);
// `cutoff` is where the resonance peak sits (the stage frequency, as on a Moog ladder; the response is 3 dB down near 0.3 x cutoff at
// reso 0 and falls 15 to 21 dB/oct above it). Capped so the Pade tan below stays in range (stage frequency under 0.38 fs).
fc = min(0.36 * ma.SR, cutoff * exp2p(min(7.9, octaves)));

// ---------- the ladder ----------
EPS = 0.2; // coupling between neighbouring stages
KCRIT = 5.43; // the feedback gain at which the loop reaches 180 degrees and unit gain (computed from the stage equations for EPS)
W180 = 1.010; // the frequency of that crossing, in units of the stage frequency: the resonance sits there
KMAX = 0.985 * KCRIT;
SATL = 4.0; // the feedback saturates smoothly above this level
resoRaw = hslider("reso[plate:Filter][label:Resonance]", 0.6, 0, 1, 0.01);
reso = glide(resoRaw);
k = reso * KMAX;
inGain = 1 + 0.25 * k; // part of the bass the feedback takes away is put back
// Pade [3/2] tan, good to x = 1.2.
ftan(x) = x * (15 - x2) / (15 - 6 * x2) with { x2 = sq(x); };
G = ftan(ma.PI * fc / (W180 * ma.SR));
// Trapezoidal integrators, the stage equations v1' = (u - v1) + EPS (v2 - v1), vi' = (v(i-1) - vi) + EPS (v(i+1) - vi), v4' = v3 - v4,
// solved for the new states by a tridiagonal (Thomas) elimination; w_i is the state, w_i' = 2 v_i - w_i.
// Faust turns a product that has the same signal twice (g * g * ...) into a powf call, per sample. Each extra factor of g in a product
// is therefore a differently clamped copy of g (the clamps never act: g is below 3), which Faust does not see as the same signal.
body(w1, w2, w3, w4, g, kk, x) = 2 * v1 - w1, 2 * v2 - w2, 2 * v3 - w3, 2 * v4 - w4, v4
with {
  cp(n, a) = min(1e30 * n, max(-1e30 * n, a));
  gB = cp(1.1, g); gC = cp(1.2, g); gD = cp(1.3, g); gE = cp(1.4, g); gF = cp(1.5, g); gH = cp(1.6, g);
  gc = g * EPS;
  d = 1 + g * (1 + EPS);
  r1 = 1 / d;
  c1 = gc * r1; // c'1 (the super-diagonal is -g EPS, so c' = -gc / d with the sign folded in below)
  den2 = d - gB * c1;
  r2 = 1 / den2;
  c2 = gc * r2;
  den3 = d - gC * c2;
  r3 = 1 / den3;
  c3 = gc * r3;
  den4 = (1 + g) - gD * c3;
  r4 = 1 / den4;
  // the forward sweep for the right-hand side (w1 + g u, w2, w3, w4), the u part kept apart: q = q0 + h u
  q10 = w1 * r1;  h1 = g * r1;
  q20 = (w2 + g * q10) * r2;  h2 = gE * h1 * r2;
  q30 = (w3 + g * q20) * r3;  h3 = gF * h2 * r3;
  q40 = (w4 + g * q30) * r4;  h4 = gH * h3 * r4;
  // the loop: u = x - fb, fb = sat(k v4) where v4 = q40 + h4 u; the linear solution first, then its feedback is saturated
  uLin = (x - kk * q40) / (1 + kk * h4);
  f = x - uLin;
  fs = f / sqrt(1 + sq(f / SATL));
  u = x - fs;
  q1 = q10 + h1 * u;
  q2 = q20 + h2 * u;
  q3 = q30 + h3 * u;
  q4 = q40 + h4 * u;
  v4 = q4;
  v3 = q3 + c3 * v4;
  v2 = q2 + c2 * v3;
  v1 = q1 + c1 * v2;
};
ladder = ((\(w1, w2, w3, w4, g, kk, x).(body(w1, w2, w3, w4, g, kk, x))) ~ si.bus(4)) : (!, !, !, !, _);
// the inputs after the four fed back states: g, kk, x
filter(x) = (G, k, x * inGain) : ladder;

// ---------- drive ----------
driveAmt = glide(hslider("drive[plate:Drive][label:Drive]", 0, 0, 1, 0.01));
CEIL = 0.8;
driveGain = (1 + 15 * driveAmt) / CEIL;
drive(x) = x + driveAmt * (CEIL * 1.5 * (z - z * sq(z) / 3) - x) with { z = max(-1, min(1, x * driveGain)); };

// ---------- the amplifier ----------
ATK = 0.0015;
RELTAU = 0.008;
relPole = exp(-1 / (RELTAU * ma.SR));
gEnv = loop ~ _ with { loop(y) = select2(gate, y * relPole, min(1, y + 1 / (ATK * ma.SR))); };
dropPole = exp(-1 / (3.0 * ma.SR));
droop = loop ~ _ with { loop(y) = select2(snap, y * dropPole, 1); };
accGain = glide(ba.db2linear(4 * accentRaw * isAccent));
level = glide(ba.db2linear(hslider("level[unit:dB][plate:Output][label:Level]", -6, -40, 6, 0.1)));

voice = osc : filter : drive : *(gEnv * droop * accGain * level);
process = voice <: _, _;
