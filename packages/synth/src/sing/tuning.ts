// Global tuning: singers are often a little flat (or sharp) as a whole. Estimating that offset
// from the confident, stable notes BEFORE rounding to semitones stops a −35 cent singer from
// landing half of the notes on the wrong side of a rounding boundary.
import type { NoteCandidate } from "./segment.ts";

type Tunable = Pick<NoteCandidate, "start" | "end" | "semitones" | "clarity" | "spreadCents">;

export interface TuningEstimate {
  /** Offset of the singer from A440 equal temperament, in cents (−50..50). Negative = flat. */
  cents: number;
  /** 0..1: how tightly the notes agree (length of the mean vector). Low means "no clear tuning". */
  confidence: number;
  /** Notes that took part. */
  used: number;
}

/** Signed distance to the nearest semitone, in cents (−50..50). */
export function centsFromSemitone(semitones: number): number {
  return (semitones - Math.round(semitones)) * 100;
}

/**
 * Circular weighted mean of every note's distance to its nearest semitone (a 100-cent circle, so
 * +49 and −49 are neighbours). Weights are duration × clarity, so long clear notes decide.
 */
export function estimateTuning(notes: readonly Tunable[]): TuningEstimate {
  const stable = notes.filter((n) => n.clarity >= 0.85 && n.spreadCents <= 40);
  const pool = stable.length >= 2 ? stable : notes;
  let x = 0;
  let y = 0;
  let total = 0;
  for (const n of pool) {
    const w = Math.max(0.001, n.end - n.start) * n.clarity;
    const angle = (2 * Math.PI * centsFromSemitone(n.semitones)) / 100;
    x += w * Math.cos(angle);
    y += w * Math.sin(angle);
    total += w;
  }
  if (total === 0) return { cents: 0, confidence: 0, used: 0 };
  return { cents: (Math.atan2(y, x) * 100) / (2 * Math.PI), confidence: Math.hypot(x, y) / total, used: pool.length };
}

export interface DriftEstimate {
  /** Cents per second, fitted on the residuals left after the global tuning. */
  slopeCentsPerSecond: number;
  /** Time (s) at which the drift correction is zero, so the global tuning stays the mean. */
  pivot: number;
}

/**
 * Optional slow drift (a singer going flat over a phrase): a duration-weighted straight line through
 * the residuals. The total correction is capped at ±`maxCents` so a deliberately falling phrase is
 * never flattened into a drone. Off by default in `transcribeSinging`.
 */
export function estimateDrift(notes: readonly Tunable[], tuningCents: number, maxCents = 40): DriftEstimate {
  const points = notes
    .filter((n) => n.clarity >= 0.85 && n.spreadCents <= 40)
    .map((n) => ({ t: (n.start + n.end) / 2, w: n.end - n.start, r: centsFromSemitone(n.semitones - tuningCents / 100) }));
  const wSum = points.reduce((s, p) => s + p.w, 0);
  if (points.length < 3 || wSum === 0) return { slopeCentsPerSecond: 0, pivot: 0 };
  const pivot = points.reduce((s, p) => s + p.w * p.t, 0) / wSum;
  const rMean = points.reduce((s, p) => s + p.w * p.r, 0) / wSum;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += p.w * (p.t - pivot) * (p.r - rMean);
    den += p.w * (p.t - pivot) ** 2;
  }
  let slope = den > 1e-9 ? num / den : 0;
  const span = Math.max(...points.map((p) => Math.abs(p.t - pivot)));
  if (span > 0 && Math.abs(slope) * span > maxCents) slope = (Math.sign(slope) * maxCents) / span;
  return { slopeCentsPerSecond: slope, pivot };
}

/** A note's pitch with the tuning offset (and optional drift) taken out, still continuous. */
export function correctSemitones(note: Pick<Tunable, "start" | "end" | "semitones">, tuningCents: number, drift?: DriftEstimate): number {
  const t = (note.start + note.end) / 2;
  const driftCents = drift ? drift.slopeCentsPerSecond * (t - drift.pivot) : 0;
  return note.semitones - (tuningCents + driftCents) / 100;
}
