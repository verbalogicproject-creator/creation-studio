// Mix (DK2 C): sums four stereo inputs, each with its own level, into one: the merge point of a graph where the
// branches need different levels. Written from scratch. Inputs: `in`, `in2`, `in3`, `in4` (scripts/facts.ts PORTS).
declare name "Mix";
declare version "0.1.0";
import("stdfaust.lib");

first = 1 - 1';
pole = ba.tau2pole(0.010) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };
g(i) = glide(hslider("level%i[unit:dB][label:Level_%i]", 0, -60, 12, 0.1) : ba.db2linear);

process(l1, r1, l2, r2, l3, r3, l4, r4) = l1 * g(1) + l2 * g(2) + l3 * g(3) + l4 * g(4), r1 * g(1) + r2 * g(2) + r3 * g(3) + r4 * g(4);
