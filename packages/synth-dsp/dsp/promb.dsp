// Pro Multiband (promb) 0.2.0 (0.1.0 plus a per-band overdrive: drive.lib's first-order ADAA shapers after each band's gain
// computer, before the sum; at drive 0 the band is untouched, bit for bit; no oversampling). Three bands (xover.lib: LR4, all-pass compensated, so neutral bands sum back flat), each
// with its own downward AND upward gain computer (dyn.lib: dB-domain soft knee, 63.2% attack/release of the gain change
// in dB), a stereo-linked RMS detector, makeup, solo and bypass. `mode` 1 is the OTT view: the four macros (depth, time,
// upward, downward) drive fixed band settings, a mapping, no other DSP. Original; Apache-2.0. xfer_ott (MIT) was read for
// its structure only; every constant here is our own, chosen by measurement (LABS 105). Faust's GPL-3.0-only
// FFcompressor_N_chan and peak_compression_gain_* are not used.
//
// One smoother carries the net band gain change `need` = downward reduction - upward boost (dB): when the level rises
// it grows (attack), when it falls it shrinks (release), so a boost comes up at the release time and leaves at the
// attack time, as an OTT does. The upward branch has a floor: it fades out between -70 and -80 dBFS (band level), so
// silence is never lifted. Band 1's upward ratio defaults to 1 (sub-safe). The output has a soft ceiling at -1 dBFS.
// Latency 0 (IIR crossover, no look-ahead); `mix` blends the band-summed wet with the untouched input.
// Reduction is 1 - gain of the most reduced band, zero on silent audio; gr_* are per-band dB (positive = reduced,
// negative = boosted) for the face.
declare name "Pro Multiband";
declare version "0.2.0";
declare compatible_versions "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");
import("drive.lib");

// The LR4 split of xover.lib (RBJ Butterworth biquads, all-pass compensated), copied here with polynomial sin and cos so
// the per-sample glided crossover frequency never calls JavaScript math (xover.lib itself is shared and unchanged).
mb_sinp(w) = w*(1+w2*(-1.0/6+w2*(1.0/120+w2*(-1.0/5040+w2/362880)))) with { w2 = dyn_sq(w); };
mb_cosp(w) = 1+w2*(-0.5+w2*(1.0/24+w2*(-1.0/720+w2*(1.0/40320-w2/3628800)))) with { w2 = dyn_sq(w); };
mb_w(f) = 2*ma.PI*min(0.24*ma.SR, max(1, f))/ma.SR;
mb_lp2(f) = fi.tf2(b0, 2*b0, b0, a1, a2) with { w = mb_w(f); c = mb_cosp(w); al = mb_sinp(w)/(2*0.7071067812); n = 1+al; b0 = (1-c)/2/n; a1 = -2*c/n; a2 = (1-al)/n; };
mb_hp2(f) = fi.tf2(b0, -2*b0, b0, a1, a2) with { w = mb_w(f); c = mb_cosp(w); al = mb_sinp(w)/(2*0.7071067812); n = 1+al; b0 = (1+c)/2/n; a1 = -2*c/n; a2 = (1-al)/n; };
mb_lr4lp(f) = mb_lp2(f) : mb_lp2(f);
mb_lr4hp(f) = mb_hp2(f) : mb_hp2(f);
mb_ap(f) = _ <: mb_lr4lp(f), mb_lr4hp(f) :> _;
mb_split3(f1, f2, x) = low, mid, high with {
  fa = min(f1, f2*0.5);
  low = x : mb_lr4lp(fa) : mb_ap(f2);
  rest = x : mb_lr4hp(fa);
  mid = rest : mb_lr4lp(f2);
  high = rest : mb_lr4hp(f2);
};

xover1 = hslider("xover1[plate:Bands][unit:Hz][scale:log]", 120, 40, 1000, 1) : dyn_glide;
xover2 = hslider("xover2[plate:Bands][unit:Hz][scale:log]", 2500, 1000, 12000, 1) : dyn_glide;

mode = hslider("mode[plate:Mode]", 0, 0, 1, 1);
depth = hslider("depth[plate:Macros]", 1, 0, 1, 0.001);
time = hslider("time[plate:Macros][scale:log]", 1, 0.1, 10, 0.01);
upward = hslider("upward[plate:Macros]", 1, 0, 2, 0.01);
downward = hslider("downward[plate:Macros]", 1, 0, 2, 0.01);
knee = hslider("knee[plate:Dynamics][unit:dB]", 6, 0, 24, 0.1) : dyn_glide;
link = hslider("link[plate:Detector]", 1, 0, 1, 0.001) : dyn_glide;
inGain = hslider("in_gain[plate:Output][unit:dB]", 0, -24, 24, 0.1) : ba.db2linear : dyn_glide;
outGain = hslider("out_gain[plate:Output][unit:dB]", 0, -24, 24, 0.1) : ba.db2linear : dyn_glide;
mixRaw = hslider("mix[plate:Output]", 1, 0, 1, 0.001);
mix = mixRaw : dyn_glide;

// Band 1 (low), 2 (mid), 3 (high): the parameter names are plugin IDs; a fourth band would be b4_*.
b1_thr = hslider("b1_thr[plate:Low][unit:dB]", -18, -60, 0, 0.1);
b1_ratio = hslider("b1_ratio[plate:Low]", 3, 1, 20, 0.1);
b1_up_thr = hslider("b1_up_thr[plate:Low][unit:dB]", -45, -80, -10, 0.1);
b1_up_ratio = hslider("b1_up_ratio[plate:Low]", 1, 1, 8, 0.05);
b1_attack = hslider("b1_attack[plate:Low][unit:ms][scale:log]", 6, 0.1, 100, 0.1);
b1_release = hslider("b1_release[plate:Low][unit:ms][scale:log]", 120, 10, 2000, 1);
b1_gain = hslider("b1_gain[plate:Low][unit:dB]", 0, -12, 12, 0.1);
b1_solo = hslider("b1_solo[plate:Low]", 0, 0, 1, 1);
b1_bypass = hslider("b1_bypass[plate:Low]", 0, 0, 1, 1);
b2_thr = hslider("b2_thr[plate:Mid][unit:dB]", -18, -60, 0, 0.1);
b2_ratio = hslider("b2_ratio[plate:Mid]", 3, 1, 20, 0.1);
b2_up_thr = hslider("b2_up_thr[plate:Mid][unit:dB]", -45, -80, -10, 0.1);
b2_up_ratio = hslider("b2_up_ratio[plate:Mid]", 2, 1, 8, 0.05);
b2_attack = hslider("b2_attack[plate:Mid][unit:ms][scale:log]", 6, 0.1, 100, 0.1);
b2_release = hslider("b2_release[plate:Mid][unit:ms][scale:log]", 100, 10, 2000, 1);
b2_gain = hslider("b2_gain[plate:Mid][unit:dB]", 0, -12, 12, 0.1);
b2_solo = hslider("b2_solo[plate:Mid]", 0, 0, 1, 1);
b2_bypass = hslider("b2_bypass[plate:Mid]", 0, 0, 1, 1);
b3_thr = hslider("b3_thr[plate:High][unit:dB]", -18, -60, 0, 0.1);
b3_ratio = hslider("b3_ratio[plate:High]", 3, 1, 20, 0.1);
b3_up_thr = hslider("b3_up_thr[plate:High][unit:dB]", -45, -80, -10, 0.1);
b3_up_ratio = hslider("b3_up_ratio[plate:High]", 2, 1, 8, 0.05);
b3_attack = hslider("b3_attack[plate:High][unit:ms][scale:log]", 6, 0.1, 100, 0.1);
b3_release = hslider("b3_release[plate:High][unit:ms][scale:log]", 80, 10, 2000, 1);
b3_gain = hslider("b3_gain[plate:High][unit:dB]", 0, -12, 12, 0.1);
b3_solo = hslider("b3_solo[plate:High]", 0, 0, 1, 1);
b3_bypass = hslider("b3_bypass[plate:High]", 0, 0, 1, 1);

driveMids = hslider("drive_mids[plate:Macros]", 0, 0, 1, 0.001);
b1_drive = hslider("b1_drive[plate:Low][unit:dB]", 0, 0, 24, 0.1);
b1_drive_type = hslider("b1_drive_type[plate:Low]", 0, 0, 4, 1);
b1_drive_mix = hslider("b1_drive_mix[plate:Low]", 1, 0, 1, 0.01);
b2_drive = hslider("b2_drive[plate:Mid][unit:dB]", 0, 0, 24, 0.1);
b2_drive_type = hslider("b2_drive_type[plate:Mid]", 0, 0, 4, 1);
b2_drive_mix = hslider("b2_drive_mix[plate:Mid]", 1, 0, 1, 0.01);
b3_drive = hslider("b3_drive[plate:High][unit:dB]", 0, 0, 24, 0.1);
b3_drive_type = hslider("b3_drive_type[plate:High]", 0, 0, 4, 1);
b3_drive_mix = hslider("b3_drive_mix[plate:High]", 1, 0, 1, 0.01);
// tan(pi * 9 kHz / SR) for the Tape loss, from the polynomial trig (no JS math).
mb_gTape = mb_sinp(w) / mb_cosp(w) with { w = ma.PI * 9000 / ma.SR; };

soloAny = max(b1_solo, max(b2_solo, b3_solo)) > 0;
active(solo) = select2(soloAny, 1, solo) : dyn_glide;

// The upward branch's floor: full strength above -70 dBFS (3.16e-4), none below -80 dBFS (1e-4), linear in between.
upFade(lvl) = min(1, max(0, (lvl - 1e-4) * 4625.2));
// Level in dB re full scale (the clamp keeps dyn_ln inside its range).
levelDb(lvl) = 8.685889638 * dyn_ln(max(1e-7, min(1e3, lvl)) * 1000) - 60;

// One band, two channels. `ott` = (threshold, up threshold, attack ms, release ms, down slope, up slope) of the OTT view.
band(thr, ratio, upThr, upRatio, att, rel, gain, byp, act, oThr, oUp, oAtt, oRel, oD, oU, oMk, win, dDb, dType, dMix, oDr, keep, l, r) = outL, outR, l, r, need, gmin with {
  m = mode;
  effThr = (thr * (1 - m) + oThr * m) : dyn_glide;
  effUp = (upThr * (1 - m) + oUp * m) : dyn_glide;
  sD = ((1 - 1 / ratio) * (1 - m) + min(0.97, oD * downward * depth) * m) : dyn_glide;
  sU = ((1 - 1 / upRatio) * (1 - m) + min(0.9, oU * upward * depth) * m) : dyn_glide;
  rms(x) = sqrt(max(0, dyn_follow(ba.tau2pole(win * 0.001), dyn_sq(x))));
  pa = ba.tau2pole((att * (1 - m) + oAtt * m) * 0.001) : dyn_glide;
  pr = ba.tau2pole((rel * (1 - m) + oRel * time * m) * 0.001) : dyn_glide;
  mk = (gain + m * oMk * depth) : ba.db2linear : dyn_glide;
  bp = byp : dyn_glide;
  el = rms(l); er = rms(r); common = max(el, er);
  ll = el + link * (common - el); lr = er + link * (common - er);
  needOf(lvl) = dyn_attackRelease(pa, pr, dyn_curve(sD, knee, levelDb(lvl) - effThr) - min(18, dyn_curve(sU, knee, effUp - levelDb(lvl))) * upFade(lvl));
  gainOf(n) = dyn_expm(-0.1151292546 * (n + 24)) * 15.848931925;
  nl = needOf(ll); nr = needOf(lr);
  gl = gainOf(nl); gr = gainOf(nr);
  // Overdrive: after the gain computer and makeup (and solo), before the band sum. In OTT the sub keeps its own drive and the
  // mids macro sets bands 2 and 3 (oDr dB at full). At drive 0 the shaper is gated off and the band passes untouched.
  dRaw = dDb * (1 - m) + m * (dDb * keep + oDr * driveMids);
  active = dRaw > 0;
  gD = (dRaw : ba.db2linear : dyn_glide) : control(gate > 0);
  amt = (active * dMix * (1 - byp)) : dyn_glide;
  w0 = ((dType == 0) : dyn_glide) : control(gate > 0); w1 = ((dType == 1) : dyn_glide) : control(gate > 0); w2 = ((dType == 2) : dyn_glide) : control(gate > 0);
  w3 = ((dType == 3) : dyn_glide) : control(gate > 0); w4 = ((dType == 4) : dyn_glide) : control(gate > 0);
  gate = active + (amt > 0.0000001);
  comp = 1 / sqrt(max(1, gD));
  overdrive(x) = x + amt * (wet - x) with {
    z = min(64, max(-64, x * gD));
    soft = drv_aa(drv_soft, drv_softF, z) : control((gate > 0) * (((dType == 0) + (dType == 2) + ((w0 + w2) > 0.0000001)) > 0));
    tube = drv_aa(drv_tube, drv_tubeF, z) : control((gate > 0) * (((dType == 1) + (w1 > 0.0000001)) > 0));
    hard = drv_aa(drv_clip, drv_hardF, z) : control((gate > 0) * (((dType == 3) + (w3 > 0.0000001)) > 0));
    fold = drv_aa(drv_fold, drv_foldF, z) : control((gate > 0) * (((dType == 4) + (w4 > 0.0000001)) > 0));
    tapeLoss = ((soft : drv_lp(mb_gTape)) - soft) * w2;
    wet = (drv_normal(soft * (w0 + w2) + tapeLoss + tube * w1 + hard * w3 + fold * w4) * comp) : control(gate > 0);
  };
  outL = overdrive(l * act * (bp + (1 - bp) * gl * mk));
  outR = overdrive(r * act * (bp + (1 - bp) * gr * mk));
  need = (1 - bp) * (nl + nr) * 0.5;
  gmin = bp + (1 - bp) * min(gl, gr);
};

// A soft ceiling at -1 dBFS (0.89): linear below, a rational curve with matching slope above that tends to 1.0.
softCeil(x) = select2(abs(x) < 0.89, s * (0.89 + 0.11 * d / (1 + d)), x) with { s = select2(x < 0, 1, -1); d = (abs(x) - 0.89) / 0.11; };

split(x) = mb_split3(xover1, xover2, x);

process(l, r) = (il, ir) : (split, split) : ro.interleave(3, 2) : (b1, b2, b3) : ro.interleave(6, 3) : finish with {
  il = l * inGain; ir = r * inGain;
  b1 = band(b1_thr, b1_ratio, b1_up_thr, b1_up_ratio, b1_attack, b1_release, b1_gain, b1_bypass, active(b1_solo), -22, -40, 2, 120, 0.75, 0.20, 5, 10, b1_drive, b1_drive_type, b1_drive_mix, 0, 1);
  b2 = band(b2_thr, b2_ratio, b2_up_thr, b2_up_ratio, b2_attack, b2_release, b2_gain, b2_bypass, active(b2_solo), -28, -40, 1.5, 70, 0.85, 0.55, 7.5, 6, b2_drive, b2_drive_type, b2_drive_mix, 18, 0);
  b3 = band(b3_thr, b3_ratio, b3_up_thr, b3_up_ratio, b3_attack, b3_release, b3_gain, b3_bypass, active(b3_solo), -32, -42, 0.5, 45, 0.85, 0.60, 7.5, 3, b3_drive, b3_drive_type, b3_drive_mix, 9, 0);
  audible = max(abs(l), abs(r)) > 1e-12;
  // `dry` for the parallel mix is the input through the same all-pass network (the bands summed unprocessed, undoing the
  // input gain), so a blend does not comb at the crossovers; `phased` fades that in as soon as mix leaves zero, and at a
  // settled mix of zero the output is the input itself, sample for sample.
  phased = (mixRaw > 0) : dyn_glide;
  finish(wl1, wl2, wl3, wr1, wr2, wr3, rl1, rl2, rl3, rr1, rr2, rr3, n1, n2, n3, g1, g2, g3) = attach(attach(out(oL, l, apL), meters), 0), out(oR, r, apR) with {
    oL = softCeil(dyn_zero((wl1 + wl2 + wl3) * outGain)); oR = softCeil(dyn_zero((wr1 + wr2 + wr3) * outGain));
    apL = (rl1 + rl2 + rl3) / inGain; apR = (rr1 + rr2 + rr3) / inGain;
    out(w, x, ap) = select2((mixRaw == 0) & (mix < 1e-5), d + mix * (w - d), x) with { d = x + phased * (ap - x); };
    gr(n) = select2(audible, 0, n);
    reduction = select2(audible, 0, max(0, 1 - min(g1, min(g2, g3)))) : hbargraph("reduction[hidden:1]", 0, 1);
    grLow = gr(n1) : hbargraph("gr_low[hidden:1]", -24, 60);
    grMid = gr(n2) : hbargraph("gr_mid[hidden:1]", -24, 60);
    grHigh = gr(n3) : hbargraph("gr_high[hidden:1]", -24, 60);
    inMeter = dyn_peakMeter(max(abs(l), abs(r))) : hbargraph("input_level[hidden:1]", 0, 16);
    outMeter = dyn_peakMeter(max(abs(out(oL, l, apL)), abs(out(oR, r, apR)))) : hbargraph("output_level[hidden:1]", 0, 64);
    meters = reduction + grLow + grMid + grHigh + inMeter + outMeter;
  };
};
