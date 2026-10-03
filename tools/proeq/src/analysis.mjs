export function fft(real, imag = new Float64Array(real.length)) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [real[i], real[j]] = [real[j], real[i]]; [imag[i], imag[j]] = [imag[j], imag[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = -2 * Math.PI / size, c = Math.cos(angle), s = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let wr = 1, wi = 0;
      for (let j = 0; j < size / 2; j++) {
        const a = start + j, b = a + size / 2;
        const tr = wr * real[b] - wi * imag[b], ti = wr * imag[b] + wi * real[b];
        real[b] = real[a] - tr; imag[b] = imag[a] - ti; real[a] += tr; imag[a] += ti;
        const next = wr * c - wi * s; wi = wr * s + wi * c; wr = next;
      }
    }
  }
  return { real, imag };
}

export function spectrum(left, right, mode = 0) {
  const n = left.length;
  const transform = (a, b, sign) => {
    const re = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (b ? (a[i] + sign * b[i]) * 0.5 : a[i]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    const { real, imag } = fft(re), power = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) power[i] = (real[i] ** 2 + imag[i] ** 2) * 16 / (n * n);
    return power;
  };
  const a = transform(left, mode === 0 ? null : right, mode === 1 ? 1 : -1);
  const b = mode === 0 ? transform(right, null, 1) : null;
  return Float32Array.from(a, (x, i) => 10 * Math.log10(Math.max(1e-12, b ? (x + b[i]) * 0.5 : x)));
}

export function waveformPeaks(channels, count = 1600) {
  const n = channels[0].length, peaks = new Float32Array(count);
  for (let p = 0; p < count; p++) {
    const from = Math.floor(p * n / count), end = Math.floor((p + 1) * n / count);
    let max = 0;
    for (let i = from; i < end; i++) for (const c of channels) max = Math.max(max, Math.abs(c[i]));
    peaks[p] = max;
  }
  return peaks;
}

export function testSignal(kind, sr = 48000, seconds = 12) {
  const n = Math.round(sr * seconds), left = new Float32Array(n), right = new Float32Array(n);
  let seed = 78231, b0 = 0, b1 = 0, b2 = 0, phase = 0;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    let l;
    if (kind === "pink") { b0 = .99765 * b0 + white * .099046; b1 = .963 * b1 + white * .2965164; b2 = .57 * b2 + white * 1.0526913; l = .07 * (b0 + b1 + b2 + white * .1848); }
    else if (kind === "sweep") { const hz = 20 * (Math.min(20000, sr * .45) / 20) ** (i / n); phase += 2 * Math.PI * hz / sr; l = .2 * Math.sin(phase); }
    else if (kind === "impulse") l = i % sr === 0 ? .5 : 0;
    else l = .2 * Math.sin(2 * Math.PI * 440 * i / sr);
    left[i] = l; right[i] = kind === "stereo" ? .2 * Math.sin(2 * Math.PI * 660 * i / sr) : l;
  }
  return [left, right];
}

export function levelMatch(preEnergy, postEnergy, frames) {
  if (!frames || preEnergy / frames < 1e-12 || postEnergy / frames < 1e-12) return null;
  return Math.min(12, Math.max(-12, 10 * Math.log10(preEnergy / postEnergy)));
}

export function encodeWav(left, right, sr) {
  const n = left.length, buffer = new ArrayBuffer(44 + n * 8), view = new DataView(buffer);
  const str = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  str(0, "RIFF"); view.setUint32(4, 36 + n * 8, true); str(8, "WAVE"); str(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 3, true); view.setUint16(22, 2, true);
  view.setUint32(24, sr, true); view.setUint32(28, sr * 8, true); view.setUint16(32, 8, true); view.setUint16(34, 32, true);
  str(36, "data"); view.setUint32(40, n * 8, true);
  for (let i = 0; i < n; i++) { view.setFloat32(44 + i * 8, left[i], true); view.setFloat32(48 + i * 8, right[i], true); }
  return buffer;
}
