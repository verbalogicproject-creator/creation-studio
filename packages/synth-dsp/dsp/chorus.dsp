// FX0 Chorus: two to four modulated voices; Dimension locks a wide quadrature cloud.
declare name "Chorus";
declare version "0.1.0";
import("stdfaust.lib");
import("modfx.lib");

bpm = hslider("bpm[unit:BPM][hidden:1]", 145, 20, 400, 0.01);
voices = hslider("voices[plate:Chorus][label:Voices]", 3, 2, 4, 1);
delay_ms = hslider("delay_ms[unit:ms][plate:Chorus][label:Delay]", 16, 4, 40, 0.1);
depth_ms = hslider("depth_ms[unit:ms][plate:Chorus][label:Depth]", 5, 0, 18, 0.1);
spread = mfx_glide(0.010, hslider("spread[plate:Chorus][label:Voice_spread]", 0.72, 0, 1, 0.01));
dimension = hslider("dimension[plate:Chorus][label:Dimension]", 0, 0, 1, 1);
rate = hslider("rate[unit:Hz][scale:log][plate:LFO][label:Rate]", 0.32, 0.03, 12, 0.01);
sync = hslider("sync[plate:LFO][label:Tempo_sync]", 0, 0, 10, 1);
stereo = mfx_glide(0.010, hslider("stereo[plate:LFO][label:Stereo_phase]", 0.75, 0, 1, 0.01));
mix = mfx_glide(0.010, hslider("mix[plate:Output][label:Mix]", 0.42, 0, 1, 0.01));
level = mfx_glide(0.010, hslider("level[unit:dB][plate:Output][label:Level]", 0, -24, 12, 0.1) : ba.db2linear);

left(x) = mfx_mix(x, mfx_chorus(voices, delay_ms, depth_ms, spread, dimension, rate, sync, bpm, stereo, 0, x), mix, level);
right(x) = mfx_mix(x, mfx_chorus(voices, delay_ms, depth_ms, spread, dimension, rate, sync, bpm, stereo, 1, x), mix, level);
process = left, right;
