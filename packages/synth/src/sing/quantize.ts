// Seconds → beats, and grid quantising that keeps the raw timing. Notes are never merged because
// two of them round to the same grid point: the later one is nudged on to keep order and length.
import { SCALE_STEPS } from "./key.ts";

/** Beats are kept on the song's 1/960 grid (see schema/common.ts). */
const TICKS = 960;
export const roundBeat = (beat: number) => Math.round(beat * TICKS) / TICKS;

export interface BeatClock {
  bpm: number;
  /** Song beat at which second 0 of the take falls (e.g. a count-in of one bar is −4 + the region start). */
  originBeat?: number;
}

/** A time in the take → a song position in beats (constant tempo; a tempo map is the caller's job). */
export function secondsToBeats(seconds: number, clock: BeatClock): number {
  return (clock.originBeat ?? 0) + (seconds * clock.bpm) / 60;
}

/** Move `raw` toward its nearest grid line by `strength` (0 = untouched, 1 = on the grid). */
export function gridQuantize(raw: number, grid: number, strength: number): number {
  const target = Math.round(raw / grid) * grid;
  return raw + strength * (target - raw);
}

export interface RawSpan {
  start: number;
  end: number;
}

export interface QuantizedSpan {
  start: number;
  duration: number;
}

/**
 * Quantise notes (beats, sorted by start). Starts and ends are each pulled toward the grid by
 * `strength`; the caller keeps the raw spans. Guarantees: order is preserved, every duration is at
 * least `minDuration`, and a note never runs into the next one.
 */
export function quantizeSpans(spans: readonly RawSpan[], grid: number, strength: number, minDuration = grid / 2): QuantizedSpan[] {
  const starts: number[] = [];
  const ends: number[] = [];
  for (const span of spans) {
    let start = Math.max(0, gridQuantize(span.start, grid, strength));
    // Two notes that round to one grid point stay two notes: the later one moves on.
    if (starts.length > 0) start = Math.max(start, starts[starts.length - 1] + minDuration);
    starts.push(start);
    ends.push(gridQuantize(span.end, grid, strength));
  }
  return starts.map((start, i) => {
    const room = i + 1 < starts.length ? starts[i + 1] - start : Infinity;
    const duration = Math.min(room, Math.max(minDuration, ends[i] - start));
    return { start: roundBeat(start), duration: Math.max(1 / TICKS, roundBeat(duration)) };
  });
}

export interface ScaleSpec {
  /** 0..11, C = 0. */
  tonic: number;
  mode: "major" | "minor";
}

/** Move a MIDI pitch to the nearest note of the scale (ties go down). Separate from tuning. */
export function snapToScale(pitch: number, scale: ScaleSpec): number {
  const steps: readonly number[] = SCALE_STEPS[scale.mode];
  let best = pitch;
  let bestDistance = Infinity;
  for (let candidate = pitch - 6; candidate <= pitch + 6; candidate++) {
    if (!steps.includes((((candidate - scale.tonic) % 12) + 12) % 12)) continue;
    const distance = Math.abs(candidate - pitch);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}
