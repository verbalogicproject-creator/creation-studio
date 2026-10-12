// 3D Delay (delay3d) 0.1.0: STUB from the FX-wave foundation commit. Lane A (Sol) replaces the body; keep the ids below.
// Brief: docs/workers/briefs/fx-delay3d.md. Inputs: in (stereo), key (stereo, role key). The host writes `bpm` and `beat`.
declare name "3D Delay";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");

bpm = hslider("bpm[hidden:1]", 145, 20, 400, 0.01);
beat = hslider("beat[hidden:1]", 0, 0, 1000000, 0.0001);
mix = hslider("mix[plate:Output]", 0.3, 0, 1, 0.001) : dyn_glide;

// The stub meter keeps every parameter in the compiled module until the lane uses them (delete it then).
process(l, r, kl, kr) = attach(l, bpm + beat + mix : hbargraph("stub[hidden:1]", 0, 1e7)), r;
