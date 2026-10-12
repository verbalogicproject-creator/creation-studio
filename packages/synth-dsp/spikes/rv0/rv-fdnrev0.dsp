// RV0 SPIKE ONLY — Faust fdnrev0 baseline for Space 3D research. It is deliberately
// not registered in the UI, module manifest, layouts, Sounds, or starter song.
//
// Uses re.fdnrev0 (Julius O. Smith's Faust library FDN, LicenseRef-STK-4.3; the
// declaration/section notice is scanned by scripts/licence.ts). It exposes the
// comparable Space send controls: predelay, decay, size, damp, wet, level and
// low_cut. The eight delay lengths are scaled by size; decay is the low-band RT60
// and damp shortens the high-band RT60.
declare name "RV0 fdnrev0 (spike)";
declare version "0.0.0-spike";
declare spike "true";
import("stdfaust.lib");

first = 1 - 1';
tSm = 0.015;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };
poleSlow = ba.tau2pole(0.08) * (1 - first);
slow(x) = loop ~ _ with { loop(y) = x + poleSlow * (y - x); };

predelay = slow(hslider("predelay[unit:ms]", 20, 0, 200, 1));
decay = hslider("decay[unit:s][scale:log]", 2.5, 0.2, 30, 0.1);
size = slow(hslider("size", 1, 0.5, 3, 0.01));
damp = hslider("damp", 0.3, 0, 1, 0.01);
lowCut = hslider("low_cut[unit:Hz][scale:log]", 20, 20, 500, 1);
wet = glide(hslider("wet", 0.25, 0, 1, 0.01));
level = glide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

onepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
hpf(x) = x - (x : onepole(tan(ma.PI * lowCut / ma.SR)));
PMAX = 9600;
pdelay(x) = x@int(d) * (1 - ma.frac(d)) + x@(int(d) + 1) * ma.frac(d) with { d = max(0, min(PMAX - 1, predelay * 0.001 * ma.SR)); };

N = 8;
base(i) = ba.take(i + 1, (661, 797, 929, 1051, 1187, 1319, 1459, 1597)) * ma.SR / 48000;
// fdnrev0 receives the full-band and high-band RT60. Its eight summed outputs
// decay about 1.6x faster than the raw line relation in this stereo wrapper, so
// this calibration makes the 1.2/8 s audition controls truthful. At damp=0 both
// bands are equal; at damp=1 the high band is one fifth as long (as in Space).
fdnDecay = decay * 1.6;
highDecay = max(0.2, fdnDecay * (1 - 0.8 * damp));
delays = (base(0) * size, base(1) * size, base(2) * size, base(3) * size,
          base(4) * size, base(5) * size, base(6) * size, base(7) * size);
fdn = re.fdnrev0(8192, delays, 1, (2500), (fdnDecay, highDecay), 0.98, 0);

feed(l, r) = l, r, l, r, l, r, l, r;
sgn(pattern, i) = ba.take(i + 1, pattern);
outL = par(i, N, *(sgn((1, 1, -1, -1, 1, 1, -1, -1), i))) :> _;
outR = par(i, N, *(sgn((1, -1, 1, -1, -1, 1, -1, 1), i))) :> _;
// This is only an output calibration; auditions subsequently match the wet return
// to Zita so that comparison is of character rather than loudness.
FNDGAIN = 0.075;
rev = (hpf : pdelay), (hpf : pdelay) : feed : par(i, N, *(0.5)) : fdn <: (outL, outR) : (*(FNDGAIN), *(FNDGAIN));

process = _, _ <: (*(1 - wet), *(1 - wet)), (rev : *(wet), *(wet)) :> *(level), *(level);
