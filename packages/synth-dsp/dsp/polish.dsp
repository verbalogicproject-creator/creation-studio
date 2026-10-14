// Polish — original Apache-2.0, Creation Studio, 2026-10-13.
// A master enhancer. Starting characters are our own, pending level-matched
// listening. Permanent parameter IDs: append, never rename.
// Fixed latency 102 host frames (6 shaping alignment + 96 true-peak lookahead).
// Amount zero is exact input@102, including startup and subnormal input floats.
// Above zero the dry shares the LR4 all-passes, shaping alignment and limiter.
// Amount scales compression slopes, makeup, drive, stereo shaping and glue
// together, AND the parallel blend. No copied presets or third-party DSP.
declare name "Polish";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");
import("xover.lib");
import("drive.lib");
import("driveos.lib");
import("truepeak.lib");

// ONE character table, all constants here. Four rows: Tight, Warm, Dense, Clean.
// Within each row: low/mid/high, nine columns each:
// threshold dB, ratio, up ratio, attack ms, release ms, makeup dB, drive dB,
// drive type (Soft=0 Tube=1 Tape=2 Hard=3), character strength.
pg_table(b,field,c) = rdtable(waveform{
 -22,2.4,1,18,180,0,2,0,1, -24,1.8,1.35,12,160,1,3,0,1, -28,1.6,1.6,8,120,1.5,4,0,1, 1,0.12,0,
 -18,1.3,1,30,240,0.5,6,1,1, -22,1.25,1.15,25,220,0.5,3,1,1, -25,1.3,1.2,20,200,0.8,5,1,1, 0.8,0.18,-0.4,
 -25,3,1.3,12,160,1.5,4,0,1, -28,3.2,1.8,8,130,2,5,0,1, -30,2.6,1.6,5,100,1.5,4,2,1, 1,0.06,0.4,
 -18,1,1,30,240,0,0,0,0, -18,1,1,30,240,0,0,0,0, -18,1,1,30,240,0,0,0,0, 0,0,0
},int(c)*30+(b-1)*9+field);
// Stereo depth, width offset, glue ratio offset: same four character order.
pg_masterTable(f,c)=pg_table(4,f,c);
pg_stereo(c)=pg_masterTable(0,c); pg_width(c)=pg_masterTable(1,c); pg_glue(c)=pg_masterTable(2,c);

amountRaw = hslider("amount[plate:Main]",0.5,0,1,0.001);
amount = amountRaw : dyn_glide;
character = hslider("character[plate:Main]",0,0,3,1);
autoGain = hslider("auto_gain[plate:Main]",1,0,1,1) : dyn_glide;
inGain = hslider("in_gain[plate:Main][unit:dB]",0,-18,18,0.1) : ba.db2linear : dyn_glide;
lowCut = hslider("low_cut[plate:Main]",1,0,1,1) : dyn_glide;
xover1 = hslider("xover1[plate:Bands][unit:Hz][scale:log]",120,40,1000,1);
xover2 = hslider("xover2[plate:Bands][unit:Hz][scale:log]",2500,1000,12000,1);
lowMono = hslider("low_mono_hz[plate:Stereo][unit:Hz][scale:log]",120,20,400,1);
midWidth = hslider("mid_width[plate:Stereo]",1,0,2,0.01);
glueRatio = hslider("glue_ratio[plate:Master]",2,1,4,0.05);
ceiling = hslider("ceiling[plate:Master][unit:dB]",-1,-12,0,0.1) : ba.db2linear : dyn_glide;
oversample = hslider("oversample[plate:Master]",0,0,1,1);
b1_thr = hslider("b1_thr[plate:Band1][unit:dB]",-18,-60,0,0.1);
b1_ratio = hslider("b1_ratio[plate:Band1]",2,1,10,0.05);
b1_up_ratio = hslider("b1_up_ratio[plate:Band1]",1.3,1,4,0.05);
b1_attack = hslider("b1_attack[plate:Band1][unit:ms]",20,0.1,100,0.1);
b1_release = hslider("b1_release[plate:Band1][unit:ms]",180,10,1000,1);
b1_gain = hslider("b1_gain[plate:Band1][unit:dB]",0,-12,12,0.1);
b1_drive = hslider("b1_drive[plate:Band1][unit:dB]",0,0,18,0.1);
b1_drive_type = hslider("b1_drive_type[plate:Band1]",0,0,4,1);
b2_thr = hslider("b2_thr[plate:Band2][unit:dB]",-18,-60,0,0.1);
b2_ratio = hslider("b2_ratio[plate:Band2]",2,1,10,0.05);
b2_up_ratio = hslider("b2_up_ratio[plate:Band2]",1.3,1,4,0.05);
b2_attack = hslider("b2_attack[plate:Band2][unit:ms]",20,0.1,100,0.1);
b2_release = hslider("b2_release[plate:Band2][unit:ms]",180,10,1000,1);
b2_gain = hslider("b2_gain[plate:Band2][unit:dB]",0,-12,12,0.1);
b2_drive = hslider("b2_drive[plate:Band2][unit:dB]",0,0,18,0.1);
b2_drive_type = hslider("b2_drive_type[plate:Band2]",0,0,4,1);
b3_thr = hslider("b3_thr[plate:Band3][unit:dB]",-18,-60,0,0.1);
b3_ratio = hslider("b3_ratio[plate:Band3]",2,1,10,0.05);
b3_up_ratio = hslider("b3_up_ratio[plate:Band3]",1.3,1,4,0.05);
b3_attack = hslider("b3_attack[plate:Band3][unit:ms]",20,0.1,100,0.1);
b3_release = hslider("b3_release[plate:Band3][unit:ms]",180,10,1000,1);
b3_gain = hslider("b3_gain[plate:Band3][unit:dB]",0,-12,12,0.1);
b3_drive = hslider("b3_drive[plate:Band3][unit:dB]",0,0,18,0.1);
b3_drive_type = hslider("b3_drive_type[plate:Band3]",0,0,4,1);

// Coefficients of xover.lib's exact RBJ/LR4 equations glide BEFORE filtering;
// this uses xover.lib itself and keeps sin/cos at control rate. Never glide f
// into a trig function at audio rate. fi.tf2's coefficients are audio signals.
pg_lp2(f) = fi.tf2(b0 : dyn_glide, (2*b0) : dyn_glide, b0 : dyn_glide, a1 : dyn_glide, a2 : dyn_glide) with {
 w=2*ma.PI*min(0.24*ma.SR,max(1,f))/ma.SR; c=cos(w); al=sin(w)/(2*0.7071067812); n=1+al;
 b0=(1-c)/2/n; a1=-2*c/n; a2=(1-al)/n;
};
pg_hp2(f) = fi.tf2(b0 : dyn_glide, (-2*b0) : dyn_glide, b0 : dyn_glide, a1 : dyn_glide, a2 : dyn_glide) with {
 w=2*ma.PI*min(0.24*ma.SR,max(1,f))/ma.SR; c=cos(w); al=sin(w)/(2*0.7071067812); n=1+al;
 b0=(1+c)/2/n; a1=-2*c/n; a2=(1-al)/n;
};
pg_lp(f)=pg_lp2(f):pg_lp2(f); pg_hp(f)=pg_hp2(f):pg_hp2(f);
pg_ap(f)=_ <: pg_lp(f),pg_hp(f) :> _;
pg_split(x)=lo,mi,hi with {
 fa=min(xover1,xover2*0.5); lo=x:pg_lp(fa):pg_ap(xover2);
 rest=x:pg_hp(fa); mi=rest:pg_lp(xover2); hi=rest:pg_hp(xover2);
};
pg_db(x)=8.685889638*dyn_ln(max(1e-7,min(1000,x))*1000)-60;
pg_gain(db)=15.848931925*dyn_expm(0.1151292546*(max(-96,min(24,db))-24));
pg_setting(b,f)=pg_table(b,f,character):dyn_glide;
// 2x audio shaping using driveos.lib's original allpass halfband arms.
// Both adjacent high-rate points share one ADAA interval history.
pg_armA=drv_ap1(0.051598557055499615):drv_ap1(0.36483488613342813):drv_ap1(0.69042545015823320):drv_ap1(0.89532346066065605);
pg_armB=drv_ap1(0.18764374417393720):drv_ap1(0.54080683110822092):drv_ap1(0.80689973133362392):drv_ap1(0.96657606982688427);
pg_os2(f,F,x)=0.5*(sa+sb) with {
 a=x:pg_armA; b=x:pg_armB;
 e=drv_adaa(f,F,a,b'); o=drv_adaa(f,F,b,a);
 sa=e:pg_armA; sb=o':pg_armB;
};
// Branch control makes Eco/HQ a CPU choice as well as a sound choice.
// The 2x arms + ADAA have 3.4616 frames of low-frequency group delay;
// pad HQ by 3 to align with Eco's 6 + 0.5 ADAA frames. IIR phase varies
// with frequency; the exact dry timeline is the reported 6 frames.
pg_shape(f,F,x)=select2(oversample,eco,hq) with {
 eco=(drv_aa(f,F,x)@6):control(oversample==0);
 hq=(pg_os2(f,F,x)@3):control(oversample==1);
};
pg_drive(db,t,x)=drv_normal(x@6+depth*(wet-x@6)) with {
 depth=min(1,db/12); gd=pg_gain(db);
 z=min(64,max(-64,x*gd));
 w0=(t==0):dyn_glide; w1=(t==1):dyn_glide; w2=(t==2):dyn_glide; w3=(t==3):dyn_glide;
 soft=pg_shape(drv_soft,drv_softF,z):control((w0+w2)>1e-7);
 tube=pg_shape(drv_tube,drv_tubeF,z):control(w1>1e-7);
 hard=pg_shape(drv_clip,drv_hardF,z):control(w3>1e-7);
 wet=(soft*(w0+w2)+w2*((soft:drv_lp(tan(ma.PI*9000/ma.SR)))-soft)+tube*w1+hard*w3)/sqrt(max(1,gd));
};
pg_band(b,thr,ratio,up,att,rel,mk,dr,dt,l,r)=wl,wr,l@6,r@6,need with {
 strength=pg_setting(b,8); depth=amount*sqrt(max(0,amount))*strength;
 threshold=pg_setting(b,0)+(thr+18):dyn_glide;
 slope=depth*(1-1/max(1,pg_setting(b,1)*ratio/2));
 upSlope=depth*(1-1/max(1,pg_setting(b,2)*up/1.3));
 pa=ba.tau2pole(pg_table(b,3,character)*att/20*0.001):dyn_glide; pr=ba.tau2pole(pg_table(b,4,character)*rel/180*0.001):dyn_glide;
 lvl=max(dyn_detect(1,l),dyn_detect(1,r));
 fade=min(1,max(0,(lvl-1e-4)*4625.2));
 target=dyn_curve(slope,6,pg_db(lvl)-threshold)-fade*min(9,dyn_curve(upSlope,6,-42-pg_db(lvl)));
 need=dyn_attackRelease(pa,pr,target);
 g=pg_gain(depth*(mk+pg_setting(b,5))-need);
 d=dyn_sq(amount)*(dr+pg_setting(b,6));
 t=select2(dt==0,dt-1,pg_table(b,7,character));
 wl=pg_drive(d,t,l*g); wr=pg_drive(d,t,r*g);
};
pg_prepare(x)=x*inGain+amount*lowCut*((x*inGain:xo_hp2(20))-x*inGain);
// Stereo stage preserves the mono sum by using the same all-pass on mid/side.
pg_stereoSafe(l,r)=m+s,m-s with {
 rawM=0.5*(l+r); rawS=0.5*(l-r);
 m=rawM:pg_ap(lowMono):pg_ap(xover2);
 lo=rawS:pg_lp(lowMono):pg_ap(xover2);
 rest=rawS:pg_hp(lowMono); mi=rest:pg_lp(xover2); hi=rest:pg_hp(xover2);
 s=lo*(1-amount*(pg_stereo(character):dyn_glide))+mi*(1+amount*((midWidth-1)+(pg_width(character):dyn_glide)))+hi;
};
pg_glueStage(l,r)=l*g,r*g with {
 level=max(dyn_detect(1,l),dyn_detect(1,r));
 ratio=max(1,glueRatio+pg_glue(character)):dyn_glide;
 need=dyn_curve(amount*(1-1/ratio),9,pg_db(level)+16);
 gr=dyn_attackRelease(ba.tau2pole(0.030),ba.tau2pole(0.300),need);
 g=pg_gain(-gr);
};
// Original transcription of the repository's BS.1770 K-weighting equations
// (analysis/live/loudness.ts), not audio on the main path. One shelf and one
// high-pass per detector channel; coefficients are fixed at sample-rate init.
pg_weight = fi.tf2(b0,b1,b2,a1,a2) : fi.tf2(1,-2,1,ha1,ha2) with {
 k=tan(ma.PI*1681.974450955533/ma.SR); q=0.7071752369554196;
 vh=pow(10,3.999843853973347/20); vb=pow(vh,0.4996667741545416);
 den=1+k/q+dyn_sq(k);
 b0=(vh+vb*k/q+dyn_sq(k))/den;
 b1=2*(dyn_sq(k)-vh)/den; b2=(vh-vb*k/q+dyn_sq(k))/den;
 a1=2*(dyn_sq(k)-1)/den; a2=(1-k/q+dyn_sq(k))/den;
 h=tan(ma.PI*38.13547087602444/ma.SR); hq=0.5003270373238773;
 hd=1+h/hq+dyn_sq(h); ha1=2*(dyn_sq(h)-1)/hd; ha2=(1-h/hq+dyn_sq(h))/hd;
};
// Feedback carries only meter/gain state. Audio still waits exactly 96 frames.
// Multiplicative correction (current gain * target/measured ratio) converges
// to unity level; replacing it with target/measured alone would halve the
// correction in dB once the measured output already included that gain.
pg_matchedLimiter(pin,l,r)=(loop ~ (_, _)) : (!,!,_,_,_) with {
 loop(previousPower,previousGain)=pout,correction,ol,orr,g with {
  ratio=select2((pin>1e-8)&(previousPower>1e-8),1,sqrt(pin/max(1e-12,previousPower)));
  old=select2(dyn_first,previousGain,1);
  target=select2(pin>1e-8,1,min(4,max(0.25,old*ratio)));
  correction=target+ba.tau2pole(3)*(1-dyn_first)*(old-target);
  applied=1+autoGain*(correction-1);
  il=l*applied; ir=r*applied;
  g=tp_gain(ceiling,ba.tau2pole(0.180),il,ir);
  ol=drv_normal(il@96*g); orr=drv_normal(ir@96*g);
  pout=dyn_follow(ba.tau2pole(3),0.5*(dyn_sq(ol:pg_weight)+dyn_sq(orr:pg_weight)));
 };
};
process(l,r)=(pg_prepare(l),pg_prepare(r)):(pg_split,pg_split):ro.interleave(3,2):(b1,b2,b3):ro.interleave(5,3):finish with {
 b1=pg_band(1,b1_thr,b1_ratio,b1_up_ratio,b1_attack,b1_release,b1_gain,b1_drive,b1_drive_type);
 b2=pg_band(2,b2_thr,b2_ratio,b2_up_ratio,b2_attack,b2_release,b2_gain,b2_drive,b2_drive_type);
 b3=pg_band(3,b3_thr,b3_ratio,b3_up_ratio,b3_attack,b3_release,b3_gain,b3_drive,b3_drive_type);
 phased=(amountRaw>0):dyn_glide;
 finish(wl1,wl2,wl3,wr1,wr2,wr3,dl1,dl2,dl3,dr1,dr2,dr3,n1,n2,n3)=attach(outL,meters),outR with {
  wetL=(wl1+wl2+wl3,wr1+wr2+wr3):pg_stereoSafe:pg_glueStage:(_,!);
  wetR=(wl1+wl2+wl3,wr1+wr2+wr3):pg_stereoSafe:pg_glueStage:(!,_);
  // The dry also shares stereo-stage all-passes, so the mix cannot comb.
  apL=((dl1+dl2+dl3)/inGain):pg_ap(lowMono):pg_ap(xover2);
  apR=((dr1+dr2+dr3)/inGain):pg_ap(lowMono):pg_ap(xover2);
  dryL=l@6+phased*(apL-l@6); dryR=r@6+phased*(apR-r@6);
  mixL=dryL+amount*(wetL-dryL); mixR=dryR+amount*(wetR-dryR);
  // Closed-loop K-weighted power match includes the limiter's actual output.
  // A three-second power window plus a three-second correction pole cannot
  // follow individual kicks. Stereo uses one gain; correction capped ±12 dB.
  // Three-second exponential power, not gated integrated LUFS. Auditions
  // separately match gated BS.1770 integrated LUFS.
  pin=dyn_follow(ba.tau2pole(3),0.5*(dyn_sq(l@6:pg_weight)+dyn_sq(r@6:pg_weight)));
  limitedL=pg_matchedLimiter(pin,mixL,mixR):(_,!,!);
  limitedR=pg_matchedLimiter(pin,mixL,mixR):(!,_,!);
  g=pg_matchedLimiter(pin,mixL,mixR):(!,!,_);
  exact=(amountRaw==0)&(amount<1e-5);
  outL=select2(exact,limitedL,l@102);
  outR=select2(exact,limitedR,r@102);
  audible=max(abs(l),abs(r))>1e-12;
  meter(x)=select2(audible,0,x);
  meters=(meter(1-g):hbargraph("reduction[hidden:1]",0,1))
    +(meter(n1):hbargraph("gr_low[hidden:1]",-24,60))
    +(meter(n2):hbargraph("gr_mid[hidden:1]",-24,60))
    +(meter(n3):hbargraph("gr_high[hidden:1]",-24,60));
 };
};
