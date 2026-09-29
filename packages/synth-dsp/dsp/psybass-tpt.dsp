// Psy bass voice, cheap filter variant: same parameters and defaults as psybass.dsp, but the
// Moog ladder (two JS tan() imports per sample) is replaced by two cascaded zero-delay-feedback
// (TPT, Zavalishin) state-variable low-pass stages with a Pade tan approximation.
// LABS 19: 0.92% vs 2.57% of a core per voice.
//
// reso mapping. A 4-pole ladder with feedback k = 4*reso has |H(fc)| = 0.25 / (1 - reso), so its
// resonant peak grows as 1/(1-reso) and it self-oscillates at reso = 1. Two 2-pole stages that each
// peak at Q give Q^2 at fc, so Q = 0.5 / sqrt(1 - reso) and damping R = 1 / (2 Q) = sqrt(1 - reso).
// At reso 0 both stages are critically damped (R = 1, the ladder's -12 dB at fc); at 0.95 the peak is
// +14 dB, as for the ladder. Unlike the ladder, the cascade never self-oscillates (R stays > 0) and
// keeps its passband gain as reso rises. Compare by ear with scripts/audition-filter.ts.
declare name "PsyBass"; // same name as psybass.dsp so parameter addresses (/PsyBass/cutoff ...) are identical
declare version "0.1.0";
declare options "[midi:on][nvoices:16]";
import("stdfaust.lib");

freq = hslider("freq", 55, 20, 2000, 0.01);
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

wave = hslider("wave", 0, 0, 1, 0.01);
cutoff = hslider("cutoff[unit:Hz][scale:log]", 300, 40, 8000, 1);
reso = hslider("reso", 0.35, 0, 0.95, 0.01);
envAmt = hslider("env_amount[unit:Hz]", 1800, 0, 8000, 1);
fdecay = hslider("filter_decay[unit:s]", 0.09, 0.005, 1, 0.001);
attack = hslider("attack[unit:s]", 0.001, 0.0005, 0.5, 0.0005);
dec = hslider("decay[unit:s]", 0.12, 0.005, 2, 0.001);
sus = hslider("sustain", 0.2, 0, 1, 0.01);
rel = hslider("release[unit:s]", 0.03, 0.002, 2, 0.001);
level = hslider("level[unit:dB]", -6, -40, 6, 0.1) : ba.db2linear;

osc = os.sawtooth(freq) * (1 - wave) + os.square(freq) * wave;
fenv = en.adsr(0.0005, fdecay, 0, 0.02, gate);
fc = min(18000, cutoff + envAmt * fenv);
amp = en.adsr(attack, dec, sus, rel, gate);

// Pade [3/2] approximant of tan, good to x = 1.2 (fc 18 kHz at 48 kHz is x = 1.18).
ftan(x) = x * (15 - x * x) / (15 - 6 * x * x);
g = ftan(ma.PI * min(0.45 * ma.SR, fc) / ma.SR);
damp = sqrt(max(0.0025, 1 - reso));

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

process = osc : stage : stage : *(amp * gain * level) <: _, _;
