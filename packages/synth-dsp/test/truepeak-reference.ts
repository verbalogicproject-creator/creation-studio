// Independent 8x, 64-tap-per-phase Blackman sinc reference. Its longer support
// and twice the interpolation density are intentionally unlike truepeak.lib.
export function reconstructedPeak(channels: Float32Array[]): number {
  const taps = 64;
  const kernels = Array.from({ length: 8 }, (_, p) => {
    const c = Array.from({ length: taps }, (_, k) => {
      const t = k - (taps - 1) / 2 + p / 8;
      return (Math.abs(t) < 1e-10 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t))
        * (0.42 - 0.5 * Math.cos(2 * Math.PI * k / (taps - 1)) + 0.08 * Math.cos(4 * Math.PI * k / (taps - 1)));
    });
    const sum = c.reduce((a, b) => a + b, 0);
    return c.map((v) => v / sum);
  });
  let peak = 0;
  for (const x of channels) {
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    for (let n = 0; n < x.length + taps; n++) for (const c of kernels) {
      let y = 0;
      for (let k = 0; k < taps; k++) y += (x[n - k] ?? 0) * c[k]!;
      peak = Math.max(peak, Math.abs(y));
    }
  }
  return peak;
}

