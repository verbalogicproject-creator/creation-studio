// Psytrance kick: phase-reset sine with a pitch envelope, a noise click and drive.
declare name "Kick";
declare version "0.1.0";
declare options "[midi:on][nvoices:2]";
import("stdfaust.lib");

freq = hslider("freq", 60, 20, 2000, 0.01); // required by the poly host; the kick has its own tune
gain = hslider("gain", 1, 0, 1, 0.001);
gate = button("gate");

tune = hslider("tune[unit:Hz]", 48, 30, 90, 0.1);
pitchAmt = hslider("pitch_amount[unit:st]", 40, 0, 72, 0.1);
pitchDecay = hslider("pitch_decay[unit:s]", 0.04, 0.003, 0.3, 0.001);
decay = hslider("decay[unit:s]", 0.32, 0.05, 2, 0.001);
clickLvl = hslider("click", 0.35, 0, 1, 0.01);
drive = hslider("drive", 2, 1, 12, 0.01);
level = hslider("level[unit:dB]", -3, -40, 6, 0.1) : ba.db2linear;

trig = gate > gate';
phasor(f) = (*(1 - trig) : +(f / ma.SR) : ma.frac) ~ _;
penv = en.ar(0.0001, pitchDecay, gate);
aenv = en.ar(0.0005, decay, gate);
f = tune * ba.semi2ratio(pitchAmt * penv * penv);
body = sin(2 * ma.PI * phasor(f)) * pow(aenv, 1.5);
click = no.noise : fi.bandpass(1, 2500, 6000) * en.ar(0.0001, 0.004, gate) * clickLvl;
shape(x) = ma.tanh(x * drive) / ma.tanh(drive);

process = (body + click) : shape : *(level * gain) <: _, _;
