// Lite Synth (task A3c): a small polysynth for the phone, 6 voices. Two oscillators (saw, pulse, triangle, sine) with
// detune and an octave, a sine sub, a 24 dB zero-delay-feedback filter (low, high or band), an amplitude AHDSR with the
// Psy Bass's tempo-locked mode, a filter envelope (or the amplitude envelope, `env_link`), one LFO (cutoff, pitch or volume),
// glide on slid notes, velocity, and a pan spread by note.
//
// Copied from psybass.dsp (our own code; Faust has no cross-file import in this build): glide, sq, the slide glide
// (`pitch`), the anti-aliased saw and pulse (os.pulsetrainN / os.sawtooth of oscillators.lib, Julius O. Smith III, STK-4.3,
// with sawN's x*x replaced by sq(x)), the sub's parabola sine, `since`, `ahdsrI` with its sync mode, resoComp and the TPT
// state-variable stage (Zavalishin). What is new: the triangle and the sine (closed forms from the same phase), the second
// oscillator, the three-output filter, the filter envelope as a plain ADSR, the LFO, the pan spread.
//
// Every stepped control (waves, octave, filter type, LFO shape, sync, target) switches at once, like a hardware switch;
// every continuous one glides (about 10 ms) or integrates, so a knob never clicks (LABS 22).
//
// Oscillators. Both run from one phase each (os.lf_sawpos). The saw and pulse are the band-limited pair of the bass. The
// triangle is the closed form 2|2 ph - 1| - 1 (harmonics fall as 1/n^2, so its aliasing is below -40 dB at 2 kHz and is
// not corrected), the sine is the parabola with the 0.225 refinement (error below 0.1 %). No per-sample math import.
//
// Filter. Two cascaded TPT stages on the chosen output (LP, HP or BP). `reso` maps to the damping of each stage exactly as
// in the bass; LP and HP are compensated by the bass's resoComp (band-pass is normalised to unity at the centre by 2 R).
// `key_track` moves the cutoff by key_track * (note in octaves from C4). `env_amount` is +-8000 Hz: negative closes the
// filter with the envelope.
//
// LFO. One LFO per voice. Its rate is free (Hz) or a note value (`lfo_sync`, as the delay's table) at `bpm`. The phase
// integrates the rate (a rate change never jumps), and starts
//   lfo_retrig 1: at 0 with every note
//   lfo_retrig 0: at frac(rate * song_time) where `song_time` is the ENGINE time in seconds of the note-on, written by the
//                 engine just before the gate (EngineCore.noteOn, for any module that has a `song_time` parameter).
//                 All voices then share one phase, and a seek or a render from any point is exact for a constant rate and tempo.
// Sample and hold draws from a golden-ratio sequence of the cycle number (the same cycle number for every voice when free).
//
// LFO depth at amount 1: cutoff +-3 octaves (a 16th-power approximation of 2^x, exact at 0, within 12 % at the ends),
// pitch +-2 semitones, volume from full down to silence.
declare name "LiteSynth";
declare version "0.1.0";
declare options "[midi:on][nvoices:6]";
import("stdfaust.lib");

freq = hslider("freq", 220, 20, 2000, 0.01);
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

// ---------- copied from psybass.dsp ----------
snap = gate > gate';
tSm = 0.010;
pole = ba.tau2pole(tSm) * (1 - snap);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };
sq(x) = x * min(1e30, max(-1e30, x)); // x*x compiles to a powf call per sample in the wasm backend (LABS 25)

slideTime = hslider("glide[unit:s][plate:Output][label:Glide]", 0.06, 0.005, 0.5, 0.001);
spole = ba.tau2pole(slideTime / 5) * (1 - snap);
pitch = loop ~ _ with { loop(y) = freq + spole * (y - freq); };

bpm = hslider("bpm[unit:BPM][hidden:1][plate:Envelope]", 145, 20, 400, 0.01);
retrig = hslider("retrig[hidden:1][plate:Envelope]", 0, 0, 1000000, 1);
songTime = hslider("song_time[unit:s][hidden:1][plate:LFO]", 0, 0, 1000000, 0.001);
syncOn = hslider("sync[plate:Envelope][label:Sync]", 0, 0, 1, 1) > 0.5;
rearm = (retrig != retrig') * syncOn;
since = loop ~ _ with { loop(y) = select2(max(snap, rearm), min(1e7, y + 1), 0); };

ahdsrI(at, hd, dt, sl, rt, gate) = max(0, min(a, max(d, sl)) * (1 - r))
with {
  an = max(1, at * ma.SR);
  dn = max(1, dt * ma.SR);
  adelta = 1 / an;
  ddelta = (1 - sl) * (1 / dn);
  rdelta = 1 / max(1, rt * ma.SR);
  rrate = 1 / max(an, 0.004 * ma.SR);
  holding = since < an + hd * ma.SR;
  a = loop ~ _ with { loop(y) = select2(snap, select2(gate, y, y + adelta), adelta); };
  d = loop ~ _ with { loop(y) = select2(snap, select2(gate, y, y - ddelta * (1 - holding)), 1 + (an - 1) * ddelta); };
  r = loop ~ _ with { loop(y) = select2(snap, select2(gate, min(1, y + rdelta), max(0, y - rrate)), 0); };
};

// Band-limited pair: the sawN(2) polynomial differenced once; the pulse is that saw minus a copy delayed by pw periods.
delmax = 2047;
sawOf(x, period) = (sq(x) : diff1 : /(2) : *(1@1)) with { diff1(u) = (u - u') * period / 2; };
diffdel(x, d) = x - x@int(d) * (1 - ma.frac(d)) - x@(int(d) + 1) * ma.frac(d);

// One oscillator: frequency f, the four wave weights (one-hot, stepped), the shared pulse width.
osc(f, w0, w1, w2, w3, pw, pnorm) = sawW * w0 + pulseW * w1 + triW * w2 + sineW * w3
with {
  fq = max(96000.0 / float(2.0 * delmax), abs(f));
  period = float(ma.SR) / fq;
  x = 2 * os.lf_sawpos(fq) - 1;
  sawW = sawOf(x, period);
  pulseW = diffdel(sawW, max(0, min(delmax, pw * period))) * pnorm;
  triW = 2 * abs(x) - 1;
  b = 4 * x * (1 - abs(x));
  sineW = 0 - (0.225 * (b * abs(b) - b) + b);
};

// ---------- Osc plate ----------
wave1 = hslider("osc1_wave[plate:Osc][label:Osc_1_wave]", 0, 0, 3, 1);
wave2 = hslider("osc2_wave[plate:Osc][label:Osc_2_wave]", 0, 0, 3, 1);
oct2 = hslider("osc2_octave[plate:Osc][label:Osc_2_octave]", 0, -2, 2, 1);
det2 = hslider("osc2_detune[unit:cents][plate:Osc][label:Osc_2_detune]", 8, -50, 50, 0.1);
mix = glide(hslider("osc_mix[plate:Osc][label:Osc_mix]", 0.5, 0, 1, 0.01));
pulseRaw = hslider("pulse_width[plate:Osc][label:Pulse_width]", 0.5, 0.1, 0.5, 0.01);
pulseWidth = glide(pulseRaw);
pnorm = glide(1 / max(2 * pulseRaw, 2 - 2 * pulseRaw));
subLevel = glide(hslider("sub[plate:Osc][label:Sub]", 0, 0, 1, 0.01));
ratio2 = glide(ba.semi2ratio(oct2 * 12 + det2 / 100)); // control rate, then glide

// ---------- Filter plate ----------
ftype = hslider("filter_type[plate:Filter][label:Type]", 0, 0, 2, 1);
cutoffRaw = hslider("cutoff[unit:Hz][scale:log][plate:Filter][label:Cutoff]", 2500, 40, 18000, 1);
resoRaw = hslider("reso[plate:Filter][label:Resonance]", 0.2, 0, 0.95, 0.01);
envAmt = glide(hslider("env_amount[unit:Hz][plate:Filter][label:Env_amount]", 2000, -8000, 8000, 1));
keyTrack = hslider("key_track[plate:Filter][label:Key_track]", 0.3, 0, 1, 0.01);
envLink = glide(hslider("env_link[plate:Filter][label:Env_link]", 0, 0, 1, 1));
ktFactor = exp(keyTrack * log(max(20, freq) / 261.6256)); // control rate
cutoff = glide(cutoffRaw * ktFactor);

// ---------- Amp envelope plate ----------
attack = hslider("attack[unit:s][plate:Envelope][label:Attack]", 0.005, 0.0005, 2, 0.0005);
hold = hslider("hold[unit:s][plate:Envelope][label:Hold]", 0, 0, 2, 0.001);
dec = hslider("decay[unit:s][plate:Envelope][label:Decay]", 0.3, 0.005, 4, 0.001);
sus = glide(hslider("sustain[plate:Envelope][label:Sustain]", 0.6, 0, 1, 0.01));
rel = hslider("release[unit:s][plate:Envelope][label:Release]", 0.25, 0.002, 4, 0.001);
syncDecay = hslider("sync_decay[plate:Envelope][label:Sync_decay]", 0.5, 0, 1, 0.01);
syncRelease = hslider("sync_release[plate:Envelope][label:Sync_release]", 0.2, 0, 1, 0.01);
fatk = hslider("fenv_attack[unit:s][plate:Filter][label:Filter_attack]", 0.003, 0.0005, 2, 0.0005);
fdecay = hslider("fenv_decay[unit:s][plate:Filter][label:Filter_decay]", 0.25, 0.005, 4, 0.001);
fsus = glide(hslider("fenv_sustain[plate:Filter][label:Filter_sustain]", 0.3, 0, 1, 0.01));
frel = hslider("fenv_release[unit:s][plate:Filter][label:Filter_release]", 0.25, 0.002, 4, 0.001);

// ---------- Output plate ----------
level = glide(hslider("level[unit:dB][plate:Output][label:Level]", -8, -40, 6, 0.1) : ba.db2linear);
velSens = hslider("velocity[plate:Output][label:Velocity]", 0.5, 0, 1, 0.01);
vel = glide(1 - velSens + velSens * gain);
spread = hslider("pan_spread[plate:Output][label:Pan_spread]", 0.3, 0, 1, 0.01);
notePos = max(-1, min(1, (12 * log(freq / 440) * 1.442695041 + 9) / 30)) * spread; // C4 = centre, two and a half octaves to the edge
panL = glide(sqrt(1 - notePos));
panR = glide(sqrt(1 + notePos));

// ---------- LFO plate ----------
lfoShape = hslider("lfo_shape[plate:LFO][label:Shape]", 0, 0, 4, 1);
lfoRate = hslider("lfo_rate[unit:Hz][scale:log][plate:LFO][label:Rate]", 4, 0.05, 30, 0.01);
lfoSync = hslider("lfo_sync[plate:LFO][label:Sync]", 0, 0, 10, 1); // 0 free; 1 1/4, 2 1/4 dotted, 3 1/8, 4 1/8 dotted, 5 1/16, 6 1/16 dotted, 7 1/8 triplet, 8 1/4 triplet, 9 1/2, 10 1/16 triplet
lfoAmt = glide(hslider("lfo_amount[plate:LFO][label:Amount]", 0, 0, 1, 0.01));
lfoTarget = hslider("lfo_target[plate:LFO][label:Target]", 0, 0, 2, 1); // 0 cutoff, 1 pitch, 2 volume
lfoRetrig = hslider("lfo_retrig[plate:LFO][label:Retrigger]", 1, 0, 1, 1) > 0.5;

beats = (lfoSync == 1) * 1 + (lfoSync == 2) * 1.5 + (lfoSync == 3) * 0.5 + (lfoSync == 4) * 0.75 + (lfoSync == 5) * 0.25
  + (lfoSync == 6) * 0.375 + (lfoSync == 7) * (1 / 3) + (lfoSync == 8) * (2 / 3) + (lfoSync == 9) * 2 + (lfoSync == 10) * (1 / 6);
lfoHz = select2(lfoSync > 0.5, lfoRate, bpm / (60 * max(0.01, beats))); // control rate
startPh = select2(lfoRetrig, ma.frac(lfoHz * songTime), 0);
startCyc = select2(lfoRetrig, float(int(lfoHz * songTime) % 4096), 0);
lfoPh = loop ~ _ with { loop(y) = select2(snap, ma.frac(y + lfoHz / ma.SR), startPh); };
wrapped = lfoPh < lfoPh';
cyc = loop ~ _ with { loop(y) = select2(snap, y + wrapped - 4096 * ((y + wrapped) >= 4096), startCyc); };
shPole = ba.tau2pole(0.002);
shVal = (ma.frac(cyc * 0.6180339887) * 2 - 1) : (*(1 - shPole) : + ~ *(shPole));
lx = 2 * lfoPh - 1;
lb = 4 * lx * (1 - abs(lx));
lfoSine = 0 - (0.225 * (lb * abs(lb) - lb) + lb); // starts at 0, rises
lfoTri = 4 * abs(ma.frac(lfoPh + 0.75) - 0.5) - 1;
lfoSaw = lx;
lfoSq = 1 - 2 * (lfoPh >= 0.5);
lfo = lfoSine * (lfoShape == 0) + lfoTri * (lfoShape == 1) + lfoSaw * (lfoShape == 2) + lfoSq * (lfoShape == 3) + shVal * (lfoShape == 4);
lfoC = lfo * lfoAmt * (lfoTarget == 0);
lfoP = lfo * lfoAmt * (lfoTarget == 1);
lfoV = lfo * lfoAmt * (lfoTarget == 2);
cutMul = sq(sq(sq(sq(1 + 2.0794415 * lfoC / 16)))); // about 2^(3 lfoC)
pitMul = 1 + y + sq(y) * 0.5 + sq(y) * y / 6 with { y = 0.1155245 * lfoP; }; // 2^(2 lfoP / 12)
trem = 1 - lfoAmt * (lfoTarget == 2) * (0.5 - 0.5 * lfo);

// ---------- voice ----------
subOsc = 0 - y
with {
  ph = (*(1 - snap) : +(pitch * pitMul * 0.5 / ma.SR) : ma.frac) ~ _;
  x = 2 * ph - 1;
  b = 4 * x * (1 - abs(x));
  y = 0.225 * (b * abs(b) - b) + b;
};

stepS = 15 / bpm;
sA = min(attack, stepS);
sH = min(hold, stepS - sA);
sRem = max(0, stepS - sA - sH);
sR = min(stepS, max(0.002, min(1, syncRelease) * sRem));
sD = min(syncDecay, 1 - min(1, syncRelease)) * sRem;
relAt = (stepS - sR) * ma.SR;
gateE = select2(syncOn, gate, gate * (since < relAt));
amp = ahdsrI(select2(syncOn, attack, sA), select2(syncOn, hold, sH), select2(syncOn, dec, sD), sus, select2(syncOn, rel, sR), gateE);
fenv = ahdsrI(fatk, 0, fdecay, fsus, frel, gateE);
fenvUsed = fenv + envLink * (amp - fenv);

fc = max(20, min(18000, (cutoff + envAmt * fenvUsed) * cutMul));
ftan(x) = x * (15 - x2) / (15 - 6 * x2) with { x2 = sq(x); };
g = ftan(ma.PI * min(0.45 * ma.SR, fc) / ma.SR);
damp = glide(sqrt(max(0.0025, 1 - resoRaw)));
RESO_K = 2.5;
RESO_NEAR = 4.5;
resoComp = glide(1 / sqrt(1 + RESO_K * (1 / sqrt(max(0.0025, 1 - resoRaw)) - 1) * (1 + RESO_NEAR / (rho * sqrt(rho))) / rho))
with { rho = max(1, cutoffRaw * ktFactor / freq); };

// TPT state-variable stage with the three outputs (lp, hp, bp).
stage = ((core ~ (_, _)) : (!, !, _, _, _))
with {
  h = 1 / (1 + 2 * damp * g + g * g);
  core(s1, s2, x) = s1n, s2n, lp, hp, bp
  with {
    hp = (x - (2 * damp + g) * s1 - s2) * h;
    bp = g * hp + s1;
    lp = g * bp + s2;
    s1n = g * hp + bp;
    s2n = g * bp + lp;
  };
};
isLP = ftype == 0;
isHP = ftype == 1;
isBP = ftype == 2;
pick(lp, hp, bp) = lp * isLP + hp * isHP + bp * (2 * damp) * isBP;
filt = stage : pick : stage : pick : *(resoComp * (1 - isBP) + isBP);

w1(k) = wave1 == k;
w2(k) = wave2 == k;
f1 = pitch * pitMul;
o1 = osc(f1, w1(0), w1(1), w1(2), w1(3), pulseWidth, pnorm);
o2 = osc(f1 * ratio2, w2(0), w2(1), w2(2), w2(3), pulseWidth, pnorm);
src = o1 * (1 - mix) + o2 * mix;
voice = (src : filt) + subOsc * subLevel * 0.8;

process = voice : *(amp * vel * level * trem) <: *(panL), *(panR);
