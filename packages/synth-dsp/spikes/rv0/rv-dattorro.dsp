// RV0 SPIKE ONLY — Dattorro baseline for Space 3D research. It is deliberately not
// registered in the UI, module manifest, layouts, Sounds, or starter song.
//
// Uses re.dattorro_rev (Jakob Zerbian's Faust implementation, LicenseRef-STK-4.3;
// the notice/declaration is retained by scripts/licence.ts). It exposes the Space
// send controls that have a truthful equivalent: predelay, decay, damp, wet, level,
// and low_cut. The topology has fixed tank lengths, so it intentionally has no fake
// `size` control.
declare name "RV0 Dattorro (spike)";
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
damp = hslider("damp", 0.3, 0, 1, 0.01);
lowCut = hslider("low_cut[unit:Hz][scale:log]", 20, 20, 500, 1);
wet = glide(hslider("wet", 0.25, 0, 1, 0.01));
level = glide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

onepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
hpf(x) = x - (x : onepole(tan(ma.PI * lowCut / ma.SR)));
PMAX = 9600;
pdelay(x) = x@int(d) * (1 - ma.frac(d)) + x@(int(d) + 1) * ma.frac(d) with { d = max(0, min(PMAX - 1, predelay * 0.001 * ma.SR)); };

// The Dattorro tank's feedback is not an RT60 parameter. Its fixed delays and two
// damping passes make the long end decay faster than the short end, so the effective
// loop time eases from 150 ms at 1.2 s toward 100 ms at 8 s. This keeps the RV0
// short/big presets near their stated 1.2 / 8 s targets without approaching freeze.
tankSeconds = max(0.10, min(0.15, 0.15 - 0.00735 * max(0, decay - 1.2)));
tankDecay = max(0.1, min(0.995, 10 ^ (-3 * tankSeconds / decay)));
rev = (hpf, hpf) : (pdelay, pdelay) : re.dattorro_rev(0, 0.999, 0.75, 0.625, tankDecay, 0.7, 0.5, damp);
DATGAIN = 0.20;
process = _, _ <: (*(1 - wet), *(1 - wet)), (rev : *(wet * DATGAIN), *(wet * DATGAIN)) :> *(level), *(level);
