// Zita reverb (re.zita_rev1_stereo) with dry/wet and output level.
declare name "Zita";
declare version "0.1.0";
import("stdfaust.lib");

predelay = hslider("predelay[unit:ms]", 20, 0, 200, 1);
xover = hslider("crossover[unit:Hz][scale:log]", 200, 50, 1000, 1);
rtLow = hslider("rt60_low[unit:s]", 3, 0.5, 15, 0.1);
rtMid = hslider("rt60_mid[unit:s]", 2, 0.5, 15, 0.1);
damp = hslider("hf_damping[unit:Hz][scale:log]", 6000, 1500, 23520, 1);
wet = hslider("wet", 0.25, 0, 1, 0.01);
level = hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear;

rev = re.zita_rev1_stereo(predelay, xover, damp, rtLow, rtMid, 48000);
process = _, _ <: (*(1 - wet), *(1 - wet)), (rev : *(wet), *(wet)) :> *(level), *(level);
