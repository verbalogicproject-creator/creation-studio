// FM synth: a six-voice phase-modulation instrument with three operators (the carrier C, modulators M1 and M2) and the
// Yamaha OPL wave set. The operators and the voice live in fm.lib (shared with the future Wob).
//
// Routing is four depth knobs, no algorithm switch, and every knob is a port a macro or a shape can move:
//   m1_index  M1 -> C          m2_to_m1  M2 -> M1 (turn it up for a stack: M2 -> M1 -> C)
//   m2_to_c   M2 -> C (turn it up for parallel)    feedback  M2 into itself
// Each modulator has its own ADSR on its depth (M1's on m1_index, M2's on m2_to_m1, m2_to_c), so a pluck or a bell opens bright and decays
// to a soft tail. The amp has its own ADSR.
//
// Voice extras: a pitch envelope (`p_amount` semitones decaying over `p_decay`), `mono` (a slid note glides over `glide`; the engine's slide
// event moves a held voice without a new gate, as for Acid), unison (two copies detuned apart and panned by `width`; the copy runs even when
// off, so it costs on every voice), key scaling of the modulation depth, velocity to brightness, a gentle one-pole low-pass (`tone`),
// and one LFO (sine, triangle, saw, square) on pitch, the M1 index or the tone cutoff.
//
// Aliasing. FM spreads energy far above the note. The effective index is always multiplied by min(1, AA_K / f), so a high note cannot
// run the index into the Nyquist fold; `keyscale` lowers the depth further as notes rise (full below C5 at 0, falling as C5 / f at 1).
//
// Every continuous control glides (about 10 ms) so a knob never clicks (LABS 22); stepped ones (waves, ratio, switches) switch at once.
declare name "FM";
declare version "0.1.0";
declare options "[midi:on][nvoices:6]";
import("stdfaust.lib");
import("fm.lib");

freq = hslider("freq", 220, 20, 2000, 0.01);
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

snap = gate > gate';
tSm = 0.010;
pole = ba.tau2pole(tSm) * (1 - snap);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

// ---------- Operators plate ----------
// ratio: 0 is one half, then 1..16 whole numbers.
ratioOf(r) = select2(r < 0.5, r, 0.5);
cRatio = hslider("c_ratio[plate:Operators][label:C_ratio]", 1, 0, 16, 1);
cFine = hslider("c_fine[unit:cents][plate:Operators][label:C_fine]", 0, -50, 50, 0.1);
cWave = hslider("c_wave[plate:Operators][label:C_wave]", 0, 0, 3, 1);
m1Ratio = hslider("m1_ratio[plate:Operators][label:M1_ratio]", 1, 0, 16, 1);
m1Fine = hslider("m1_fine[unit:cents][plate:Operators][label:M1_fine]", 0, -50, 50, 0.1);
m1Wave = hslider("m1_wave[plate:Operators][label:M1_wave]", 0, 0, 3, 1);
m2Ratio = hslider("m2_ratio[plate:Operators][label:M2_ratio]", 1, 0, 16, 1);
m2Fine = hslider("m2_fine[unit:cents][plate:Operators][label:M2_fine]", 0, -50, 50, 0.1);
m2Wave = hslider("m2_wave[plate:Operators][label:M2_wave]", 0, 0, 3, 1);
rC = glide(ratioOf(cRatio) * ba.semi2ratio(cFine / 100)); // control rate, then glide
r1 = glide(ratioOf(m1Ratio) * ba.semi2ratio(m1Fine / 100));
r2 = glide(ratioOf(m2Ratio) * ba.semi2ratio(m2Fine / 100));

// ---------- Routing plate ----------
m1Index = glide(hslider("m1_index[plate:Routing][label:M1_to_C]", 2, 0, 10, 0.01));
m2ToM1 = glide(hslider("m2_to_m1[plate:Routing][label:M2_to_M1]", 0, 0, 10, 0.01));
m2ToC = glide(hslider("m2_to_c[plate:Routing][label:M2_to_C]", 0, 0, 10, 0.01));
fbk = glide(hslider("feedback[plate:Routing][label:Feedback]", 0, 0, 1, 0.01));

// ---------- Envelopes plate ----------
attack = hslider("attack[unit:s][plate:Envelopes][label:Attack]", 0.003, 0.0005, 4, 0.0005);
dec = hslider("decay[unit:s][plate:Envelopes][label:Decay]", 0.4, 0.005, 4, 0.001);
sus = glide(hslider("sustain[plate:Envelopes][label:Sustain]", 0.5, 0, 1, 0.01));
rel = hslider("release[unit:s][plate:Envelopes][label:Release]", 0.25, 0.002, 6, 0.001);
m1a = hslider("m1_a[unit:s][plate:Envelopes][label:M1_attack]", 0.002, 0.0005, 4, 0.0005);
m1d = hslider("m1_d[unit:s][plate:Envelopes][label:M1_decay]", 0.3, 0.005, 4, 0.001);
m1s = glide(hslider("m1_s[plate:Envelopes][label:M1_sustain]", 0.4, 0, 1, 0.01));
m1r = hslider("m1_r[unit:s][plate:Envelopes][label:M1_release]", 0.25, 0.002, 6, 0.001);
m2a = hslider("m2_a[unit:s][plate:Envelopes][label:M2_attack]", 0.002, 0.0005, 4, 0.0005);
m2d = hslider("m2_d[unit:s][plate:Envelopes][label:M2_decay]", 0.3, 0.005, 4, 0.001);
m2s = glide(hslider("m2_s[plate:Envelopes][label:M2_sustain]", 0.4, 0, 1, 0.01));
m2r = hslider("m2_r[unit:s][plate:Envelopes][label:M2_release]", 0.25, 0.002, 6, 0.001);

// ---------- Pitch plate ----------
pAmount = hslider("p_amount[unit:st][plate:Pitch][label:Pitch_env]", 0, -48, 48, 0.1);
pDecay = hslider("p_decay[unit:s][plate:Pitch][label:Pitch_decay]", 0.08, 0.005, 2, 0.001);

// ---------- Voice plate ----------
mono = hslider("mono[plate:Voice][label:Mono]", 0, 0, 1, 1) > 0.5;
slideTime = hslider("glide[unit:s][plate:Voice][label:Glide]", 0.06, 0.005, 0.5, 0.001);
unison = hslider("unison[plate:Voice][label:Unison]", 0, 0, 1, 1) > 0.5;
detune = hslider("detune[unit:cents][plate:Voice][label:Detune]", 12, 0, 50, 0.1);
width = glide(hslider("width[plate:Voice][label:Width]", 0.7, 0, 1, 0.01));
keyscale = glide(hslider("keyscale[plate:Voice][label:Key_scale]", 0, 0, 1, 0.01));
velIndex = glide(hslider("vel_index[plate:Voice][label:Velocity_to_index]", 0.5, 0, 1, 0.01));

// ---------- Output plate ----------
tone = hslider("tone[unit:Hz][scale:log][plate:Output][label:Tone]", 12000, 200, 18000, 1);
level = glide(hslider("level[unit:dB][plate:Output][label:Level]", -8, -40, 6, 0.1) : ba.db2linear);

// ---------- LFO plate ----------
lfoShape = hslider("lfo_shape[plate:LFO][label:Shape]", 0, 0, 3, 1); // 0 sine, 1 triangle, 2 saw, 3 square
lfoRate = hslider("lfo_rate[unit:Hz][scale:log][plate:LFO][label:Rate]", 5, 0.05, 30, 0.01);
lfoAmt = glide(hslider("lfo_amount[plate:LFO][label:Amount]", 0, 0, 1, 0.01));
lfoTarget = hslider("lfo_target[plate:LFO][label:Target]", 0, 0, 2, 1); // 0 pitch, 1 M1 index, 2 tone cutoff

// ---------- pitch: the note, a slide between held notes (only in mono), the pitch envelope, the LFO ----------
spole = ba.tau2pole(slideTime / 5) * (1 - snap);
slid = loop ~ _ with { loop(y) = freq + spole * (y - freq); };
note = select2(mono, freq, slid);

pePole = ba.tau2pole(pDecay);
penv = loop ~ _ with { loop(y) = select2(snap, y * pePole, 1); };
peMul = fmexp(pAmount * 0.0577623 * penv); // 2^(p_amount * env / 12), p_amount up to 48 semitones is c = 2.77

lfoPh = loop ~ _ with { loop(y) = select2(snap, ma.frac(y + lfoRate / ma.SR), 0); };
lx = 2 * lfoPh - 1;
lb = 4 * lx * (1 - abs(lx));
lfoSine = 0 - (0.225 * (lb * abs(lb) - lb) + lb); // starts at 0 and rises
lfoTri = 4 * abs(ma.frac(lfoPh + 0.75) - 0.5) - 1;
lfoSaw = lx;
lfoSq = 1 - 2 * (lfoPh >= 0.5);
lfo = lfoSine * (lfoShape == 0) + lfoTri * (lfoShape == 1) + lfoSaw * (lfoShape == 2) + lfoSq * (lfoShape == 3);
lfoP = lfo * lfoAmt * (lfoTarget == 0);
lfoI = lfo * lfoAmt * (lfoTarget == 1);
lfoC = lfo * lfoAmt * (lfoTarget == 2);
pitMul = fmexp(0.1155245 * lfoP); // 2^(2 lfoP / 12): vibrato of +-2 semitones at full amount
idxMul = max(0, 1 + lfoI);
cutMul = fmexp(2.0794415 * lfoC); // 2^(3 lfoC): +-3 octaves of the tone cutoff

f = note * peMul * pitMul;

// ---------- depth: key scaling and the anti-alias limit, velocity ----------
AA_K = 1800;
vel = 1 - velIndex + velIndex * gain;
depth = fmkeyscale(keyscale, 523.2511, AA_K, freq) * vel;

e1 = fmadsr(m1a, m1d, m1s, m1r, snap, gate);
e2 = fmadsr(m2a, m2d, m2s, m2r, snap, gate);
amp = fmadsr(attack, dec, sus, rel, snap, gate);

// ---------- two copies for unison (identical, so mono, when it is off) ----------
dA = glide(select2(unison, 1, ba.semi2ratio(0 - detune * 0.005)));
dB = glide(select2(unison, 1, ba.semi2ratio(detune * 0.005)));
copy(d) = fmvoice(f * d * rC, f * d * r1, f * d * r2, cWave, m1Wave, m2Wave, m1Index * depth * idxMul, m2ToM1 * depth, m2ToC * depth, e1, e2, fbk, snap);
left(a, b) = (a * (1 + width) + b * (1 - width)) * 0.5;
right(a, b) = (a * (1 - width) + b * (1 + width)) * 0.5;

// ---------- the tone: a one-pole low-pass, 6 dB per octave ----------
fcHz = min(18000, tone * cutMul);
toneA = 1 - fmexp(0 - 6.2831853 * fcHz / ma.SR);
lp = *(toneA) : + ~ *(1 - toneA);

process = copy(dA), copy(dB) <: left, right : par(i, 2, *(amp * level) : lp);
