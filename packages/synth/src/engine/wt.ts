// WT0: a standalone, DOM-free oscillator kernel. No compiler, graph or envelope integration yet.
// Original project code: radix-2 real-input FFT, periodic Hermite reads and generated tables.
import { VOWEL_LETTERS, VOWEL_TABLES, type VowelTable } from "../vowels.ts";

export const WT_SIZE = 2048;
export const WT_MAX_FRAMES = 256;
export const WT_MAX_UNISON = 8;
const MASK = WT_SIZE - 1;
const QUARTER_OCTAVE = 2 ** 0.25;
const MIN_NORMAL = 1e-30; // Flush well before a float32 subnormal reaches an engine buffer.
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const clean = (x: number) => Math.abs(x) < MIN_NORMAL ? 0 : x;
const wrap = (x: number) => x - Math.floor(x);

export type WtMips = {
  readonly sampleRate: number;
  readonly frameCount: number;
  readonly size: typeof WT_SIZE;
  /** One contiguous frameCount * 2048 array per octave, richest first. Read-only after building. */
  readonly levels: readonly Float32Array[];
  /** Each level is safe up to this frequency; its last quarter octave fades to the next level. */
  readonly ceilings: Float64Array;
  readonly harmonics: Uint16Array;
  readonly peak: number;
};

/** Radix-2 FFT; a real input's conjugate bins are kept together when building the mips. */
function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i], m = im[i];
      re[i] = re[j]; im[i] = im[j]; re[j] = r; im[j] = m;
    }
  }
  for (let len = 2; len <= n; len *= 2) {
    const angle = (inverse ? 2 : -2) * Math.PI / len;
    const dr = Math.cos(angle), di = Math.sin(angle), half = len >> 1;
    for (let start = 0; start < n; start += len) {
      let wr = 1, wi = 0;
      for (let j = 0; j < half; j++) {
        const a = start + j, b = a + half;
        const vr = re[b] * wr - im[b] * wi, vi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi;
        const next = wr * dr - wi * di;
        wi = wr * di + wi * dr; wr = next;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/** Build once when loading a table, never in render(). Input is not modified or renormalised per mip. */
export function buildMips(frames: Float32Array[], sampleRate: number): WtMips {
  if (!Number.isFinite(sampleRate) || sampleRate < 80 || sampleRate > 768000) throw new RangeError("Invalid wavetable sample rate");
  if (!frames.length || frames.length > WT_MAX_FRAMES) throw new RangeError("A table needs 1..256 frames");
  for (const frame of frames) {
    if (frame.length !== WT_SIZE) throw new RangeError("Wavetable frames must contain 2048 samples");
    for (const value of frame) if (!Number.isFinite(value)) throw new RangeError("Non-finite wavetable sample");
  }
  const nyquist = sampleRate / 2, top = nyquist * (1 - 1e-9), limits: number[] = [];
  for (let ceiling = 40; ceiling < top; ceiling *= 2) limits.push(ceiling);
  limits.push(top); // Fundamental survives in the last level, strictly below Nyquist.
  const ceilings = Float64Array.from(limits);
  const harmonics = Uint16Array.from(limits, (hz) => Math.min(MASK >> 1, Math.ceil(nyquist / hz) - 1));
  const levels = limits.map(() => new Float32Array(frames.length * WT_SIZE));
  const re = new Float64Array(WT_SIZE), im = new Float64Array(WT_SIZE);
  const sourceRe = new Float64Array(WT_SIZE), sourceIm = new Float64Array(WT_SIZE);
  let peak = 0;
  for (let frame = 0; frame < frames.length; frame++) {
    sourceRe.set(frames[frame]); sourceIm.fill(0);
    fft(sourceRe, sourceIm, false);
    for (let mip = 0; mip < levels.length; mip++) {
      re.fill(0); im.fill(0);
      // DC is preserved. The ambiguous table-Nyquist bin is deliberately removed.
      re[0] = sourceRe[0];
      for (let h = 1; h <= harmonics[mip]; h++) {
        re[h] = sourceRe[h]; im[h] = sourceIm[h];
        re[WT_SIZE - h] = sourceRe[WT_SIZE - h]; im[WT_SIZE - h] = sourceIm[WT_SIZE - h];
      }
      fft(re, im, true);
      const dst = levels[mip], offset = frame * WT_SIZE;
      for (let i = 0; i < WT_SIZE; i++) {
        dst[offset + i] = clean(re[i]);
        if (!Number.isFinite(dst[offset + i])) throw new RangeError("Wavetable exceeds float32 range");
        peak = Math.max(peak, Math.abs(dst[offset + i]));
      }
    }
  }
  return { sampleRate, frameCount: frames.length, size: WT_SIZE, levels, ceilings, harmonics, peak };
}

/** Four-point cubic Hermite, wrapping within this frame (never into the adjacent frame). */
function readFrame(data: Float32Array, offset: number, x: number): number {
  const i = Math.floor(x), t = x - i;
  const a = data[offset + ((i - 1) & MASK)], b = data[offset + (i & MASK)];
  const c = data[offset + ((i + 1) & MASK)], d = data[offset + ((i + 2) & MASK)];
  const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * d;
  const c3 = 0.5 * (d - a) + 1.5 * (b - c);
  return ((c3 * t + c2) * t + c1) * t + b;
}

function readPosition(data: Float32Array, a: number, b: number, mix: number, x: number): number {
  const first = readFrame(data, a, x);
  return mix === 0 ? first : first + mix * (readFrame(data, b, x) - first);
}

export const WT_WARPS = ["none", "bend", "sync", "pwm", "mirror", "fm", "quantise"] as const;
export type WtWarp = typeof WT_WARPS[number];
export type WtVoiceOptions = {
  frequency?: number; position?: number; phase?: number; seed?: number;
  /** One-pole time constants, seconds. Position always smooths for at least 1 ms. */
  glide?: number; smoothing?: number;
  warp?: WtWarp;
  /** -1..1. Bend exponent = 2^(2*amount); PWM duty = .5 + .45*amount. */
  warpAmount?: number;
  /** Slave cycles per virtual-master cycle. FM input is bipolar and depth is in Hz. */
  syncRatio?: number; fmDepth?: number; quantiseSteps?: number;
  unison?: number; detune?: number; spread?: number;
};

/** One held oscillator voice, with 1..8 detuned copies. The caller owns gates, envelopes and pooling.
 * render() adds to preallocated L/R buffers, so eight instances can run beside native engine units.
 * State advances per sample, independent of spans/block sizes; render() allocates nothing.
 * Warps create new harmonics: source mips alone do NOT guarantee alias-free warped output.
 */
export class WtVoice {
  private phases = new Float64Array(WT_MAX_UNISON);
  private ratios = new Float64Array(WT_MAX_UNISON);
  private steps = new Float64Array(WT_MAX_UNISON);
  private left = new Float64Array(WT_MAX_UNISON);
  private right = new Float64Array(WT_MAX_UNISON);
  private mip = new Uint8Array(WT_MAX_UNISON);
  private mipMix = new Float64Array(WT_MAX_UNISON);
  private count: number;
  private frequencyNow: number;
  private pitch: number;
  private pitchTarget: number;
  private glideCoef: number;
  private smoothCoef: number;
  private positionNow: number;
  private positionTarget: number;
  private warp: WtWarp;
  private amount: number;
  private amountTarget: number;
  private syncRatio: number;
  private fmDepth: number;
  private quantiseSteps: number;
  private quantiseNow: number;

  constructor(readonly table: WtMips, options: WtVoiceOptions = {}) {
    const sr = table.sampleRate;
    const valid = (x: number | undefined, def: number) => x !== undefined && Number.isFinite(x) ? x : def;
    this.count = Math.round(clamp(valid(options.unison, 1), 1, WT_MAX_UNISON));
    this.frequencyNow = clamp(valid(options.frequency, 220), 0.001, table.ceilings.at(-1)!);
    this.pitch = this.pitchTarget = Math.log2(this.frequencyNow);
    this.glideCoef = 1 - Math.exp(-1 / (Math.max(0.0001, valid(options.glide, 0.06)) * sr));
    this.smoothCoef = 1 - Math.exp(-1 / (Math.max(0.001, valid(options.smoothing, 0.01)) * sr));
    this.positionNow = this.positionTarget = clamp(valid(options.position, 0), 0, 1);
    this.warp = options.warp ?? "none";
    this.amount = this.amountTarget = clamp(valid(options.warpAmount, 0), -1, 1);
    this.syncRatio = clamp(valid(options.syncRatio, 1), 1, 32);
    this.fmDepth = clamp(valid(options.fmDepth, 0), 0, sr * 4);
    this.quantiseSteps = Math.round(clamp(valid(options.quantiseSteps, table.frameCount), 2, WT_MAX_FRAMES));
    this.quantiseNow = this.positionNow;
    const detune = clamp(valid(options.detune, 12), 0, 100);
    const spread = clamp(valid(options.spread, 0.7), 0, 1), gain = 1 / Math.sqrt(this.count);
    const initial = wrap(valid(options.phase, 0));
    let seed = (valid(options.seed, 1) >>> 0) || 1;
    for (let u = 0; u < this.count; u++) {
      const side = this.count === 1 ? 0 : 2 * u / (this.count - 1) - 1;
      this.ratios[u] = 2 ** (side * detune / 1200);
      // The plain / one-copy voice starts at exactly the requested phase. Others use seeded phases.
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      this.phases[u] = this.count === 1 ? initial : wrap(initial + (seed >>> 0) / 4294967296);
      // Centre = one mono sample in both channels; equal-power panning and 1/sqrt(N) unison gain.
      const pan = (side * spread + 1) * Math.PI / 4;
      this.left[u] = this.count === 1 ? 1 : Math.SQRT2 * Math.cos(pan) * gain;
      this.right[u] = this.count === 1 ? 1 : Math.SQRT2 * Math.sin(pan) * gain;
    }
    this.updatePitch();
  }

  get frequency(): number { return this.frequencyNow; }
  get position(): number { return this.positionNow; }
  get phase(): number { return this.phases[0]; }

  /** Hz, optionally glided in log pitch. Fresh notes should call with glide=false. */
  setPitch(hz: number, glide = true): void {
    if (!Number.isFinite(hz)) return;
    this.pitchTarget = Math.log2(clamp(hz, 0.001, this.table.ceilings.at(-1)!));
    if (!glide) { this.pitch = this.pitchTarget; this.frequencyNow = 2 ** this.pitch; this.updatePitch(); }
  }

  setPosition(position: number): void {
    if (Number.isFinite(position)) this.positionTarget = clamp(position, 0, 1);
  }

  /** Discrete mode changes are a host handover/fade in WT1; continuous amount changes smooth here. */
  setWarp(mode: WtWarp, amount = this.amountTarget): void {
    this.warp = mode;
    if (Number.isFinite(amount)) this.amountTarget = clamp(amount, -1, 1);
    this.updatePitch();
  }

  private chooseMip(u: number, hz: number): void {
    const limits = this.table.ceilings, last = limits.length - 1;
    let index = 0;
    while (index < last && hz >= limits[index]) index++;
    this.mip[u] = index;
    const start = limits[index] / QUARTER_OCTAVE;
    const t = index === last || hz <= start ? 0 : clamp(Math.log2(hz / start) * 4, 0, 1);
    this.mipMix[u] = t * t * (3 - 2 * t);
  }

  private updatePitch(): void {
    for (let u = 0; u < this.count; u++) {
      const hz = Math.min(this.frequencyNow * this.ratios[u], this.table.ceilings.at(-1)!);
      this.steps[u] = hz / this.table.sampleRate;
      this.chooseMip(u, this.warp === "sync" ? hz * this.syncRatio : hz);
    }
  }

  /** Add n samples to stereo scratch buffers at offset. FM input uses the same offset, units -1..1. */
  render(n: number, l: Float32Array, r: Float32Array, offset = 0, fm?: Float32Array): void {
    const table = this.table, levels = table.levels, count = this.count, mode = this.warp;
    let bend = mode === "bend" ? 2 ** (this.amount * 2) : 1;
    for (let k = 0; k < n; k++) {
      if (this.pitch !== this.pitchTarget) {
        this.pitch += (this.pitchTarget - this.pitch) * this.glideCoef;
        if (Math.abs(this.pitchTarget - this.pitch) < 1e-10) this.pitch = this.pitchTarget;
        this.frequencyNow = 2 ** this.pitch; this.updatePitch();
      }
      if (this.positionNow !== this.positionTarget) {
        this.positionNow += (this.positionTarget - this.positionNow) * this.smoothCoef;
        if (Math.abs(this.positionTarget - this.positionNow) < 1e-10) this.positionNow = this.positionTarget;
      }
      if (this.amount !== this.amountTarget) {
        this.amount += (this.amountTarget - this.amount) * this.smoothCoef;
        if (Math.abs(this.amountTarget - this.amount) < 1e-10) this.amount = this.amountTarget;
        if (mode === "bend") bend = 2 ** (this.amount * 2);
      }
      let pos = this.positionNow;
      if (mode === "quantise") {
        const snapped = Math.round(pos * (this.quantiseSteps - 1)) / (this.quantiseSteps - 1);
        // Smooth the stepped frame selection too; a quantisation threshold must not click.
        const depth = Math.abs(this.amount);
        const target = pos + (snapped - pos) * depth;
        this.quantiseNow += (target - this.quantiseNow) * this.smoothCoef;
        if (Math.abs(target - this.quantiseNow) < 1e-10) this.quantiseNow = target;
        pos = this.quantiseNow;
      } else {
        this.quantiseNow = pos;
      }
      const frame = pos * (table.frameCount - 1), first = Math.floor(frame), mix = frame - first;
      const a = first * WT_SIZE, b = Math.min(first + 1, table.frameCount - 1) * WT_SIZE;
      const duty = 0.5 + this.amount * 0.45;
      const at = offset + k, mod = fm?.[at] ?? 0;
      const fmStep = mode === "fm" && Number.isFinite(mod) ? clamp(mod, -1, 1) * this.fmDepth / table.sampleRate : 0;
      let yl = 0, yr = 0;
      for (let u = 0; u < count; u++) {
        let phase = this.phases[u], step = this.steps[u] + fmStep;
        if (mode === "bend") phase = phase ** bend;
        else if (mode === "sync") phase = wrap(phase * this.syncRatio);
        else if (mode === "pwm") phase = phase < duty ? 0.5 * phase / duty : 0.5 + 0.5 * (phase - duty) / (1 - duty);
        else if (mode === "mirror") {
          const mirrored = phase < 0.5 ? 2 * phase : 2 - 2 * phase;
          phase += (mirrored - phase) * Math.abs(this.amount);
        }
        if (mode === "fm") this.chooseMip(u, Math.abs(step) * table.sampleRate);
        const x = phase * WT_SIZE, index = this.mip[u], blend = this.mipMix[u];
        let sample = readPosition(levels[index], a, b, mix, x);
        if (blend > 0) sample += blend * (readPosition(levels[index + 1], a, b, mix, x) - sample);
        yl += sample * this.left[u]; yr += sample * this.right[u];
        this.phases[u] = wrap(this.phases[u] + step); // Signed step permits through-zero FM.
      }
      l[at] += clean(yl); r[at] += clean(yr);
    }
  }
}

export type Harmonic = number | { amplitude: number; phase?: number };

/** Sine harmonic amplitudes (and optional radians phase); uses the same inverse real FFT as mips. */
export function tableFromHarmonics(fn: (harmonic: number) => Harmonic, normalise = true): Float32Array {
  const re = new Float64Array(WT_SIZE), im = new Float64Array(WT_SIZE);
  for (let h = 1; h < WT_SIZE / 2; h++) {
    const value = fn(h), amp = typeof value === "number" ? value : value.amplitude;
    const phase = typeof value === "number" ? 0 : value.phase ?? 0;
    if (!Number.isFinite(amp) || !Number.isFinite(phase)) throw new RangeError("Invalid harmonic");
    re[h] = Math.sin(phase) * amp * WT_SIZE / 2; im[h] = -Math.cos(phase) * amp * WT_SIZE / 2;
    re[WT_SIZE - h] = re[h]; im[WT_SIZE - h] = -im[h];
  }
  fft(re, im, true);
  let peak = 0;
  for (const sample of re) peak = Math.max(peak, Math.abs(sample));
  return Float32Array.from(re, (x) => clean(normalise && peak > 0 ? x / peak : x));
}

/** Phase-aligned linear morph, endpoints included. */
export function morphTable(a: Float32Array, b: Float32Array, frames: number): Float32Array[] {
  if (a.length !== WT_SIZE || b.length !== WT_SIZE) throw new RangeError("Morph needs 2048-sample frames");
  if (!Number.isInteger(frames) || frames < 2 || frames > WT_MAX_FRAMES) throw new RangeError("Morph needs 2..256 frames");
  return Array.from({ length: frames }, (_, f) => {
    const t = f / (frames - 1);
    return Float32Array.from(a, (sample, i) => clean(sample + t * (b[i] - sample)));
  });
}

/** Generated saw -> square -> triangle -> sine. Endpoint phases match; no imported table licence. */
export function analogTable(frames = 64): Float32Array[] {
  if (!Number.isInteger(frames) || frames < 4 || frames > WT_MAX_FRAMES) throw new RangeError("Analog needs 4..256 frames");
  const anchors = [
    tableFromHarmonics((h) => 1 / h),
    tableFromHarmonics((h) => h % 2 ? 1 / h : 0),
    tableFromHarmonics((h) => h % 2 ? (h % 4 === 1 ? 1 : -1) / (h * h) : 0),
    tableFromHarmonics((h) => h === 1 ? 1 : 0),
  ];
  return Array.from({ length: frames }, (_, f) => {
    const p = f * 3 / (frames - 1), i = Math.min(2, Math.floor(p)), t = p - i;
    return Float32Array.from(anchors[i], (x, k) => clean(x + t * (anchors[i + 1][k] - x)));
  });
}

/** Formant spectral envelopes from the existing Vowel data, evaluated at a reference fundamental.
 * These are fixed harmonic frames; their formants transpose with pitch (WT1 can compensate position).
 */
export function formantTable(frames = 64, fundamental = 100, voice: VowelTable = "tenor"): Float32Array[] {
  if (!Number.isInteger(frames) || frames < 5 || frames > WT_MAX_FRAMES) throw new RangeError("Formants need 5..256 frames");
  if (!Number.isFinite(fundamental) || fundamental <= 0) throw new RangeError("Invalid formant fundamental");
  const anchors = VOWEL_LETTERS.map((letter) => {
    const vowel = VOWEL_TABLES[voice][letter], frequencies = [vowel.f1, vowel.f2, vowel.f3];
    return tableFromHarmonics((h) => {
      let amplitude = 0;
      for (let i = 0; i < 3; i++) {
        const distance = (h * fundamental - frequencies[i]) / (vowel.bw[i] / 2);
        amplitude += 10 ** (vowel.level[i] / 20) / (1 + distance * distance);
      }
      return amplitude / h;
    });
  });
  return Array.from({ length: frames }, (_, f) => {
    const p = f * 4 / (frames - 1), i = Math.min(3, Math.floor(p)), t = p - i;
    return Float32Array.from(anchors[i], (x, k) => clean(x + t * (anchors[i + 1][k] - x)));
  });
}
