// The modulation recorder's pure part (Phase 6): a touched control's motion, sampled against the song's beats, becomes a shape.
//
// `recordedRide` takes the samples (the control's value at the audible beat, as `host/record.ts` stamps notes), and returns the points of one shape layer,
// the shape's length and where on the song it starts: put them in a shape with clock `{ kind: "blocks" }`, an automation pattern of that length, and a
// block at `start`; then a cable shape -> that control (mode set). Pure; no DOM.
//
// The simplifier is the page's (`apps/web/src/pages/Synth/shapes.ts` `simplify` and `freehandToPoints`: Ramer-Douglas-Peucker on the value axis, the fewest
// points whose straight lines stay within a tolerance of every sample, raised until at most `maxPoints` remain). It lives here too so the recorder does
// not depend on the page; the page can import these instead of its copy.
import type { ShapePoint } from "./schema/bay.ts";

export type RideSample = { /** Song beat (playback beats, as heard). */ beat: number; /** The control's value, unit space. */ value: number };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** Ramer-Douglas-Peucker on the VALUE axis: the points kept are the fewest for which the straight lines between them stay within `tol` of every sample. */
export function simplifyRide(samples: readonly RideSample[], tol: number): RideSample[] {
  if (samples.length <= 2) return samples.map((s) => ({ ...s }));
  const keep = new Array<boolean>(samples.length).fill(false);
  keep[0] = keep[samples.length - 1] = true;
  const stack: [number, number][] = [[0, samples.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const A = samples[a]!, B = samples[b]!;
    let worst = -1, at = -1;
    for (let k = a + 1; k < b; k++) {
      const S = samples[k]!;
      const t = B.beat === A.beat ? 0 : (S.beat - A.beat) / (B.beat - A.beat);
      const d = Math.abs(S.value - (A.value + (B.value - A.value) * t));
      if (d > worst) (worst = d), (at = k);
    }
    if (worst > tol && at > 0) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
  return samples.filter((_, k) => keep[k]).map((s) => ({ ...s }));
}

export type RideOptions = {
  /** Where the shape starts and ends are snapped to this grid, in beats: the start down, the end up (default 0.25, a 1/16). */
  grid?: number;
  /** The simplifier's tolerance as a share of the height (default 0.02, as the page's freehand). */
  tolerance?: number;
  /** At most this many points (default 64: the tolerance is raised until they fit). */
  maxPoints?: number;
  /** The shortest shape in beats (default one grid step), so a tap is still a block. */
  minLength?: number;
};

export type Ride = {
  /** The shape layer's points: beats from the shape's start (0 to `lengthBeats`), value 0..1, every segment straight. The first point is at 0 and the last at `lengthBeats` (the first and last values held to the ends). */
  points: ShapePoint[];
  /** The shape's length in beats (and the automation pattern's, and the block's). */
  lengthBeats: number;
  /** The song beat the shape starts at (the block's `start`). */
  start: number;
};

/**
 * One recorded ride as a shape: sorted by beat (the later of two samples at one beat wins), the span snapped out to the grid, simplified, and anchored to
 * both ends of the span with the first and last value so the line reads exactly as the finger moved it. undefined when there are no samples.
 */
export function recordedRide(samples: readonly RideSample[], o: RideOptions = {}): Ride | undefined {
  const grid = o.grid !== undefined && o.grid > 0 ? o.grid : 0.25;
  const clean = samples
    .filter((s) => Number.isFinite(s.beat) && Number.isFinite(s.value))
    .map((s, i) => ({ s: { beat: s.beat, value: clamp01(s.value) }, i }))
    .sort((a, b) => a.s.beat - b.s.beat || a.i - b.i)
    .map((x) => x.s);
  const merged: RideSample[] = [];
  for (const s of clean) {
    const last = merged.at(-1);
    if (last !== undefined && Math.abs(last.beat - s.beat) < 1e-9) merged[merged.length - 1] = s;
    else merged.push(s);
  }
  if (merged.length === 0) return undefined;
  const first = merged[0]!, last = merged.at(-1)!;
  const start = Math.max(0, Math.floor(first.beat / grid + 1e-9) * grid);
  const minLength = Math.max(grid, o.minLength ?? grid);
  const end = Math.max(start + minLength, Math.ceil(last.beat / grid - 1e-9) * grid);
  const lengthBeats = round(end - start);
  const rel = merged.map((s) => ({ beat: Math.min(lengthBeats, Math.max(0, s.beat - start)), value: s.value }));
  // Anchor both ends: the line holds the first value from the start of the span and the last value to its end.
  if (rel[0]!.beat > 1e-9) rel.unshift({ beat: 0, value: rel[0]!.value });
  if (rel.at(-1)!.beat < lengthBeats - 1e-9) rel.push({ beat: lengthBeats, value: rel.at(-1)!.value });
  const max = o.maxPoints ?? 64;
  let tol = o.tolerance ?? 0.02;
  let kept = simplifyRide(rel, tol);
  while (kept.length > max) { tol *= 1.5; kept = simplifyRide(rel, tol); }
  return { points: kept.map((s) => ({ beat: round(s.beat), value: round(s.value), curve: "linear", tension: 0 })), lengthBeats, start: round(start) };
}
