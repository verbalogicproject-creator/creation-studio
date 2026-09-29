// Zita reverb (re.zita_rev1_stereo) with dry/wet and output level.
declare name "Zita";
declare version "0.2.0";
import("stdfaust.lib");

predelay = hslider("predelay[unit:ms]", 20, 0, 200, 1);
xover = hslider("crossover[unit:Hz][scale:log]", 200, 50, 1000, 1);
rtLow = hslider("rt60_low[unit:s]", 3, 0.5, 15, 0.1);
rtMid = hslider("rt60_mid[unit:s]", 2, 0.5, 15, 0.1);
damp = hslider("hf_damping[unit:Hz][scale:log]", 6000, 1500, 23520, 1);

// Parameter glide: y[n] = x[n] + pole * (y[n-1] - x[n]), a one-pole with time constant tSm seconds
// (ba.tau2pole makes the time the same at any sample rate; it is the same filter as si.smooth).
// On the first sample after init or a state clear the pole is 0, so every glide starts at its
// target: the reverb never fades in from silence when a render starts or seeks (LABS 22).
// The reverb's own design parameters (times, crossover, damping) are not glided: they set
// coefficients and delay lengths, and gliding them would turn that maths into per-sample work.
first = 1 - 1'; // 1 on the first sample only
tSm = 0.015; // glide time constant, s
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

wet = glide(hslider("wet", 0.25, 0, 1, 0.01));
level = glide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear); // dB to linear at control rate, then glide

// Low cut: a one-pole high-pass on the reverb input only (the dry path is untouched), so a send does not
// fill the reverb with low end. The coefficient is computed at control rate from the slider.
lowCut = hslider("low_cut[unit:Hz][scale:log]", 20, 20, 500, 1);
onepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
hpf(x) = x - (x : onepole(tan(ma.PI * lowCut / ma.SR)));
rev = (hpf, hpf) : re.zita_rev1_stereo(predelay, xover, damp, rtLow, rtMid, 48000);
process = _, _ <: (*(1 - wet), *(1 - wet)), (rev : *(wet), *(wet)) :> *(level), *(level);
