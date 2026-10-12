// Space 3D MVP: Creation Studio's own eight-line FDN, developed from room.dsp.
// No library reverb or third-party tank code. STK-4.3 helpers only (see descriptor).
// T60 gains include the feedback operator's one sample; fractional delays are
// allpasses so interpolation does not silently shorten the high-band decay.
declare name "Space 3D";
declare version "0.1.0";
import("stdfaust.lib");

sfirst = 1 - 1';
sq(x) = x * min(1e30, max(-1e30, x));
sflush(x) = select2(abs(x) < 1e-25, x, 0);
sglide(t, x) = loop ~ _ with {
  p = ba.tau2pole(t) * (1 - sfirst);
  loop(y) = x + p * (y - x);
};
freezeCtl = checkbox("freeze");
// A finite 50 ms ramp reaches EXACT unity, unlike an asymptotic one-pole.
frozen = loop ~ _ with {
  loop(y) = select2(sfirst, y + min(1 / (0.05 * ma.SR), max(-1 / (0.05 * ma.SR), freezeCtl - y)), freezeCtl);
};
// Stop moving tank read heads during freeze: fixed allpasses + orthogonal matrix
// conserve stored energy. Holding state avoids a pitch jump on either transition.
sholdglide(t, x) = loop ~ _ with {
  p = ba.tau2pole(t) * (1 - sfirst);
  loop(y) = select2(freezeCtl * (1 - sfirst), x + p * (y - x), y);
};

preCtl = hslider("predelay[unit:ms]", 20, 0, 500, 1);
sync = hslider("predelay_sync", 0, 0, 10, 1);
bpm = hslider("bpm[hidden:1]", 145, 20, 400, 0.01);
beats = (sync == 1) + (sync == 2) * 1.5 + (sync == 3) * 0.5 + (sync == 4) * 0.75
  + (sync == 5) * 0.25 + (sync == 6) * 0.375 + (sync == 7) / 3 + (sync == 8) * 2 / 3
  + (sync == 9) * 2 + (sync == 10) / 6;
pre = sglide(0.08, preCtl * 0.001 * (sync == 0) + 60 * beats / max(20, bpm) * (sync > 0));
decay = hslider("decay[unit:s][scale:log]", 2.5, 0.2, 30, 0.01);
sizeCtl = hslider("size", 1, 0.5, 2, 0.01);
size = sholdglide(0.08, sizeCtl);
lowMult = hslider("low_mult", 0.65, 0.25, 2, 0.01);
highMult = hslider("high_mult", 1, 0.25, 2, 0.01);
crossCtl = hslider("crossover[unit:Hz][scale:log]", 700, 200, 4000, 1);
diffusion = sglide(0.02, hslider("diffusion", 0.85, 0, 1, 0.01));
depth = sholdglide(0.08, hslider("mod_depth", 0.35, 0, 1, 0.01));
rateCtl = hslider("mod_rate[unit:Hz][scale:log]", 0.35, 0.05, 3, 0.01);
rate = sglide(0.08, rateCtl);
width = sglide(0.02, hslider("width", 1, 0, 2, 0.01));
monoCtl = hslider("mono_low[unit:Hz][scale:log]", 150, 20, 300, 1);
lowCtl = hslider("low_cut[unit:Hz][scale:log]", 120, 20, 1000, 1);
highCtl = hslider("high_cut[unit:Hz][scale:log]", 20000, 1000, 20000, 1);
duck = sglide(0.02, hslider("duck", 0, 0, 1, 0.01));
releaseCtl = hslider("duck_release[unit:s][scale:log]", 0.3, 0.05, 2, 0.01);
wet = sglide(0.015, hslider("wet", 0.25, 0, 1, 0.01));
level = sglide(0.015, hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

// Filter warps and exponentials precede smoothing: JS math is CONTROL RATE.
swarp(f) = sglide(0.02, tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR));
crossG = swarp(crossCtl);
lowG = swarp(lowCtl);
highG = swarp(highCtl);
monoG = swarp(monoCtl);
slp(g) = ((core ~ _) : (!, _)) with {
  k = g / (1 + g);
  core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; };
};
shp(g, x) = x - (x : slp(g));
scut = shp(lowG) : shp(lowG) : slp(highG);

// Free time needs 500 ms; synced 1/2 at 20 BPM needs SIX SECONDS.
spre(x) = x@int(d) * (1 - ma.frac(d)) + x@(int(d) + 1) * ma.frac(d)
  with { d = min(524286, max(0, pre * ma.SR)); };
SMAX = 32768;
sdel(d, x) = x@n : fi.tf1(a, 1, a) with {
  dc = max(1.5, min(SMAX - 2, d)); n = int(dc - 0.5);
  f = dc - n; a = (1 - f) / (1 + f);
};

// Deterministic independent random targets, twice low-passed; no sine/LFO JS
// imports, no periodic chorus. PRNG advances only on each line's slow clock.
srandom(i) = sholdglide(0.15 / rateCtl, target) : sholdglide(0.15 / rateCtl) with {
  phase = (step ~ _) with { step(p) = ma.frac(p + rate * (1 + 0.071 * i) * (1 - freezeCtl) / ma.SR); };
  tick = (phase < phase') | sfirst;
  state = next ~ _ with { next(p) = select2(tick, int(p), int(p) * 1664525 + 1013904223 + 69069 * i); };
  target = float(state) / 2147483648.0;
};
// Four input allpasses, two per side, with small independent random motion.
sap(i, base) = ((core ~ _) : (!, _)) with {
  g = diffusion * 0.65;
  core(s, x) = delayed, s - g * u with {
    u = x + g * s;
    // The feedback operator supplies the last sample of the common delay.
    // H(z) = (D(z) - g) / (1 - g D(z)), with the SAME D in both paths.
    delayed = sdel(base * ma.SR / 48000 - 1 + 2 * depth * srandom(i), u);
  };
};
diffL = sap(0, 149) : sap(1, 397);
diffR = sap(2, 173) : sap(3, 431);

SN = 8;
sbase(i) = ba.take(i + 1, (1493, 1759, 1999, 2357, 2693, 3083, 3469, 3911)) * ma.SR / 48000;
sgain(i, mult) = sglide(0.02, exp(-3 * log(10) * (sbase(i) * sizeCtl + 1) / (ma.SR * decay * mult)));
sabsorb(i, x) = gh * x + (gl - gh) * (x : slp(crossG)) with {
  gl = sgain(i, lowMult) * (1 - frozen) + frozen;
  gh = sgain(i, highMult) * (1 - frozen) + frozen;
};
sline(i) = sdel(sbase(i) * size + 16 * depth * srandom(i)) : sabsorb(i) : sflush;
// Normalised Hadamard: retained after the RV1 Householder A/B. It gave lower
// short-tail stereo drift and better short-loop ringing/density at the same controls.
sfdn = ((si.bus(2 * SN) :> si.bus(SN)) : par(i, SN, sline(i))) ~ (ro.hadamard(SN) : par(i, SN, *(1 / sqrt(SN))));
sfeed(l, r) = l,r,l,r,l,r,l,r;
ssign(pattern, i) = ba.take(i + 1, pattern);
stapL = par(i, SN, *(ssign((1,1,-1,-1,1,1,-1,-1), i))) :> _;
stapR = par(i, SN, *(ssign((1,-1,1,-1,-1,1,-1,1), i))) :> _;
stereo(l, r) = mid + side, mid - side with {
  mid = 0.5 * (l + r);
  side = shp(monoG, 0.5 * (l - r)) * width;
};
sreverb = (*(1 - frozen) : spre : diffL), (*(1 - frozen) : spre : diffR)
  : sfeed : par(i, SN, *(0.5 * (1 - frozen))) : sfdn <: (stapL, stapR)
  : *(0.075), *(0.075) : scut, scut : stereo;

// Dry stereo peak drives a 5 ms attack / variable release envelope. Applied to
// OUTPUT, so the tank fills during a lead and blooms naturally after it stops.
releaseP = sglide(0.02, ba.tau2pole(releaseCtl));
senv(x) = loop ~ _ with {
  attackP = ba.tau2pole(0.005);
  loop(y) = x + select2(x > y, releaseP, attackP) * (y - x);
};
sdryenv(l, r) = senv(max(abs(l), abs(r)));
soutput(l, r, wl, wr) = (l * (1 - wet) + sflush(wl * wet * dg)) * level,
  (r * (1 - wet) + sflush(wr * wet * dg)) * level with {
  env = sdryenv(l, r); dg = 1 / (1 + 32 * duck * env);
};
process = _, _ <: (_, _), sreverb : soutput;
