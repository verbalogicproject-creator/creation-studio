// Tap tempo (task A13), pure: taps in, a tempo out.
export type TapOptions = {
  /** A gap longer than this ends the run of taps; only the taps after it count (default 2000 ms). */
  resetMs?: number;
  /** How many of the latest taps are looked at (default 8). */
  window?: number;
  /** Fewest taps for an answer (default 3, so 2 intervals). */
  minTaps?: number;
  minBpm?: number;
  maxBpm?: number;
};

/**
 * The tempo of a series of tap times (ms, any clock, in order), or undefined when there is no answer yet: fewer than `minTaps` taps since
 * the last gap of more than `resetMs`, or a tempo outside 40 to 240 BPM. The estimate is the median of all pairwise intervals of the latest
 * taps (Theil-Sen): jitter averages out and one wild tap is ignored. The result is rounded to 0.1 BPM.
 */
export function tapTempo(times: readonly number[], o: TapOptions = {}): number | undefined {
  const reset = o.resetMs ?? 2000, window = o.window ?? 8, minTaps = o.minTaps ?? 3, lo = o.minBpm ?? 40, hi = o.maxBpm ?? 240;
  let from = times.length - 1;
  while (from > 0 && times[from]! - times[from - 1]! <= reset) from--;
  const run = times.slice(Math.max(from, times.length - window));
  if (times.length - from < minTaps) return undefined;
  // Theil-Sen: the median of (t[j] - t[i]) / (j - i) over every pair. Spans of several beats average the jitter of single taps out, and the
  // median ignores a wild one.
  const slopes: number[] = [];
  for (let i = 0; i < run.length; i++) for (let j = i + 1; j < run.length; j++) slopes.push((run[j]! - run[i]!) / (j - i));
  slopes.sort((a, b) => a - b);
  const mid = slopes.length >> 1, median = slopes.length % 2 ? slopes[mid]! : (slopes[mid - 1]! + slopes[mid]!) / 2;
  if (!(median > 0)) return undefined;
  const bpm = 60000 / median;
  return bpm >= lo && bpm <= hi ? Math.round(bpm * 10) / 10 : undefined;
}
