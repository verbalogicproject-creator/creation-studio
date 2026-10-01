// Psy Bass v2 (task A3a): a mono-style bass voice on a cheap zero-delay-feedback filter.
//
//   oscillators  saw and a pulse (width 0.1 to 0.5, 0.5 = square) blended by `wave`, plus a sine sub one
//                octave below (`sub`), which skips the filter
//   filter       two cascaded TPT (Zavalishin) state-variable low-pass stages with a Pade tan; `reso`
//                is mapped to damping, and a gain compensation keeps the loudness about constant as
//                reso rises (the TPT stage keeps its passband gain, a Moog ladder loses it)
//   envelopes    the amplitude envelope is an integrating AHDSR; the filter envelope has its own
//                attack, hold and decay (sustain 0)
//   drive        a cubic soft clip after the filter and sub, before the amplitude envelope; amount 0 is
//                bypassed exactly
//   slide        303 style: a note that arrives while a voice is held (EngineEvent.slide, see
//                packages/synth/src/engine/core.ts) changes `freq` without a new gate edge. The
//                envelopes are not restarted and the pitch glides to it over `slide_time`.
//
// Tempo-locked envelope (task A4-sync). With `sync` on, the amplitude envelope is exactly one 1/16 note
// long (step = 15 / bpm seconds; `bpm` is written by the host, hidden from the UI) and is finished before
// the next step, so the bass cannot overflow into the next note:
//   attack (ms, clamped to the step) | hold (ms, clamped to what is left) | decay | sustain | release
//   rem     = step - attack - hold
//   release = sync_release * rem (at least 2 ms)      decay = min(sync_decay, 1 - sync_release) * rem
//   so decay + release <= 1: the release wins the remainder; dragging it up shortens the decay.
// The note is released at step - release after its start whatever the gate does (a held or overlapping
// note never crosses the step). The timer is `since`; it restarts on a slide (the engine bumps `retrig`).
// A slide re-arms the timer without restarting the attack: the hold and decay restart from the current
// level and, if the release had begun, the release ramps back up over the attack time, at least 4 ms (no jump).
// `env_link` makes the filter envelope the amplitude envelope (scaled by env_amount).
// With sync off the module is bit-identical to v2 (the goldens do not change).
//
// Replaces the Moog-ladder module (removed in A11, it used a library filter of unclear licence) and the earlier psybass-tpt. Every v1 parameter
// address and default is kept, so saved songs load; new parameters start neutral (sub 0, drive 0, hold 0).
//
// reso mapping. A 4-pole ladder with feedback k = 4*reso has |H(fc)| = 0.25 / (1 - reso), so its
// resonant peak grows as 1/(1-reso) and it self-oscillates at reso = 1. Two 2-pole stages that each
// peak at Q give Q^2 at fc, so Q = 0.5 / sqrt(1 - reso) and damping R = 1 / (2 Q) = sqrt(1 - reso).
// At reso 0 both stages are critically damped (R = 1, the ladder's -12 dB at fc); at 0.95 the peak is
// +14 dB, as for the ladder. Unlike the ladder, the cascade never self-oscillates (R stays > 0).
//
// Moving a control while a note sounds must not click (LABS 22): the continuous parameters glide
// (about 10 ms), and the envelopes integrate, so attack, hold, decay, sustain and release can change
// mid-note without a jump.
declare name "PsyBass"; // parameter addresses are /PsyBass/cutoff ... (the same as the removed Moog module, so saved songs map across)
declare version "0.3.0";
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

// Slide. The pitch glides in Hz with a one-pole whose time constant is slide_time / 5, so it has covered
// all but 0.7 % of the interval (4 to 6 cents for a fifth or an octave) after slide_time. A new note
// (snap = 1) jumps at once; a slid note (the engine changes freq while the gate stays up) glides.
slideTime = hslider("slide_time[unit:s]", 0.06, 0.005, 0.5, 0.001);
spole = ba.tau2pole(slideTime / 5) * (1 - snap); // one exp per block
pitch = loop ~ _ with { loop(y) = freq + spole * (y - freq); };

// The pulse: os.pulsetrainN(2, f, duty) (oscillators.lib, Julius O. Smith III, STK-4.3 licence), written
// out with one change: its sawN polynomial x*x is sq(x), so the wave makes no powf call per sample.
// Every other expression is the library's. duty = pw. The two levels of the raw pulse are 2 pw and
// 2 pw - 2 (zero mean), so it is scaled to a peak of 1: at pw 0.5 that is the square, unchanged.
// The saw is the same sawN(2, f) (the library's os.sawtooth), so one saw feeds both the saw and the pulse:
// the pulse is that saw minus a copy of it delayed by pw periods. The frequency is clamped to 23.4 Hz,
// the lowest at which a delay of half a period fits the library's 2047-frame line.
delmax = 2047; // the library's DELPWR2 - 1
fq = max(96000.0 / float(2.0 * delmax), abs(pitch));
period = float(ma.SR) / fq; // frames per period: the only per-sample division of the oscillator
// sawN(2, f): a zero-mean saw, squared, differenced once and scaled, with the start blanked.
saw = (2 * os.lf_sawpos(fq) - 1) : sq : diff1 : /(2) : *(1@1) with { diff1(x) = (x - x') * period / 2; };
pulse(pw) = diffdel(saw, del) * pnorm
with {
  diffdel(x, d) = x - x@int(d) * (1 - ma.frac(d)) - x@(int(d) + 1) * ma.frac(d);
  del = max(0, min(delmax, pw * period));
};

// Frames since the note began (the trigger, not a slide): the hold of both envelopes counts from it.
// A slide in sync mode (the engine bumps `retrig`) restarts the count too, without touching the attack.
bpm = hslider("bpm[unit:BPM]", 145, 20, 400, 0.01); // written by the host from the song's tempo (hidden in the UI)
retrig = hslider("retrig", 0, 0, 1000000, 1); // a counter the engine bumps when a slide lands on this voice (hidden)
syncOn = hslider("sync", 0, 0, 1, 1) > 0.5;
rearm = (retrig != retrig') * syncOn;
since = loop ~ _ with { loop(y) = select2(max(snap, rearm), min(1e7, y + 1), 0); };

// Linear AHDSR that INTEGRATES its segments: changing attack, hold, decay or release while a note sounds
// only changes the slope from that moment, so the level never jumps. (en.adsr computes the level from
// the time since the note started, so any change of a time makes the level jump.) Same shape as
// en.adsr for constant settings: linear attack, hold at full level, linear decay to the sustain level,
// and a linear release from wherever the level is. The hold is a flag, "fewer than attack + hold seconds
// since the note began": the decay line moves only while it is down, so a hold made longer after the
// decay began freezes the line where it is and never jumps the level back to full. Only the sustain, a
// level and not a slope, is glided.
ahdsrI(at, hd, dt, sl, rt, gate) = max(0, min(a, max(d, sl)) * (1 - r))
with {
  an = max(1, at * ma.SR);
  dn = max(1, dt * ma.SR);
  adelta = 1 / an;
  ddelta = (1 - sl) * (1 / dn);
  rdelta = 1 / max(1, rt * ma.SR);
  rrate = 1 / max(an, 0.004 * ma.SR); // the release falls back over the attack, but never faster than 4 ms (a steeper ramp is heard as a click)
  holding = since < an + hd * ma.SR;
  // The attack ramp and the decay line advance while the gate is high and stay frozen in the release.
  a = loop ~ _ with { loop(y) = select2(snap, select2(gate, y, y + adelta), adelta); };
  d = loop ~ _ with { loop(y) = select2(snap, select2(gate, y, y - ddelta * (1 - holding)), 1 + (an - 1) * ddelta); };
  // Release ramp, capped at 1. While the gate is high it falls back to 0 over the attack time (at least 4 ms) (it is
  // already 0 unless a slide re-armed a released envelope or sync was switched off mid-release, so with
  // sync off the shape is v2's); a new note (snap) starts it at 0.
  r = loop ~ _ with { loop(y) = select2(snap, select2(gate, min(1, y + rdelta), max(0, y - rrate)), 0); };
};

wave = glide(hslider("wave", 0, 0, 1, 0.01));
pulseRaw = hslider("pulse_width", 0.5, 0.1, 0.5, 0.01);
pulseWidth = glide(pulseRaw);
pnorm = glide(1 / max(2 * pulseRaw, 2 - 2 * pulseRaw)); // the pulse peaks at max(2 pw, 2 - 2 pw); scale it to 1
subLevel = glide(hslider("sub", 0, 0, 1, 0.01));
cutoffRaw = hslider("cutoff[unit:Hz][scale:log]", 300, 40, 8000, 1);
cutoff = glide(cutoffRaw);
resoRaw = hslider("reso", 0.35, 0, 0.95, 0.01);
envAmt = glide(hslider("env_amount[unit:Hz]", 1800, 0, 8000, 1));
fatk = hslider("fenv_attack[unit:s]", 0.0005, 0.0005, 0.5, 0.0005);
fhold = hslider("fenv_hold[unit:s]", 0, 0, 0.5, 0.001);
fdecay = hslider("filter_decay[unit:s]", 0.09, 0.005, 1, 0.001);
attack = hslider("attack[unit:s]", 0.001, 0.0005, 0.5, 0.0005);
hold = hslider("hold[unit:s]", 0, 0, 0.5, 0.001);
dec = hslider("decay[unit:s]", 0.12, 0.005, 2, 0.001);
sus = glide(hslider("sustain", 0.2, 0, 1, 0.01));
rel = hslider("release[unit:s]", 0.03, 0.002, 2, 0.001);
syncDecay = hslider("sync_decay", 0.5, 0, 1, 0.01); // sync mode: share of the time left after attack and hold
syncRelease = hslider("sync_release", 0.2, 0, 1, 0.01);
envLink = glide(hslider("env_link", 0, 0, 1, 1)); // 1: the filter envelope is the amplitude envelope
driveAmt = glide(hslider("drive", 0, 0, 1, 0.01));
level = glide(hslider("level[unit:dB]", -6, -40, 6, 0.1) : ba.db2linear); // dB to linear at control rate, then glide
vel = glide(gain); // a slid note changes the velocity without a step

// A sine an octave below the note from a phase that restarts with every new note (a slid note keeps it):
// every note starts the same way, at a zero crossing. The sine is a parabola with one correction term
// (the classic 0.225 refinement of the parabola, error below 0.1 %), so no per-sample sin() call into JavaScript.
subOsc = 0 - y
with {
  ph = (*(1 - snap) : +(pitch * 0.5 / ma.SR) : ma.frac) ~ _;
  x = 2 * ph - 1;
  b = 4 * x * (1 - abs(x));
  y = 0.225 * (b * abs(b) - b) + b;
};

fenv = ahdsrI(fatk, fhold, fdecay, 0, 0.02, gate);
// Sync mode times, all at control rate (seconds).
stepS = 15 / bpm; // one 1/16 note
sA = min(attack, stepS);
sH = min(hold, stepS - sA);
sRem = max(0, stepS - sA - sH);
sR = min(stepS, max(0.002, min(1, syncRelease) * sRem));
sD = min(syncDecay, 1 - min(1, syncRelease)) * sRem;
relAt = (stepS - sR) * ma.SR; // frames since the note began at which the forced release starts
gateE = select2(syncOn, gate, gate * (since < relAt));
amp = ahdsrI(select2(syncOn, attack, sA), select2(syncOn, hold, sH), select2(syncOn, dec, sD), sus, select2(syncOn, rel, sR), gateE);
fenvUsed = fenv + envLink * (amp - fenv); // link 0 is the separate filter envelope, exactly

fc = min(18000, cutoff + envAmt * fenvUsed);

// Pade [3/2] approximant of tan, good to x = 1.2 (fc 18 kHz at 48 kHz is x = 1.18).
ftan(x) = x * (15 - x2) / (15 - 6 * x2) with { x2 = sq(x); };
g = ftan(ma.PI * min(0.45 * ma.SR, fc) / ma.SR);
damp = glide(sqrt(max(0.0025, 1 - resoRaw))); // the square root at control rate, then glide
// Resonance gain compensation, computed at control rate from the sliders (then glided). The peak at the
// cutoff adds power in proportion to how many harmonics of the note it lifts, that is by about
// 1 / rho, rho = cutoff / note frequency (measured, packages/synth-dsp/scripts/reso-comp.ts: the same
// dB gain for G1 at 150 Hz and G2 at 300 Hz), and by a factor of the peak height, 1 / damping - 1.
// Near rho = 1 the fundamental itself is lifted and the excess is larger, hence the second term.
// power excess = RESO_K * (1 / damping - 1) * (1 + RESO_NEAR / rho^1.5) / rho; gain = 1 / sqrt(1 + excess).
// The constants were fitted to the table that reso-comp.ts prints (saw and square, G1 and G2, 150 Hz to 2 kHz).
// At reso 0 the gain is exactly 1. The envelope's sweep above the cutoff is not included.
RESO_K = 2.5;
RESO_NEAR = 4.5;
resoComp = glide(1 / sqrt(1 + RESO_K * (1 / sqrt(max(0.0025, 1 - resoRaw)) - 1) * (1 + RESO_NEAR / (rho * sqrt(rho))) / rho))
with { rho = max(1, cutoffRaw / freq); };

// TPT state-variable low-pass: states s1, s2 come back through the implicit one-sample delay of `~`.
stage = ((core ~ (_, _)) : (!, !, _))
with {
  h = 1 / (1 + 2 * damp * g + g * g);
  core(s1, s2, x) = s1n, s2n, lp
  with {
    hp = (x - (2 * damp + g) * s1 - s2) * h;
    bp = g * hp + s1;
    lp = g * bp + s2;
    s1n = g * hp + bp;
    s2n = g * bp + lp;
  };
};

// Drive: z = G x / C is clipped by the cubic 1.5 (z - z^3 / 3), which reaches exactly 1 at z = 1 and
// stays there, and the result is scaled by the ceiling C. The filtered saw peaks near C = 0.8 (measured,
// cutoff 300 Hz), so a driven wave peaks where the clean one did: more drive raises the level of the
// body and leaves the peak where it was. That is the job of the kick's 1 / tanh(drive) normaliser; a
// cubic needs none, its top is fixed. G rises from 1 to 16 (24 dB), mixed in by the amount:
// 0 is x itself, bit for bit.
CEIL = 0.8;
driveGain = (1 + 15 * driveAmt) / CEIL;
drive(x) = x + driveAmt * (CEIL * 1.5 * (z - z * sq(z) / 3) - x) with { z = max(-1, min(1, x * driveGain)); };

osc = saw * (1 - wave) + pulse(pulseWidth) * wave;
voice = ((osc : stage : stage : *(resoComp)) + subOsc * subLevel * 0.8) : drive;

process = voice : *(amp * vel * level) <: _, _;
