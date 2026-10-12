declare name "Drive";
declare version "0.1.0";
declare author "Creation Studio";
declare license "LicenseRef-Creation-Studio-Original";
import("stdfaust.lib");
import("drive.lib");
import("driveos.lib");

mode = hslider("mode[plate:Character][label:Mode]", 0, 0, 5, 1);
gain = drv_glide(hslider("drive[unit:dB][plate:Character][label:Drive]", 6, 0, 24, 0.1) : ba.db2linear);
bias = drv_glide(hslider("bias[plate:Character][label:Bias]", 0, -0.8, 0.8, 0.01));
toneKnob = hslider("tone[unit:dB][plate:Tone][label:Tilt]", 0, -6, 6, 0.1);
toneHi = drv_glide(ba.db2linear(toneKnob));
toneLo = drv_glide(ba.db2linear(0 - toneKnob));
mixKnob = hslider("mix[plate:Output][label:Mix]", 1, 0, 1, 0.01);
mixSmooth = drv_glide(mixKnob);
mix = select2(mixSmooth < 0.0000001, mixSmooth, 0);
output = drv_glide(hslider("output[unit:dB][plate:Output][label:Output]", 0, -24, 12, 0.1) : ba.db2linear);
autoGain = drv_glide(hslider("auto[plate:Output][label:Auto_gain]", 0, 0, 1, 1));
bits = hslider("bits[plate:Bit][label:Bit_depth]", 8, 2, 16, 1);
rate = drv_glide(hslider("rate[unit:Hz][scale:log][plate:Bit][label:Sample_rate]", 12000, 1000, 48000, 1));
// Quality: HQ (1, default) is the 4x oversampled path; Eco (0) is the first-order ADAA path at 1x (about a sixth of the
// CPU, more aliasing on bright material). Only the selected path runs, plus its 10 ms fade; both report the same latency.
quality = hslider("quality[plate:Output][label:Quality]", 1, 0, 1, 1);
wq = drv_glide(quality);
warp(f) = drv_glide(tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR));
gl = warp(hslider("low_cut[unit:Hz][scale:log][plate:Band][label:Low_cut]", 20, 20, 2000, 1));
gh = warp(hslider("high_cut[unit:Hz][scale:log][plate:Band][label:High_cut]", 20000, 2000, 20000, 1));
gt = tan(ma.PI * 1000 / ma.SR);
gd = tan(ma.PI * 10 / ma.SR);
gTape = tan(ma.PI * 9000 / ma.SR);
// One-hot gains glide over 10 ms. Each shaping branch starts warming when
// selected and runs through its fade-out before its retained state is frozen.
w0 = drv_glide(mode == 0); w1 = drv_glide(mode == 1); w2 = drv_glide(mode == 2);
w3 = drv_glide(mode == 3); w4 = drv_glide(mode == 4); w5 = drv_glide(mode == 5);
// IIR halfbands have frequency-dependent phase. Both paths' low-frequency
// delay rounds to seven frames; that fixed dry delay is reported to the graph.
channel(x) = select2(mix == 0, drv_normal(dry + mix * (wet - dry)), dry)
with {
  dry = x@7;
  hqOn = (quality == 1) + (wq > 0.0000001);
  ecoOn = (quality == 0) + (wq < 0.9999999);
  wet = (hqWet : control(hqOn)) * wq + (ecoWet : control(ecoOn)) * (1 - wq);
  band = drv_band(gl, gh, x);
  z = min(64, max(-64, band * gain + bias));
  // HQ: the 4x oversampled shapers.
  soft = (drv_os4(drv_soft, drv_softF, drv_softG, z)@1) : control((mode == 0) + (mode == 2) + (w0 + w2 > 0.0000001));
  tube = (drv_os4(drv_tube, drv_tubeF, drv_tubeG, z)@1) : control((mode == 1) + (w1 > 0.0000001));
  hard = (drv_os4(drv_clip, drv_hardF, drv_hardG, z)@1) : control((mode == 3) + (w3 > 0.0000001));
  combined = soft * (w0 + w2) + tube * w1 + hard * w3;
  fold = (drv_foldos4(drv_fold, drv_foldF, drv_foldG, z)@1) : control((mode == 4) + (w4 > 0.0000001));
  tapeLoss = ((soft : drv_lp(gTape)) - soft) * w2;
  bit = drv_bit(bits, rate, z);
  shaped = combined + tapeLoss + fold * w4 + bit@7 * w5;
  centered = drv_hp(gd, shaped);
  low = centered : drv_lp(gt);
  tilted = low * toneLo + (centered - low) * toneHi;
  // Pre/post cuts bound the distortion to the selected band. Parallel residual
  // preserves bass/air outside that band. Its clean reference has the exact
  // resampling and ADAA phase/response, so no unaligned subtraction aliases.
  correction = drv_band(gl, gh, tilted - drv_ref4(band)@1);
  hqWet = (drv_ref4(x)@1 + correction) * output * (1 - autoGain + autoGain / sqrt(gain));
  // Eco: the first pass's shared first-order ADAA at 1x, delayed seven frames to keep the reported latency.
  eShape(v) = (w0 + w2) * drv_soft(v) + w1 * drv_tube(v) + w3 * drv_clip(v) + w4 * drv_fold(v);
  ePrim(v) = (w0 + w2) * drv_softF(v) + w1 * drv_tubeF(v) + w3 * drv_hardF(v) + w4 * drv_foldF(v);
  eSoft = drv_aa(drv_soft, drv_softF, z);
  eCombined = drv_aa(eShape, ePrim, z);
  eTapeLoss = ((eSoft : drv_lp(gTape)) - eSoft) * w2;
  eShaped = eCombined + eTapeLoss + bit * w5;
  eCentered = drv_hp(gd, eShaped);
  eLow = eCentered : drv_lp(gt);
  eTilted = eLow * toneLo + (eCentered - eLow) * toneHi;
  eCorrection = drv_band(gl, gh, eTilted - 0.5 * (band + band'));
  ecoWet = ((0.5 * (x + x') + eCorrection) * output * (1 - autoGain + autoGain / sqrt(gain)))@7;
};
process = channel, channel;
