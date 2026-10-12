// SPDX-License-Identifier: Apache-2.0
export type Tempo = { bpm: number | null; confidence: number; locked: boolean };
export const ONSET_HZ = 200;

/** Eight seconds of 5 ms energy rises. Autocorrelation chooses the period; peak pairs refine it. */
export function tempoOf(onsets: Float32Array): Tempo {
  const n = onsets.length;
  if (n < ONSET_HZ * 3) return { bpm: null, confidence: 0, locked: false };
  const smooth = new Float32Array(n);
  let energy = 0;
  for (let i = 1; i < n - 1; i++) { smooth[i] = onsets[i - 1]! * 0.25 + onsets[i]! * 0.5 + onsets[i + 1]! * 0.25; energy += smooth[i]! ** 2; }
  if (energy < 1e-10) return { bpm: null, confidence: 0, locked: false };
  let best = 0, lag = 0;
  const scores = new Float64Array(202);
  for (let k = 60; k <= 200; k++) {
    let dot = 0, a = 0, b = 0;
    for (let i = k; i < n; i++) { dot += smooth[i]! * smooth[i - k]!; a += smooth[i]! ** 2; b += smooth[i - k]! ** 2; }
    const score = a * b > 0 ? dot / Math.sqrt(a * b) : 0;
    scores[k] = score;
    // Prefer the faster metrical candidate if multiples have nearly equal evidence.
    if (score > best + 0.015) { best = score; lag = k; }
  }
  if (best < 0.25 || !lag) return { bpm: null, confidence: best, locked: false };
  // Fractional beat periods spread a peak across bins; their double can align with a bin
  // better. Choose the first strong local peak rather than an incidental half-time alias.
  for (let k = 60; k <= lag; k++) if (scores[k]! >= best * 0.85 && scores[k]! >= (scores[k - 1] ?? 0) && scores[k]! >= (scores[k + 1] ?? 0)) { lag = k; best = scores[k]!; break; }
  const offset = Math.max(-0.5, Math.min(0.5, (scores[lag - 1]! - scores[lag + 1]!) / (2 * (scores[lag - 1]! - 2 * best + scores[lag + 1]!) || 1)));
  let period = lag + offset;
  const peak = Math.max(...onsets), hits: number[] = [];
  for (let i = 1; i < n - 1; i++) if (onsets[i]! >= peak * 0.3 && onsets[i]! > onsets[i - 1]! && onsets[i]! >= onsets[i + 1]!) hits.push(i);
  let sum = 0, count = 0;
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++) {
    const distance = hits[j]! - hits[i]!, beats = Math.round(distance / period);
    if (beats > 0 && Math.abs(distance - beats * period) < 2.5) { sum += distance / beats; count++; }
  }
  if (count >= 4) period = sum / count;
  return { bpm: 60 * ONSET_HZ / period, confidence: best, locked: false };
}
