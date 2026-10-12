// FX0 Phaser: a stereo 4--12 stage allpass cascade for animated psy leads.
declare name "Phaser";
declare version "0.1.0";
import("stdfaust.lib");
import("modfx.lib");

bpm = hslider("bpm[unit:BPM][hidden:1]", 145, 20, 400, 0.01);
stages = hslider("stages[plate:Phaser][label:Stages]", 8, 4, 12, 1);
feedback = mfx_glide(0.010, hslider("feedback[plate:Phaser][label:Feedback]", 0.32, -0.95, 0.95, 0.01));
center = hslider("center[unit:Hz][scale:log][plate:Phaser][label:Center]", 900, 80, 6000, 1);
range = hslider("range[unit:Hz][scale:log][plate:Phaser][label:Range]", 650, 10, 6000, 1);
rate = hslider("rate[unit:Hz][scale:log][plate:LFO][label:Rate]", 0.22, 0.03, 20, 0.01);
sync = hslider("sync[plate:LFO][label:Tempo_sync]", 0, 0, 10, 1);
shape = hslider("shape[plate:LFO][label:Shape]", 0, 0, 3, 1);
stereo = mfx_glide(0.010, hslider("stereo[plate:LFO][label:Stereo_phase]", 0.5, 0, 1, 0.01));
mix = mfx_glide(0.010, hslider("mix[plate:Output][label:Mix]", 0.45, 0, 1, 0.01));
level = mfx_glide(0.010, hslider("level[unit:dB][plate:Output][label:Level]", 0, -24, 12, 0.1) : ba.db2linear);

left(x) = mfx_mix(x, mfx_phaser(stages, feedback, center, range, rate, sync, bpm, shape, 0, x), mix, level);
right(x) = mfx_mix(x, mfx_phaser(stages, feedback, center, range, rate, sync, bpm, shape, stereo, x), mix, level);
process = left, right;
