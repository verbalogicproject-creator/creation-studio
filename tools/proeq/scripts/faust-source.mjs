import { faustDesign } from "../src/equations.mjs";

export function source() {
  const bands = Array.from({ length: 8 }, (_, i) => {
    const id = i + 1, prefix = `b${id}_`;
    const slider = (key, init, min, max, step, tags = "") => `${key} = hslider("${prefix}${key}[plate:Band_${id}]${tags}", ${init}, ${min}, ${max}, ${step});`;
    return `band${id}(left, right) = (left + dm + ds, right + dm - ds) with {
      ${slider("on", 0, 0, 1, 1)}
      ${slider("type", 0, 0, 5, 1)}
      ${slider("freq", 1000, 10, 22000, 0.01, "[unit:Hz][scale:log]")}
      ${slider("gain", 0, -24, 24, 0.01, "[unit:dB]")}
      ${slider("q", 0.7071067811865476, 0.1, 18, 0.001, "[scale:log]")}
      ${slider("slope", 1, 0, 5, 1)}
      ${slider("stereo", 0, 0, 2, 1)}
      middle = (left + right) * 0.5;
      side = (left - right) * 0.5;
      enabled = smooth20(on);
      midOn = smooth20(stereo != 2);
      sideOn = smooth20(stereo != 1);
      dm = middle : cascade(type, slope, freq, q, gain) : *(enabled * midOn);
      ds = side : cascade(type, slope, freq, q, gain) : *(enabled * sideOn);
    };`;
  }).join("\n");
  return `// Pro EQ: original host-independent DSP. Matched equations adapted from Signalsmith (MIT).
// See THIRD_PARTY.md. The response renderer is generated from the same equations.
declare name "Pro EQ";
declare version "0.1.0";
import("stdfaust.lib");
sq(x) = x * min(1e30, max(-1e30, x));
first = 1 - 1';
smooth(t,x) = loop ~ _ with { pole = exp(-1 / (t * ma.SR)) * (1-first); loop(y) = x + pole * (y-x); };
smooth10(x) = smooth(0.01, x);
smooth20(x) = smooth(0.02, x);
${faustDesign()}
svf(g,r) = (core ~ (_, _)) : (!, !, _, _, _) with {
  h = 1 / (1 + 2*r*g + sq(g));
  core(s1,s2,x) = g*hp+bp, g*bp+lp, hp, bp, lp with {
    hp = (x - (2*r+g)*s1 - s2)*h; bp = g*hp+s1; lp = g*bp+s2;
  };
};
onepole(g,x) = lp with { a = g/(1+g); s = loop ~ _; loop(y) = 2*a*x+(1-2*a)*y; lp = a*x+(1-a)*s'; };
// Every trigonometric/exponential operation depends only on controls, never samples.
pickcoef(type,f,q,db,i) = (c0,c1,c2,c3,c4,c5):ba.selectn(6,type) with {
  c0 = (f,q,db):design0:ba.selectn(5,i);
  c1 = (f,q,db):design1:ba.selectn(5,i);
  c2 = (f,q,db):design2:ba.selectn(5,i);
  c3 = (f,q,db):design3:ba.selectn(5,i);
  c4 = (f,q,db):design4:ba.selectn(5,i);
  c5 = (f,q,db):design5:ba.selectn(5,i);
};
// Two state banks alternate. A new discrete request waits for a running fade to finish,
// then changes only the inaudible bank; requests during a fade coalesce to the latest.
fade(req) = (step ~ (_,_,_,_)) : (_,_,_,!) with {
  step(a,b,w,d) = na,nb,nw,nd with {
    ready = abs(w-d)<0.00001;
    current = select2(d>0.5,a,b);
    change = ready & (req!=current);
    nd = select2(first,select2(change,d,1-d),0);
    na = select2(first,select2(change & (d>0.5),a,req),req);
    nb = select2(first,select2(change & (d<0.5),b,req),req);
    moved = min(1,max(0,w+select2(nd>w,-1/(0.02*ma.SR),1/(0.02*ma.SR))));
    nw = select2(first,select2(nd==w,moved,w),0);
  };
};
hold(update,x) = loop ~ _ with { loop(y) = select2(update|first,y,x); };
section(type,slope,f,q,db,k,token,x) = x + da + dbank with {
  request = type+8*slope;
  ta = request : fade : (_,!,!);
  tb = request : fade : (!,_,!);
  weight = request : fade : (!,!,_);
  coeff(i) = stagecoef(type,slope,f,q,db,k,i);
  ca(i) = hold(request==ta,coeff(i));
  cb(i) = hold(request==tb,coeff(i));
  bankActive(t) = select2(((int(t)%8)==3)|((int(t)%8)==4),k==0,k<int((order(int(t)/8)+1)/2));
  da = enable(x : bank(ca(0),ca(1),ca(2),ca(3),ca(4)),(1-weight)*bankActive(ta));
  dbank = enable(x : bank(cb(0),cb(1),cb(2),cb(3),cb(4)),weight*bankActive(tb));
};
bank(cg,cr,cl,cb,ch,x) = delta with {
  g = smooth10(cg); r = smooth10(cr);
  kl = smooth10(cl); kb = smooth10(cb); kh = smooth10(ch);
  hp = x : svf(g,r) : (_,!,!);
  bp = x : svf(g,r) : (!,_,!);
  lp = x : svf(g,r) : (!,!,_);
  delta = kl*lp + kb*bp + kh*hp;
};
order(s) = (1,2,3,4,6,8):ba.selectn(6,s);
stagecoef(type,slope,f,q,db,k,i) = select2(i<2,residual,shape) with {
  cut = (type==3)|(type==4); n = order(slope);
  odd = (n==1)|(n==3);
  active = select2(cut,k==0,k < int((n+1)/2));
  single = cut & odd & (k==0);
  j = k-odd;
  butterq = 1/(2*cos(ma.PI*(2*max(0,j)+1)/(2*max(2,n))));
  stageq = select2(cut,q,butterq*q/0.7071067811865476);
  raw = pickcoef(type,f,stageq,db,i);
  singlecoef = (tan(ma.PI*min(0.49*ma.SR,f)/ma.SR),1,select2(type==4,1,0),1,select2(type==4,0,1)):ba.selectn(5,i);
  shape = select2(single,raw,singlecoef);
  r = select2(single,pickcoef(type,f,stageq,db,1),1);
  neutral = (active==0) | ((type<3)&(db==0));
  unit = (1,2*r,1):ba.selectn(3,max(0,i-2));
  residual = select2(neutral,shape-unit,0);
};
cascade(type,slope,f,q,db,x) = result-x with { result = x : seq(k,4,stage(type,slope,f,q,db,k)); };
stage(type,slope,f,q,db,k,x) = section(type,slope,f,q,db,k,0,x);
${bands}
output = hslider("output[unit:dB][plate:Output]", 0, -24, 24, 0.01);
bypass = hslider("bypass[plate:Output]", 0, 0, 1, 1);
finish(dryL,dryR,wetL,wetR) = dryL + mix*(level*wetL-dryL), dryR + mix*(level*wetR-dryR) with {
  mix = smooth20(1-bypass); level = smooth10(pow(10,output/20));
};
process = (_,_) <: (_,_, (band1:band2:band3:band4:band5:band6:band7:band8)) : finish;
`;
}
