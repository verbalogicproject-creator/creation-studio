// Delay for sends (task A3b): stereo, synced or in milliseconds, feedback with a low-pass and a
// high-pass in the loop, optional ping-pong. 100 % wet (it is used as a send); `level` sets the return.
//
// Tempo. The module cannot know the song's tempo, so the host writes it into `bpm`: songEvents sends
// {param: "bpm"} to every unit of type `delay` at the start of each window and at each tempo point
// inside it (packages/synth/src/engine/events.ts). `sync` picks a note value (0 = use time_ms); the
// delay time is the note length at that tempo, in samples, limited to 2 s.
//
// Time changes. The time is a control-rate value. When it changes (a knob, a new sync value, a tempo
// change) two read taps crossfade: the tap that was idle jumps to the new time while the other keeps
// the old one, and a 15 ms one-pole moves the weight from one to the other. This is a crossfade, not
// a glide: a glide would pitch-shift the repeats while the knob moves (tape style), and the taps make
// the change click-free with a constant read cost. Dragging the knob continuously blends the two
// nearest times; it does not click.
//
// Loop. The read is the signal written `d` frames ago, plus one frame from the feedback recursion, so
// the first echo sits exactly at d and later ones at d + 1, 2 d + 2 ... frames.
declare name "Delay";
declare version "0.1.0";
import("stdfaust.lib");

first = 1 - 1'; // 1 on the first sample only
tSm = 0.010;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

bpm = hslider("bpm[unit:BPM]", 120, 20, 400, 0.01); // written by the host from the song's tempo
sync = hslider("sync", 4, 0, 10, 1); // 0 = time_ms; 1 1/4, 2 1/4 dotted, 3 1/8, 4 1/8 dotted, 5 1/16, 6 1/16 dotted, 7 1/8 triplet, 8 1/4 triplet, 9 1/2, 10 1/16 triplet
timeMs = hslider("time_ms[unit:ms]", 250, 1, 2000, 0.1);
feedback = glide(hslider("feedback", 0.4, 0, 0.95, 0.01));
pingpong = glide(hslider("pingpong", 1, 0, 1, 1));
lpF = hslider("fb_lowpass[unit:Hz][scale:log]", 6000, 500, 20000, 1);
hpF = hslider("fb_highpass[unit:Hz][scale:log]", 120, 20, 2000, 1);
level = glide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

// Note length in beats for each sync value.
beats = (sync == 1) * 1 + (sync == 2) * 1.5 + (sync == 3) * 0.5 + (sync == 4) * 0.75 + (sync == 5) * 0.25
  + (sync == 6) * 0.375 + (sync == 7) * (1 / 3) + (sync == 8) * (2 / 3) + (sync == 9) * 2 + (sync == 10) * (1 / 6);
MAXD = 2 * ma.SR; // 2 s
target = max(64, min(MAXD, select2(sync == 0, beats * 60 / bpm * ma.SR, timeMs * 0.001 * ma.SR)));

// Two taps and the weight between them.
change = target != target';
sel = loop ~ _ with { loop(s) = select2(change, s, 1 - s); };
tapA = loop ~ _ with { loop(t) = select2(change & (sel == 0), t, target); };
tapB = loop ~ _ with { loop(t) = select2(change & (sel == 1), t, target); };
xpole = ba.tau2pole(0.015) * (1 - first);
cross = loop ~ _ with { loop(w) = sel + xpole * (w - sel); };

DMAX = 131000; // the largest read the delay line has room for (2 s = 96000, plus interpolation)
read(x, d) = x@int(dd) * (1 - ma.frac(dd)) + x@(int(dd) + 1) * ma.frac(dd) with { dd = max(0, min(DMAX, d)); };
tap(x) = read(x, tapA) * (1 - cross) + read(x, tapB) * cross;

// One-pole TPT low-pass; the high-pass is the input minus it.
warp(f) = tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR);
onepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
fbFilter(x) = y - (y : onepole(warp(hpF))) with { y = x : onepole(warp(lpF)); };

// The stereo loop: the outputs fed back are the two feedback signals, then the two echoes.
core(fbL, fbR, inL, inR) = fbLn, fbRn, yL, yR
with {
  mono = (inL + inR) * 0.5;
  wL = fbL + inL * (1 - pingpong) + mono * pingpong;
  wR = fbR + inR * (1 - pingpong) + yL * pingpong;
  yL = tap(wL);
  yR = tap(wR);
  // Ping-pong: the left line feeds back what the right line returns; plain stereo: each feeds itself.
  fbLn = feedback * fbFilter(pingpong * yR + (1 - pingpong) * yL);
  fbRn = feedback * fbFilter((1 - pingpong) * yR);
};

process = ((core ~ (_, _)) : (!, !, _, _)) : *(level), *(level);
