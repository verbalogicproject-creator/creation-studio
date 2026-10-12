// Pro Multiband (promb) 0.1.0: STUB from the FX-wave foundation commit. Lane C (Sonnet) replaces the body; keep the ids.
// Brief: docs/workers/briefs/fx-promb.md. Uses xover.lib (LR4, all-pass compensated) and dyn.lib. `reduction` is the
// patch-bay meter source (promb is in COMP_TYPES); per-band gr_* bargraphs are for the face only.
declare name "Pro Multiband";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");
import("xover.lib");

xover1 = hslider("xover1[plate:Bands][unit:Hz][scale:log]", 120, 40, 1000, 1) : dyn_glide;
xover2 = hslider("xover2[plate:Bands][unit:Hz][scale:log]", 2500, 1000, 12000, 1) : dyn_glide;

// The stub sums the three bands back (an all-pass), proving xover.lib compiles; the lane adds the dynamics.
band(x) = xo_split3(xover1, xover2, x) :> _;
process(l, r) = attach(band(l), 0 : hbargraph("reduction[hidden:1]", 0, 1)), band(r);
