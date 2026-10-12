// The analysis feed's spectrum (T22, DK2 C; `docs/design/workspace-spec.md` §4): one tap per watched unit, computed in the render
// Worker (never on the main thread) and read by the page in step with what the listener hears. It feeds the meters, the Pro EQ and
// Pro Filter backdrops and, later, the 3D history: one feed, many readers.
//
// A tap collects the unit's output (left and right averaged), and every HOP frames takes a 2048-point FFT under a Hann window. The
// power is summed into BANDS log-spaced bands from 20 Hz to 20 kHz and given in dB relative to a full-scale sine (0 dB): a band
// holds the total power of its bins (a sine reads 0 dB in its band whatever the band's width), and a band narrower than a bin takes
// the bin it falls in, so the low bands are not left empty (neighbouring low bands then share a bin).
export const SPECTRUM = { SIZE: 2048, HOP: 1024, BANDS: 128, LOW_HZ: 20, HIGH_HZ: 20000, FLOOR_DB: -140 } as const;

/** The centre frequency of band `i` (log-spaced, Hz). */
export const bandHz = (i: number, bands: number = SPECTRUM.BANDS) => SPECTRUM.LOW_HZ * (SPECTRUM.HIGH_HZ / SPECTRUM.LOW_HZ) ** ((i + 0.5) / bands);

/** In-place radix-2 FFT of `re` + i `im` (length a power of two), with precomputed twiddles. */
function fftInPlace(re: Float32Array, im: Float32Array, cos: Float32Array, sin: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const tr = re[i]!; re[i] = re[j]!; re[j] = tr; const ti = im[i]!; im[i] = im[j]!; im[j] = ti; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const step = n / len, half = len >> 1;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step]!, wi = -sin[k * step]!;
        const a = i + k, b = a + half;
        const xr = re[b]! * wr - im[b]! * wi, xi = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi;
        re[a] = re[a]! + xr; im[a] = im[a]! + xi;
      }
    }
  }
}

export class SpectrumTap {
  private readonly ring = new Float32Array(SPECTRUM.SIZE);
  private at = 0;
  private sinceHop = 0;
  private filled = 0;
  private readonly re = new Float32Array(SPECTRUM.SIZE);
  private readonly im = new Float32Array(SPECTRUM.SIZE);
  private readonly window = Float32Array.from({ length: SPECTRUM.SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SPECTRUM.SIZE));
  private readonly cos = Float32Array.from({ length: SPECTRUM.SIZE / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / SPECTRUM.SIZE));
  private readonly sin = Float32Array.from({ length: SPECTRUM.SIZE / 2 }, (_, k) => Math.sin((2 * Math.PI * k) / SPECTRUM.SIZE));
  /** For each band, the bins [from, to) it averages. */
  private readonly edges: { from: number; to: number }[];
  /** A full-scale sine's total one-sided power under this window (Parseval): the 0 dB reference. */
  private readonly ref: number;

  constructor(readonly sampleRate: number) {
    const binHz = sampleRate / SPECTRUM.SIZE, top = SPECTRUM.SIZE / 2;
    this.edges = Array.from({ length: SPECTRUM.BANDS }, (_, i) => {
      const lo = SPECTRUM.LOW_HZ * (SPECTRUM.HIGH_HZ / SPECTRUM.LOW_HZ) ** (i / SPECTRUM.BANDS), hi = SPECTRUM.LOW_HZ * (SPECTRUM.HIGH_HZ / SPECTRUM.LOW_HZ) ** ((i + 1) / SPECTRUM.BANDS);
      const from = Math.min(top - 1, Math.max(1, Math.floor(lo / binHz))), to = Math.min(top, Math.max(from + 1, Math.ceil(hi / binHz)));
      return { from, to };
    });
    const w2 = this.window.reduce((a, b) => a + b * b, 0);
    this.ref = (SPECTRUM.SIZE * w2) / 4;
  }

  /**
   * Feed `n` frames of the unit's output; returns the band levels (dB) each time a hop completes (at most once per call when the call is
   * no longer than a hop, as the engine's 128-frame blocks are), else undefined. `out` is reused: copy it to keep it.
   */
  push(l: Float32Array, r: Float32Array | undefined, n: number, out: Float32Array): Float32Array | undefined {
    let ready = false;
    for (let k = 0; k < n; k++) {
      this.ring[this.at] = r ? (l[k]! + r[k]!) * 0.5 : l[k]!;
      this.at = (this.at + 1) & (SPECTRUM.SIZE - 1);
      if (this.filled < SPECTRUM.SIZE) this.filled++;
      if (++this.sinceHop >= SPECTRUM.HOP) { this.sinceHop = 0; if (this.filled === SPECTRUM.SIZE) { this.analyse(out); ready = true; } }
    }
    return ready ? out : undefined;
  }

  /** One complete window, used by off-render-thread PCM readers. Same FFT, calibration and unsmoothed bands as T22. */
  analyseWindow(l: Float32Array, r: Float32Array, out: Float32Array) {
    for (let i = 0; i < SPECTRUM.SIZE; i++) this.ring[i] = (l[i]! + r[i]!) * 0.5;
    this.at = 0;
    this.analyse(out);
  }

  private analyse(out: Float32Array) {
    const { re, im, ring, window } = this;
    for (let i = 0; i < SPECTRUM.SIZE; i++) { re[i] = ring[(this.at + i) & (SPECTRUM.SIZE - 1)]! * window[i]!; im[i] = 0; }
    fftInPlace(re, im, this.cos, this.sin);
    for (let b = 0; b < SPECTRUM.BANDS; b++) {
      const { from, to } = this.edges[b]!;
      let p = 0;
      for (let k = from; k < to; k++) p += re[k]! * re[k]! + im[k]! * im[k]!;
      out[b] = Math.max(SPECTRUM.FLOOR_DB, 10 * Math.log10(Math.max(1e-30, p / this.ref)));
    }
  }
}
