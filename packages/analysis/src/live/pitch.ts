// SPDX-License-Identifier: Apache-2.0
// Original permissive TypeScript implementation of YIN's cumulative difference estimator.
export type Pitch = { hz: number; note: string; midi: number; cents: number; confidence: number };
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Monophonic tuner. Silence and non-periodic input have no note. Scratch is caller-owned. */
export function yin(x: Float32Array, sampleRate: number, scratch = new Float64Array(x.length / 2)): Pitch | null {
  const n = Math.floor(x.length / 2), max = Math.min(n - 1, Math.ceil(sampleRate / 45));
  let energy = 0, mean = 0;
  for (const v of x) { energy += v * v; mean += v; }
  if (energy / x.length - (mean / x.length) ** 2 < 1e-8) return null; // -80 dBFS RMS
  scratch[0] = 1;
  let sum = 0, chosen = -1;
  for (let lag = 1; lag <= max; lag++) {
    let d = 0;
    for (let i = 0; i < n; i++) { const delta = x[i]! - x[i + lag]!; d += delta * delta; }
    sum += d;
    scratch[lag] = sum > 0 ? d * lag / sum : 1;
  }
  for (let lag = Math.max(2, Math.floor(sampleRate / 1500)); lag < max; lag++) {
    if (scratch[lag]! < 0.15) {
      while (lag < max && scratch[lag + 1]! < scratch[lag]!) lag++;
      chosen = lag; break;
    }
  }
  if (chosen < 0) return null;
  // Refine the raw difference, avoiding CMND's high-note interpolation bias.
  const difference = (lag: number) => { let d = 0; for (let i = 0; i < n; i++) { const v = x[i]! - x[i + lag]!; d += v * v; } return d; };
  const a = difference(chosen - 1), b = difference(chosen), c = difference(chosen + 1);
  const offset = Math.max(-1, Math.min(1, (a - c) / (2 * (a - 2 * b + c) || 1)));
  const hz = sampleRate / (chosen + offset), pitch = 69 + 12 * Math.log2(hz / 440), midi = Math.round(pitch);
  return { hz, midi, note: `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`, cents: 100 * (pitch - midi), confidence: Math.max(0, Math.min(1, 1 - scratch[chosen]!)) };
}
