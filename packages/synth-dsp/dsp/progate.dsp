// Pro Gate (progate) 0.1.0: STUB from the FX-wave foundation commit. Lane B (Terra A) replaces the body; keep the ids below.
// Brief: docs/workers/briefs/fx-progate.md. Inputs: in (stereo), key (stereo, role key). `reduction` (1 - gain, zero on
// silent main audio) is a patch-bay meter source: progate is in COMP_TYPES (packages/synth/src/engine/compile.ts).
declare name "Pro Gate";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");

threshold = hslider("threshold[plate:Gate][unit:dB]", -40, -80, 0, 0.1) : dyn_glide;
keyOn = hslider("key_on[hidden:1]", 0, 0, 1, 1);
mix = hslider("mix[plate:Output]", 1, 0, 1, 0.001) : dyn_glide;

// The stub meter keeps every parameter in the compiled module until the lane uses them (delete it then).
process(l, r, kl, kr) = attach(attach(l, 0 : hbargraph("reduction[hidden:1]", 0, 1)), threshold + keyOn + mix : hbargraph("stub[hidden:1]", -100, 100)), r;
