// The Sample Synth: a chromatic sampler, a native unit of the engine core (TypeScript, like the Drum Kit's
// sampler.ts). One sample (a forge chunk, any wav or mp3) is played across the keyboard: a note N plays it at
// rate 2^((N - root + tune) / 12) * sourceRate / engineRate, so `root` is the MIDI note at which the sample
// sounds at its own pitch. The sample and the root come from the node's `state.data`, never from the song's
// parameters: { sample: { id, ... AssetRef }, root (MIDI, default 60), pitched?, loop?: "off" | "forward" }.
// `pitched` is a hint for the page (whether the root is a real pitch); the engine transposes either way.
//
// Voices. At most 6 sound at once; a 7th note fades out the oldest one in 5 ms (linear) and takes over. A fading
// voice keeps playing while it fades, so the pool holds 6 sounding and 6 fading voices. A note-off starts the
// release (unlike the Drum Kit). A sample that ends before the note does ends the voice (2 ms fade), unless loop
// is on: then the region start..end repeats until the release is over, with an equal-power-free linear crossfade
// of about 5 ms at the seam (the loop's tail is blended with the loop's head, then playback continues after the
// head part: no step at the seam).
//
// Envelope. The amplitude envelope is the integrating AHDSR of the Psy Bass (psybass.dsp), in TypeScript: the
// attack ramp, the decay line and the release ramp are integrators, so attack, hold, decay, sustain and release
// can change during a note without a jump. With `sync` on the WHOLE envelope is one 1/16 step of the song's tempo
// (step = 15 / bpm seconds; `bpm` is written by the host and hidden in the UI):
//   rem = step - attack - hold (attack and hold clamped to the step)
//   release = max(2 ms, sync_release * rem)    decay = min(sync_decay, 1 - sync_release) * rem
//   the release is forced at step - release after the note began, whatever the gate does, so a note never
//   crosses its step. A slide (a legato note on a held voice) re-arms the timer: it restarts the count, the
//   envelope is not retriggered, and a release that had begun ramps back up over the attack time.
// With `sync` off the envelope is the free one (the times as set).
//
// Filter. One two-pole TPT (Zavalishin) state-variable low-pass per voice and channel: `cutoff` + `env_amount` x
// the filter envelope (the amplitude envelope when `env_link` is on, otherwise a decaying one of `filter_decay`
// seconds), `reso` mapped to damping like the bass. At cutoff 20000 with env_amount 0 it is bypassed, bit for bit.
//
// Pitch glide. A slid note moves the held voice to the new pitch over `glide` seconds (a one-pole, done after 5
// time constants) instead of starting a new voice. `glide` does nothing for other notes.
//
// Determinism. Every state changes at an event frame or per output frame, never per span, so the output is the
// same for any chunk size. The sample data is read only.
import type { SampleData } from "./sampler.ts";

export const SYNTH_VOICES = 6;
const POOL = 12; // sounding plus fading
const FADE_MS = 5;
const END_MS = 2;
const XFADE_MS = 5;
const COEF_EVERY = 8; // the filter coefficients are renewed every 8th frame of a voice (by voice age, so any chunking agrees)

export type SynthParam = { label: string; unit: string; min: number; max: number; def: number; curve: "lin" | "log"; step?: number; plate: "Quick" | "Sample" | "Envelope" | "Filter" | "Output"; hidden?: boolean };

/** Range and default of every parameter; the descriptor and the panels are made from this. */
export const SYNTH_PARAMS = {
  start: { label: "Start", unit: "", min: 0, max: 1, def: 0, curve: "lin", plate: "Sample" },
  end: { label: "End", unit: "", min: 0, max: 1, def: 1, curve: "lin", plate: "Sample" },
  reverse: { label: "Reverse", unit: "", min: 0, max: 1, def: 0, curve: "lin", step: 1, plate: "Sample" },
  tune: { label: "Tune", unit: "st", min: -24, max: 24, def: 0, curve: "lin", plate: "Sample" },
  attack: { label: "Attack", unit: "s", min: 0.0005, max: 2, def: 0.001, curve: "log", plate: "Envelope" },
  hold: { label: "Hold", unit: "s", min: 0, max: 2, def: 0, curve: "lin", plate: "Envelope" },
  decay: { label: "Decay", unit: "s", min: 0.005, max: 4, def: 0.3, curve: "log", plate: "Envelope" },
  sustain: { label: "Sustain", unit: "", min: 0, max: 1, def: 1, curve: "lin", plate: "Envelope" },
  release: { label: "Release", unit: "s", min: 0.002, max: 4, def: 0.15, curve: "log", plate: "Envelope" },
  sync: { label: "Sync", unit: "", min: 0, max: 1, def: 0, curve: "lin", step: 1, plate: "Envelope" },
  sync_decay: { label: "Sync decay", unit: "", min: 0, max: 1, def: 0.5, curve: "lin", plate: "Envelope" },
  sync_release: { label: "Sync release", unit: "", min: 0, max: 1, def: 0.2, curve: "lin", plate: "Envelope" },
  bpm: { label: "Tempo", unit: "BPM", min: 20, max: 400, def: 145, curve: "lin", plate: "Envelope", hidden: true },
  cutoff: { label: "Cutoff", unit: "Hz", min: 40, max: 20000, def: 20000, curve: "log", plate: "Filter" },
  reso: { label: "Resonance", unit: "", min: 0, max: 0.8, def: 0.15, curve: "lin", plate: "Filter" },
  env_amount: { label: "Filter env", unit: "Hz", min: 0, max: 8000, def: 0, curve: "lin", plate: "Filter" },
  env_link: { label: "Env link", unit: "", min: 0, max: 1, def: 0, curve: "lin", step: 1, plate: "Filter" },
  filter_decay: { label: "Filter decay", unit: "s", min: 0.005, max: 2, def: 0.15, curve: "log", plate: "Filter" },
  glide: { label: "Glide", unit: "s", min: 0.005, max: 0.5, def: 0.06, curve: "log", plate: "Output" },
  level: { label: "Level", unit: "dB", min: -40, max: 6, def: 0, curve: "lin", plate: "Output" },
  velocity: { label: "Velocity", unit: "", min: 0, max: 1, def: 0.7, curve: "lin", plate: "Output" },
} as const satisfies Record<string, SynthParam>;
export type SynthParamName = keyof typeof SYNTH_PARAMS;

/** The plates of the panel and which parameters are on each (a parameter may be on two: Quick repeats the main ones). */
export const SYNTH_QUICK: SynthParamName[] = ["level", "tune", "cutoff", "attack", "release", "sync"];

/** What a node's `state.data` says, read leniently from plain JSON. */
export type SynthData = { sample: string | null; root: number; loop: boolean };
export function synthData(state: { data?: Record<string, unknown> } | undefined): SynthData {
  const d = state?.data ?? {};
  const id = (d.sample as { id?: unknown } | null | undefined)?.id;
  const root = typeof d.root === "number" && Number.isFinite(d.root) ? Math.max(0, Math.min(127, d.root)) : 60;
  return { sample: typeof id === "string" ? id : null, root, loop: d.loop === "forward" };
}

type Ramp = { value: number; target: number; step: number; left: number };
const ramp = (v: number): Ramp => ({ value: v, target: v, step: 0, left: 0 });
const dbToGain = (db: number) => (db <= -40 ? 0 : 10 ** (db / 20));

type Voice = {
  active: boolean; gate: boolean; note: number; seq: number;
  semi: number; semiTarget: number; glideLeft: boolean; rate: number; // source frames per output frame
  q: number; dir: 1 | -1; lo: number; hi: number; // q: position in playback order, 0..hi-lo
  vel: number; velTarget: number;
  a: number; d: number; r: number; since: number; env: number; fenv: number; age: number;
  fade: number; fadeStep: number;
  g: number; R: number; h: number; // filter coefficients
  s: [number, number, number, number]; // filter states: left s1 s2, right s1 s2
};

const newVoice = (): Voice => ({
  active: false, gate: false, note: 0, seq: 0, semi: 60, semiTarget: 60, glideLeft: false, rate: 1, q: 0, dir: 1, lo: 0, hi: 0, vel: 1, velTarget: 1,
  a: 0, d: 1, r: 0, since: 0, env: 0, fenv: 0, age: 0, fade: 1, fadeStep: 0, g: 0, R: 1, h: 1, s: [0, 0, 0, 0],
});

/** Pade [3/2] approximant of tan, good to x = 1.2 (the bass uses the same). */
const ftan = (x: number) => { const x2 = x * x; return (x * (15 - x2)) / (15 - 6 * x2); };

export class SampleSynth {
  private voices: Voice[] = Array.from({ length: POOL }, newVoice);
  private p: Record<SynthParamName, number>;
  private seq = 0;
  private fadeFrames: number;
  private endFrames: number;
  private level: Ramp;
  private sustain: Ramp;
  private ramping = 0;
  private srcRatio: number; // source rate / engine rate
  private len: number; // frames of the sample
  // control-rate values derived from the parameters (recomputed when one changes)
  private an = 1; private holdFrames = 0; private adelta = 1; private ddelta = 0; private rdelta = 1; private rrate = 1; private relAt = 1e18; private syncOn = false;
  private filterOn = false; private damp = 1; private fdecayCoef = 0; private velSens = 0.7;

  constructor(private sample: SampleData | undefined, readonly sampleRate: number, private root: number, private loop: boolean, params: Record<string, number> = {}) {
    this.p = Object.fromEntries(Object.entries(SYNTH_PARAMS).map(([k, s]) => [k, s.def])) as Record<SynthParamName, number>;
    this.fadeFrames = Math.max(1, Math.round((FADE_MS / 1000) * sampleRate));
    this.endFrames = Math.max(1, Math.round((END_MS / 1000) * sampleRate));
    this.level = ramp(dbToGain(this.p.level));
    this.sustain = ramp(this.p.sustain);
    this.srcRatio = sample ? sample.rate / sampleRate : 1;
    this.len = sample?.channels[0]?.length ?? 0;
    for (const [name, value] of Object.entries(params)) this.setParam(name, value, true);
    this.recompute();
  }

  get activeVoices(): number { return this.voices.reduce((n, v) => n + (v.active ? 1 : 0), 0); }

  /** The value a parameter has now (the last one set, clamped). */
  param(name: SynthParamName): number { return this.p[name]; }

  /** Unknown names are ignored. `now` sets level and sustain without a ramp (initial values). */
  setParam(name: string, value: number, now = false): void {
    const spec = (SYNTH_PARAMS as Record<string, SynthParam>)[name];
    if (!spec || !Number.isFinite(value)) return;
    const key = name as SynthParamName, v = Math.max(spec.min, Math.min(spec.max, value));
    this.p[key] = v;
    const set = (r: Ramp, target: number) => {
      if (now || this.fadeFrames <= 1) {
        if (r.left > 0) this.ramping--;
        Object.assign(r, { value: target, target, step: 0, left: 0 });
      } else {
        if (r.left === 0) this.ramping++;
        Object.assign(r, { target, step: (target - r.value) / this.fadeFrames, left: this.fadeFrames });
      }
    };
    if (key === "level") set(this.level, dbToGain(v));
    else if (key === "sustain") set(this.sustain, v);
    this.recompute();
    if (key === "tune") for (const x of this.voices) if (x.active) x.rate = this.rateOf(x.semi);
  }

  /** The control-rate values the per-frame code uses. */
  private recompute() {
    const p = this.p, sr = this.sampleRate;
    this.syncOn = p.sync > 0.5;
    const step = 15 / p.bpm;
    let at = p.attack, hd = p.hold, dc = p.decay, rl = p.release;
    if (this.syncOn) {
      const sA = Math.min(p.attack, step), sH = Math.min(p.hold, step - sA), rem = Math.max(0, step - sA - sH);
      const sR = Math.min(step, Math.max(0.002, Math.min(1, p.sync_release) * rem));
      at = sA; hd = sH; dc = Math.max(1e-4, Math.min(p.sync_decay, 1 - Math.min(1, p.sync_release)) * rem); rl = sR;
      this.relAt = (step - sR) * sr;
    } else this.relAt = 1e18;
    this.an = Math.max(1, at * sr);
    this.holdFrames = hd * sr;
    this.adelta = 1 / this.an;
    this.ddelta = (1 - p.sustain) / Math.max(1, dc * sr);
    this.rdelta = 1 / Math.max(1, rl * sr);
    this.rrate = 1 / Math.max(this.an, 0.004 * sr);
    this.filterOn = !(p.cutoff >= SYNTH_PARAMS.cutoff.max && p.env_amount <= 0);
    this.damp = Math.sqrt(Math.max(0.0025, 1 - p.reso));
    this.fdecayCoef = Math.exp(-3 / (p.filter_decay * sr));
    this.velSens = p.velocity;
  }

  private rateOf(semi: number): number {
    return 2 ** ((semi - this.root + this.p.tune) / 12) * this.srcRatio;
  }

  /** A MIDI note-on. `slide`: legato, the most recent held voice glides to the note instead. */
  noteOn(note: number, velocity: number, slide = false): void {
    const s = this.sample;
    if (!s || s.channels.length === 0 || this.len < 2) return;
    const vel = Math.max(0, Math.min(1, velocity / 127));
    if (slide) {
      let pick: Voice | undefined;
      for (const v of this.voices) if (v.active && v.gate && v.fadeStep === 0 && (!pick || v.seq >= pick.seq)) pick = v;
      if (pick) {
        pick.semiTarget = note; pick.note = note; pick.glideLeft = true; pick.velTarget = vel;
        if (this.syncOn) pick.since = 0; // re-arm the step; the attack is not restarted
        return;
      }
    }
    const lo = Math.min(this.p.start, this.p.end) * this.len, hi = Math.max(this.p.start, this.p.end) * this.len;
    if (hi - lo < 2) return;
    const sounding = this.voices.filter((v) => v.active && v.fadeStep === 0);
    if (sounding.length >= SYNTH_VOICES) this.fadeOut(sounding.reduce((a, b) => (b.seq < a.seq ? b : a)));
    let v = this.voices.find((x) => !x.active);
    if (!v) v = this.voices.reduce((a, b) => (b.fade < a.fade ? b : a)); // pool full of fades: reuse the quietest
    const rev = this.p.reverse >= 0.5;
    Object.assign(v, {
      active: true, gate: true, note, seq: ++this.seq, semi: note, semiTarget: note, glideLeft: false, rate: this.rateOf(note),
      q: 0, dir: rev ? -1 : 1, lo, hi, vel, velTarget: vel, a: 0, d: 1, r: 0, since: 0, env: 0, fenv: 1, age: 0, fade: 1, fadeStep: 0,
    });
    v.s[0] = v.s[1] = v.s[2] = v.s[3] = 0;
  }

  /** A MIDI note-off: the oldest held voice of that note starts its release. */
  noteOff(note: number): void {
    let pick: Voice | undefined;
    for (const v of this.voices) if (v.active && v.gate && v.note === note && (!pick || v.seq < pick.seq)) pick = v;
    if (pick) pick.gate = false;
  }

  /** All notes off (CC 123): release everything. All sound off (CC 120): cut. */
  panic(cut: boolean): void {
    for (const v of this.voices) if (v.active) { if (cut) v.active = false; else v.gate = false; }
  }

  private fadeOut(v: Voice) { v.fadeStep = v.fade / this.fadeFrames || 1 / this.fadeFrames; }

  /** Add frames [pos, next) of every sounding voice into the two buffers at `oL + k`, `oR + k`. */
  render(f32: Float32Array, oL: number, oR: number, pos: number, next: number): void {
    if (this.ramping === 0 && !this.voices.some((v) => v.active)) return;
    const s = this.sample;
    if (!s) return;
    const sr = this.sampleRate, ch0 = s.channels[0]!, ch1 = s.channels[1] ?? ch0, stereo = ch1 !== ch0, last = ch0.length - 1;
    const loop = this.loop, xfMax = Math.round((XFADE_MS / 1000) * s.rate), p = this.p;
    const glideCoef = 1 - Math.exp(-5 / (p.glide * sr)), velK = this.velSens, filterOn = this.filterOn, link = p.env_link >= 0.5;
    const cut = p.cutoff, amt = p.env_amount, damp = this.damp, fcoef = this.fdecayCoef;
    const syncOn = this.syncOn, relAt = this.relAt, an = this.an, hold = this.holdFrames, adelta = this.adelta, ddelta = this.ddelta, rdelta = this.rdelta, rrate = this.rrate;
    const gmax = 0.45 * sr;
    for (let k = pos; k < next; k++) {
      if (this.ramping > 0) {
        const lv = this.level, su = this.sustain;
        if (lv.left > 0) { lv.value += lv.step; if (--lv.left === 0) { lv.value = lv.target; this.ramping--; } }
        if (su.left > 0) { su.value += su.step; if (--su.left === 0) { su.value = su.target; this.ramping--; } }
      }
      const sl = this.sustain.value, lvl = this.level.value;
      let l = 0, r = 0;
      for (const v of this.voices) {
        if (!v.active) continue;
        // Pitch glide of a slid note.
        if (v.glideLeft) {
          v.semi += (v.semiTarget - v.semi) * glideCoef;
          if (Math.abs(v.semiTarget - v.semi) < 1e-4) { v.semi = v.semiTarget; v.glideLeft = false; }
          v.rate = this.rateOf(v.semi);
          v.vel += (v.velTarget - v.vel) * glideCoef;
        }
        // Envelope (the integrating AHDSR).
        const gateE = v.gate && (!syncOn || v.since < relAt);
        if (gateE) {
          if (v.a < 1) v.a = Math.min(1, v.a + adelta);
          if (v.since >= an + hold && v.d > 0) v.d = Math.max(0, v.d - ddelta);
          v.r = v.r > 0 ? Math.max(0, v.r - rrate) : 0;
        } else {
          v.r = Math.min(1, v.r + rdelta);
          if (v.r >= 1) { v.active = false; continue; }
        }
        v.since++;
        const top = v.d > sl ? v.d : sl;
        const env = (v.a < top ? v.a : top) * (1 - v.r);
        v.env = env;
        // Read the sample at q (source frame lo + q, or hi - q when reversed), 4-point Hermite.
        const L = v.hi - v.lo;
        if (v.q >= L) {
          if (!loop) { v.active = false; continue; }
          const xf = Math.min(xfMax, Math.floor(L / 4));
          v.q -= L - xf;
        }
        let q = v.q;
        let yl = readAt(v.dir, v.lo, v.hi, q, ch0, last), yr = stereo ? readAt(v.dir, v.lo, v.hi, q, ch1, last) : yl;
        if (loop) {
          const xf = Math.min(xfMax, Math.floor(L / 4));
          if (xf > 0 && q >= L - xf) {
            const t = (q - (L - xf)) / xf, q2 = q - (L - xf);
            yl = yl * (1 - t) + readAt(v.dir, v.lo, v.hi, q2, ch0, last) * t;
            yr = stereo ? yr * (1 - t) + readAt(v.dir, v.lo, v.hi, q2, ch1, last) * t : yl;
          }
        }
        if (filterOn) {
          if ((v.age & (COEF_EVERY - 1)) === 0) {
            const fe = link ? env : v.fenv;
            const g = ftan((Math.PI * Math.min(gmax, cut + amt * fe)) / sr);
            v.g = g; v.R = damp; v.h = 1 / (1 + 2 * damp * g + g * g);
          }
          const g = v.g, R2 = 2 * v.R + g, h = v.h, st = v.s;
          let hp = (yl - R2 * st[0] - st[1]) * h, bp = g * hp + st[0], lp = g * bp + st[1];
          st[0] = g * hp + bp; st[1] = g * bp + lp; yl = lp;
          if (stereo) {
            hp = (yr - R2 * st[2] - st[3]) * h; bp = g * hp + st[2]; lp = g * bp + st[3];
            st[2] = g * hp + bp; st[3] = g * bp + lp; yr = lp;
          } else yr = yl;
        }
        if (!link) v.fenv *= fcoef;
        // Gain: velocity, level, envelope, region end (one-shot), fade-out.
        let gain = ((1 - velK) + velK * v.vel) * lvl * env;
        if (!loop) { const toEnd = (L - v.q) / (v.rate * this.endFrames); if (toEnd < 1) gain *= toEnd < 0 ? 0 : toEnd; }
        if (v.fadeStep > 0) { v.fade -= v.fadeStep; if (v.fade <= 0) { v.active = false; continue; } gain *= v.fade; }
        l += yl * gain;
        r += yr * gain;
        v.q += v.rate;
        v.age++;
      }
      f32[oL + k] += l;
      f32[oR + k] += r;
    }
  }
}

/** The sample at playback position `qq` of a voice (source frame lo + qq, or hi - qq when reversed), 4-point Hermite with clamped edges. */
function readAt(dir: number, lo: number, hi: number, qq: number, c: Float32Array, last: number): number {
  const x = dir > 0 ? lo + qq : hi - qq, i = Math.floor(x), f = x - i;
  const i0 = i - 1 < 0 ? 0 : i - 1 > last ? last : i - 1, i1 = i < 0 ? 0 : i > last ? last : i, i2 = i + 1 < 0 ? 0 : i + 1 > last ? last : i + 1, i3 = i + 2 < 0 ? 0 : i + 2 > last ? last : i + 2;
  return hermite(c[i0]!, c[i1]!, c[i2]!, c[i3]!, f);
}

function hermite(y0: number, y1: number, y2: number, y3: number, f: number): number {
  const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * f + c2) * f + c1) * f + y1;
}
