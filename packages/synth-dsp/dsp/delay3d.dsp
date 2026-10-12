// Four mono repeat lines -> shared virtual-speaker ring -> binaural / speaker decode.
// Time edits crossfade two fixed reads copied from delay.dsp. Orbit moves angle, never delay time:
// no Doppler/wow, therefore no modulated fractional delay. Linear reads only for static time and ITD.
declare name "3D Delay";
declare version "0.1.0";
declare author "Creation Studio";
declare license "Apache-2.0";
import("stdfaust.lib");
import("dyn.lib");
import("binaural.lib");

bpm = hslider("bpm[hidden:1]",145,20,400,0.01);
beat = hslider("beat[hidden:1]",0,0,1000000,0.0001);
keyOn = hslider("key_on[hidden:1]",0,0,1,1) : dyn_glide;
sync = hslider("sync",4,0,10,1);
timeMs = hslider("time_ms[unit:ms]",375,1,2000,0.1);
tapCount = hslider("tap_count",4,1,4,1);
feedback = hslider("feedback",0.45,0,0.95,0.001) : dyn_glide;
fbRoute = hslider("fb_route",0,0,2,1);
lp = hslider("fb_lowpass[unit:Hz][scale:log]",6000,500,20000,1);
hp = hslider("fb_highpass[unit:Hz][scale:log]",120,20,2000,1);
drive = hslider("drive",0,0,1,0.001) : dyn_glide;
tone = hslider("tone",0.5,0,1,0.001);
diffusion = hslider("diffusion",0,0,1,0.001) : dyn_glide;
spread = hslider("spread",1,0,2,0.001) : dyn_glide;
depth = hslider("orbit_depth[unit:deg]",0,0,90,0.1) : dyn_glide;
rate = hslider("orbit_rate[unit:Hz][scale:log]",0.3,0.02,8,0.001);
orbitSync = hslider("orbit_sync",0,0,10,1);
duck = hslider("duck",0,0,1,0.001) : dyn_glide;
release = hslider("duck_release[unit:ms][scale:log]",250,20,2000,1);
width = hslider("width",1,0,2,0.001) : dyn_glide;
mixCtl = hslider("mix",0.3,0,1,0.001);
mix = mixCtl : dyn_glide;
level = hslider("level[unit:dB]",0,-40,6,0.1) : ba.db2linear : dyn_glide;
mode = hslider("mode",0,0,1,1); // 0 headphones, 1 speakers
d3_mode = loop ~ _ with { p = ba.tau2pole(0.010)*(1-dyn_first); loop(y) = select2(abs(mode-y)<0.0001, mode+p*(y-mode), mode); };

d3_beats(s) = (s==1)+(s==2)*1.5+(s==3)*0.5+(s==4)*0.75+(s==5)*0.25
  +(s==6)*0.375+(s==7)/3.0+(s==8)*2/3.0+(s==9)*2+(s==10)/6.0;
base = select2(sync==0,d3_beats(sync)*60/bpm*ma.SR,timeMs*0.001*ma.SR);
// Count integer samples since the host beat write: avoids drift from repeatedly adding float32 beat increments.
// The rate is constant until the next tempo write, which also restarts the sample counter.
beatFrames = loop ~ _ with { loop(n) = select2((beat!=beat')|(bpm!=bpm')|dyn_first,int(n)+1,0); };
elapsed = beatFrames*bpm/(60*ma.SR);
freePhase = loop ~ _ with { loop(p) = ma.frac(p+rate/ma.SR); };
phase = select2(orbitSync>0,freePhase,ma.frac((beat+elapsed)/max(1.0/6,d3_beats(orbitSync))));
d3_sine(p) = 0-(0.225*(b*abs(b)-b)+b) with { x=2*ma.frac(p)-1; b=4*x*(1-abs(x)); };

DMAX = 524280; // 8 s at 48 kHz; higher rates clamp before the fixed buffer overflows
d3_read(x,d) = x@int(dd)*(1-ma.frac(dd))+x@(int(dd)+1)*ma.frac(dd) with { dd=max(0,min(DMAX,d)); };
d3_tap(mult,x) = d3_read(x,a)*(1-w)+d3_read(x,b)*w with {
  target=max(48,min(min(DMAX,8*ma.SR),base*mult));
  change=(target!=target')|dyn_first;
  sel=loop ~ _ with { loop(s)=select2(change,s,1-s); };
  a=loop ~ _ with { loop(t)=select2((change & (sel==0))|dyn_first,t,target); };
  b=loop ~ _ with { loop(t)=select2((change & (sel==1))|dyn_first,t,target); };
  w=dyn_follow(ba.tau2pole(0.015)*(1-dyn_first),sel);
};
d3_ap(n,x) = (core ~ _) : !,_ with {
  core(s)=dyn_zero(u@(n-1)),dyn_zero(s-0.5*u) with { u=x+0.5*s; };
};
// Cheap 1x rational saturation, intentionally not antialiased. Hard +/-4 safety bound at drive 0 too.
d3_saturate(x) = (1-drive)*z+drive*y/(1+abs(y)) with { z=max(-4,min(4,x)); y=z*(1+7*drive); };
// Glide the TPT coefficient AFTER its control-rate warp, avoiding audio-rate JS tan calls.
d3_lp(f,x) = (core ~ _) : !,_ with {
  g = tan(ma.PI*min(0.49*ma.SR,max(1,f))/ma.SR);
  G = g/(1+g) : dyn_glide;
  core(s) = dyn_zero(y+v),y with { v=(x-s)*G; y=s+v; };
};
d3_loop(x) = feedback*dyn_zero(d3_saturate(filtered)) with {
  diff=d3_ap(149,x) : d3_ap(397);
  signal=(1-diffusion)*x+diffusion*diff;
  low=d3_lp(lp,signal);
  filtered=(low-d3_lp(hp,low)) : d3_lp(1500+16500*tone);
};

t1mult=hslider("tap1_mult",1,0.25,4,0.25);
t2mult=hslider("tap2_mult",2,0.25,4,0.25);
t3mult=hslider("tap3_mult",3,0.25,4,0.25);
t4mult=hslider("tap4_mult",4,0.25,4,0.25);
t1gain=hslider("tap1_level[unit:dB]",0,-60,0,0.1) : ba.db2linear : dyn_glide;
t2gain=hslider("tap2_level[unit:dB]",-3,-60,0,0.1) : ba.db2linear : dyn_glide;
t3gain=hslider("tap3_level[unit:dB]",-6,-60,0,0.1) : ba.db2linear : dyn_glide;
t4gain=hslider("tap4_level[unit:dB]",-9,-60,0,0.1) : ba.db2linear : dyn_glide;
t1az=hslider("tap1_az[unit:deg]",-60,-180,180,0.1) : dyn_glide;
t2az=hslider("tap2_az[unit:deg]",60,-180,180,0.1) : dyn_glide;
t3az=hslider("tap3_az[unit:deg]",-30,-180,180,0.1) : dyn_glide;
t4az=hslider("tap4_az[unit:deg]",30,-180,180,0.1) : dyn_glide;
t1dist=hslider("tap1_dist",0.2,0,1,0.001) : dyn_glide;
t2dist=hslider("tap2_dist",0.3,0,1,0.001) : dyn_glide;
t3dist=hslider("tap3_dist",0.5,0,1,0.001) : dyn_glide;
t4dist=hslider("tap4_dist",0.7,0,1,0.001) : dyn_glide;
g1=(tapCount>=1) : dyn_glide;
g2=(tapCount>=2) : dyn_glide;
g3=(tapCount>=3) : dyn_glide;
g4=(tapCount>=4) : dyn_glide;
wp=(fbRoute==0) : dyn_glide;
wc=(fbRoute==1) : dyn_glide;
wn=(fbRoute==2) : dyn_glide;
// Convex blend of permutations: max norm <= 1.
// Ping-pong swaps 1/2 and 3/4, circular 4->1->2->3->4, parallel recirculates each.
core(f1,f2,f3,f4,l,r) = d3_loop(wp*y2+wc*y4+wn*y1),d3_loop(wp*y1+wc*y1+wn*y2),
  d3_loop(wp*y4+wc*y2+wn*y3),d3_loop(wp*y3+wc*y3+wn*y4),y1,y2,y3,y4 with {
  input=(l+r)*0.5;
  y1=g1*d3_tap(t1mult,input+f1);
  y2=g2*d3_tap(t2mult,input+f2);
  y3=g3*d3_tap(t3mult,input+f3);
  y4=g4*d3_tap(t4mult,input+f4);
};
lines=(core ~ (_,_,_,_)) : !,!,!,!,_,_,_,_;
az1=t1az*spread+depth*d3_sine(phase) : hbargraph("orbit_az1[hidden:1]",-450,450);
az2=t2az*spread+depth*d3_sine(phase+0.25) : hbargraph("orbit_az2[hidden:1]",-450,450);
az3=t3az*spread+depth*d3_sine(phase+0.5) : hbargraph("orbit_az3[hidden:1]",-450,450);
az4=t4az*spread+depth*d3_sine(phase+0.75) : hbargraph("orbit_az4[hidden:1]",-450,450);
encode=(*(t1gain*0.5) : bin_encode(az1,t1dist)),(*(t2gain*0.5) : bin_encode(az2,t2dist)),
  (*(t3gain*0.5) : bin_encode(az3,t3dist)),(*(t4gain*0.5) : bin_encode(az4,t4dist)) :> si.bus(6);
decode=si.bus(6) <: (bin_decode : par(i,2,control((mode==0)|(d3_mode<1)))),
  (bin_speakers : par(i,2,control((mode==1)|(d3_mode>0)))) : blend;
blend(hl,hr,sl,sr)=hl*(1-d3_mode)+sl*d3_mode,hr*(1-d3_mode)+sr*d3_mode;
wet=lines : encode : decode;
d3_env(x)=loop ~ _ with { loop(y)=dyn_zero(x+select2(x>y,ba.tau2pole(release*0.001),ba.tau2pole(0.005))*(y-x)); };
output(l,r,kl,kr,wl,wr)=select2((mixCtl==0)&(mix<0.0001),processedL,l),select2((mixCtl==0)&(mix<0.0001),processedR,r) with {
  detector=(1-keyOn)*max(abs(l),abs(r))+keyOn*max(abs(kl),abs(kr));
  dg=1/(1+32*duck*d3_env(detector));
  mid=(wl+wr)*0.5; side=(wl-wr)*0.5*width;
  processedL=l*(1-mix)+dyn_zero((mid+side)*mix*dg*level);
  processedR=r*(1-mix)+dyn_zero((mid-side)*mix*dg*level);
};
process = si.bus(4) <: si.bus(4), ((_,_,!,!) : wet) : output;
