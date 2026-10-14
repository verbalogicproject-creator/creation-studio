// Shared DOM-free wavetable oscillator kernel (WT0 spike and WT1 instrument).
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
export function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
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
  return finish(mipSlices(frames, sampleRate));
}

function finish<T>(work: Generator<void, T>): T {
  for (;;) { const next = work.next(); if (next.done) return next.value; }
}

/** Each yield bounds work to a frame validation, allocation, or 2048-point FFT/mip. */
function* mipSlices(frames: Float32Array[], sampleRate: number): Generator<void, WtMips> {
  if (!Number.isFinite(sampleRate) || sampleRate < 80 || sampleRate > 768000) throw new RangeError("Invalid wavetable sample rate");
  if (!frames.length || frames.length > WT_MAX_FRAMES) throw new RangeError("A table needs 1..256 frames");
  for (const frame of frames) {
    if (frame.length !== WT_SIZE) throw new RangeError("Wavetable frames must contain 2048 samples");
    for (const value of frame) if (!Number.isFinite(value)) throw new RangeError("Non-finite wavetable sample");
    yield;
  }
  const nyquist = sampleRate / 2, top = nyquist * (1 - 1e-9), limits: number[] = [];
  for (let ceiling = 40; ceiling < top; ceiling *= 2) limits.push(ceiling);
  limits.push(top); // Fundamental survives in the last level, strictly below Nyquist.
  const ceilings = Float64Array.from(limits);
  const harmonics = Uint16Array.from(limits, (hz) => Math.min(MASK >> 1, Math.ceil(nyquist / hz) - 1));
  const levels: Float32Array[] = [];
  for (const _ of limits) { levels.push(new Float32Array(frames.length * WT_SIZE)); yield; }
  const re = new Float64Array(WT_SIZE), im = new Float64Array(WT_SIZE);
  const sourceRe = new Float64Array(WT_SIZE), sourceIm = new Float64Array(WT_SIZE);
  let peak = 0;
  for (let frame = 0; frame < frames.length; frame++) {
    sourceRe.set(frames[frame]); sourceIm.fill(0);
    fft(sourceRe, sourceIm, false);
    yield;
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
      yield;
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

function readMip(table: WtMips, index: number, blend: number, a: number, b: number, mix: number, x: number): number {
  let sample = readPosition(table.levels[index], a, b, mix, x);
  if (blend > 0) sample += blend * (readPosition(table.levels[index + 1], a, b, mix, x) - sample);
  return sample;
}

// A shared phase/amount surface replaces the per-copy power call. The fourth-power
// phase grid resolves the steep negative-bend curve near zero; sqrt(sqrt(phase))
// indexes it cheaply. Built at load, 257 * 2049 float32 values (~2 MiB).
const BEND_PHASES = 2048, BEND_AMOUNTS = 256, BEND_STRIDE = BEND_PHASES + 1;
const BEND_CURVES = new Float32Array((BEND_AMOUNTS + 1) * BEND_STRIDE);
for (let a = 0; a <= BEND_AMOUNTS; a++) {
  const exponent = 2 ** (4 * a / BEND_AMOUNTS - 2);
  for (let i = 0; i <= BEND_PHASES; i++) BEND_CURVES[a * BEND_STRIDE + i] = (i / BEND_PHASES) ** (4 * exponent);
}
export function bendPhase(phase: number, amount: number): number {
  if (amount === 0) return phase;
  const x = Math.sqrt(Math.sqrt(phase)) * BEND_PHASES, i = Math.min(BEND_PHASES - 1, Math.floor(x)), f = x - i;
  const y = (amount + 1) * BEND_AMOUNTS / 2, a = Math.min(BEND_AMOUNTS - 1, Math.floor(y)), t = y - a;
  const off = a * BEND_STRIDE + i;
  const lo = BEND_CURVES[off] + f * (BEND_CURVES[off + 1] - BEND_CURVES[off]);
  const hi = BEND_CURVES[off + BEND_STRIDE] + f * (BEND_CURVES[off + BEND_STRIDE + 1] - BEND_CURVES[off + BEND_STRIDE]);
  return lo + t * (hi - lo);
}

export const WT_WARPS = ["none", "bend", "sync", "pwm", "mirror", "fm", "quantise", "asymmetric", "flip", "remap", "am", "ring", "phase-distortion", "harmonic-stretch", "harmonic-shift", "spectral-lowpass", "spectral-highpass"] as const;
export type WtWarp = typeof WT_WARPS[number];
// Original W4 Fourier/phase equations, shared by synchronous offline and sliced live preparation.
export const isTableWarp = (mode: WtWarp) => WT_WARPS.indexOf(mode) >= 7 && mode !== "am" && mode !== "ring";
function warpFrame(table: WtMips, mode: WtWarp, amount: number, frame: number): Float32Array {
  const source = table.levels[0].subarray(frame * WT_SIZE, (frame + 1) * WT_SIZE);
  const output = new Float32Array(WT_SIZE), depth = Math.abs(amount);
  if (mode.startsWith("harmonic-") || mode.startsWith("spectral-")) {
    const re = Float64Array.from(source), im = new Float64Array(WT_SIZE);
    fft(re, im, false);
    const dstRe = new Float64Array(WT_SIZE), dstIm = new Float64Array(WT_SIZE);
    dstRe[0] = re[0];
    for (let h = 1; h < WT_SIZE / 2; h++) {
      if (mode.startsWith("spectral-")) {
        const cutoff = mode === "spectral-lowpass" ? 1 + (1 - depth) ** 3 * (WT_SIZE / 2 - 2) : 1 + depth ** 2 * 63;
        const ratio = h / cutoff, power = ratio * ratio * ratio * ratio;
        const gain = mode === "spectral-lowpass" ? 1 / (1 + power) : (1 - depth) + depth * power / (1 + power);
        dstRe[h] = re[h] * gain; dstIm[h] = im[h] * gain;
      } else {
        const target = mode === "harmonic-stretch" ? h * 2 ** (amount * 2) : h + amount * 16;
        const lower = Math.floor(target), mix = target - lower;
        for (const [bin, weight] of [[lower, 1 - mix], [lower + 1, mix]]) {
          if (bin > 0 && bin < WT_SIZE / 2) { dstRe[bin] += re[h] * weight; dstIm[bin] += im[h] * weight; }
        }
      }
    }
    for (let h = 1; h < WT_SIZE / 2; h++) { dstRe[WT_SIZE - h] = dstRe[h]; dstIm[WT_SIZE - h] = -dstIm[h]; }
    fft(dstRe, dstIm, true); output.set(dstRe);
  } else for (let i = 0; i < WT_SIZE; i++) {
    const phase = i / WT_SIZE;
    let ph = phase, value: number;
    if (mode === "asymmetric") {
      const duty = .5 + amount * .45;
      ph = phase < duty ? .5 * phase / duty : .5 + .5 * (phase - duty) / (1 - duty);
    } else if (mode === "phase-distortion") ph = wrap(phase + amount * .8 * Math.sin(2 * Math.PI * phase) / (2 * Math.PI));
    value = readFrame(source, 0, ph * WT_SIZE);
    if (mode === "flip") value += depth * (readFrame(source, 0, wrap(-phase) * WT_SIZE) - value);
    if (mode === "remap") {
      const x = value * (1 + depth * 4), folded = 1 - 4 * Math.abs(wrap((x + 1) / 4) - .5);
      value += depth * (folded - value);
    }
    output[i] = value;
  }
  return output;
}

function* bankSlices(table: WtMips, mode: WtWarp): Generator<void, readonly WtMips[]> {
  const bank: WtMips[] = [];
  for (let anchor = 0; anchor < 9; anchor++) {
    const amount = (anchor - 4) / 4;
    if (amount === 0) { bank.push(table); continue; }
    const frames: Float32Array[] = [];
    for (let frame = 0; frame < table.frameCount; frame++) { frames.push(warpFrame(table, mode, amount, frame)); yield; }
    bank.push(yield* mipSlices(frames, table.sampleRate));
  }
  return bank;
}

/** 256 MiB of shared warp banks: fits one 176 MiB maximum import plus several 22 MiB factory banks.
 * Held banks are a compulsory working set and may exceed this limit; never evict a voice's current/fading bank.
 * One in-flight bank adds at most 176 MiB (at 48 kHz), rather than one partial allocation per queued request.
 */
export const WT_WARP_CACHE_BYTES = 256 * 1024 * 1024;
type BankEntry = { table: WtMips; mode: WtWarp; bank: readonly WtMips[]; bytes: number; holders: Set<WeakRef<WtVoice>> };
const warpBanks = new WeakMap<WtMips, Map<WtWarp, BankEntry>>();
const bankEntries = new Map<readonly WtMips[], BankEntry>(); // insertion order is LRU
let cacheBytes = 0;
let cacheBudget = WT_WARP_CACHE_BYTES;
const pending = new Map<WtMips, Set<WtWarp>>();
const waiting = new WeakMap<WtMips, Map<WtWarp, Set<WeakRef<WtVoice>>>>();
let building: { table: WtMips; mode: WtWarp; work: Generator<void, readonly WtMips[]> } | undefined;
export const warpPreparationStats = { synchronousBuilds: 0, slices: 0, completed: 0 };
function held(entry: BankEntry): boolean {
  let live = false;
  for (const ref of entry.holders) {
    const voice = ref.deref();
    if (voice && (voice.holdsBank(entry.bank) || voice.wantsBank(entry.table, entry.mode))) live = true;
    else entry.holders.delete(ref);
  }
  return live;
}
function trimCache(keep?: BankEntry) {
  for (const entry of bankEntries.values()) {
    if (cacheBytes <= cacheBudget) break;
    if (entry === keep || held(entry)) continue;
    warpBanks.get(entry.table)?.delete(entry.mode); bankEntries.delete(entry.bank); cacheBytes -= entry.bytes;
  }
}
function saveBank(table: WtMips, mode: WtWarp, bank: readonly WtMips[]) {
  let cache = warpBanks.get(table);
  if (!cache) { cache = new Map(); warpBanks.set(table, cache); }
  const bytes = bank.reduce((sum, mip) => sum + (mip === table ? 0 : mip.levels.reduce((n, level) => n + level.byteLength, 0) + mip.ceilings.byteLength + mip.harmonics.byteLength), 0);
  const entry: BankEntry = { table, mode, bank, bytes, holders: waiting.get(table)?.get(mode) ?? new Set() };
  waiting.get(table)?.delete(mode);
  cache.set(mode, entry); bankEntries.set(bank, entry); cacheBytes += bytes;
  trimCache(entry); warpPreparationStats.completed++;
  return bank;
}
export function readyWarp(table: WtMips, mode: WtWarp): readonly WtMips[] | undefined {
  const entry = warpBanks.get(table)?.get(mode);
  if (!entry) return undefined;
  bankEntries.delete(entry.bank); bankEntries.set(entry.bank, entry);
  return entry.bank;
}
function holdBank(voice: WtVoice, bank: readonly WtMips[] | undefined) {
  if (bank) bankEntries.get(bank)?.holders.add(voice.bankRef);
}
/** Offline/load only. Live units use requestWarp, including note-on constructors. */
export function prepareWarp(table: WtMips, mode: WtWarp): readonly WtMips[] | undefined {
  if (!isTableWarp(mode)) return undefined;
  const saved = readyWarp(table, mode); if (saved) return saved;
  warpPreparationStats.synchronousBuilds++;
  // Supersede a partial live job if an offline consumer needs the bank immediately.
  if (building?.table === table && building.mode === mode) building = undefined;
  pending.get(table)?.delete(mode);
  if (!pending.get(table)?.size) pending.delete(table);
  return saveBank(table, mode, finish(bankSlices(table, mode)));
}
export function requestWarp(table: WtMips, mode: WtWarp, voice?: WtVoice): readonly WtMips[] | undefined {
  if (!isTableWarp(mode)) return undefined;
  const saved = readyWarp(table, mode); if (saved) return saved;
  if (voice) {
    let modes = waiting.get(table);
    if (!modes) { modes = new Map(); waiting.set(table, modes); }
    let holders = modes.get(mode);
    if (!holders) { holders = new Set(); modes.set(mode, holders); }
    holders.add(voice.bankRef);
  }
  if (building?.table === table && building.mode === mode) return undefined;
  let modes = pending.get(table);
  if (!modes) { modes = new Set(); pending.set(table, modes); }
  modes.add(mode);
  return undefined;
}
/** Shared deadline for all Wavetable units, once per render-ahead step. maxSlices is a deterministic test/host cap.
 * Check after every indivisible FFT/frame operation; a slice can overrun the deadline by one operation.
 */
export function stepWarpPreparation(budgetMs = 1, maxSlices = 32, now = () => performance.now()): number {
  const deadline = now() + Math.max(0, budgetMs);
  let count = 0;
  trimCache();
  while (count < maxSlices && now() < deadline) {
    if (!building) {
      for (const [table, modes] of pending) {
        const mode = modes.values().next().value;
        if (mode === undefined) { pending.delete(table); continue; }
        modes.delete(mode);
        if (readyWarp(table, mode)) continue;
        building = { table, mode, work: bankSlices(table, mode) }; break;
      }
    }
    if (!building) break;
    const next = building.work.next(); count++; warpPreparationStats.slices++;
    if (next.done) { saveBank(building.table, building.mode, next.value); building = undefined; }
  }
  return count;
}
/** Diagnostics and a configurable retention budget for host tests; neither is a song parameter. */
export function warpCacheState() { return { bytes: cacheBytes, budget: cacheBudget, banks: bankEntries.size, heldBytes: [...bankEntries.values()].filter(held).reduce((n, e) => n + e.bytes, 0), pending: [...pending.values()].reduce((n, s) => n + s.size, 0) + (building ? 1 : 0) }; }
export function setWarpCacheBudget(bytes: number) { cacheBudget = Math.max(0, bytes); trimCache(); }

export type WtVoiceOptions = {
  frequency?: number; position?: number; phase?: number; seed?: number;
  /** One-pole time constants, seconds. Position always smooths for at least 1 ms. */
  glide?: number; smoothing?: number;
  warp?: WtWarp;
  /** Render-ahead voices never invoke synchronous preparation, even on note-on. */
  slicedPreparation?: boolean;
  /** -1..1. Bend exponent = 2^(2*amount); PWM duty = .5 + .45*amount. */
  warpAmount?: number;
  /** Slave cycles per virtual-master cycle. FM input is bipolar and depth is in Hz. */
  syncRatio?: number; fmDepth?: number; quantiseSteps?: number;
  unison?: number; detune?: number; spread?: number; blend?: number;
};

/** One held oscillator voice, with 1..8 detuned copies. The caller owns gates, envelopes and pooling.
 * render() adds to preallocated L/R buffers, so eight instances can run beside native engine units.
 * State advances per sample, independent of spans/block sizes; render() allocates nothing.
 * Warps create new harmonics: source mips alone do NOT guarantee alias-free warped output.
 */
export class WtVoice {
  readonly bankRef = new WeakRef(this);
  private bank?: readonly WtMips[];
  private requestedWarp?: WtWarp;
  private requestedAmount = 0;
  private slicedPreparation: boolean;
  private previousBank?: readonly WtMips[];
  private bandwidth = 1;
  private modulationLimit = 1;
  private phaseOffset = 0;
  private phaseTarget = 0;
  private phases = new Float64Array(WT_MAX_UNISON);
  private ratios = new Float64Array(WT_MAX_UNISON);
  private steps = new Float64Array(WT_MAX_UNISON);
  private left = new Float64Array(WT_MAX_UNISON);
  private right = new Float64Array(WT_MAX_UNISON);
  private mip = new Uint8Array(WT_MAX_UNISON);
  private mipMix = new Float64Array(WT_MAX_UNISON);
  private lowMip = new Uint8Array(WT_MAX_UNISON);
  private lowMipMix = new Float64Array(WT_MAX_UNISON);
  private count: number;
  private requestedCount: number;
  private ratioTargets = new Float64Array(WT_MAX_UNISON);
  private leftTargets = new Float64Array(WT_MAX_UNISON);
  private rightTargets = new Float64Array(WT_MAX_UNISON);
  private unisonMoving = false;
  private detuneConfig = NaN;
  private spreadConfig = NaN;
  private blendConfig = NaN;
  private frequencyNow: number;
  private pitch: number;
  private pitchTarget: number;
  private glideCoef: number;
  private smoothCoef: number;
  private positionNow: number;
  private positionTarget: number;
  private warp: WtWarp;
  private previousWarp: WtWarp = "none";
  private warpFade = 0;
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
    this.requestedCount = this.count;
    this.frequencyNow = clamp(valid(options.frequency, 220), 0.001, table.ceilings.at(-1)!);
    this.pitch = this.pitchTarget = Math.log2(this.frequencyNow);
    this.glideCoef = 1 - Math.exp(-1 / (Math.max(0.0001, valid(options.glide, 0.06)) * sr));
    this.smoothCoef = 1 - Math.exp(-1 / (Math.max(0.001, valid(options.smoothing, 0.01)) * sr));
    this.positionNow = this.positionTarget = clamp(valid(options.position, 0), 0, 1);
    this.warp = this.previousWarp = options.warp ?? "none";
    this.bandwidth = this.warp === "am" || this.warp === "ring" ? 2 : 1;
    this.slicedPreparation = options.slicedPreparation ?? false;
    this.bank = this.slicedPreparation ? requestWarp(table, this.warp, this) : prepareWarp(table, this.warp);
    if (isTableWarp(this.warp) && !this.bank) { this.requestedWarp = this.warp; this.requestedAmount = options.warpAmount ?? 0; this.warp = this.previousWarp = "none"; }
    holdBank(this, this.bank);
    this.amount = this.amountTarget = clamp(valid(options.warpAmount, 0), -1, 1);
    this.syncRatio = clamp(valid(options.syncRatio, 1), 1, 32);
    this.fmDepth = clamp(valid(options.fmDepth, 0), 0, sr * 4);
    this.quantiseSteps = Math.round(clamp(valid(options.quantiseSteps, table.frameCount), 2, WT_MAX_FRAMES));
    this.quantiseNow = this.positionNow;
    const detune = clamp(valid(options.detune, 12), 0, 100);
    const spread = clamp(valid(options.spread, 0.7), 0, 1), gain = 1 / Math.sqrt(this.count);
    const initial = wrap(valid(options.phase, 0));
    let seed = (valid(options.seed, 1) >>> 0) || 1;
    for (let u = 0; u < WT_MAX_UNISON; u++) {
      const side = this.count === 1 ? 0 : 2 * u / (this.count - 1) - 1;
      this.ratios[u] = 2 ** (side * detune / 1200);
      // The plain / one-copy voice starts at exactly the requested phase. Others use seeded phases.
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      this.phases[u] = this.count === 1 && u === 0 ? initial : wrap(initial + (seed >>> 0) / 4294967296);
      // Centre = one mono sample in both channels; equal-power panning and 1/sqrt(N) unison gain.
      const pan = (side * spread + 1) * Math.PI / 4;
      this.left[u] = this.count === 1 ? 1 : Math.SQRT2 * Math.cos(pan) * gain;
      this.right[u] = this.count === 1 ? 1 : Math.SQRT2 * Math.sin(pan) * gain;
    }
    this.setUnison(this.count, detune, spread, options.blend ?? 1, true);
    this.updatePitch();
  }

  get frequency(): number { return this.frequencyNow; }
  get position(): number { return this.positionNow; }
  get phase(): number { return this.phases[0]; }
  /** Includes copies fading out; returns to the requested count after the glide. */
  get unisonVoices(): number { return this.count; }

  /** Hz, optionally glided in log pitch. Fresh notes should call with glide=false. */
  setPitch(hz: number, glide = true): void {
    if (!Number.isFinite(hz)) return;
    this.pitchTarget = Math.log2(clamp(hz, 0.001, this.table.ceilings.at(-1)!));
    if (!glide) { this.pitch = this.pitchTarget; this.frequencyNow = 2 ** this.pitch; this.updatePitch(); }
  }

  setPosition(position: number): void {
    if (Number.isFinite(position)) this.positionTarget = clamp(position, 0, 1);
  }

  /** Discrete modes crossfade for 5 ms; continuous amount changes smooth here. */
  setWarp(mode: WtWarp, amount = this.amountTarget): void {
    const bank = this.slicedPreparation ? requestWarp(this.table, mode, this) : prepareWarp(this.table, mode);
    if (isTableWarp(mode) && !bank) { this.requestedWarp = mode; this.requestedAmount = amount; return; }
    this.requestedWarp = undefined;
    const changed = this.warp !== mode;
    if (changed) { this.previousWarp = this.warp; this.previousBank = this.bank; this.bank = bank; holdBank(this, bank); this.warpFade = 1; }
    this.warp = mode;
    if (Number.isFinite(amount)) this.amountTarget = clamp(amount, -1, 1);
    if (changed) this.updatePitch();
  }

  get preparingWarp(): boolean { return this.requestedWarp !== undefined; }
  get currentWarp(): WtWarp { return this.warp; }
  wantsBank(table: WtMips, mode: WtWarp): boolean { return this.table === table && this.requestedWarp === mode; }
  holdsBank(bank: readonly WtMips[]): boolean { return this.bank === bank || this.warpFade > 0 && this.previousBank === bank; }
  releaseBanks(): void { this.bank = this.previousBank = undefined; this.requestedWarp = undefined; }
  /** Poll only at the caller's next block boundary, never from the sample loop. */
  beginBlock(): void {
    if (this.requestedWarp && readyWarp(this.table, this.requestedWarp)) this.setWarp(this.requestedWarp, this.requestedAmount);
  }

  /** Continuous phase offset in cycles; seeded note jitter is separate from this control. */
  setPhaseOffset(phase: number, now = false): void {
    if (!Number.isFinite(phase)) return;
    this.phaseTarget = clamp(phase, 0, 2);
    if (now) this.phaseOffset = this.phaseTarget;
  }
  get needsModulationBandwidth(): boolean {
    return this.amount !== 0 && (this.warp === "am" || this.warp === "ring" || this.warpFade > 0 && (this.previousWarp === "am" || this.previousWarp === "ring"));
  }
  /** Multiplication cannot retain a fundamental above half Nyquist. Fade its depth
   * to dry over the final 2% of SR below that bound, rather than fold the sidebands. */
  setModulationFrequency(hz: number): void {
    this.modulationLimit = clamp((this.table.sampleRate / 4 - Math.max(hz, this.frequencyNow)) / (this.table.sampleRate * .02), 0, 1);
  }
  /** Both AM/ring inputs must use half-Nyquist mip bandwidth before multiplication. */
  setBandwidth(factor: number): void {
    if (factor !== this.bandwidth) { this.bandwidth = factor; this.updatePitch(); }
  }
  private readBank(bank: readonly WtMips[], amount: number, index: number, blend: number, a: number, b: number, mix: number, phase: number): number {
    const x = (amount + 1) * 4, anchor = Math.min(7, Math.floor(x)), t = x - anchor;
    const lo = readMip(bank[anchor], index, blend, a, b, mix, phase * WT_SIZE);
    return t === 0 ? lo : lo + t * (readMip(bank[anchor + 1], index, blend, a, b, mix, phase * WT_SIZE) - lo);
  }

  /** Live unison controls glide existing copies; a newly enabled copy fades from zero. */
  setUnison(count: number, detune: number, spread: number, blend = 1, now = false): void {
    count = Math.round(clamp(count, 1, 8));
    if (count === this.requestedCount && detune === this.detuneConfig && spread === this.spreadConfig && blend === this.blendConfig) return;
    this.requestedCount = count;
    this.detuneConfig = detune; this.spreadConfig = spread; this.blendConfig = blend;
    this.count = now ? count : Math.max(this.count, count);
    const norm = 1 / Math.sqrt(1 + (count - 1) * blend * blend);
    for (let u = 0; u < 8; u++) {
      const side = count === 1 ? 0 : 2 * u / (count - 1) - 1;
      const place = u === 0 ? side * blend : side;
      this.ratioTargets[u] = 2 ** (place * detune / 1200);
      const gain = u >= count ? 0 : (u === 0 ? 1 : blend) * norm;
      const pan = (place * spread + 1) * Math.PI / 4;
      this.leftTargets[u] = Math.SQRT2 * Math.cos(pan) * gain;
      this.rightTargets[u] = Math.SQRT2 * Math.sin(pan) * gain;
      if (now) {
        this.ratios[u] = this.ratioTargets[u];
        this.left[u] = this.leftTargets[u]; this.right[u] = this.rightTargets[u];
      }
    }
    this.unisonMoving = !now;
    if (now) this.updatePitch();
  }

  setWarpControls(syncRatio: number, fmDepth: number): void {
    if (syncRatio !== this.syncRatio) { this.syncRatio = clamp(syncRatio, 1, 32); if (this.warp === "sync") this.updatePitch(); }
    this.fmDepth = clamp(fmDepth, 0, this.table.sampleRate * 4);
  }

  private chooseMip(u: number, hz: number, low = false): void {
    const limits = this.table.ceilings, last = limits.length - 1;
    let index = 0;
    while (index < last && hz >= limits[index]) index++;
    (low ? this.lowMip : this.mip)[u] = index;
    const start = limits[index] / QUARTER_OCTAVE;
    const t = index === last || hz <= start ? 0 : clamp(Math.log2(hz / start) * 4, 0, 1);
    (low ? this.lowMipMix : this.mipMix)[u] = t * t * (3 - 2 * t);
  }

  private updatePitch(): void {
    for (let u = 0; u < this.count; u++) {
      const hz = Math.min(this.frequencyNow * this.ratios[u], this.table.ceilings.at(-1)!);
      this.steps[u] = hz / this.table.sampleRate;
      this.chooseMip(u, this.warp === "sync" ? hz * this.syncRatio : hz);
      if (this.bandwidth > 1) this.chooseMip(u, (this.warp === "sync" ? hz * this.syncRatio : hz) * this.bandwidth, true);
    }
  }

  /** Add n samples to stereo scratch buffers at offset. FM input uses the same offset, units -1..1. */
  render(n: number, l: Float32Array, r: Float32Array, offset = 0, fm?: Float32Array, modulationOut?: Float32Array): void {
    const table = this.table, levels = table.levels, mode = this.warp;
    let count = this.count;
    for (let k = 0; k < n; k++) {
      if (this.unisonMoving) {
        let moving = false;
        for (let u = 0; u < count; u++) {
          const d = this.ratioTargets[u] - this.ratios[u], dl = this.leftTargets[u] - this.left[u], dr = this.rightTargets[u] - this.right[u];
          if (Math.max(Math.abs(d), Math.abs(dl), Math.abs(dr)) < 1e-8) {
            this.ratios[u] = this.ratioTargets[u]; this.left[u] = this.leftTargets[u]; this.right[u] = this.rightTargets[u];
          } else {
            this.ratios[u] += d * this.smoothCoef; this.left[u] += dl * this.smoothCoef; this.right[u] += dr * this.smoothCoef; moving = true;
          }
        }
        this.unisonMoving = moving;
        if (!moving) count = this.count = this.requestedCount;
        this.updatePitch();
      }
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
      }
      if (this.phaseOffset !== this.phaseTarget) { this.phaseOffset += (this.phaseTarget - this.phaseOffset) * this.smoothCoef; if (Math.abs(this.phaseTarget - this.phaseOffset) < 1e-10) this.phaseOffset = this.phaseTarget; }
      if (this.warpFade > 0) {
        this.warpFade = Math.max(0, this.warpFade - 1 / (table.sampleRate * 0.005));
        if (this.warpFade === 0) this.previousBank = undefined;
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
      let yl = 0, yr = 0, modOut = 0;
      for (let u = 0; u < count; u++) {
        let phase = this.phaseOffset === 0 ? this.phases[u] : wrap(this.phases[u] + this.phaseOffset), step = this.steps[u] + fmStep;
        if (mode === "bend") phase = bendPhase(phase, this.amount);
        else if (mode === "sync") phase = wrap(phase * this.syncRatio);
        else if (mode === "pwm") phase = phase < duty ? 0.5 * phase / duty : 0.5 + 0.5 * (phase - duty) / (1 - duty);
        else if (mode === "mirror") {
          const mirrored = phase < 0.5 ? 2 * phase : 2 - 2 * phase;
          phase += (mirrored - phase) * Math.abs(this.amount);
        }
        if (mode === "fm") { this.chooseMip(u, Math.abs(step) * table.sampleRate); if (this.bandwidth > 1) this.chooseMip(u, Math.abs(step) * table.sampleRate * this.bandwidth, true); }
        const x = phase * WT_SIZE, index = this.mip[u], blend = this.mipMix[u];
        let sample: number;
        if (this.bank && this.amount !== 0) sample = this.readBank(this.bank, this.amount, index, blend, a, b, mix, phase);
        else {
          sample = readPosition(levels[index], a, b, mix, x);
          if (blend > 0) sample += blend * (readPosition(levels[index + 1], a, b, mix, x) - sample);
        }
        let lowSample = sample;
        if (this.bandwidth > 1) {
          const lowIndex = this.lowMip[u], lowBlend = this.lowMipMix[u];
          lowSample = readPosition(levels[lowIndex], a, b, mix, x);
          if (lowBlend > 0) lowSample += lowBlend * (readPosition(levels[lowIndex + 1], a, b, mix, x) - lowSample);
          if (this.bank && this.amount !== 0) lowSample = this.readBank(this.bank, this.amount, lowIndex, lowBlend, a, b, mix, phase);
        }
        if (modulationOut) modOut += lowSample * (this.left[u] + this.right[u]) * .5;
        if ((mode === "am" || mode === "ring") && this.amount !== 0) {
          const input = Number.isFinite(mod) ? clamp(mod, -1, 1) : 0, depth = Math.abs(this.amount) * this.modulationLimit;
          sample += depth * (lowSample * (mode === "am" ? (1 + input) * .5 : input) - sample);
        }
        if (this.warpFade > 0) {
          let oldPhase = this.phaseOffset === 0 ? this.phases[u] : wrap(this.phases[u] + this.phaseOffset);
          if (this.previousWarp === "bend") oldPhase = bendPhase(oldPhase, this.amount);
          else if (this.previousWarp === "sync") oldPhase = wrap(oldPhase * this.syncRatio);
          else if (this.previousWarp === "pwm") oldPhase = oldPhase < duty ? 0.5 * oldPhase / duty : 0.5 + 0.5 * (oldPhase - duty) / (1 - duty);
          else if (this.previousWarp === "mirror") { const mirror = oldPhase < 0.5 ? 2 * oldPhase : 2 - 2 * oldPhase; oldPhase += (mirror - oldPhase) * Math.abs(this.amount); }
          let old = readPosition(levels[index], a, b, mix, oldPhase * WT_SIZE);
          if (blend > 0) old += blend * (readPosition(levels[index + 1], a, b, mix, oldPhase * WT_SIZE) - old);
          if (this.previousBank && this.amount !== 0) old = this.readBank(this.previousBank, this.amount, index, blend, a, b, mix, oldPhase);
          if (this.previousWarp === "am" || this.previousWarp === "ring") {
            const input = Number.isFinite(mod) ? clamp(mod, -1, 1) : 0;
            const lowIndex = this.lowMip[u], lowBlend = this.lowMipMix[u];
            let oldLow = readPosition(levels[lowIndex], a, b, mix, oldPhase * WT_SIZE);
            if (lowBlend > 0) oldLow += lowBlend * (readPosition(levels[lowIndex + 1], a, b, mix, oldPhase * WT_SIZE) - oldLow);
            old += Math.abs(this.amount) * this.modulationLimit * (oldLow * (this.previousWarp === "am" ? (1 + input) * .5 : input) - old);
          }
          sample += this.warpFade * (old - sample);
        }
        yl += sample * this.left[u]; yr += sample * this.right[u];
        this.phases[u] = wrap(this.phases[u] + step); // Signed step permits through-zero FM.
      }
      l[at] += clean(yl); r[at] += clean(yr);
      if (modulationOut) modulationOut[at] = clean(modOut);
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

/** A generated table: its id, a short name and one plain line for the face. All are original procedural seeds (no imported data). */
export type WtTableInfo = { id: string; name: string; description: string; group: "analog" | "harmonic" | "voice" | "fm" | "digital" | "metallic" | "growl" };
export const WT_TABLE_INFO: readonly WtTableInfo[] = [
  { id: "analog", name: "Analog", group: "analog", description: "Saw, square, triangle and sine, one after the other." },
  { id: "sine", name: "Sine", group: "analog", description: "One plain sine, for sub weight and FM carriers." },
  { id: "harmonic", name: "Harmonic sweep", group: "harmonic", description: "A saw that opens up one harmonic at a time." },
  { id: "formant-tenor", name: "Formant tenor", group: "voice", description: "Tenor vowels a, e, i, o, u in a row." },
  { id: "formant-bass", name: "Formant bass", group: "voice", description: "Deep bass vowels a, e, i, o, u in a row." },
  { id: "fm-1", name: "FM 1", group: "fm", description: "A sine bent by a sine of twice its pitch, bending more and more." },
  { id: "fm-2", name: "FM 2", group: "fm", description: "A sine bent by a sine of three times its pitch." },
  { id: "fm-3", name: "FM 3", group: "fm", description: "A sine bent by a sine of four times its pitch." },
  { id: "digital", name: "Digital", group: "digital", description: "Steely, edgy waves with more and more upper harmonics." },
  { id: "pwm", name: "Pulse width", group: "analog", description: "A pulse wave whose width slides from thin to wide." },
  { id: "metallic-1", name: "Metallic 1", group: "metallic", description: "Clangy harmonics that brighten from dull to glassy." },
  { id: "metallic-2", name: "Metallic 2", group: "metallic", description: "A second clang with a different spread of harmonics." },
  { id: "growl-1", name: "Growl 1", group: "growl", description: "A psy growl seed: a resonant hump sweeps up the harmonics." },
  { id: "growl-2", name: "Growl 2", group: "growl", description: "A wider, faster growl hump." },
  { id: "growl-3", name: "Growl 3", group: "growl", description: "A growl with a higher, thinner hump." },
  { id: "growl-4", name: "Growl 4", group: "growl", description: "The widest growl, buzzing high." },
  { id: "saw-square", name: "Saw to square", group: "analog", description: "A saw that loses its even harmonics and becomes a square." },
  { id: "tri-saw", name: "Triangle to saw", group: "analog", description: "A soft triangle that sharpens into a saw." },
  { id: "sine-saw", name: "Sine to saw", group: "analog", description: "A pure sine that grows saw harmonics." },
  { id: "square-tri", name: "Square to triangle", group: "analog", description: "A hollow square that rounds into a triangle." },
  { id: "odd-sweep", name: "Odd harmonics", group: "harmonic", description: "Hollow, clarinet-like: odd harmonics only, opening up." },
  { id: "even-sweep", name: "Even harmonics", group: "harmonic", description: "Octave-stacked and reedy: the fundamental plus even harmonics." },
  { id: "bell-partials", name: "Bell partials", group: "harmonic", description: "A few bright partials (1, 2, 3, 5, 8, 13...) that slide upward." },
  { id: "comb-sweep", name: "Comb", group: "harmonic", description: "Every nth harmonic only, from every one to every eighth." },
  { id: "formant-tenor-low", name: "Tenor vowels, low", group: "voice", description: "Tenor vowels tuned for low notes, with a thick body." },
  { id: "formant-bass-low", name: "Bass vowels, low", group: "voice", description: "Bass vowels tuned for very low notes." },
  { id: "vowel-a-o", name: "Vowel a to o", group: "voice", description: "A tenor 'ah' that closes into 'oh'." },
  { id: "vowel-i-u", name: "Vowel i to u", group: "voice", description: "A bass 'ee' that darkens into 'oo'." },
  { id: "fm-r1", name: "FM 1:1", group: "fm", description: "FM with a 1:1 ratio and a rising index: saw-like growth." },
  { id: "fm-r2", name: "FM 1:2", group: "fm", description: "FM with a 1:2 ratio and a rising index: hollow and bright." },
  { id: "fm-r3", name: "FM 1:3", group: "fm", description: "FM with a 1:3 ratio and a rising index." },
  { id: "fm-r4", name: "FM 1:4", group: "fm", description: "FM with a 1:4 ratio and a rising index." },
  { id: "fm-r5", name: "FM 1:5", group: "fm", description: "FM with a 1:5 ratio and a rising index: glassy." },
  { id: "fm-r6", name: "FM 1:6", group: "fm", description: "FM with a 1:6 ratio and a rising index." },
  { id: "fm-r7", name: "FM 1:7", group: "fm", description: "FM with a 1:7 ratio and a rising index: bell-like and sharp." },
  { id: "bit-crush", name: "Bit crush", group: "digital", description: "A saw with fewer and fewer amplitude steps, from smooth to coarse." },
  { id: "step-ladder", name: "Step ladder", group: "digital", description: "A staircase that gets finer, from two steps to thirty-two." },
  { id: "metallic-3", name: "Metallic 3", group: "metallic", description: "Prime-numbered harmonics: a cold, bell-like ring." },
  { id: "metallic-4", name: "Metallic 4", group: "metallic", description: "Scrambled harmonics with no clear pitch edge: a harsh clang." },
  { id: "growl-5", name: "Growl 5", group: "growl", description: "Two humps sweeping the harmonics at different speeds." },
  { id: "growl-6", name: "Growl 6", group: "growl", description: "A rippling, comb-like growl that churns as it moves." },
];
export const WT_FACTORY_IDS: readonly string[] = WT_TABLE_INFO.map((t) => t.id);

const FRAMES = 32;
const saw = () => tableFromHarmonics((h) => 1 / h);
const square = () => tableFromHarmonics((h) => (h % 2 ? 1 / h : 0));
const triangle = () => tableFromHarmonics((h) => (h % 2 ? (h % 4 === 1 ? 1 : -1) / (h * h) : 0));
/** `FRAMES` frames, t from 0 to 1. */
const sweep = (fn: (t: number) => Float32Array): Float32Array[] => Array.from({ length: FRAMES }, (_, f) => fn(f / (FRAMES - 1)));
const fmFrames = (ratio: number): Float32Array[] => sweep((t) => Float32Array.from({ length: WT_SIZE }, (_, i) => {
  const p = i * 2 * Math.PI / WT_SIZE;
  return Math.sin(p + (0.2 + t * 7.8) * Math.sin(p * ratio));
}));
const isPrime = (n: number) => { if (n < 2) return false; for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return true; };
const FIBONACCI = new Set([1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233]);
const hump = (h: number, centre: number, width: number) => { const d = (h - centre) / width; return 1 / (1 + d * d); };

const GENERATED: Record<string, () => Float32Array[]> = {
  "saw-square": () => morphTable(saw(), square(), FRAMES),
  "tri-saw": () => morphTable(triangle(), saw(), FRAMES),
  "sine-saw": () => sweep((t) => tableFromHarmonics((h) => (h === 1 ? 1 : t / h))),
  "square-tri": () => morphTable(square(), triangle(), FRAMES),
  "odd-sweep": () => sweep((t) => tableFromHarmonics((h) => (h % 2 && h <= 1 + t * 70 ? 1 / h : 0))),
  "even-sweep": () => sweep((t) => tableFromHarmonics((h) => (h === 1 || (h % 2 === 0 && h <= 2 + t * 70) ? 1 / h : 0))),
  "bell-partials": () => sweep((t) => tableFromHarmonics((h) => (FIBONACCI.has(h) ? (0.15 + Math.exp(-((Math.log(h) - t * 5) ** 2))) / Math.sqrt(h) : 0))),
  "comb-sweep": () => sweep((t) => { const k = 1 + Math.round(t * 7); return tableFromHarmonics((h) => (h === 1 || h % k === 0 ? 1 / Math.sqrt(h) : 0)); }),
  "formant-tenor-low": () => formantTable(FRAMES, 60, "tenor"),
  "formant-bass-low": () => formantTable(FRAMES, 60, "bass"),
  "vowel-a-o": () => { const a = formantTable(5, 100, "tenor"); return morphTable(a[0], a[3], FRAMES); },
  "vowel-i-u": () => { const a = formantTable(5, 100, "bass"); return morphTable(a[2], a[4], FRAMES); },
  "fm-r1": () => fmFrames(1), "fm-r2": () => fmFrames(2), "fm-r3": () => fmFrames(3), "fm-r4": () => fmFrames(4),
  "fm-r5": () => fmFrames(5), "fm-r6": () => fmFrames(6), "fm-r7": () => fmFrames(7),
  "bit-crush": () => sweep((t) => {
    const levels = Math.max(2, Math.round(2 ** (8 - t * 7))), s = saw();
    return Float32Array.from(s, (x) => Math.round(x * levels) / levels);
  }),
  "step-ladder": () => sweep((t) => {
    const steps = Math.max(2, Math.round(2 + t * 30));
    return Float32Array.from({ length: WT_SIZE }, (_, i) => Math.floor(i / WT_SIZE * steps) / (steps - 1) * 2 - 1);
  }),
  "metallic-3": () => sweep((t) => tableFromHarmonics((h) => (isPrime(h) ? Math.exp(-h / (6 + t * 70)) / Math.sqrt(h) : 0))),
  "metallic-4": () => sweep((t) => tableFromHarmonics((h) => ({ amplitude: h % 3 ? Math.exp(-h / (10 + t * 100)) * (0.4 + 0.6 * Math.abs(Math.sin(h * h * 0.37))) / Math.sqrt(h) : 0, phase: h * h * 0.9 }))),
  "growl-5": () => sweep((t) => tableFromHarmonics((h) => (h === 1 ? 0.2 : 0) + (hump(h, 4 + t * 20, 2.5) + 0.7 * hump(h, 30 - t * 18, 3)) / Math.sqrt(h))),
  "growl-6": () => sweep((t) => tableFromHarmonics((h) => (0.15 + 0.85 * (0.5 + 0.5 * Math.sin(h * (0.3 + t * 1.2)))) / Math.sqrt(h) * Math.exp(-h / 70))),
};

/** Procedural seeds are our own; the catalogue grows here without changing the oscillator. */
export function factoryFrames(id: string): Float32Array[] {
  if (id === "analog") return analogTable(32);
  if (id === "sine") return [tableFromHarmonics((h) => h === 1 ? 1 : 0)];
  if (id === "formant-tenor" || id === "formant-bass") return formantTable(32, 100, id === "formant-bass" ? "bass" : "tenor");
  const generated = GENERATED[id];
  if (generated) return generated();
  if (!WT_FACTORY_IDS.includes(id)) throw new Error(`Unknown factory wavetable: ${id}`);
  return Array.from({ length: 32 }, (_, f) => {
    const t = f / 31, seed = Number(id.split("-")[1] ?? 1);
    if (id.startsWith("fm")) return Float32Array.from({ length: WT_SIZE }, (_, i) => {
      const p = i * 2 * Math.PI / WT_SIZE;
      return Math.sin(p + (0.2 + t * 7) * Math.sin(p * (seed + 1)));
    });
    if (id === "pwm") return tableFromHarmonics((h) => ({ amplitude: Math.sin(Math.PI * h * (0.05 + 0.9 * t)) / h, phase: -Math.PI * h * (0.05 + 0.9 * t) }));
    if (id === "digital") return tableFromHarmonics((h) => h <= 2 + Math.floor(t * 60) ? (h % 3 === 0 ? -1 : 1) / Math.sqrt(h) : 0);
    if (id.startsWith("metallic")) return tableFromHarmonics((h) => Math.sin(h * (seed + t * 2)) / h * Math.exp(-h / (8 + t * 90)));
    if (id.startsWith("growl")) return tableFromHarmonics((h) => {
      const centre = 3 + seed * 2 + t * (18 + seed * 4), d = (h - centre) / (2 + seed);
      return (h === 1 ? 0.2 : 0) + (Math.sin(h * seed) * 0.25 + 0.75) / ((1 + d * d) * Math.sqrt(h));
    });
    return tableFromHarmonics((h) => h <= 1 + t * 96 ? 1 / h : 0);
  });
}
