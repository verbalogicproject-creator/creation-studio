// Pro Gate 0.1.0. Original downward gate / expander; Apache-2.0.
// The audio path always waits 240 frames. Lookahead moves only the detector
// read position, so automation never changes the graph's declared latency.
// `reduction` is 1-gain (before makeup), and is zero while main audio is silent.
declare name "Pro Gate";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");

threshold = hslider("threshold[plate:Gate][unit:dB]", -40, -80, 0, 0.1) : dyn_glide;
hysteresis = hslider("hysteresis[plate:Gate][unit:dB]", 4, 0, 24, 0.1) : dyn_glide;
rangeRaw = hslider("range[plate:Gate][unit:dB]", -60, -80, 0, 0.1);
range = rangeRaw : dyn_glide;
ratio = hslider("ratio[plate:Gate]", 20, 1, 20, 0.1) : dyn_glide;
knee = hslider("knee[plate:Gate][unit:dB]", 2, 0, 12, 0.1) : dyn_glide;
attack = hslider("attack[plate:Timing][unit:ms][scale:log]", 0.5, 0.05, 50, 0.01);
hold = hslider("hold[plate:Timing][unit:ms]", 40, 0, 500, 1);
release = hslider("release[plate:Timing][unit:ms][scale:log]", 120, 5, 2000, 1);
lookahead = hslider("lookahead[plate:Timing][unit:ms]", 1, 0, 5, 0.01);
detector = hslider("detector[plate:Key]", 0, 0, 1, 0.001) : dyn_glide;
keyOn = hslider("key_on[hidden:1]", 0, 0, 1, 1) : dyn_glide;
scHp = hslider("sc_hp[plate:Key][unit:Hz]", 0, 0, 1000, 1);
scLp = hslider("sc_lp[plate:Key][unit:Hz][scale:log]", 20000, 1000, 20000, 1);
listen = hslider("listen[plate:Key]", 0, 0, 1, 1) : dyn_glide;
link = hslider("stereo_link[plate:Key]", 1, 0, 1, 0.001) : dyn_glide;
makeup = hslider("makeup[plate:Output][unit:dB]", 0, -12, 12, 0.1) : ba.db2linear : dyn_glide;
mixRaw = hslider("mix[plate:Output]", 1, 0, 1, 0.001);
mix = mixRaw : dyn_glide;

pa = ba.tau2pole(attack * 0.001) : dyn_glide;
pr = ba.tau2pole(release * 0.001) : dyn_glide;
// The peak branch retains local maxima for 4 ms, avoiding a low sine toggling
// the Schmitt state between neighbouring samples.
peakRelease = ba.tau2pole(0.004);
detDelay = min(240, max(0, 240 - lookahead * 48)) : dyn_glide;
holdFrames = max(0, hold * 0.001 * ma.SR);
hpOn = (scHp > 0) : dyn_glide;
lpOn = (scLp < 19999.5) : dyn_glide;

peakFollow(x) = loop ~ _ with { loop(y) = dyn_zero(max(x, y * peakRelease)); };
keyFilter(x) = lp * lpOn + hp * (1-lpOn) with {
  hp = dyn_tpt_hp(scHp, x) * hpOn + x * (1-hpOn);
  lp = dyn_tpt_lp(scLp, hp);
};
detect(x) = (1-detector) * peakFollow(abs(x)) + detector * sqrt(max(0, dyn_follow(ba.tau2pole(0.005), dyn_sq(x))));
levelDb(x) = dyn_db(max(0.0001, min(1e6, x)));

// A counter reloads above the close threshold. The Schmitt state may open only
// above threshold, and may close only after both counter and close line clear.
holdCounter(level) = loop ~ _ with {
  aboveClose = level >= threshold-hysteresis;
  loop(n) = select2(aboveClose, max(0, n-1), holdFrames);
};
schmitt(level) = loop ~ _ with {
  stillHeld = holdCounter(level) > 0;
  loop(open) = select2(open, level > threshold, stillHeld);
};
// Ratio 1 leaves audio unchanged; 20 reaches the selected floor. Knee rounds
// the approach when hysteresis is small or zero.
targetReduction(level, open) = select2(open, depth * (-range) * (ratio-1)/19, 0) with {
  depth = min(1, max(0, (threshold-level+knee/2) / max(0.001, knee)));
};
// Gate attack is the opening time; release is the closing time.
// A fresh instance (including a seek) starts at the detector target, not unity.
smoothGain(target) = loop ~ _ with {
  loop(y) = select2(dyn_first, dyn_zero(target + select2(target > y, pr, pa) * (y-target)), target);
};

progate(l, r, kl, kr) = attach(ol, meters), or with {
  dl = l @ 240; dr = r @ 240;
  sl = ((1-keyOn)*l + keyOn*kl) : keyFilter : de.fdelay(256, detDelay);
  sr = ((1-keyOn)*r + keyOn*kr) : keyFilter : de.fdelay(256, detDelay);
  el = detect(sl); er = detect(sr); common = max(el, er);
  ll = levelDb(el + link*(common-el)); lr = levelDb(er + link*(common-er));
  openL = schmitt(ll); openR = schmitt(lr);
  glDb = smoothGain(-targetReduction(ll, openL)); grDb = smoothGain(-targetReduction(lr, openR));
  // -80 is full mute. Snap only after the dB ramp arrives, retaining a smooth edge.
  gl = select2((rangeRaw <= -79.999) & (glDb <= -79.9), dyn_gain(glDb), 0);
  gr = select2((rangeRaw <= -79.999) & (grDb <= -79.9), dyn_gain(grDb), 0);
  wet(x,g,s) = (1-listen)*x*g*makeup + listen*s;
  out(x,g,s) = select2((mixRaw == 0) & (mix < 1e-5), x + mix*(wet(x,g,s)-x), x);
  ol = out(dl,gl,sl); or = out(dr,gr,sr);
  audible = max(abs(dl),abs(dr)) > 1e-12;
  reduction = select2(audible, 0, 1-min(gl,gr)) : hbargraph("reduction[hidden:1]", 0, 1);
  inMeter = dyn_peakMeter(max(abs(dl),abs(dr))) : hbargraph("input_level[hidden:1]", 0, 16);
  outMeter = dyn_peakMeter(max(abs(ol),abs(or))) : hbargraph("output_level[hidden:1]", 0, 64);
  meters = reduction + inMeter + outMeter;
};
process = progate;
