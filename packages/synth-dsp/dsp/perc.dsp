// Creation Studio original, MIT. Eight one-shot percussion models, four voices.
// Squares use an original two-edge PolyBLEP; no oscillator calls JS math at audio rate.
// Current-level integrating envelopes and continuous phases survive steals and retriggers.
declare name "Hats and Perc";
declare version "0.1.0";
declare options "[midi:on][nvoices:4]";
import("stdfaust.lib");

sq(x) = x * min(1e30, max(-1e30, x));
flush(x) = select2(abs(x) < 1e-25, x, 0);
freq = hslider("freq[hidden:1]", 262, 8, 20000, 0.01);
gain = hslider("gain[hidden:1]", 1, 0, 1, 0.001);
gate = button("gate[hidden:1]");
chokeOn = hslider("choke_on[hidden:1]", 0, 0, 1, 1);
chokeGroup = hslider("choke_group", 1, 0, 8, 1);
bpm = hslider("bpm[hidden:1]", 145, 20, 300, 0.01);
model = hslider("model", 0, 0, 7, 1);
tune = hslider("tune[unit:st]", 0, -24, 24, 0.1);
decay = hslider("decay[unit:s][scale:log]", 0.08, 0.015, 3, 0.001);
tone = hslider("tone[unit:Hz][scale:log]", 8000, 300, 18000, 10);
metal = hslider("metal", 0.75, 0, 1, 0.01);
snap = hslider("snap", 0.25, 0, 1, 0.01);
noiseMix = hslider("noise_mix", 0.2, 0, 1, 0.01);
panSpread = hslider("pan_spread", 0, 0, 1, 0.01);
level = hslider("level[unit:dB]", -12, -48, 6, 0.1);
sync = checkbox("sync");
syncDecay = hslider("sync_decay", 0.75, 0.1, 1, 0.01);

retrig = hslider("retrig[hidden:1]", 0, 0, 999999, 1);
trig = (gate > gate') | (retrig != retrig');
since = loop ~ _ with { loop(y) = select2(trig, min(1e7, y + 1), 0); };
// A full attack adds to the current level rather than resetting it to zero.
// Choke subtracts a fixed slope; exact zero prevents denormals and clicks at the end.
env(at, rt) = loop ~ _ with {
  loop(y) = max(0, min(1, y + select2(since < at * ma.SR,
    -1 / max(1, rt * ma.SR), 1 / max(1, at * ma.SR))));
};
length = select2(sync, decay, max(0.002, 15 / max(20, bpm) * syncDecay - 0.001));
aenv = env(0.001, length);
transient = env(0.0007, 0.009);
choke = loop ~ _ with { loop(y) = max(0, min(1, y + select2(chokeOn > 0, 1 / (0.003 * ma.SR), -1 / (0.003 * ma.SR)))); };
// Keep host-only group in the actual parameter contract; it does not affect timbre.
groupValid = chokeGroup >= 0;

smooth(x) = x : si.smooth(ba.tau2pole(0.005)) : flush;
ratio = ba.semi2ratio(tune);
spread = metal;
velocity = smooth(gain);
cut = min(0.42 * ma.SR, tone * (0.5 + 0.5 * gain));
// Filter coefficients are designed at block rate, then smoothed. The six squares
// are band-passed (HP then LP), followed by a second high-pass for the metallic path.
lpPole = smooth(exp(-2 * ma.PI * cut / ma.SR));
hpPole = smooth(exp(-2 * ma.PI * max(80, cut * 0.36) / ma.SR));
lowpass(p, x) = loop ~ _ with { loop(y) = flush(x + p * (y - x)); };
highpass(p, x) = x - lowpass(p, x);
band(x) = lowpass(lpPole, highpass(hpPole, x));

phase(f) = (+(min(0.18, max(0.00001, f / ma.SR))) : ma.frac) ~ _;
// The two edge corrections reduce to one distance-to-nearest-edge quadratic.
// This is algebraically the same PolyBLEP at both square transitions.
square(f) = (2 * (p < 0.5) - 1) * (1 - sq(max(0, 1 - distance * inv)))
with {
  rawDt = min(0.18, max(0.00001, f / ma.SR));
  dt = smooth(rawDt); inv = smooth(1 / rawDt);
  p = (+(dt) : ma.frac) ~ _;
  distance = min(min(p, 1 - p), abs(p - 0.5));
};
osc(r) = square(205 * ratio * (1 + (r - 1) * (0.45 + 0.75 * spread)));
o1 = osc(1); o2 = osc(1.483); o3 = osc(1.8);
o4 = osc(2.546); o5 = osc(2.634); o6 = osc(3.902);
bank = (o1 + o2 + o3 + o4 + o5 + o6) / 3;
bellBank = (o1 + o2 * 0.7 + o3 * 0.5 + o4 * 0.4 + o5 * 0.3 + o6 * 0.25) / 2;
metallic = highpass(hpPole, band(bank)) * 3;
noise = band(no.noise);
// Seventh-order sine approximation, continuous at wrap; all squares stay in WASM.
sine(f) = x * (1 + sq(x) * (-0.1666483 + sq(x) * (0.00830636 - sq(x) * 0.00018365)))
with { y = 2 * phase(f) - 1; x = ma.PI * select2(abs(y) > 0.5, y, (2 * (y > 0) - 1) * (1 - abs(y))); };
body = sine(180 * smooth(ratio) * (1 + smooth(snap) * 3 * sq(transient)));
bell = band(bellBank);
// Three attacks at 0, 10, 20 ms. A 0.7 ms slew integrates from the
// previous burst level; the sustained noise tail begins at 30 ms.
burstTarget = (since < 0.03 * ma.SR) * (ma.frac(since / (0.01 * ma.SR)) < 0.4);
bursts = loop ~ _ with { loop(y) = max(0, min(1, y + max(-1, min(1, burstTarget - y)) / (0.0007 * ma.SR))); };
clapTarget = max(bursts, (since >= 0.03 * ma.SR) * sq(aenv));
clapEnv = loop ~ _ with { loop(y) = y + max(-1 / (0.0007 * ma.SR), min(1 / (0.0007 * ma.SR), clapTarget - y)); };
weight(m) = smooth(model == m);
nm = smooth(noiseMix);
strike = smooth(snap) * transient * noise * 0.5;
hat = ((1 - nm) * metallic + nm * noise) * sq(aenv);
noiseHat = noise * sq(aenv);
shaker = noise * aenv * sq(aenv);
ride = ((1 - nm) * metallic + nm * noise * 0.35) * aenv;
bellVoice = ((1 - nm) * bell + nm * noise * 0.25) * aenv;
clap = noise * clapEnv * 1.8;
snare = (body * (1 - nm) + noise * nm * 2) * sq(aenv);
tom = (body * (1 - nm * 0.7) + noise * nm * 0.2) * sq(aenv);
mono = (weight(0) * hat + weight(1) * noiseHat + weight(2) * shaker
  + weight(3) * ride + weight(4) * bellVoice + weight(5) * clap
  + weight(6) * snare + weight(7) * tom + strike) * choke
  * velocity * smooth(ba.db2linear(level)) * groupValid : flush;
// Deterministic key-dependent balance. No random pan or second oscillator bank.
pan = smooth(panSpread * (2 * ma.frac(freq / 37) - 1));
process = mono <: *(1 - max(0, pan)), *(1 + min(0, pan));
