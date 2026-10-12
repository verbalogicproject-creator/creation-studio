// Blend (DK2 C): the dry/wet point of a parallel branch. Two stereo inputs, `in` (A, usually the dry path) and `b`
// (B, the processed branch), crossfaded by `mix` (0 = all A, 1 = all B) with equal power, so a sweep keeps its loudness
// for uncorrelated signals; `law` 0 makes it linear (exact for the same signal on both sides). Written from scratch.
// The ports are named in the descriptor (scripts/facts.ts PORTS): inputs 1–2 are `in`, 3–4 are `b`.
declare name "Blend";
declare version "0.1.0";
import("stdfaust.lib");

first = 1 - 1';
pole = ba.tau2pole(0.010) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

mix = glide(hslider("mix[label:Mix]", 0.5, 0, 1, 0.001));
law = glide(hslider("law[label:Equal_power]", 1, 0, 1, 1));
// Equal power: cos(mix * pi/2) and its mirror, as a polynomial in x^2 (no trig call per sample): good to 3e-5 over [0, 1].
// sq() instead of x*x: a repeated multiplication compiles to a powf call per sample (LABS 25).
sq(x) = x * min(1e30, max(-1e30, x));
c4(x) = 1 - u * (1.2337005501 - u * (0.2536695079 - u * (0.0208634807 - u * 0.0009192602))) with { u = sq(x); };
// Pinned to exactly 0 at x = 1 (the series leaves 2.4e-5 there), so each end is one input alone.
cq(x) = c4(x) - sq(x) * c4(1);
gA = law * cq(mix) + (1 - law) * (1 - mix);
gB = law * cq(1 - mix) + (1 - law) * mix;

process(al, ar, bl, br) = al * gA + bl * gB, ar * gA + br * gB;
