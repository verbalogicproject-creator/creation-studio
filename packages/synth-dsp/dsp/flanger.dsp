// FX0 Flanger: short stereo delay with signed feedback and through-zero reference.
declare name "Flanger";
declare version "0.1.0";
import("stdfaust.lib");
import("modfx.lib");

bpm = hslider("bpm[unit:BPM][hidden:1]", 145, 20, 400, 0.01);
delay_ms = hslider("delay_ms[unit:ms][plate:Flanger][label:Delay]", 4, 0.2, 20, 0.01);
depth_ms = hslider("depth_ms[unit:ms][plate:Flanger][label:Depth]", 2.2, 0, 12, 0.01);
feedback = mfx_glide(0.010, hslider("feedback[plate:Flanger][label:Feedback]", 0.18, -0.95, 0.95, 0.01));
through_zero = hslider("through_zero[plate:Flanger][label:Through_zero]", 0, 0, 1, 1);
rate = hslider("rate[unit:Hz][scale:log][plate:LFO][label:Rate]", 0.16, 0.03, 20, 0.01);
sync = hslider("sync[plate:LFO][label:Tempo_sync]", 0, 0, 10, 1);
shape = hslider("shape[plate:LFO][label:Shape]", 0, 0, 3, 1);
stereo = mfx_glide(0.010, hslider("stereo[plate:LFO][label:Stereo_phase]", 0.65, 0, 1, 0.01));
mix = mfx_glide(0.010, hslider("mix[plate:Output][label:Mix]", 0.38, 0, 1, 0.01));
level = mfx_glide(0.010, hslider("level[unit:dB][plate:Output][label:Level]", 0, -24, 12, 0.1) : ba.db2linear);

left(x) = mfx_mix(x, mfx_flanger(delay_ms, depth_ms, feedback, through_zero, rate, sync, bpm, shape, 0, x), mix, level);
right(x) = mfx_mix(x, mfx_flanger(delay_ms, depth_ms, feedback, through_zero, rate, sync, bpm, shape, stereo, x), mix, level);
process = left, right;
