// Acid: a one-voice acid bass (task A12), after the sound of the Roland TB-303 (a trademark of its owner; this module is our own
// design; since A14 the filter and later the envelopes and the accent adapt equations and constants from Open303 (Robin Schmidt, MIT licence,
// notice in the module's licence record and at the ladder below). No code from JC303 (GPL) or a1k0n/303 (no licence) was read or used.
//
//   oscillator  saw / square toggle (`wave`). The saw is the anti-aliased saw of psybass (os.sawtooth, written out with sq()). The
//               square is SHAPED FROM THE SAW, as in the original: a comparator with a soft edge acts on the saw, so it is not a perfect
//               square; the threshold follows pitch, the duty falling from about 71 % at 55 Hz to about 45 % at 880 Hz (step 5).
//   filter      Open303's TB_303 form (step 1): four coupled stages, a 150 Hz high-pass and a cubic shaper in the feedback only,
//               solved with zero delay (trapezoidal, tridiagonal solve), so the resonance stays in tune at any cutoff. `cutoff` is where
//               the resonance sits (300 to 2400 Hz); 44 Hz and 24 Hz high-passes sit before and after it.
//   envelopes   the filter envelope: about 3 ms attack and an exponential decay `decay` (200 ms on an accent), swept by `env_mod` with the
//               biased mapping of step 2. The amp: 3 ms attack, a 1.23 s decay cut by the gate (release 1 ms, 50 ms on an accent), the filter
//               envelope leaking into the loudness (0.45), a 200 Hz 2-pole de-click (step 4). Velocity does not change loudness.
//               Step 7 adds filter and amp attack, sustain and release and `decay_sync` (all off at 0, then the classic sound exactly).
//   accent      the engine sends an accented note at velocity 127 (gain 1.0): `gain` >= 0.99 means accent. By the `accent` knob: more
//               filter envelope, the decay forced short, a bigger amp share of the filter envelope, and the accent circuit's diode-charged
//               smoother (its resistor follows the resonance), which does not reset between notes, so consecutive accents climb (step 3).
//   slide       a note that arrives while the gate is up changes `freq` with no new gate edge: the pitch glides with an RC in Hz, time
//               constant `slide_time` (default 20 ms, between Open303's 12 ms and the circuit's 22 ms); envelopes do not restart.
//   distortion  after the filter and the amp: off / overdrive / DS-1-like distortion / fuzz (`dist_type`), `drive` (0 is an exact
//               bypass) and `dist_tone` (step 6); the hard clips run 2x oversampled.
//
// Plates: Osc (wave), Filter (cutoff, reso), Envelope (env_mod, decay, step 7 shapes), Accent and Slide (accent, slide_time),
// Drive (dist_type, drive, dist_tone), Output (tune, level). freq, gain and gate are the voice inputs (the engine writes them).
// No per-sample JavaScript math: every exp, pow and tan is computed once per block from the sliders, or is a polynomial.
declare name "Acid";
declare version "0.2.0";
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
tuneKnob = hslider("tune[unit:st][plate:Output][label:Tune]", 0, -24, 24, 0.01);
tuneRatio = glide(ba.semi2ratio(tuneKnob));
// Slide (A14 step 5): an RC lag in Hz, constant time whatever the interval. The sources disagree: the circuit is 100k into 0.22 uF, a time
// constant of 22 ms (settled in about 60 ms), while Open303 uses 12 ms; the knob is the time constant, default 20 ms.
slideTau = hslider("slide_time[unit:s][plate:Accent_and_Slide][label:Slide]", 0.020, 0.005, 0.1, 0.001);
spole = ba.tau2pole(slideTau) * (1 - snap);
pitch = (loop ~ _ with { loop(y) = freq + spole * (y - freq); }) * tuneRatio;

// ---------- oscillator ----------
delmax = 2047;
fq = max(96000.0 / float(2.0 * delmax), abs(pitch));
period = float(ma.SR) / fq;
// sawN(2, f) (oscillators.lib, Julius O. Smith III, STK-4.3) with its x*x written sq(x): the same saw as psybass.
saw = (2 * os.lf_sawpos(fq) - 1) : sq : diff1 : /(2) : *(1@1) with { diff1(x) = (x - x') * period / 2; };
// The square, shaped from the saw as in the original: a biased tanh-like comparator with a soft edge. The bias moves with the pitch so the
// duty cycle goes from about 71 % on the lowest notes to about 45 % on high ones (Whittle's measurement, as the research quotes it, unverified
// by us): duty = (1 - th) / 2, th from -0.42 at 45 Hz to +0.10 at 1 kHz, linear in pitch (log). The edge is tanh(G (saw - th)) (a rational
// tanh, no call); the mean (-th, for a hard edge) is added back.
SQ_G = 8.0;
thf = freq * ba.semi2ratio(tuneKnob);
th = glide(-0.42 + 0.52 * max(0, min(1, 1.442695 * log(max(20, thf) / 45.0) / 4.4739))); // from the note, at control rate
tanhr(x) = xc * (27 + sq(xc)) / (27 + 9 * sq(xc)) with { xc = max(-3, min(3, x)); };
square = tanhr(SQ_G * (saw - th)) + th;
wave = glide(hslider("wave[plate:Osc][label:Saw_Square]", 0, 0, 1, 1));
osc = saw * (1 - wave) + square * wave;

// ---------- accent ----------
accentRaw = hslider("accent[plate:Accent_and_Slide][label:Accent]", 0.5, 0, 1, 0.01);
accentAmt = glide(accentRaw); // for the per-sample uses; anything that feeds exp or pow at control rate takes accentRaw
isAccent = gain >= 0.99; // velocity 127 is the accent convention
// The accent circuit (A14 step 3), after Whittle's analysis of the original: an accented note does three things. (1) The main envelope's
// decay is forced to its shortest (200 ms). (2) The main envelope is added to the amplifier (the "primary reason for loudness"), by the knob.
// (3) The main envelope also charges a capacitor through a diode (it charges, it never discharges back through the diode) and a resistor that
// follows the RESONANCE knob (47k at 0 to 147k at full resonance, 1 uF: a time constant of 47 to 147 ms), and the capacitor voltage is added
// to the cutoff by the knob. The capacitor empties slowly through the mixing resistor and does NOT reset between notes, so on accents in a
// row each response curve starts higher than the last. The discharge time constant below (150 ms) and the sweep (ACC_OCT octaves at full
// accent) are our choices to be judged by ear: the report gives the circuit, not these numbers.
ACC_TAU_D = 0.15;
ACC_OCT = 1.5;
accTauC = 0.047 + 0.1 * resoKnob; // seconds, 47 k to 147 k times 1 uF, from the resonance knob at control rate
accCharge = 1 - exp(-1 / (accTauC * ma.SR));
accDischarge = exp(-1 / (ACC_TAU_D * ma.SR));
accIn = isAccent * fenv;
accSmooth = loop ~ _ with { loop(y) = select2(accIn > y, y * accDischarge, y + (accIn - y) * accCharge); };

// ---------- the filter envelope ----------
since = loop ~ _ with { loop(y) = select2(snap, min(1e7, y + 1), 0); };
// The shape controls beyond the original (A14 step 7): every one of them is OFF at its default (0), and then the signal path is exactly the
// classic one of steps 1 to 5 (selects and neutral elements only: x + 0, x * 1). 0 means "the original's way" for the times.
fenvAttack = hslider("fenv_attack[unit:s][plate:Envelope][label:Filter_attack]", 0, 0, 0.5, 0.001); // 0 = the classic 3 ms
fenvSustain = hslider("fenv_sustain[plate:Envelope][label:Filter_sustain]", 0, 0, 1, 0.01); // the level the decay settles to (0 = it dies away)
fenvRelease = hslider("fenv_release[unit:s][plate:Envelope][label:Filter_release]", 0, 0, 2, 0.01); // 0 = none: the envelope just goes on decaying
ampAttack = hslider("amp_attack[unit:s][plate:Envelope][label:Amp_attack]", 0, 0, 0.5, 0.001); // 0 = the classic 3 ms
ampSustain = hslider("amp_sustain[plate:Envelope][label:Amp_sustain]", 0, 0, 1, 0.01); // the level the long decay settles to (0 = it dies away)
ampRelease = hslider("amp_release[unit:s][plate:Envelope][label:Amp_release]", 0, 0, 2, 0.01); // 0 = the classic 1 ms (50 ms on an accent)
decaySync = hslider("decay_sync[plate:Envelope][label:Decay_sync]", 0, 0, 16, 0.25); // 0 = free (the Decay knob); else the decay is this many 1/16 notes
bpm = hslider("bpm[unit:BPM][hidden:1][plate:Envelope]", 145, 20, 400, 0.01); // written by the host from the song's tempo
decayKnob = hslider("decay[unit:s][scale:log][plate:Envelope][label:Decay]", 0.5, 0.2, 2, 0.01);
decayRaw = select2(decaySync > 0, decayKnob, max(0.05, decaySync * 15 / bpm));
DECAY_MIN = 0.2;
decayEff = select2(isAccent, decayRaw, min(decayRaw, DECAY_MIN)); // an accented note always gets the shortest decay (the knob scales the rest)
dpole = exp(-1 / (decayEff * ma.SR));
dcy = loop ~ _ with { loop(y) = select2(snap, y * dpole, 1); };
fatk = select2(fenvAttack > 0, 0.003, fenvAttack);
frelPole = select2(fenvRelease > 0, 1, exp(-1 / (max(0.001, fenvRelease) * ma.SR)));
frel = loop ~ _ with { loop(y) = select2(gate, y * frelPole, 1); };
fenv = (fenvSustain + (1 - fenvSustain) * dcy) * min(1, since / (fatk * ma.SR)) * frel;

// 2^x for x in [0, 8) without a powf: exp(z), z = x ln2 / 8, by a degree-6 series (error 2e-5), squared three times.
exp2p(x) = sq(sq(sq(e))) with { z = x * 0.0866433976; e = 1 + z * (1 + z * (0.5 + z * (0.16666667 + z * (0.041666667 + z * (0.008333333 + z * 0.001388889))))); };
// Cutoff knob and Env Mod, after Open303's measured mapping of a real unit (MIT, adapted): the knob is narrow, about 314 Hz to 2.4 kHz, and
// the envelope does the travelling. The envelope is biased: the cutoff is knob * 2^(scaler (env - offset)) with env running 1 -> 0, so the
// resting cutoff lies BELOW the knob (by scaler x offset octaves), raising Env Mod lowers it, and Env Mod never reaches zero travel
// (scaler is 0.74 to 0.86 octaves per unit of envelope at Env Mod 0 and 4.2 to 5.1 at 1). c is the knob's log position in the range.
CUT_LO = 313.8152786;
CUT_HI = 2394.411987;
cutoffRaw = hslider("cutoff[unit:Hz][scale:log][plate:Filter][label:Cutoff]", 800, 300, 2400, 1);
envModRaw = hslider("env_mod[plate:Envelope][label:Env_mod]", 0.5, 0, 1, 0.01);
cpos = max(0, min(1, log(cutoffRaw / CUT_LO) / log(CUT_HI / CUT_LO))); // control rate
envScaler = glide((1 - cpos) * (3.773996325 * envModRaw + 0.7369655942) + cpos * (4.194548788 * envModRaw + 0.8643449006));
envOffset = glide(0.04829293094 * cpos + 0.2943912014);
cutoff = glide(max(300, min(2400, cutoffRaw))); // the knob range, held by the module as well (a cable or an event can ask for more)
octaves = envScaler * (fenv - envOffset) + ACC_OCT * accentAmt * accSmooth;
// `cutoff` is where the resonance peak sits at rest (the stage frequency x sqrt 2); the response is 3 dB down near 0.1 x that and falls about
// 18 dB/oct above it. The instantaneous cutoff is floored at 200 Hz (Open303's floor) and capped so the Pade tan below stays in range.
// 2^x for x < 0 is 2^(x + 2) / 4.
fc = max(200, min(0.36 * ma.SR, cutoff * 0.25 * exp2p(max(0, min(7.9, octaves + 2)))));

// ---------- the ladder ----------
// The structure and several constants are adapted from Open303 (Robin Schmidt, rosic_TeeBeeFilter, MIT licence, notice in this module's
// licence record): its TB_303 mode, a form by mystran and kunn. Four COUPLED stages, the first at twice the rate (the half-value
// capacitor of the real filter), a high-pass at 150 Hz in the resonance feedback path and the saturator in that path only:
//   y1' = 2w (y0 - y1 + y2)   y2' = w (y1 - 2 y2 + y3)   y3' = w (y2 - 2 y3 + y4)   y4' = w (y3 - 2 y4)
//   y0 = in - highpass(k shape(y4)),  shape(x) = x - x^3 / 6 with x held to +-sqrt 2,  k = 17 r,  r the skewed resonance knob
// (Open303's skew (1 - exp(-3 r)) / (1 - exp(-3)) and its output gain (1 + r), and the 150 Hz, are used as they are.) The loop gain reaches
// 1 at 180 degrees when k = 17.006 (computed from these equations) at w = sqrt 2 x the stage rate, so `cutoff` here is where the
// resonance sits, and the response falls 18.6 dB/oct between cutoff x2 and x4.
// What differs from Open303: it steps these equations explicitly (the feedback comes from the last sample), 4 times oversampled, with the
// stage rate from a rational fit. Here the stages are integrated with the trapezoidal rule, prewarped at the stage rate, and the loop is
// solved in the same sample (zero delay): the tuning holds at any cutoff without oversampling, and the saturation acts on the linear
// solution's feedback (it is applied to the feedback amount, which is then used for the update).
KCRIT = 17.0; // the feedback gain at the brink of oscillation
W180 = 1.4142; // the loop's 180 degree frequency in units of the stage rate
HPFB = 150.0; // Hz, the high-pass in the feedback
SHAPEMAX = 1.41421356;
resoKnob = hslider("reso[plate:Filter][label:Resonance]", 0.6, 0, 1, 0.01);
resoSk = glide((1 - exp(-3 * resoKnob)) / (1 - exp(-3))); // the knob's skew, at control rate, then glided
k = resoSk * KCRIT;
// The passband gain that the feedback takes away is put back, as Open303 does: g = (1 + r) ((k17 - 1) r + 1) where k17 is its feedback
// factor over 17 at this cutoff (a polynomial in the cutoff over the sample rate, its constants taken from Open303's TB_303 mode: it is
// 1 at low cutoffs and 1.7 at 2.4 kHz, so the compensation grows as the passband gets wider).
fcc = min(fc, 3000); // the polynomial and the linear correction are only fitted up to about this cutoff
fxn = fcc / ma.SR * 0.70710678;
kPoly = fxn * (fxn * (fxn * (fxn * (fxn * (fxn + 7198.6997) - 5837.7917) - 476.47308) + 614.95611) + 213.87126) + 16.998792;
// That alone leaves the level 6 dB down at a 2 kHz cutoff and 6 dB up at 300 Hz when the resonance goes from 0 to 1 (measured, acid-probe.ts),
// so a second, linear-in-cutoff correction (tuned by that measurement; ours, not Open303's) evens it out within about 3 dB.
RESO_COMP = 0.53;
outGain = (1 + resoSk) * ((kPoly / 17 - 1) * resoSk + 1) * max(0.5, 1 + resoSk * RESO_COMP * (fcc / 600 - 1));
// Pade [3/2] tan, good to x = 1.2.
ftan(x) = x * (15 - x2) / (15 - 6 * x2) with { x2 = sq(x); };
G = ftan(ma.PI * fc / (W180 * ma.SR));
GH = ftan(ma.PI * HPFB / ma.SR);
// Trapezoidal integrators; w_i is the state of stage i, w_i' = 2 v_i - w_i. The system (I - G A) v = w + G b u is tridiagonal (diagonal
// 1 + 2G, super-diagonal -2G, -G, -G, sub-diagonal -G), solved by Thomas elimination with the u part kept apart: v4 = q40 + h4 u.
// The feedback high-pass is a one-pole TPT stage with state s: hp(z) = (z - s) / (1 + gh), s' = s + 2 (z - s) gh / (1 + gh).
// Faust turns a product that has the same signal twice (g * g * ...) into a powf call, per sample. Each extra factor of g in a product
// is therefore a differently clamped copy of g (the clamps never act: g is below 3), which Faust does not see as the same signal.
body(w1, w2, w3, w4, s, g, kk, x) = 2 * v1 - w1, 2 * v2 - w2, 2 * v3 - w3, 2 * v4 - w4, s + 2 * (zs - s) * gh1, v4
with {
  cp(n, a) = min(1e30 * n, max(-1e30 * n, a));
  gB = cp(1.1, g); gC = cp(1.2, g); gD = cp(1.3, g); gE = cp(1.4, g); gF = cp(1.5, g); gH = cp(1.6, g);
  d = 1 + 2 * g;
  r1 = 1 / d;
  c1 = 2 * g * r1;
  den2 = d - gB * c1;
  r2 = 1 / den2;
  c2 = g * r2;
  den3 = d - gC * c2;
  r3 = 1 / den3;
  c3 = g * r3;
  den4 = d - gD * c3;
  r4 = 1 / den4;
  q10 = w1 * r1;  h1 = 2 * g * r1;
  q20 = (w2 + g * q10) * r2;  h2 = gE * h1 * r2;
  q30 = (w3 + g * q20) * r3;  h3 = gF * h2 * r3;
  q40 = (w4 + g * q30) * r4;  h4 = gH * h3 * r4;
  // the loop: u = x - hp(z), z = shape(k v4), v4 = q40 + h4 u. The linear solution first (z = k v4), then its feedback amount is shaped.
  gh1 = GH / (1 + GH);
  hpk = 1 / (1 + GH);
  uLin = (x - (kk * q40 - s) * hpk) / (1 + kk * h4 * hpk);
  zLin = kk * (q40 + h4 * uLin);
  zc = max(0 - SHAPEMAX, min(SHAPEMAX, zLin));
  zs = zc - zc * sq(zc) / 6;
  u = x - (zs - s) * hpk;
  q1 = q10 + h1 * u;
  q2 = q20 + h2 * u;
  q3 = q30 + h3 * u;
  q4 = q40 + h4 * u;
  v4 = q4;
  v3 = q3 + c3 * v4;
  v2 = q2 + c2 * v3;
  v1 = q1 + c1 * v2;
};
ladder = ((\(w1, w2, w3, w4, s, g, kk, x).(body(w1, w2, w3, w4, s, g, kk, x))) ~ si.bus(5)) : (!, !, !, !, !, _);
// The passband compensation can lift the resonant peak at a high cutoff by 10x; a soft limit at 3 (slope 1 at 0, 0.95 at 1) keeps the
// output bounded however the envelope and the resonance are set.
SOFTMAX = 3.0;
softOut(x) = x / sqrt(1 + sq(x / SOFTMAX));
filter(x) = ((G, k, x) : ladder) * outGain : softOut;

// ---------- distortion with types (A14 step 6) ----------
// After the filter AND after the amplifier (so the resonant peak, the loudest part, clips first and screams, and the accent's loudness drives
// it harder). Three characters, our own models of the usual acid pedals (the pedal numbers in the research are unverified snippets: tuned by ear):
//   1 overdrive   a high-pass at 250 Hz picks the part that is clipped (the low band goes round it), gain up to 24 dB, a smooth asymmetric clip
//   2 distortion  DS-1 like: 120 Hz high-pass, a treble pre-emphasis, gain up to 40 dB, a HARD clip, a tone control that crosses a low-pass
//                 and a high-pass at 700 Hz (the "mid scoop" of that pedal's tone control)
//   3 fuzz        gain up to about 60 dB, a bias before the clip (asymmetric: even harmonics), the same kind of tone control at 1 kHz
// `drive` is the amount (0 is an exact bypass; small values blend in), `dist_tone` the tone (dark to bright). The level is evened by a constant per
// type, from the measurement in acid-probe.ts (the riff stays within about 3 dB from drive 0 to 1).
distType = hslider("dist_type[plate:Drive][label:Type]", 1, 0, 3, 1); // 0 off, 1 overdrive, 2 distortion, 3 fuzz
driveKnob = hslider("drive[plate:Drive][label:Drive]", 0, 0, 1, 0.01);
toneKnob = hslider("dist_tone[plate:Drive][label:Tone]", 0.5, 0, 1, 0.01);
wetMix = glide(min(1, driveKnob * 8) * (distType > 0.5));
hclip(x) = max(-1, min(1, x));
// the tone control of the pedals: a low-pass and a high-pass at the same corner, crossed by the knob (a scoop in the middle)
tilt(hz, t, x) = (1 - t) * lo + t * (x - lo) with { lo = x : onepoleLp(ftan(ma.PI * hz / ma.SR)); };
OD_OUT = 0.42; DS_OUT = 0.84; FZ_OUT = 0.76;
gOD = glide(1 + 15 * driveKnob);
gDS = glide(1 + 99 * driveKnob);
gFZ = glide(1 + 999 * driveKnob * driveKnob);
tone = glide(toneKnob);
toneHz = 1500 * exp(toneKnob * 2.0794415); // 1.5 kHz to 12 kHz, control rate
od(x) = low + (clipped : onepoleLp(ftan(ma.PI * toneHz / ma.SR))) with { hi = hp1(250, x); low = x - hi; clipped = OD_OUT * 2 * (tanhr(gOD * hi * 0.5 + 0.12) - tanhr(0.12)); };
// 2x oversampling of the hard clips (aliasing measured without it: -37 to -43 dB for the distortion, -20 to -24 dB for the fuzz, against the
// harmonics, at 880 Hz and 1760 Hz, resonance 0.9; see acid-dist-probe.ts): the input is interpolated to the half-sample points (a cubic through
// four samples), the clip runs on both, and a half-band low-pass (a Hann-windowed sinc, taps 0.5, .3056, -.0732, .0198, -.0017 either side)
// brings it back to the sample rate. Delay: 5 samples.
os2(f, x) = 0.5 * f(xs(0)) + H1 * (mid(0) + mid(-1)) + H3 * (mid(1) + mid(-2)) + H5 * (mid(2) + mid(-3)) + H7 * (mid(3) + mid(-4))
with {
  H1 = 0.3056; H3 = -0.0732; H5 = 0.0198; H7 = -0.0017;
  xs(j) = x@(5 - j);
  mid(j) = f((0 - xs(j - 1) + 9 * xs(j) + 9 * xs(j + 1) - xs(j + 2)) / 16);
};
ds(x) = DS_OUT * tilt(700, tone, os2(\(v).(hclip(gDS * v * 0.5)), xe)) * 1.6 with { xh = hp1(120, x); xe = xh + hp1(2000, xh); };
fz(x) = FZ_OUT * tilt(1000, tone, os2(\(v).(hclip(gFZ * v * 0.5 + 0.35) - hclip(0.35)), x)) * 1.6;
dist(x) = x + wetMix * (select2(distType > 2.5, select2(distType > 1.5, od(x), ds(x)), fz(x)) - x);

// ---------- the amplifier ----------
// A14 step 4, after the original's VCA and Open303's amplifier (MIT, adapted constants): the amplitude envelope is about 3 ms of attack and a LONG
// exponential decay (time constant 1.23 s, Open303's) that the gate cuts: a short release, 1 ms on a normal note and 50 ms on an accented one
// (time constants). On top of it the MAIN envelope (the filter's) leaks into the loudness on every note, 0.45 of it, plus the accent's share
// (ACC_AMP x the knob, from step 3), only while the gate is up. The sum goes through a 2-pole low-pass at 200 Hz (the "de-click"): the 1 ms
// release would click without it. A new note (the gate edge) restarts the decay; a slid note holds the gate and restarts nothing.
ATK = select2(ampAttack > 0, 0.003, ampAttack);
AMP_DECAY = 1.23; // s, time constant
REL_NORMAL = 0.001;
REL_ACCENT = 0.050;
LEAK = 0.45;
ACC_AMP = 2.0; // Open303 uses 4; halved here: at knob 1 the accent is about 9.5 dB louder at its start (tuned by ear later)
DECLICK_HZ = 200.0;
relTau = select2(ampRelease > 0, select2(isAccent, REL_NORMAL, REL_ACCENT), ampRelease);
relPole = exp(-1 / (relTau * ma.SR));
// the gate envelope: rises over ATK while the gate is up, falls by the release pole when it is not
gEnv = loop ~ _ with { loop(y) = select2(gate, y * relPole, min(1, y + 1 / (ATK * ma.SR))); };
dropPole = exp(-1 / (AMP_DECAY * ma.SR));
droop = loop ~ _ with { loop(y) = select2(snap, y * dropPole, 1); };
ampRaw = gEnv * (ampSustain + (1 - ampSustain) * droop + (LEAK + ACC_AMP * accentAmt * isAccent) * fenv);
// The 2-pole de-click: a TPT state-variable low-pass (Butterworth damping), the coefficient from a constant.
declick = ((core ~ (_, _)) : (!, !, _))
with {
  gd = ftan(ma.PI * DECLICK_HZ / ma.SR);
  rr = 1.4142136;
  h = 1 / (1 + rr * gd + gd * gd);
  core(s1, s2, x) = s1n, s2n, lp
  with {
    hp = (x - (rr + gd) * s1 - s2) * h;
    bp = gd * hp + s1;
    lp = gd * bp + s2;
    s1n = gd * hp + bp;
    s2n = gd * bp + lp;
  };
};
ampOut = ampRaw : declick;
level = glide(ba.db2linear(hslider("level[unit:dB][plate:Output][label:Level]", -12, -40, 6, 0.1)));

// The high-passes of the original's signal path (Open303's values): about 44 Hz before the filter, 24 Hz after it.
onepoleLp(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
hp1(hz, x) = x - (x : onepoleLp(ftan(ma.PI * hz / ma.SR)));
voice = osc : hp1(44.486) : filter : hp1(24.167) : *(ampOut) : dist : *(level);
process = voice <: _, _;
