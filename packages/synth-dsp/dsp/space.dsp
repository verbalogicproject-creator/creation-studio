// Space: a second reverb for sends (task A3b), built on re.jpverb (Julian Parker, MIT licence). It sits
// beside Zita; the two exist so the user can compare them by ear, and because Zita's algorithm comes
// from a GPL program even though the Faust library declares it STK-4.3 (LABS 25).
//
// Parameters follow the Zita module where they mean the same (`predelay`, `wet`, `level`, `low_cut`), so
// one Track FX sheet can drive either: `wet` 1 runs it 100 % wet as a send.
//   decay      reverberation time in seconds (jpverb t60)
//   size       scales the delay lines (below 1 can sound metallic)
//   damping    high-frequency damping as the reverb decays (0 none, 1 strong)
//   diffusion  early-reflection shape (0.707 or more: smooth decay)
//   mod_depth  delay-line modulation (chorusing)
//   hf_decay   reverberation-time multiplier of the high band (above 4 kHz)
declare name "Space";
declare version "0.1.0";
import("stdfaust.lib");

first = 1 - 1'; // 1 on the first sample only
tSm = 0.015;
pole = ba.tau2pole(tSm) * (1 - first);
glide(x) = loop ~ _ with { loop(y) = x + pole * (y - x); };

// The pre-delay glides slowly (60 ms): a moved read point shifts the pitch of what passes while it moves.
polePre = ba.tau2pole(0.06) * (1 - first);
predelay = loop ~ _ with { loop(y) = x + polePre * (y - x); } with { x = hslider("predelay[unit:ms]", 20, 0, 200, 1); };
decay = hslider("decay[unit:s][scale:log]", 2.5, 0.2, 30, 0.1);
size = hslider("size", 1.2, 0.5, 3, 0.01);
damping = hslider("damping", 0.3, 0, 1, 0.01);
diffusion = hslider("diffusion", 0.8, 0, 1, 0.01);
modDepth = hslider("mod_depth", 0.2, 0, 1, 0.01);
hfDecay = hslider("hf_decay", 0.7, 0.05, 1, 0.01);
lowCut = hslider("low_cut[unit:Hz][scale:log]", 20, 20, 500, 1);
wet = glide(hslider("wet", 0.25, 0, 1, 0.01));
level = glide(hslider("level[unit:dB]", 0, -40, 6, 0.1) : ba.db2linear);

// Low cut on the reverb input only, as in Zita: a one-pole high-pass, coefficient at control rate.
onepole(g) = ((core ~ _) : (!, _)) with { k = g / (1 + g); core(s, x) = s + 2 * v, s + v with { v = (x - s) * k; }; };
hpf(x) = x - (x : onepole(tan(ma.PI * lowCut / ma.SR)));

// Pre-delay: a read from a 200 ms line, linearly interpolated, so the glided time never clicks.
PMAX = 9600;
pdelay(x) = x@int(d) * (1 - ma.frac(d)) + x@(int(d) + 1) * ma.frac(d) with { d = max(0, min(PMAX - 1, predelay * 0.001 * ma.SR)); };

rev = (hpf, hpf) : (pdelay, pdelay) : re.jpverb(decay, damping, size, diffusion, modDepth, 2, 1, 1, hfDecay, 500, 4000);
// jpverb comes out about 21 dB louder than Zita at the same send (measured on a stab, decay 2 s, the RMS of
// the tail), so its wet path is scaled by 0.084 and the two are about equally loud at the same settings.
JPGAIN = 0.084;
process = _, _ <: (*(1 - wet), *(1 - wet)), (rev : *(wet * JPGAIN), *(wet * JPGAIN)) :> *(level), *(level);
