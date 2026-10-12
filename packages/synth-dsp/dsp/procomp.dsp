// Pro Compressor 0.1.0. Original feed-forward detector and gain computer; Apache-2.0.
// Attack/release are 63.2% time constants of gain reduction in dB, not a peak follower's
// amplitude constants. RMS integrates power with a 5 ms pole before the gain computer.
// The audio always waits 240 frames (5 ms at 48 kHz). The detector waits 240-lookahead:
// changing lookahead never changes graph latency or the exact delayed parallel dry path.
// Like the existing limiter, frame latency is fixed at other sample rates (240 frames).
// Auto release blends fast (release/4) and slow (release*4) recovery. A 500 ms
// programme-memory pole raises the slow share on sustained reduction; transients recover fast.
// Reduction follows the existing linear meter contract: 1-gain, zero on silent main audio,
// even when an external key is loud. Input/output meters are peak amplitudes with 150 ms decay.
declare name "Pro Compressor";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");

sq(x) = x * min(1e30, max(-1e30, x));
first = 1 - 1';
zero(x) = select2(abs(x)<1e-20,x,0);
glide(x) = loop ~ _ with { p = ba.tau2pole(0.010)*(1-first); loop(y) = zero(x+p*(y-x)); };
follow(p,x) = loop ~ _ with { loop(y) = zero(x+p*(y-x)); };

threshold = hslider("threshold[plate:Dynamics][unit:dB]",-18,-60,0,0.1):glide;
invThr = hslider("threshold[plate:Dynamics][unit:dB]",-18,-60,0,0.1):*(-1):ba.db2linear:glide;
ratio = hslider("ratio[plate:Dynamics]",3,1,20,0.1);
limit = hslider("limit[plate:Dynamics]",0,0,1,1):glide;
slope = ((1-1/ratio)*(1-limit)+limit):glide;
knee = hslider("knee[plate:Dynamics][unit:dB]",6,0,24,0.1):glide;
attack = hslider("attack[plate:Timing][unit:ms][scale:log]",10,0.1,100,0.1);
release = hslider("release[plate:Timing][unit:ms][scale:log]",120,10,2000,1);
pa = ba.tau2pole(attack*0.001):glide;
pr = ba.tau2pole(release*0.001):glide;
pFast = ba.tau2pole(release*0.00025):glide;
ps = ba.tau2pole(release*0.004):glide;
autoRelease = hslider("auto_release[plate:Timing]",0,0,1,1):glide;
blend = hslider("detector[plate:Detector]",0,0,1,0.001):glide;
lookahead = hslider("lookahead[plate:Detector][unit:ms]",0,0,5,0.01);
detDelay = min(240,max(0,240-lookahead*48)):glide;
hpHz = hslider("sc_hp[plate:Detector][unit:Hz]",0,0,500,1);
hpPole = exp(-2*ma.PI*max(1,hpHz)/ma.SR):glide;
hpAmount = (hpHz>0):glide;
keyOn = hslider("key_on[hidden:1]",0,0,1,1):glide;
listen = hslider("listen[plate:Detector]",0,0,1,1):glide;
link = hslider("stereo_link[plate:Detector]",1,0,1,0.001):glide;
mixRaw = hslider("mix[plate:Output]",1,0,1,0.001);
mix = mixRaw:glide;
makeup = hslider("makeup[plate:Output][unit:dB]",0,-12,24,0.1):ba.db2linear:glide;
autoGain = hslider("auto_gain[plate:Output]",0,0,1,1):glide;

// Audio-rate conversions stay in WASM. Four roots range-reduce ln; five squarings
// reconstruct exp. The knee only needs ln down to -12 dB relative to threshold.
ln(r) = 32*z*(1+z2/3+z4/5+z2*z4/7+sq(z4)/9) with {
  u = sqrt(sqrt(sqrt(sqrt(r)))); z = (u-1)/(u+1); z2 = sq(z); z4 = sq(z2);
};
expm(y) = sq(sq(sq(sq(sq(e))))) with {
  x = max(-13.81551056,min(0,y))/32;
  e = 1+x*(1+x*(0.5+x*(1.0/6+x*(1.0/24+x/120))));
};
curve(over) = min(120,slope*(sq(t)/(2*max(0.001,knee))+max(over-knee/2,0))) with {
  t = min(knee,max(0,over+knee/2));
};
recovery(p,x) = loop ~ _ with { loop(y) = zero(x+select2(x>y,p,pa)*(y-x)); };
compress(x) = manual*(1-autoRelease)+automatic*autoRelease with {
  need = curve(8.685889638*ln(max(0.25,min(1e6,x*invThr))));
  manual = recovery(pr,need);
  fast = recovery(pFast,need); slow = recovery(ps,need);
  memory = follow(ba.tau2pole(0.5),need);
  share = min(0.8,max(0,memory/12));
  automatic = fast*(1-share)+slow*share;
};
highpass(x) = x-hpAmount*follow(hpPole,x);
detect(x) = (1-blend)*abs(x)+blend*sqrt(max(0,follow(ba.tau2pole(0.005),sq(x))));
peakMeter(x) = loop ~ _ with { loop(y) = zero(max(abs(x),y*ba.tau2pole(0.150))); };

procomp(l,r,kl,kr) = attach(ol,meters),or with {
  dl = l@240; dr = r@240;
  sl = ((1-keyOn)*l+keyOn*kl):highpass:de.fdelay(256,detDelay);
  sr = ((1-keyOn)*r+keyOn*kr):highpass:de.fdelay(256,detDelay);
  el = detect(sl); er = detect(sr); common = max(el,er);
  rl = compress(el+link*(common-el)); rr = compress(er+link*(common-er));
  gl = expm(-0.1151292546*rl); gr = expm(-0.1151292546*rr);
  // Auto gain predicts loss at a -12 dBFS reference, capped at +12 dB.
  ag = expm(-0.1151292546*min(12,curve(-12-threshold))*autoGain);
  wet(x,g,s) = (1-listen)*x*g*makeup/max(1e-6,ag)+listen*s;
  out(x,g,s) = select2((mixRaw==0)&(mix<1e-5),x+mix*(wet(x,g,s)-x),x);
  ol = out(dl,gl,sl); or = out(dr,gr,sr);
  audible = max(abs(dl),abs(dr))>1e-12;
  reduction = select2(audible,0,1-min(gl,gr)):hbargraph("reduction[hidden:1]",0,1);
  inMeter = peakMeter(max(abs(dl),abs(dr))):hbargraph("input_level[hidden:1]",0,16);
  outMeter = peakMeter(max(abs(ol),abs(or))):hbargraph("output_level[hidden:1]",0,64);
  meters = reduction+inMeter+outMeter;
};
process = procomp;
