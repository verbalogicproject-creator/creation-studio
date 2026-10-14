// Static hybrid canvas control, original Faust. Built once with the helper;
// playback loads the embedded shared-memory module, never a user compile.
declare name "CanvasBlend";
declare license "LicenseRef-Creation-Studio-Original";
import("stdfaust.lib");
cc_first = 1 - 1';
cc_fade(x) = (loop ~ (_,_,_)) : (_,!,!) with { N=max(1,int(0.005*ma.SR)); changed=x!=x'; loop(y,s,r)=next,step,left with { step=select2(changed,s,(x-y)/N); left=select2(cc_first,max(0,select2(changed,r-1,N-1)),0); next=select2(cc_first|((changed==0)&(r<=1)),y+step,x); }; };
mix = cc_fade(hslider("mix",1,0,1,0.001));
gain = hslider("out_gain[unit:dB]",0,-24,12,0.1) : ba.db2linear;
blend(raw,dry,wet) = select2(mix==0,select2(mix==1,dry+mix*(wet-dry),wet),raw)*gain;
process(rl,rr,dl,dr,wl,wr) = blend(rl,dl,wl),blend(rr,dr,wr);
