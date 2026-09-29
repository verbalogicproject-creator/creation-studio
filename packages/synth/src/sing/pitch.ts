// Pitch tracking for a solo voice: a windowed-sinc resampler to 16 kHz, then the McLeod Pitch
// Method (McLeod & Wyvill 2005) on overlapping frames. Pure functions on Float32Array; no DOM.

/** Every take is analysed at this rate: 16 kHz is plenty for a voice and keeps frames cheap. */
export const ANALYSIS_RATE = 16000;

export interface PitchFrame {
  /** Centre of the frame, seconds from the start of the take. */
  t: number;
  /** Fundamental in Hz, or null when no credible peak was found (silence, noise, breath). */
  hz: number | null;
  /** NSDF peak height, 0..1: how periodic the frame is. Not a probability. */
  clarity: number;
  /** RMS level of the ~25 ms around the frame centre (linear). */
  rms: number;
}

export interface PitchOptions {
  hopMs?: number;
  /** Frame length in samples at 16 kHz (the MPM window is half of it, the rest is lag range). */
  frameSize?: number;
  minHz?: number;
  maxHz?: number;
  /** McLeod's key-maximum threshold: pick the first peak above k × the highest peak. */
  k?: number;
}

/**
 * Resample to 16 kHz with a Hann-windowed sinc low-pass (8 zero crossings each side, cutoff 90 % of
 * the target Nyquist). Chosen over linear interpolation because linear aliases everything above
 * 8 kHz back into the voice band, and over polyphase because arbitrary ratios (44.1 kHz) stay simple.
 * The kernel is tabulated at 1/256 sample steps, so it costs one table lookup per tap.
 */
export function resampleTo16k(pcm: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === ANALYSIS_RATE) return Float32Array.from(pcm);
  const ratio = sampleRate / ANALYSIS_RATE; // input samples per output sample
  const cutoff = Math.min(1, 1 / ratio) * 0.9; // fraction of the input Nyquist
  const half = 8 / cutoff; // half-width in input samples
  const steps = 256;
  const table = new Float64Array(Math.ceil(half * steps) + 2);
  for (let i = 0; i < table.length; i++) {
    const d = i / steps;
    const x = Math.PI * cutoff * d;
    const sinc = d === 0 ? 1 : Math.sin(x) / x;
    const win = d >= half ? 0 : 0.5 * (1 + Math.cos((Math.PI * d) / half));
    table[i] = cutoff * sinc * win;
  }
  const outLength = Math.floor(pcm.length / ratio);
  const out = new Float32Array(outLength);
  for (let n = 0; n < outLength; n++) {
    const centre = n * ratio;
    const lo = Math.max(0, Math.ceil(centre - half));
    const hi = Math.min(pcm.length - 1, Math.floor(centre + half));
    let sum = 0;
    for (let j = lo; j <= hi; j++) {
      const pos = Math.abs(j - centre) * steps;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      sum += pcm[j] * (table[idx] * (1 - frac) + table[idx + 1] * frac);
    }
    out[n] = sum;
  }
  return out;
}

/** The result of one MPM analysis: lag in samples (fractional) and the NSDF height there. */
export interface McLeodPeak {
  lag: number;
  clarity: number;
}

/**
 * McLeod on one window. `x` is a zero-padded signal; the window starts at `start` and is `w` samples
 * long, with lags up to `maxLag`. `sq` is the prefix sum of x² so the normalising term is O(1).
 */
export function mcleodFrame(x: Float32Array, sq: Float64Array, start: number, w: number, minLag: number, maxLag: number, k: number, nsdf: Float64Array): McLeodPeak | null {
  const base = sq[start + w] - sq[start];
  for (let tau = 0; tau <= maxLag + 1; tau++) {
    let r = 0;
    const off = start + tau;
    for (let j = 0; j < w; j++) r += x[start + j] * x[off + j];
    const m = base + (sq[off + w] - sq[off]);
    nsdf[tau] = m > 1e-12 ? (2 * r) / m : 0;
  }
  const end = maxLag + 1;
  // Key maxima: the highest point of each positive lobe, after the first zero crossing.
  const maxima: number[] = [];
  let pos = 0;
  while (pos < end && nsdf[pos] > 0) pos++;
  while (pos < end && nsdf[pos] <= 0) pos++;
  let best = -1;
  while (pos < end) {
    if (nsdf[pos] > 0) {
      if (nsdf[pos] > nsdf[pos - 1] && nsdf[pos] >= nsdf[pos + 1] && (best < 0 || nsdf[pos] > nsdf[best])) best = pos;
    } else if (best >= 0) {
      maxima.push(best);
      best = -1;
    }
    pos++;
  }
  if (best >= 0) maxima.push(best);
  let high = 0;
  for (const p of maxima) if (p >= minLag && nsdf[p] > high) high = nsdf[p];
  if (high <= 0) return null;
  for (const p of maxima) {
    if (p < minLag || nsdf[p] < k * high) continue;
    return interpolatePeak(nsdf, octaveDown(nsdf, p, maxLag));
  }
  return null;
}

/**
 * Sub-octave guard. A 2nd harmonic much stronger than the fundamental makes half the true period
 * look almost periodic (NSDF ≈ (a₂²−a₁²)/(a₂²+a₁²)), so the k rule can pick the octave above. If the
 * peak at twice the lag is clearly higher, the real period is the longer one. A truly periodic
 * frame never has a higher peak at 2× its period (jitter only lowers it), so the margin is small.
 */
function octaveDown(nsdf: Float64Array, p: number, maxLag: number): number {
  const target = 2 * p;
  if (target + 2 > maxLag + 1) return p;
  let q = target;
  for (let j = target - 2; j <= target + 2; j++) if (nsdf[j] > nsdf[q]) q = j;
  const isPeak = nsdf[q] >= nsdf[q - 1] && nsdf[q] >= nsdf[q + 1];
  return isPeak && nsdf[q] > nsdf[p] + OCTAVE_MARGIN ? q : p;
}

const OCTAVE_MARGIN = 0.02;

function interpolatePeak(nsdf: Float64Array, p: number): McLeodPeak {
  const a = nsdf[p - 1];
  const b = nsdf[p];
  const c = nsdf[p + 1];
  const denom = a - 2 * b + c;
  const shift = denom === 0 ? 0 : (0.5 * (a - c)) / denom;
  return { lag: p + shift, clarity: Math.min(1, b - 0.25 * (a - c) * shift) };
}

/** Frames of pitch, clarity and level for a mono take at any sample rate. Deterministic. */
export function trackPitch(pcm: Float32Array, sampleRate: number, options: PitchOptions = {}): PitchFrame[] {
  const { hopMs = 10, frameSize = 1024, minHz = 65, maxHz = 1100, k = 0.9 } = options;
  const x16 = resampleTo16k(pcm, sampleRate);
  const w = frameSize >> 1;
  const minLag = Math.max(2, Math.floor(ANALYSIS_RATE / maxHz));
  const maxLag = Math.min(w - 2, Math.ceil(ANALYSIS_RATE / minHz));
  const pad = frameSize; // zero padding so frames at the edges read silence, not garbage
  const x = new Float32Array(x16.length + 2 * pad);
  x.set(x16, pad);
  const sq = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) sq[i + 1] = sq[i] + x[i] * x[i];
  const hop = Math.max(1, Math.round((hopMs / 1000) * ANALYSIS_RATE));
  const rmsHalf = Math.round(0.0125 * ANALYSIS_RATE);
  const nsdf = new Float64Array(maxLag + 3);
  const frames: PitchFrame[] = [];
  const count = Math.floor(x16.length / hop) + 1;
  for (let i = 0; i < count; i++) {
    const centre = i * hop + pad;
    const a = Math.max(0, centre - rmsHalf);
    const b = Math.min(x.length, centre + rmsHalf);
    const rms = Math.sqrt(Math.max(0, sq[b] - sq[a]) / (b - a));
    const t = (i * hop) / ANALYSIS_RATE;
    if (rms < 1e-4) {
      frames.push({ t, hz: null, clarity: 0, rms });
      continue;
    }
    const peak = mcleodFrame(x, sq, centre - (frameSize >> 1), w, minLag, maxLag, k, nsdf);
    frames.push(peak ? { t, hz: ANALYSIS_RATE / peak.lag, clarity: peak.clarity, rms } : { t, hz: null, clarity: 0, rms });
  }
  return frames;
}
