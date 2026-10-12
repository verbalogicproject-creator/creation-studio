// Psy FX v0.1: per-voice tempo sweeps and the FX0 chain. Our own MIT DSP.
// Endpoints are chronological. Downlifter reverses only untouched default pairs;
// edited pairs retain their explicit direction (including a Sound's endpoints).
// Curves and oscillators retain their state on retrigger; only the timer resets.
declare name "Psy FX";
declare version "0.2.0";
declare options "[midi:on][nvoices:4]";
import("stdfaust.lib");
import("vowel.lib");
import("modfx.lib");
import("mfilter.lib");
import("psyfx.lib");
freq = hslider("freq[hidden:1]", 261.626, 20, 20000, 0.01);
gain = hslider("gain[hidden:1]", 1, 0, 1, 0.001);
gate = button("gate[hidden:1]");
bpm = hslider("bpm[unit:BPM][hidden:1]", 145, 20, 400, 0.01);
// FX2 timing controls are real plugin IDs. The host computes the lanes from
// state.data.seq; attach retains these controls in the compiled parameter UI.
seq_on = checkbox("seq_on");
seq_steps = hslider("seq_steps", 16, 16, 64, 1);
seq_rate = hslider("seq_rate", 0, 0, 4, 1);
seq_swing = hslider("seq_swing", 0, 0, 0.75, 0.01);
seqPitch = hslider("seq_value_pitch[unit:st][hidden:1]", 0, -24, 24, 0.001);
seqFilter = hslider("seq_value_filter[hidden:1]", 0, 0, 1, 0.001);
seqFx = hslider("seq_value_fx[hidden:1]", 0, 0, 1, 0.001);
seqGate = attach(hslider("seq_value_gate[hidden:1]", 1, 0, 1, 0.001), seq_steps + seq_rate + seq_swing);
// Gate after the wet chain: rests silence tails too, without restarting the
// note-length sweep. A finite 4 ms ramp reaches exact zero (no zipper/denormal).
seqAmp = pfx_seqGate(snap, select2(seq_on, 1, seqGate));
snap = gate > gate';
mode = hslider("mode", 0, 0, 4, 1);
length = pfx_glide(hslider("length[unit:bars]", 4, 0.0625, 16, 0.0625));
zap_ms = pfx_glide(hslider("zap_ms[unit:ms]", 180, 5, 2000, 1));
release = pfx_glide(hslider("release[unit:s]", 0.15, 0.004, 4, 0.001));
white = pfx_glide(hslider("white", 0.6, 0, 1, 0.01));
pink = pfx_glide(hslider("pink", 0.2, 0, 1, 0.01));
crackle = pfx_glide(hslider("crackle", 0, 0, 1, 0.01));
tone = pfx_glide(hslider("tone", 0.15, 0, 1, 0.01));
ring = pfx_glide(hslider("ring", 0, 0, 1, 0.01));
sub = pfx_glide(hslider("sub", 0, 0, 1, 0.01));
noise_density = pfx_glide(hslider("noise_density[unit:Hz]", 80, 1, 2000, 1));
tone_shape = pfx_glide(hslider("tone_shape", 1, 0, 2, 0.01));
ring_mode = hslider("ring_mode", 0, 0, 1, 1);
ring_ratio = pfx_glide(hslider("ring_ratio", 2, 0.125, 16, 0.001));
ring_hz = pfx_glide(hslider("ring_hz[unit:Hz]", 440, 1, 8000, 1));
sub_drop = pfx_glide(hslider("sub_drop[unit:st]", 24, 0, 48, 0.1));
sub_decay = pfx_glide(hslider("sub_decay[unit:s]", 0.3, 0.02, 2, 0.001));
pitch_start = hslider("pitch_start[unit:st]", 0, -48, 48, 0.1);
pitch_end = hslider("pitch_end[unit:st]", 24, -48, 48, 0.1);
pitch_bend = pfx_glide(hslider("pitch_bend", 0, -1, 1, 0.01));
cutoff_start = hslider("cutoff_start[unit:Hz]", 200, 20, 20000, 0.1);
cutoff_end = hslider("cutoff_end[unit:Hz]", 12000, 20, 20000, 0.1);
cutoff_bend = pfx_glide(hslider("cutoff_bend", 0, -1, 1, 0.01));
amp_start = hslider("amp_start", 0.35, 0, 1, 0.01);
amp_end = hslider("amp_end", 1, 0, 1, 0.01);
amp_bend = pfx_glide(hslider("amp_bend", 0, -1, 1, 0.01));
pan_start = hslider("pan_start", 0, -1, 1, 0.01);
pan_end = hslider("pan_end", 0, -1, 1, 0.01);
pan_bend = pfx_glide(hslider("pan_bend", 0, -1, 1, 0.01));
fx_depth_start = hslider("fx_depth_start", 0, 0, 1, 0.01);
fx_depth_end = hslider("fx_depth_end", 1, 0, 1, 0.01);
fx_depth_bend = pfx_glide(hslider("fx_depth_bend", 0, -1, 1, 0.01));
filter_mode = hslider("filter_mode", 0, 0, 8, 1);
reso = pfx_glide(hslider("reso", 0.2, 0, 1, 0.01));
drive = hslider("drive[unit:dB]", 0, 0, 24, 0.1);
keytrack = hslider("keytrack", 0, 0, 1, 1);
phaser = pfx_glide(hslider("phaser", 0, 0, 1, 0.01));
flanger = pfx_glide(hslider("flanger", 0, 0, 1, 0.01));
chorus = pfx_glide(hslider("chorus", 0, 0, 1, 0.01));
shifter = pfx_glide(hslider("shifter", 0, 0, 1, 0.01));
comb_vox = pfx_glide(hslider("comb_vox", 0, 0, 1, 0.01));
tail_mode = hslider("tail_mode", 0, 0, 1, 1);
fx_rate = pfx_glide(hslider("fx_rate[unit:Hz]", 0.22, 0.03, 20, 0.01));
fx_sync = hslider("fx_sync", 0, 0, 10, 1);
feedback = pfx_glide(hslider("feedback", 0.35, -0.95, 0.95, 0.01));
shift_hz = pfx_glide(hslider("shift_hz[unit:Hz]", 140, -2500, 2500, 0.1));
comb_hz = pfx_glide(hslider("comb_hz[unit:Hz]", 180, 20, 8000, 1));
vox_mouth = hslider("vox_mouth", 1, 0.5, 2, 0.01);
vox_bite = hslider("vox_bite", 0.3, 0, 1, 0.01);
lfo1_rate = pfx_glide(hslider("lfo1_rate[unit:Hz]", 0.25, 0.03, 30, 0.01));
lfo1_sync = hslider("lfo1_sync", 0, 0, 10, 1);
lfo1_shape = hslider("lfo1_shape", 0, 0, 4, 1);
lfo2_rate = pfx_glide(hslider("lfo2_rate[unit:Hz]", 0.13, 0.03, 30, 0.01));
lfo2_sync = hslider("lfo2_sync", 0, 0, 10, 1);
lfo2_shape = hslider("lfo2_shape", 0, 0, 4, 1);
mod1_source = hslider("mod1_source", 0, 0, 7, 1);
mod1_dest = hslider("mod1_dest", 0, 0, 7, 1);
mod1_amount = pfx_glide(hslider("mod1_amount", 0, -1, 1, 0.01));
mod2_source = hslider("mod2_source", 0, 0, 7, 1);
mod2_dest = hslider("mod2_dest", 0, 0, 7, 1);
mod2_amount = pfx_glide(hslider("mod2_amount", 0, -1, 1, 0.01));
mod3_source = hslider("mod3_source", 0, 0, 7, 1);
mod3_dest = hslider("mod3_dest", 0, 0, 7, 1);
mod3_amount = pfx_glide(hslider("mod3_amount", 0, -1, 1, 0.01));
mod4_source = hslider("mod4_source", 0, 0, 7, 1);
mod4_dest = hslider("mod4_dest", 0, 0, 7, 1);
mod4_amount = pfx_glide(hslider("mod4_amount", 0, -1, 1, 0.01));
width = pfx_glide(hslider("width", 1, 0, 2, 0.01));
level = hslider("level[unit:dB]", -12, -40, 6, 0.1);

// 0 riser, 1 downlifter, 2 zap, 3 impact, 4 triangle-looping texture.
duration = select2(mode == 2 | mode == 3, length * 240 / max(20, bpm), zap_ms * 0.001);
time = loop ~ _ with { loop(y) = select2(snap, min(1e6, y + gate / max(1, duration * ma.SR)), 0); };
progress = select2(mode == 4, min(1, time), 1 - abs(2 * ma.frac(time) - 1));
shotGate = gate * ((mode == 4) | (time < 1));
env = pfx_env(shotGate, release);
// Seed by note frequency on the first strike: no.noise's first sample is almost
// zero in every fresh voice, so sampling it on the first gate is not random.
noteSeed = loop ~ _ with { loop(y) = select2(snap, y, 1664525 * (y + int(freq * 1000)) + 1013904223); };
randomNote = float(noteSeed) * 0.0000000004656612873;
lfo1 = pfx_lfo(lfo1_shape, pfx_phase(mfx_lfoRate(lfo1_rate, lfo1_sync, bpm)));
lfo2 = pfx_lfo(lfo2_shape, pfx_phase(mfx_lfoRate(lfo2_rate, lfo2_sync, bpm)));
source(n) = lfo1 * (n == 0) + lfo2 * (n == 1) + gain * (n == 2) + progress * (n == 3) + randomNote * (n == 4)
 + seq_on * (seqPitch / 48 * (n == 5) + seqFilter * (n == 6) + seqFx * (n == 7));
mod(d) = source(mod1_source) * mod1_amount * (mod1_dest == d)
 + source(mod2_source) * mod2_amount * (mod2_dest == d)
 + source(mod3_source) * mod3_amount * (mod3_dest == d)
 + source(mod4_source) * mod4_amount * (mod4_dest == d);
curve(a, b, bend, da, db) = pfx_glide(pfx_curve(aa, bb, bend, progress)) with {
  reverse = (mode == 1) * (a == da) * (b == db);
  aa = select2(reverse, a, b); bb = select2(reverse, b, a);
};
pitchSweep = curve(pitch_start, pitch_end, pitch_bend, 0, 24);
cutSweep = curve(cutoff_start, cutoff_end, cutoff_bend, 200, 12000);
ampSweep = curve(amp_start, amp_end, amp_bend, 0.35, 1);
panSweep = curve(pan_start, pan_end, pan_bend, 0, 0);
fxSweep = curve(fx_depth_start, fx_depth_end, fx_depth_bend, 0, 1);
pitchHz = min(16000, max(10, freq * pfx_exp(0.057762265 * min(96, max(-96, pitchSweep + 48 * pfx_glide(mod(0)))))));
phase = pfx_phase(pitchHz);
osctone = pfx_tone(tone_shape, phase, pitchHz);
ringFreq = min(16000, max(1, select2(ring_mode, pitchHz * ring_ratio, ring_hz) * pfx_exp(2.7725887 * pfx_glide(mod(6)))));
ringOsc = osctone * mfx_sine(pfx_phase(ringFreq));
noise = no.noise;
// Faust's permissive third-order 1/f approximation covers the audio band.
pinkNoise = no.pink_noise_m * 0.6;
density = min(8000, max(1, noise_density * pfx_exp(2.7725887 * pfx_glide(mod(7)))));
crack = (noise * (abs(noise) > 1 - density / ma.SR)) : pfx_low(0.97) : *(12);
// Impact burst and sub decay use real seconds, independently of the sweep length.
seconds = loop ~ _ with { loop(y) = select2(snap, min(1e6, y + gate / ma.SR), 0); };
burst = pfx_glide(pfx_exp(0 - min(24, seconds / 0.035)));
subEnv = pfx_glide(pfx_exp(0 - min(24, seconds / sub_decay)));
subHz = min(4000, max(15, freq * 0.25 * pfx_exp(0.057762265 * sub_drop * burst)));
subOsc = mfx_sine(pfx_phase(subHz)) * sub * subEnv;
src = 0.35 * (white * noise + pink * pinkNoise + crackle * crack + tone * osctone + ring * ringOsc + (mode == 3) * noise * burst * 0.5);
cutHz = min(20000, max(20, cutSweep * select2(keytrack, 1, freq / 261.626) * pfx_exp(4.158883 * pfx_glide(mod(1)))));
res = min(1, max(0, reso + pfx_glide(mod(2))));
// Compose audio blocks with wires rather than substituting an entire voice into
// each wet/dry expression. This keeps Faust's box expansion bounded.
// mfl_ladder's public x argument is unused: its core still takes an input.
// Wire that input explicitly, and share one SVF's HP/BP/LP outputs. Same FX0
// kernels and mode weights; no change to the libraries or their goldens.
filterMix(x, hp, bp, lp, ladder, comb, vox, phase) =
  w0 * lp + w1 * hp + w2 * bp + w3 * (lp + hp)
  + w4 * (x + (1 - max(0.02, 0.70710678 * mfx_sq(1 - res))) * bp)
  + w5 * ladder + w6 * comb + w7 * vox + w8 * phase with {
  w0 = pfx_glide(filter_mode == 0); w1 = pfx_glide(filter_mode == 1); w2 = pfx_glide(filter_mode == 2);
  w3 = pfx_glide(filter_mode == 3); w4 = pfx_glide(filter_mode == 4); w5 = pfx_glide(filter_mode == 5);
  w6 = pfx_glide(filter_mode == 6); w7 = pfx_glide(filter_mode == 7); w8 = pfx_glide(filter_mode == 8);
};
filterBlock = (_ <: _, mfl_svf(mfx_warp(cutHz), res), mfl_ladder(0, 1, mfx_warp(cutHz), res, 0),
  mfx_comb(0.65, feedback, 0, cutHz, 69), vxl_channel(600, 1040, vox_mouth, vox_bite, 1, 1),
  pfx_phaser8(0.2, cutHz, 600, 0.15, 0, 120, 0, 0)) : filterMix;
depth = min(1, max(0, fxSweep + pfx_glide(mod(3))));
// Stateful branches run even when dry: exact zero-amount bypass, no lost tails.
phaserBlock(side, x) = mfx_mix(x, pfx_phaser8(feedback, 900, 650, fx_rate, fx_sync, bpm, 0, side * 0.5, x), phaser * depth, 1);
flangerBlock(side, x) = mfx_mix(x, mfx_flanger(3, 2.5, feedback, 1, fx_rate, fx_sync, bpm, 0, side * 0.5, x), flanger * depth, 1);
chorusBlock(side, x) = mfx_mix(x, mfx_chorus(4, 18, 5, 1, 1, fx_rate, fx_sync, bpm, 1, side, x), chorus * depth, 1);
shifterBlock(side, x) = mfx_mix(x, mfx_shifter(shift_hz, feedback, side * 0.25, x), shifter * depth, 1);
tailBlock(x) = mfx_mix(x, wet, comb_vox * depth, 1) with {
  wet = mfx_comb(0.8, feedback, 0, comb_hz, 69, x) * pfx_glide(tail_mode == 0)
    + vxl_channel(600, 1040, vox_mouth, vox_bite, 1, 1, x) * pfx_glide(tail_mode == 1);
};
chain(side) = phaserBlock(side) : flangerBlock(side) : chorusBlock(side) : shifterBlock(side) : tailBlock;
pan = min(1, max(-1, panSweep + pfx_glide(mod(4))));
amp = seqAmp * env * pfx_glide(gain) * min(1, max(0, ampSweep + pfx_glide(mod(5)))) * pfx_glide(level : ba.db2linear);
// Bounded soft saturation guards full-resonance/feedback combinations before trim.
// Sub stays centred and skips the moving filter and FX, preserving impact weight.
output(l, r) = (mfl_soft(mid + side) * (1 - max(0, pan)) + subOsc * 0.35) * amp,
               (mfl_soft(mid - side) * (1 + min(0, pan)) + subOsc * 0.35) * amp with {
  mid = (l + r) * 0.5; side = (l - r) * 0.5 * width;
};
process = src : mfl_drive(pfx_glide(drive : ba.db2linear)) : filterBlock : (_ <: chain(0), chain(1)) : output;
