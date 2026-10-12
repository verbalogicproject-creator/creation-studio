declare name "Drive";
declare version "0.1.0";
declare author "Creation Studio";
declare license "LicenseRef-Creation-Studio-Original";
import("stdfaust.lib");
import("drive.lib");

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
warp(f) = drv_glide(tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR));
gl = warp(hslider("low_cut[unit:Hz][scale:log][plate:Band][label:Low_cut]", 20, 20, 2000, 1));
gh = warp(hslider("high_cut[unit:Hz][scale:log][plate:Band][label:High_cut]", 20000, 2000, 20000, 1));
gt = tan(ma.PI * 1000 / ma.SR);
gd = tan(ma.PI * 10 / ma.SR);
gTape = tan(ma.PI * 9000 / ma.SR);
// Running all modes retains their histories through a switch. One-hot gains
// glide over 10 ms, so mode edits have no raw selector jump or cold filter state.
w0 = drv_glide(mode == 0); w1 = drv_glide(mode == 1); w2 = drv_glide(mode == 2);
w3 = drv_glide(mode == 3); w4 = drv_glide(mode == 4); w5 = drv_glide(mode == 5);
// Linearity of ADAA lets the four shaping branches share ONE divided
// difference. The same current weights enter both
// primitive endpoints: mode motion cannot inject a false derivative term.
shape(v) = (w0 + w2) * drv_soft(v) + w1 * drv_tube(v) + w3 * drv_clip(v) + w4 * drv_fold(v);
primitive(v) = (w0 + w2) * drv_softF(v) + w1 * drv_tubeF(v) + w3 * drv_hardF(v) + w4 * drv_foldF(v);
channel(x) = select2(mix == 0, drv_normal(x + mix * (wet - x)), x)
with {
  band = drv_band(gl, gh, x);
  z = min(64, max(-64, band * gain + bias));
  soft = drv_aa(drv_soft, drv_softF, z);
  combined = drv_aa(shape, primitive, z);
  tapeLoss = ((soft : drv_lp(gTape)) - soft) * w2;
  bit = drv_bit(bits, rate, z);
  shaped = combined + tapeLoss + bit * w5;
  centered = drv_hp(gd, shaped);
  low = centered : drv_lp(gt);
  tilted = low * toneLo + (centered - low) * toneHi;
  // Pre/post cuts bound the distortion to the selected band. Parallel residual
  // preserves bass/air outside that band; dry remains immediate at mix zero.
  correction = drv_band(gl, gh, tilted - 0.5 * (band + band'));
  wet = (0.5 * (x + x') + correction) * output * (1 - autoGain + autoGain / sqrt(gain));
};
process = channel, channel;
