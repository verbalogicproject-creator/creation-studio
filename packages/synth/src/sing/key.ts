// Key finding: Krumhansl-Kessler profiles correlated with pitch-class DURATIONS (not note counts),
// so a run of short repeated syllables cannot outvote a long held tonic.

export const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88] as const;
export const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] as const;

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export interface KeyScore {
  /** 0..11, C = 0. */
  tonic: number;
  mode: "major" | "minor";
  /** "C major", "A minor". */
  name: string;
  /** Pearson correlation with the profile, −1..1. */
  score: number;
}

export interface KeyResult {
  best: KeyScore;
  /** The next two best keys (often the relative or dominant key: show them when close). */
  alternatives: KeyScore[];
}

function correlation(a: readonly number[], b: readonly number[]): number {
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Score all 24 keys for notes given as MIDI pitch and duration (any unit). Returns null when empty. */
export function detectKey(notes: readonly { pitch: number; duration: number }[]): KeyResult | null {
  const hist = new Array<number>(12).fill(0);
  for (const n of notes) hist[((Math.round(n.pitch) % 12) + 12) % 12] += Math.max(0, n.duration);
  if (hist.every((v) => v === 0)) return null;
  const scores: KeyScore[] = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = Array.from({ length: 12 }, (_, i) => hist[(tonic + i) % 12]);
    scores.push({ tonic, mode: "major", name: `${NAMES[tonic]} major`, score: correlation(rotated, KK_MAJOR) });
    scores.push({ tonic, mode: "minor", name: `${NAMES[tonic]} minor`, score: correlation(rotated, KK_MINOR) });
  }
  scores.sort((a, b) => b.score - a.score || a.tonic - b.tonic);
  return { best: scores[0], alternatives: scores.slice(1, 3) };
}

/** Semitone offsets of the scale degrees, for scale snapping. */
export const SCALE_STEPS = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] } as const;
