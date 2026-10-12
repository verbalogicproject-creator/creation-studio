// Making wavetables from audio (WT2): Serum-style import (`clm ` chunk), resampling frames to 2048, and cutting any
// audio into frames aligned to rising zero crossings. Pure (no fs, no ffmpeg): the server route feeds it decoded samples.
// Original project code. The resampler treats a frame as one period of a periodic signal, so it is band-limited by
// construction: harmonics above the source's or the target's Nyquist are dropped, nothing aliases, DC is removed.
import { fft, tableFromHarmonics, WT_MAX_FRAMES, WT_SIZE } from "./wt.ts";

const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;

/** Serum's frame size from the `clm ` chunk of a WAV ("<!>2048 10000000 wavetable (...)"), or undefined when the chunk is absent or odd. */
export function readClmFrameSize(bytes: Uint8Array): number | undefined {
  if (bytes.length < 12) return undefined;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return undefined;
  for (let o = 12; o + 8 <= bytes.length; ) {
    const size = dv.getUint32(o + 4, true), body = o + 8;
    if (tag(o) === "clm ") {
      const text = new TextDecoder("latin1").decode(bytes.subarray(body, Math.min(bytes.length, body + Math.min(size, 256))));
      const n = Number(/<!>\s*(\d+)/.exec(text)?.[1]);
      return Number.isInteger(n) && n >= 64 && n <= 16384 ? n : undefined;
    }
    o = body + size + (size & 1);
  }
  return undefined;
}

/** Harmonic amplitudes and phases (sine convention: amp * sin(2 pi h t + phase)) of one period, harmonics 1..maxH. */
function harmonicsOf(frame: Float32Array, maxH: number): { amp: Float64Array; phase: Float64Array } {
  const n = frame.length, top = Math.min(maxH, Math.floor((n - 1) / 2));
  const amp = new Float64Array(top + 1), phase = new Float64Array(top + 1);
  if (isPow2(n)) {
    const re = Float64Array.from(frame), im = new Float64Array(n);
    fft(re, im, false);
    for (let h = 1; h <= top; h++) {
      // X[h] = sum x e^{-i t}: a = 2/n * Re, b = -2/n * Im for a cos + b sin.
      const a = re[h]! * 2 / n, b = -im[h]! * 2 / n;
      amp[h] = Math.hypot(a, b); phase[h] = Math.atan2(a, b);
    }
  } else {
    for (let h = 1; h <= top; h++) {
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const t = 2 * Math.PI * h * i / n; a += frame[i]! * Math.cos(t); b += frame[i]! * Math.sin(t); }
      a *= 2 / n; b *= 2 / n;
      amp[h] = Math.hypot(a, b); phase[h] = Math.atan2(a, b);
    }
  }
  return { amp, phase };
}

/** One period of any length resampled to 2048 samples, band-limited. Not normalised. */
export function resampleFrame(frame: Float32Array): Float32Array {
  if (frame.length < 4) return new Float32Array(WT_SIZE);
  const h = harmonicsOf(frame, WT_SIZE / 2 - 1);
  return tableFromHarmonics((k) => (k < h.amp.length ? { amplitude: h.amp[k]!, phase: h.phase[k]! } : 0), false);
}

/** Scale a table so its loudest sample is `peak`. */
export function normaliseFrames(frames: Float32Array[], peak = 0.98): Float32Array[] {
  let max = 0;
  for (const f of frames) for (const v of f) max = Math.max(max, Math.abs(v));
  const g = max > 0 ? peak / max : 1;
  return frames.map((f) => f.map((v) => v * g));
}

/** `frames` flattened for storing as one mono WAV. */
export const flatten = (frames: Float32Array[]): Float32Array => {
  const out = new Float32Array(frames.length * WT_SIZE);
  frames.forEach((f, i) => out.set(f, i * WT_SIZE));
  return out;
};

/**
 * A table from decoded samples (channel 0 of a WAV). `frameSize` is Serum's `clm ` value (else 2048). A file shorter than one
 * frame is taken as one cycle. Frames are resampled to 2048; more than 256 frames are thinned evenly (the sweep is kept). Normalised.
 */
export function tableFromSamples(samples: Float32Array, frameSize = WT_SIZE): Float32Array[] {
  if (samples.length < 4) throw new RangeError("That file is too short to hold a wavetable.");
  const size = Number.isInteger(frameSize) && frameSize >= 4 ? frameSize : WT_SIZE;
  const count = Math.floor(samples.length / size);
  const slices: Float32Array[] = count === 0 ? [samples] : Array.from({ length: count }, (_, i) => samples.subarray(i * size, (i + 1) * size));
  const picked = slices.length > WT_MAX_FRAMES ? Array.from({ length: WT_MAX_FRAMES }, (_, i) => slices[Math.round(i * (slices.length - 1) / (WT_MAX_FRAMES - 1))]!) : slices;
  return normaliseFrames(picked.map(resampleFrame));
}

/** Indices where the signal passes from below zero to zero or above (a rising zero crossing). */
export function risingCrossings(x: Float32Array, from = 0, to = x.length): number[] {
  const out: number[] = [];
  for (let i = Math.max(1, from); i < to; i++) if (x[i - 1]! < 0 && x[i]! >= 0) out.push(i);
  return out;
}

/**
 * The period to take from one slice: from its first rising zero crossing to its last (a whole number of cycles when there are
 * two or more), else from the first crossing to the end; a slice without a crossing is taken whole.
 */
export function alignSlice(x: Float32Array, start: number, end: number): Float32Array {
  const c = risingCrossings(x, start, end);
  if (c.length >= 2 && c[c.length - 1]! - c[0]! >= 32) return x.subarray(c[0]!, c[c.length - 1]!);
  if (c.length >= 1 && end - c[0]! >= 32) return x.subarray(c[0]!, end);
  return x.subarray(start, end);
}

/** The length of one period of a slice by autocorrelation (24 Hz to 2 kHz at 48 kHz), refined to a fraction; undefined when the slice is not clearly periodic. */
export function periodOf(x: Float32Array, start: number, end: number, rate = 48000): number | undefined {
  const lo = Math.max(2, Math.floor(rate / 2000)), hi = Math.min(Math.floor(rate / 24), Math.floor((end - start) / 2));
  if (hi <= lo + 2) return undefined;
  const n = Math.min(end - start - hi, 8192), r = new Float64Array(hi + 2);
  let e0 = 0;
  for (let i = 0; i < n; i++) e0 += x[start + i]! * x[start + i]!;
  if (e0 <= 1e-12) return undefined;
  for (let lag = lo - 1; lag <= hi + 1; lag++) { let s = 0; for (let i = 0; i < n; i++) s += x[start + i]! * x[start + i + lag]!; r[lag] = s; }
  // The first strong local maximum: the shortest lag that repeats, not a multiple of it.
  let best = -1, top = 0;
  for (let lag = lo; lag <= hi; lag++) if (r[lag]! > top) { top = r[lag]!; best = lag; }
  if (best < 0 || top < 0.5 * e0) return undefined;
  for (let lag = lo; lag <= hi; lag++) if (r[lag]! >= 0.9 * top && r[lag]! >= r[lag - 1]! && r[lag]! >= r[lag + 1]!) { best = lag; break; }
  const a = r[best - 1]!, b = r[best]!, c = r[best + 1]!, d = a - 2 * b + c;
  return d < 0 ? best + (a - c) / (2 * d) : best;
}

/** Linear-interpolated copy of `len` samples (fractional) starting at `from`, resampled to `n` points: one period stretched to a whole frame. */
function stretch(x: Float32Array, from: number, len: number, n = 1024): Float32Array {
  return Float32Array.from({ length: n }, (_, i) => {
    const p = from + len * i / n, k = Math.floor(p), f = p - k;
    return x[k]! * (1 - f) + (x[Math.min(x.length - 1, k + 1)] ?? x[k]!) * f;
  });
}

/**
 * Cut audio into `frames` equal slices, align each slice to a rising zero crossing and resample it to 2048. Normalised.
 * `mode "slice"` (default) puts the whole aligned slice in the frame; `mode "cycle"` takes ONE period of each slice (found by
 * autocorrelation), the right choice for pitched audio, so the table's fundamental is the played pitch. A slice without a clear pitch is taken whole.
 */
export function tableFromAudio(samples: Float32Array, frames: number, mode: "slice" | "cycle" = "slice"): Float32Array[] {
  if (!Number.isInteger(frames) || frames < 1 || frames > WT_MAX_FRAMES) throw new RangeError("A table needs 1 to 256 frames.");
  const len = Math.floor(samples.length / frames);
  if (len < 64) throw new RangeError("That audio is too short for that many frames.");
  return normaliseFrames(Array.from({ length: frames }, (_, i) => {
    const start = i * len, end = (i + 1) * len;
    if (mode === "cycle") {
      const period = periodOf(samples, start, end);
      const c = risingCrossings(samples, start, end)[0];
      if (period !== undefined && c !== undefined && c + period < end) return resampleFrame(stretch(samples, c, period));
    }
    return resampleFrame(alignSlice(samples, start, end));
  }));
}
