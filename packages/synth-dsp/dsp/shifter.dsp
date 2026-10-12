// FX0 Frequency Shifter: Hilbert allpass pair, signed Hz, stereo sweep and feedback.
declare name "Frequency Shifter";
declare version "0.1.0";
import("stdfaust.lib");
import("modfx.lib");

bpm = hslider("bpm[unit:BPM][hidden:1]", 145, 20, 400, 0.01);
shift_hz = hslider("shift_hz[unit:Hz][plate:Shifter][label:Shift]", 140, -2500, 2500, 0.1);
sweep_hz = hslider("sweep_hz[unit:Hz][plate:Shifter][label:Sweep]", 0, 0, 2400, 0.1);
feedback = mfx_glide(0.010, hslider("feedback[plate:Shifter][label:Feedback]", 0.08, -0.95, 0.95, 0.01));
rate = hslider("rate[unit:Hz][scale:log][plate:LFO][label:Rate]", 0.12, 0.03, 20, 0.01);
sync = hslider("sync[plate:LFO][label:Tempo_sync]", 0, 0, 10, 1);
shape = hslider("shape[plate:LFO][label:Shape]", 0, 0, 3, 1);
stereo = mfx_glide(0.010, hslider("stereo[plate:LFO][label:Stereo_phase]", 0.5, 0, 1, 0.01));
mix = mfx_glide(0.010, hslider("mix[plate:Output][label:Mix]", 0.35, 0, 1, 0.01));
level = mfx_glide(0.010, hslider("level[unit:dB][plate:Output][label:Level]", 0, -24, 12, 0.1) : ba.db2linear);

left(x) = mfx_mix(x, mfx_shifter(shift_hz + sweep_hz * mfx_lfo(shape, mfx_phase(mfx_lfoRate(rate, sync, bpm))), feedback, 0, x), mix, level);
right(x) = mfx_mix(x, mfx_shifter(shift_hz + sweep_hz * mfx_lfo(shape, mfx_phase(mfx_lfoRate(rate, sync, bpm)) + stereo), feedback, stereo, x), mix, level);
process = left, right;
