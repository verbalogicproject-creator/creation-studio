// RV0 SPIKE ONLY — Greyhole baseline for Space 3D research.  It is deliberately not
// registered in the UI, module manifest, layouts, Sounds, or starter song.
//
// Uses re.greyhole (Julian Parker, MIT; the Faust library declaration is scanned by
// scripts/licence.ts). This wrapper supplies the comparable Space send controls:
// predelay, decay, size, damp, wet, level, and low_cut. `decay` is Greyhole's
// approximate RT parameter. Its long loop delay and feedback are coupled so that
// decay has a truthful RT60 interpretation rather than a many-minute wash.
declare name "RV0 Greyhole (spike)";
declare version "0.0.0-spike";
declare spike "true";
import("stdfaust.lib");

first = 1 - 1';
tSm = 0.015;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };
polePre = ba.tau2pole(0.06) * (1 - first);
preGlide(x) = loop ~ _ with { loop(y) = x + polePre * (y - x); };

predelay = preGlide(hslider("predelay[unit:ms]", 20, 0, 200, 1));
decay = hslider("decay[unit:s][scale:log]", 2.5, 0.2, 30, 0.1);
size = hslider("size", 1.2, 0.5, 3, 0.01);
damp = hslider("damp", 0.3, 0, 1, 0.01);
lowCut = hslider("low_cut[unit:Hz][scale:log]", 20, 20, 500, 1);
wet = glide(hslider("wet", 0.25, 0, 1, 0.01));
level = glide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

onepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
hpf(x) = x - (x : onepole(tan(ma.PI * lowCut / ma.SR)));
PMAX = 9600;
pdelay(x) = x@int(d) * (1 - ma.frac(d)) + x@(int(d) + 1) * ma.frac(d) with { d = max(0, min(PMAX - 1, predelay * 0.001 * ma.SR)); };

// In Greyhole, dt is the long feedback-loop delay. The library's documentation
// calls it an approximate reverb time, but at a multi-second dt its separate
// feedback control makes an 8 s preset hundreds of seconds long. Keep the loop at
// 100 ms x size and solve feedback = 10^(-3*loopSeconds/RT60), the standard -60 dB
// feedback-delay relation. This calibrates the audition controls, but the diffuser
// leaves their measured RT source-dependent; RV0 reports that limitation explicitly.
loopSeconds = max(0.025, 0.1 * size);
// The internal diffuser adds more circulation than the bare loop equation. This
// empirically calibrated factor keeps short/big in a useful range; it remains below
// feedback=1 at the 30 s stress setting.
rtScale = max(2.5, 3.5 - 0.14 * max(0, decay - 1.2));
feedback = max(0.05, min(0.98, 10 ^ (-3 * loopSeconds * rtScale / decay)));
rev = (hpf, hpf) : (pdelay, pdelay) : re.greyhole(loopSeconds, damp, size, 0.8, feedback, 0.2, 0.2);
GREYGAIN = 0.12;
process = _, _ <: (*(1 - wet), *(1 - wet)), (rev : *(wet * GREYGAIN), *(wet * GREYGAIN)) :> *(level), *(level);
