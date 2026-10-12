// Utility (DK2 C): gain, pan (balance), stereo width (mid/side) and phase invert, the small fixes a branch needs.
// Written from scratch. Width 1 and pan 0 with gain 0 dB pass the input bit for bit; width 0 is mono, 2 is wide.
declare name "Utility";
declare version "0.1.0";
import("stdfaust.lib");

first = 1 - 1';
pole = ba.tau2pole(0.010) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

gain = glide(hslider("gain[unit:dB][label:Gain]", 0, -48, 24, 0.1) : ba.db2linear);
pan = glide(hslider("pan[label:Pan]", 0, -1, 1, 0.01));
width = glide(hslider("width[label:Width]", 1, 0, 2, 0.01));
phaseL = hslider("invert_l[label:Invert_left]", 0, 0, 1, 1) * -2 + 1;
phaseR = hslider("invert_r[label:Invert_right]", 0, 0, 1, 1) * -2 + 1;
balL = select2(pan > 0, 1, 1 - pan);
balR = select2(pan < 0, 1, 1 + pan);

// Width as a direct mix of the two sides (mid/side folded out): own = (1 + w) / 2, other = (1 - w) / 2. At width 1 that is
// l * 1 + r * 0, so the defaults are exact.
own = (1 + width) * 0.5;
other = (1 - width) * 0.5;
process(l, r) = (l * own + r * other) * gain * balL * phaseL, (r * own + l * other) * gain * balR * phaseR;
