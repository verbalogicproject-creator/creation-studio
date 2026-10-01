// Room: our own reverb (task A11), written from rfirst principles so that nothing in it descends from another reverb's code:
// no `re.*` function. A feedback delay network (FDN) of 8 lines behind an input diffusion stage.
//
//   input -> low cut -> pre-delay -> 2 allpass diffusers per side -> 8 delay lines in a feedback loop -> stereo taps
//
// The loop: line i has length L_i = b_i * size (b_i mutually prime, 661..1597 samples at 48 kHz), a one-rpole low-pass (the
// high-frequency damping) and the gain g_i = 10^(-3 * L_i / (fs * T60)), the standard formula that makes the loop lose 60 dB
// in `decay` seconds at low frequencies. The 8 line outputs are mixed back by an orthogonal Hadamard matrix (scaled by
// 1/sqrt 8), so the loop is lossless except for g_i and the damping: it cannot grow, whatever the settings.
// Left and right take different sign patterns of the 8 lines, which decorrelates the two sides.
//
// Parameters follow the other reverbs where they mean the same (`predelay`, `wet`, `level`, `low_cut`, as in Zita and Space;
// `decay` is Space's name for Zita's `rt60_mid`, `damping` Space's 0..1 form of Zita's `hf_damping`) plus `size`.
//   decay    reverberation time in seconds (RT60 at low and mid frequencies; damping shortens the highs)
//   size     scales the delay lines (room size); moves rglide over about 80 ms (a moving line bends the pitch while it moves)
//   damping  high-frequency damping in the loop: 0 none (20 kHz), 1 strong (1 kHz)
// Cost: about 20 multiply-adds per sample per side, no per-sample JavaScript math call (the gains and filter coefficients
// are computed once per block from the sliders).
declare name "Room";
declare version "0.1.0";
import("stdfaust.lib");

// Parameter rglide for the gains the player hears (wet, level): a one-rpole with time constant tSm; on the rfirst sample it
// starts at its target, so a render never fades in from silence (as in Zita and Space).
rfirst = 1 - 1'; // 1 on the rfirst sample only
tSm = 0.015;
rpole = ba.tau2pole(tSm) * (1 - rfirst);
rglide(x) = loop ~ _ with { loop(y) = x + rpole * (y - x); };
// Slow glides: the pre-delay and the size move the read points of delay lines.
poleSlow = ba.tau2pole(0.08) * (1 - rfirst);
rslow(x) = loop ~ _ with { loop(y) = x + poleSlow * (y - x); };

predelay = rslow(hslider("predelay[unit:ms]", 20, 0, 200, 1));
decay = hslider("decay[unit:s][scale:log]", 2.5, 0.2, 30, 0.1);
sizeCtl = hslider("size", 1, 0.5, 2, 0.01);
sizeSm = rslow(sizeCtl);
damping = hslider("damping", 0.3, 0, 1, 0.01);
lowCut = hslider("low_cut[unit:Hz][scale:log]", 20, 20, 500, 1);
wet = rglide(hslider("wet", 0.25, 0, 1, 0.01));
level = rglide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

// Low cut on the reverb input only: a one-rpole high-pass, coefficient at control rate.
ronepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
rhpf(x) = x - (x : ronepole(tan(ma.PI * lowCut / ma.SR)));

// Linearly interpolated delay of `d` samples (at most RMAXD - 1), so a glided length never clicks.
RMAXD = 8192;
rdel(d, x) = x@int(dc) * (1 - ma.frac(dc)) + x@(int(dc) + 1) * ma.frac(dc) with { dc = max(0, min(RMAXD - 2, d)); };
// The loop's delay lines use an all-pass (flat-magnitude) fractional delay instead: a linear interpolation is a low-pass
// (|cos(w/2)| at a half sample) that would take the highs off on every pass and shorten the decay at any `size` but the integer ones.
// d = n + f with f in [0.5, 1.5): n whole samples, then a first-order all-pass of delay about f, y[n] = a x[n] + x[n-1] - a y[n-1].
rdelap(d, x) = x@n : fi.tf1(a, 1, a) with { dc = max(1.5, min(RMAXD - 2, d)); n = int(dc - 0.5); f = dc - n; a = (1 - f) / (1 + f); };
rpre(x) = rdel(predelay * 0.001 * ma.SR, x);

// Input diffusion: two Schroeder allpasses per side (different lengths left and right), g = 0.6.
RAPG = 0.6;
diffuseL = fi.allpass_comb(512, 142, RAPG) : fi.allpass_comb(512, 379, RAPG);
diffuseR = fi.allpass_comb(512, 151, RAPG) : fi.allpass_comb(512, 401, RAPG);

// The FDN. Base lengths in samples at 48 kHz (primes), scaled for the sample rate and by size.
RN = 8;
rbase(i) = ba.take(i + 1, (661, 797, 929, 1051, 1187, 1319, 1459, 1597)) * ma.SR / 48000;
// The gain of a line of length `len` samples for a reverberation time of decay seconds (control rate: the sliders, not the rglide).
rgain(i) = rglide(ba.db2linear(-60 * rbase(i) * sizeCtl / (ma.SR * decay))); // glided (15 ms): a step of the gain would step the signal
dampHz = 20000 * (1000 / 20000) ^ damping;
// Fades in over the first quarter of the slider: at damping 0 the loop filter is not there at all (a pole at 20 kHz would still
// take 0.6 dB per pass off the highs), so `decay` is the true reverberation time of the whole band.
dampC = exp(-2 * ma.PI * dampHz / ma.SR) * min(1, damping * 4);
rlp = *(1 - dampC) : + ~ *(dampC);
rline(i) = rdelap(rbase(i) * sizeSm) : rlp : *(rgain(i));
rmix = ro.hadamard(RN) : par(i, RN, *(1 / sqrt(RN)));
rfdn = ((si.bus(2 * RN) :> si.bus(RN)) : par(i, RN, rline(i))) ~ rmix;

// Stereo in: left feeds the even lines, right the odd ones. Out: two sign patterns of the 8 lines.
rfeed(l, r) = l, r, l, r, l, r, l, r;
rsgn(pattern, i) = ba.take(i + 1, pattern);
routL = par(i, RN, *(rsgn((1, 1, -1, -1, 1, 1, -1, -1), i))) :> _;
routR = par(i, RN, *(rsgn((1, -1, 1, -1, -1, 1, -1, 1), i))) :> _;
// Calibrated so that at the same decay and send the tail is as loud as Zita's (measured on a stab, decay 2 s: the unscaled sum was 13.4 dB louder).
ROUTG = 0.075;
rrev = (rhpf : rpre : diffuseL), (rhpf : rpre : diffuseR) : rfeed : par(i, RN, *(0.5)) : rfdn <: (routL, routR) : (*(ROUTG), *(ROUTG));

process = _, _ <: (*(1 - wet), *(1 - wet)), (rrev : *(wet), *(wet)) :> *(level), *(level);
