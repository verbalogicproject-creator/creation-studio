// SPDX-License-Identifier: Apache-2.0
// BS.1770 K weighting and EBU R128 windows/gates, mono or stereo. No dependencies or DOM.
type Coeff = { b0: number; b1: number; b2: number; a1: number; a2: number };
class Biquad {
  private s1 = 0;
  private s2 = 0;
  constructor(private c: Coeff) {}
  push(x: number): number {
    const { b0, b1, b2, a1, a2 } = this.c, y = b0 * x + this.s1;
    this.s1 = b1 * x - a1 * y + this.s2; this.s2 = b2 * x - a2 * y;
    return y;
  }
}
export function kCoefficients(sr: number): [Coeff, Coeff] {
  const k = Math.tan(Math.PI * 1681.974450955533 / sr), q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, a = 1 + k / q + k * k;
  const shelf = { b0: (vh + vb * k / q + k * k) / a, b1: 2 * (k * k - vh) / a, b2: (vh - vb * k / q + k * k) / a, a1: 2 * (k * k - 1) / a, a2: (1 - k / q + k * k) / a };
  const h = Math.tan(Math.PI * 38.13547087602444 / sr), qa = 0.5003270373238773, d = 1 + h / qa + h * h;
  return [shelf, { b0: 1, b1: -2, b2: 1, a1: 2 * (h * h - 1) / d, a2: (1 - h / qa + h * h) / d }];
}
export const lufsOf = (power: number): number | null => power > 1e-12 ? -0.691 + 10 * Math.log10(power) : null;
export type Loudness = { momentaryLufs: number | null; shortTermLufs: number | null; integratedLufs: number | null };

export class LoudnessMeter {
  private filters: Biquad[][];
  private ring: Float64Array;
  private at = 0;
  private frames = 0;
  private momentary = 0;
  private shortTerm = 0;
  private hop: number;
  private mSize: number;
  private counts = new Float64Array(2000);
  private sums = new Float64Array(2000);
  private integrated: number | null = null;
  constructor(readonly sampleRate: number) {
    this.filters = [0, 1].map(() => kCoefficients(sampleRate).map((c) => new Biquad(c)));
    this.ring = new Float64Array(Math.round(3 * sampleRate));
    this.mSize = Math.round(0.4 * sampleRate); this.hop = Math.round(0.1 * sampleRate);
  }
  push(left: number, right?: number) {
    const l = this.filters[0]![1]!.push(this.filters[0]![0]!.push(left));
    const r = right === undefined ? 0 : this.filters[1]![1]!.push(this.filters[1]![0]!.push(right)), power = l * l + r * r;
    const oldM = this.ring[(this.at - this.mSize + this.ring.length) % this.ring.length]!;
    this.momentary += power - (this.frames >= this.mSize ? oldM : 0);
    this.shortTerm += power - this.ring[this.at]!;
    this.ring[this.at] = power; this.at = (this.at + 1) % this.ring.length; this.frames++;
    if (this.frames >= this.mSize && this.frames % this.hop === 0) {
      const e = Math.max(0, this.momentary / this.mSize), lu = lufsOf(e);
      if (lu !== null && lu >= -70) {
        const bin = Math.min(1999, Math.max(0, Math.floor((lu + 100) * 10)));
        this.counts[bin]++; this.sums[bin] += e;
      }
      let sum = 0, count = 0;
      for (let b = 0; b < this.counts.length; b++) { sum += this.sums[b]!; count += this.counts[b]!; }
      const relative = count ? (lufsOf(sum / count) ?? -70) - 10 : -70;
      sum = 0; count = 0;
      for (let b = Math.max(300, Math.ceil((relative + 100) * 10)); b < this.counts.length; b++) { sum += this.sums[b]!; count += this.counts[b]!; }
      this.integrated = count ? lufsOf(sum / count) : null;
    }
  }
  read(): Loudness {
    return { momentaryLufs: this.frames >= this.mSize ? lufsOf(Math.max(0, this.momentary / this.mSize)) : null, shortTermLufs: this.frames >= this.ring.length ? lufsOf(Math.max(0, this.shortTerm / this.ring.length)) : null, integratedLufs: this.integrated };
  }
}
