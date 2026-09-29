// Psy bass voice: saw/square morph into a Moog ladder with a short filter envelope.
declare name "PsyBass";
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

process = osc : ve.moog_vcf_2bn(reso, fc) : *(amp * gain * level) <: _, _;
