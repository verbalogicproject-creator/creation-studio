// Auto-Pan (autopan) 0.1.0: STUB from the FX-wave foundation commit. Lane D (Terra B) replaces the body; keep the ids.
// Brief: docs/workers/briefs/fx-autopan.md. The host writes `bpm` and `beat` (BEAT_SYNCED in packages/synth/src/engine/
// events.ts): integrate bpm/60/SR per sample from the last `beat` write to lock the pan to the bar.
declare name "Auto Pan";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");

bpm = hslider("bpm[hidden:1]", 145, 20, 400, 0.01);
beat = hslider("beat[hidden:1]", 0, 0, 1000000, 0.0001);
depth = hslider("depth[plate:Motion]", 0.7, 0, 1, 0.001) : dyn_glide;

// The stub meter keeps every parameter in the compiled module until the lane uses them (delete it then).
process(l, r) = attach(l, bpm + beat + depth : hbargraph("stub[hidden:1]", 0, 1e7)), r;
