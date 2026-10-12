// The Drum Kit's sample player: a native unit of the engine core (TypeScript, not Faust, because samples
// are data). Eight pads, MIDI notes 36 to 43 play pads 1 to 8. Each pad plays one mono or stereo sample.
//
// Pad parameters (event names `pad1/tune` ... `pad8/choke`, see PAD_PARAMS): tune (semitones, by playback
// rate), decay (seconds; an envelope that ends the sample early, at its maximum the sample plays whole),
// cutoff (a one-pole TPT low-pass; at its maximum it is bypassed), level (dB), pan, start and end (fractions
// of the sample), reverse, choke group (0 none, 1 to 4).
//
// Voices. At most 8 voices sound at once (the Lite budget). A new hit first fades out (5 ms, linear) every
// voice of its choke group (the closed hat cuts the open hat) and every voice of its own pad (a retrigger),
// then, if 8 voices still sound, the oldest one. A fading voice keeps playing while it fades, so the pool has
// room for 8 sounding and 8 fading voices. Nothing is cut abruptly, so nothing clicks. Note-offs are ignored:
// a drum hit plays to its end.
//
// Interpolation. 4-point Hermite (Catmull-Rom) on the source samples, cubic and clearly better than linear
// for a cymbal pitched down. The playback rate is 2^(tune/12) * sourceRate / engineRate, so a 44.1 kHz sample
// in a 48 kHz engine plays at its own pitch.
//
// Determinism. Every state changes at an event frame or per output frame, never per span, so the output is the
// same for any chunk size (the core splits spans at events). The sample data is read only.

/** A decoded sample: 1 or 2 channels of the same length, at `rate` Hz. */
export type SampleData = { rate: number; channels: Float32Array[] };

/**
 * The accent of a hit (the note's `accent` flag, not its velocity): a per-kit `accent_gain` in dB (0 to 8, default 4) is added to the hit.
 * Kit-level, so not one of the `padN/...` parameters. A louder, not otherwise changed, hit: brighter or longer would need a second
 * set of pad settings for no gain in the sound.
 */
export const ACCENT_GAIN = { min: 0, max: 8, def: 4 } as const;
export const PAD_COUNT = 8;
/** MIDI note of pad 1; pad n plays note 35 + n. */
export const PAD_BASE_NOTE = 36;
const MAX_VOICES = 8; // sounding at once
const POOL = 16; // sounding plus fading
const FADE_MS = 5;
const IN_FRAMES = 8; // a few frames of fade-in take the click off a hit that starts in the middle of a sample
const END_MS = 2; // ...and of one that ends before the sample does

/** Range and default of each per-pad parameter, by name after `padN/`. The descriptor and the panels are made from this. */
export const PAD_PARAMS = {
  tune: { label: "Tune", unit: "st", min: -24, max: 24, def: 0, curve: "lin" },
  decay: { label: "Decay", unit: "s", min: 0.01, max: 4, def: 4, curve: "log" }, // 4 = the whole sample
  cutoff: { label: "Filter", unit: "Hz", min: 200, max: 20000, def: 20000, curve: "log" }, // 20000 = open (bypassed)
  level: { label: "Level", unit: "dB", min: -40, max: 6, def: 0, curve: "lin" },
  pan: { label: "Pan", unit: "", min: -1, max: 1, def: 0, curve: "lin" },
  start: { label: "Start", unit: "", min: 0, max: 1, def: 0, curve: "lin" },
  end: { label: "End", unit: "", min: 0, max: 1, def: 1, curve: "lin" },
  reverse: { label: "Reverse", unit: "", min: 0, max: 1, def: 0, curve: "lin" },
  choke: { label: "Choke group", unit: "", min: 0, max: 4, def: 0, curve: "lin" },
  mute: { label: "Mute", unit: "", min: 0, max: 1, def: 0, curve: "lin" }, // 1 = the pad makes no sound (a saved parameter, so it is undoable)
} as const;
export type PadParam = keyof typeof PAD_PARAMS;

type Ramp = { value: number; target: number; step: number; left: number };
type Pad = {
  sample?: SampleData;
  tune: number; decay: number; cutoffOn: boolean; k: number; start: number; end: number; reverse: boolean; choke: number; mute: boolean;
  level: Ramp; pan: Ramp;
};
type Voice = {
  active: boolean; pad: number; pos: number; dir: 1 | -1; rate: number; age: number; seq: number; vel: number;
  fade: number; fadeStep: number; // 1 while sounding, ramps to 0 when fading; fadeStep > 0 means fading
  inLeft: number; // frames of fade-in left
  lp: [number, number]; // low-pass states, left and right
  lo: number; hi: number; // the region in source frames
};

const ramp = (v: number): Ramp => ({ value: v, target: v, step: 0, left: 0 });
const dbToGain = (db: number) => (db <= -40 ? 0 : 10 ** (db / 20));

export class Sampler {
  private pads: Pad[];
  private voices: Voice[];
  private seq = 0;
  private frames = 0; // engine frames rendered, for "age" of the decay envelope is per voice
  private fadeFrames: number;
  private rampFrames: number;
  private ramping = 0; // ramps (level, pan) that are still moving
  private accentGain = dbToGain(ACCENT_GAIN.def);

  constructor(samples: (SampleData | undefined)[], readonly sampleRate: number, params: Record<string, number> = {}) {
    this.fadeFrames = Math.max(1, Math.round((FADE_MS / 1000) * sampleRate));
    this.rampFrames = this.fadeFrames;
    this.pads = Array.from({ length: PAD_COUNT }, (_, i) => ({
      sample: samples[i], tune: 0, decay: PAD_PARAMS.decay.def, cutoffOn: false, k: 0, start: 0, end: 1, reverse: false, choke: 0, mute: false,
      level: ramp(1), pan: ramp(0),
    }));
    this.voices = Array.from({ length: POOL }, () => ({ active: false, pad: 0, pos: 0, dir: 1 as const, rate: 1, age: 0, seq: 0, vel: 1, fade: 1, fadeStep: 0, inLeft: 0, lp: [0, 0] as [number, number], lo: 0, hi: 0 }));
    for (const [name, value] of Object.entries(params)) this.setParam(name, value, true);
  }

  /** How many voices are making sound (fading ones included). */
  get activeVoices(): number { return this.voices.reduce((n, v) => n + (v.active ? 1 : 0), 0); }

  /** `pad3/tune`, `pad8/choke` ...; unknown names are ignored. `now` sets a level or pan without a ramp (initial values). */
  setParam(name: string, value: number, now = false): void {
    if (name === "accent_gain") { if (Number.isFinite(value)) this.accentGain = dbToGain(Math.max(ACCENT_GAIN.min, Math.min(ACCENT_GAIN.max, value))); return; }
    const m = /^pad([1-8])\/(\w+)$/.exec(name);
    if (!m) return;
    const p = this.pads[Number(m[1]) - 1]!, key = m[2] as PadParam;
    const spec = PAD_PARAMS[key];
    if (!spec || !Number.isFinite(value)) return;
    const v = Math.max(spec.min, Math.min(spec.max, value));
    const set = (r: Ramp, target: number) => {
      if (now || this.rampFrames <= 1) {
        if (r.left > 0) this.ramping--;
        Object.assign(r, { value: target, target, step: 0, left: 0 });
      } else {
        if (r.left === 0) this.ramping++;
        Object.assign(r, { target, step: (target - r.value) / this.rampFrames, left: this.rampFrames });
      }
    };
    switch (key) {
      case "tune": p.tune = v; break;
      case "decay": p.decay = v; break;
      case "cutoff": {
        p.cutoffOn = v < PAD_PARAMS.cutoff.max;
        const g = Math.tan((Math.PI * Math.min(v, 0.45 * this.sampleRate)) / this.sampleRate);
        p.k = g / (1 + g);
        break;
      }
      case "level": set(p.level, dbToGain(v)); break;
      case "pan": set(p.pan, v); break;
      case "start": p.start = v; break;
      case "end": p.end = v; break;
      case "reverse": p.reverse = v >= 0.5; break;
      case "choke": p.choke = Math.round(v); break;
      case "mute": {
        p.mute = v >= 0.5;
        // Muting a pad fades what it is playing out (5 ms), like a choke: nothing is cut abruptly.
        if (p.mute) { const i = this.pads.indexOf(p); for (const voice of this.voices) if (voice.active && voice.fadeStep === 0 && voice.pad === i) this.fadeOut(voice); }
        break;
      }
    }
  }

  /** A MIDI note-on. Notes outside 36..43 and pads with no sample do nothing. */
  noteOn(note: number, velocity: number, accent = false): void {
    const index = note - PAD_BASE_NOTE;
    if (index < 0 || index >= PAD_COUNT) return;
    const pad = this.pads[index]!, s = pad.sample;
    if (!s || s.channels.length === 0 || pad.mute) return;
    const len = s.channels[0]!.length;
    const lo = Math.min(pad.start, pad.end) * len, hi = Math.max(pad.start, pad.end) * len;
    if (hi - lo < 1) return;
    // Cut what this hit replaces: its choke group and its own pad, then the oldest if the budget is full.
    for (const v of this.voices) if (v.active && v.fadeStep === 0 && (v.pad === index || (pad.choke > 0 && this.pads[v.pad]!.choke === pad.choke))) this.fadeOut(v);
    const sounding = this.voices.filter((v) => v.active && v.fadeStep === 0);
    if (sounding.length >= MAX_VOICES) this.fadeOut(sounding.reduce((a, b) => (b.seq < a.seq ? b : a)));
    let slot = this.voices.find((v) => !v.active);
    if (!slot) slot = this.voices.reduce((a, b) => (b.fade < a.fade ? b : a)); // pool full of fades (a burst of hits): reuse the quietest
    const rate = (2 ** (pad.tune / 12) * s.rate) / this.sampleRate;
    Object.assign(slot, {
      active: true, pad: index, dir: pad.reverse ? -1 : 1, pos: pad.reverse ? hi - 1e-6 : lo, rate, age: 0, seq: ++this.seq,
      vel: Math.max(0, Math.min(1, velocity / 127)) * (accent ? this.accentGain : 1), fade: 1, fadeStep: 0, inLeft: IN_FRAMES, lo, hi,
    });
    slot.lp[0] = slot.lp[1] = 0;
  }

  /** All notes off (CC 123): fade everything out. All sound off (CC 120): cut. */
  panic(cut: boolean): void {
    for (const v of this.voices) if (v.active) { if (cut) v.active = false; else if (v.fadeStep === 0) this.fadeOut(v); }
  }

  private fadeOut(v: Voice) { v.fadeStep = v.fade / this.fadeFrames || 1 / this.fadeFrames; }

  /**
   * Add frames [pos, next) of every sounding voice into the two buffers at `oL + k`, `oR + k`. A pad with its own output
   * (`padOut[pad]`, the left and right offsets of its buffer) goes there instead (a pad output, `Channel.source`).
   */
  render(f32: Float32Array, oL: number, oR: number, pos: number, next: number, padOut?: readonly ([number, number] | undefined)[]): void {
    // Nothing sounding and nothing moving: nothing to do, and no state changes. The test depends only on
    // state, so every chunking skips the same frames.
    if (this.ramping === 0 && !this.voices.some((v) => v.active)) return;
    const sr = this.sampleRate, endFade = Math.max(1, Math.round((END_MS / 1000) * sr));
    for (let k = pos; k < next; k++) {
      if (this.ramping > 0) for (const p of this.pads) {
        if (p.level.left > 0) { p.level.value += p.level.step; if (--p.level.left === 0) { p.level.value = p.level.target; this.ramping--; } }
        if (p.pan.left > 0) { p.pan.value += p.pan.step; if (--p.pan.left === 0) { p.pan.value = p.pan.target; this.ramping--; } }
      }
      let l = 0, r = 0;
      for (const v of this.voices) {
        if (!v.active) continue;
        const pad = this.pads[v.pad]!, s = pad.sample!, ch0 = s.channels[0]!, ch1 = s.channels[1] ?? ch0, last = ch0.length - 1;
        // Hermite read at v.pos
        const i = Math.floor(v.pos), f = v.pos - i;
        const i0 = i - 1 < 0 ? 0 : i - 1, i1 = i < 0 ? 0 : i > last ? last : i, i2 = i + 1 > last ? last : i + 1, i3 = i + 2 > last ? last : i + 2;
        let yl = hermite(ch0[i0]!, ch0[i1]!, ch0[i2]!, ch0[i3]!, f), yr = ch1 === ch0 ? yl : hermite(ch1[i0]!, ch1[i1]!, ch1[i2]!, ch1[i3]!, f);
        if (pad.cutoffOn) {
          const kk = pad.k;
          let a = (yl - v.lp[0]) * kk, b = a + v.lp[0];
          v.lp[0] = b + a; yl = b;
          a = (yr - v.lp[1]) * kk; b = a + v.lp[1];
          v.lp[1] = b + a; yr = b;
        }
        // Gain: velocity, level, the decay envelope, the fade-in, the region end and the fade-out.
        let g = v.vel * pad.level.value;
        if (pad.decay < PAD_PARAMS.decay.max) {
          const e = 1 - v.age / (pad.decay * sr);
          if (e <= 0) { v.active = false; continue; }
          g *= e * e;
        }
        if (v.inLeft > 0) { g *= 1 - v.inLeft / (IN_FRAMES + 1); v.inLeft--; }
        const toEnd = (v.dir > 0 ? v.hi - v.pos : v.pos - v.lo) / (v.rate * endFade);
        if (toEnd < 1) g *= toEnd < 0 ? 0 : toEnd;
        if (v.fadeStep > 0) { v.fade -= v.fadeStep; if (v.fade <= 0) { v.active = false; continue; } g *= v.fade; }
        const p = pad.pan.value, pl = p <= 0 ? 1 : 1 - p, pr = p >= 0 ? 1 : 1 + p;
        const own = padOut?.[v.pad];
        if (own) { f32[own[0] + k] += yl * g * pl; f32[own[1] + k] += yr * g * pr; }
        else { l += yl * g * pl; r += yr * g * pr; }
        v.pos += v.dir * v.rate;
        v.age++;
        if (v.dir > 0 ? v.pos >= v.hi : v.pos <= v.lo) v.active = false;
      }
      f32[oL + k] += l;
      f32[oR + k] += r;
    }
    this.frames += next - pos;
  }
}

export function hermite(y0: number, y1: number, y2: number, y3: number, f: number): number {
  const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * f + c2) * f + c1) * f + y1;
}

// ---------- WAV decoding (PCM 16, 24 and 32 bit, float 32) ----------

/** Decode a RIFF/WAVE file to Float32 channels (at most 2 are kept). Throws on anything else. */
export function decodeWav(bytes: Uint8Array): SampleData {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
  if (bytes.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file.");
  let fmt: { format: number; channels: number; rate: number; bits: number } | undefined;
  for (let o = 12; o + 8 <= bytes.length; ) {
    const id = tag(o), size = dv.getUint32(o + 4, true), body = o + 8;
    if (id === "fmt ") {
      let format = dv.getUint16(body, true);
      if (format === 0xfffe && size >= 26) format = dv.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE: the sub-format
      fmt = { format, channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === "data") {
      if (!fmt) throw new Error("WAV data before its format.");
      const { format, channels, rate, bits } = fmt, bytesPer = bits / 8, n = Math.floor(Math.min(size, bytes.length - body) / (bytesPer * channels));
      if (!((format === 1 && (bits === 16 || bits === 24 || bits === 32)) || (format === 3 && bits === 32))) throw new Error(`Unsupported WAV format ${format} at ${bits} bits.`);
      const keep = Math.min(2, channels), out = Array.from({ length: keep }, () => new Float32Array(n));
      for (let i = 0; i < n; i++) for (let c = 0; c < keep; c++) {
        const p = body + (i * channels + c) * bytesPer;
        out[c]![i] = format === 3 ? dv.getFloat32(p, true) : bits === 16 ? dv.getInt16(p, true) / 32768 : bits === 24 ? (((bytes[p + 2]! << 24) | (bytes[p + 1]! << 16) | (bytes[p]! << 8)) >> 8) / 8388608 : dv.getInt32(p, true) / 2147483648;
      }
      return { rate, channels: out };
    }
    o = body + size + (size & 1);
  }
  throw new Error("WAV has no data chunk.");
}
