// Inline automation maths. Clip time wraps on the PATTERN, just like blockClock; shape time never rescales it.
import { curveAt, type Command, type Shape, type ShapePoint } from "@creation-studio/synth";
import { freehandToPoints, replaceSpan, insertPoint, movePoint, deletePoint, setCurve, setTension, type Sample } from "./shapes.ts";

export type ClipClock = { offset: number; length: number; patternLength: number; ppb: number };
export const phase = (beat: number, length: number): number => ((beat % length) + length) % length;
export const localBeat = (x: number, c: ClipClock): number => phase(Math.max(0, Math.min(c.length, x / c.ppb)) + c.offset, c.patternLength);
export const valueAtY = (y: number, height: number): number => Math.max(0, Math.min(1, 1 - y / height));

/** Visible instances carry the SOURCE index, so editing any repeat edits all its copies. */
export function visiblePoints(points: readonly ShapePoint[], c: ClipClock, window: { left: number; right: number } = { left: 0, right: c.length * c.ppb }): { index: number; x: number; value: number; cycle: number }[] {
  const out: ReturnType<typeof visiblePoints> = [];
  const left = Math.max(0, window.left / c.ppb), right = Math.min(c.length, window.right / c.ppb);
  for (let cycle = Math.floor((c.offset + left) / c.patternLength) - 1; cycle <= Math.ceil((c.offset + right) / c.patternLength); cycle++) {
    points.forEach((p, index) => {
      if (p.beat > c.patternLength) return;
      const beat = cycle * c.patternLength + p.beat - c.offset;
      if (beat >= left && beat <= right) out.push({ index, x: beat * c.ppb, value: p.value, cycle });
    });
  }
  return out;
}
export type ClipHit = { kind: "point" | "segment"; index: number; cycle: number };
export function hitClip(points: readonly ShapePoint[], x: number, y: number, height: number, c: ClipClock, radius = 6): ClipHit | undefined {
  let best: ClipHit | undefined, distance = radius;
  for (const p of visiblePoints(points, c, { left: x - radius, right: x + radius })) {
    const d = Math.hypot(p.x - x, (1 - p.value) * height - y);
    if (d <= distance) { best = { kind: "point", index: p.index, cycle: p.cycle }; distance = d; }
  }
  if (best) return best;
  const beat = localBeat(x, c);
  const index = points.findLastIndex((p) => p.beat <= beat);
  if (index >= 0 && index < points.length - 1 && Math.abs((1 - curveAt(points, beat, c.patternLength, false)) * height - y) <= radius) {
    return { kind: "segment", index, cycle: Math.floor((x / c.ppb + c.offset) / c.patternLength) };
  }
  return undefined;
}

/** Samples use UNWRAPPED local beats. Split at seams before simplifying, preserving the stroke's order on repeats. */
export function strokePoints(old: readonly ShapePoint[], samples: readonly Sample[], length: number, grid?: number): ShapePoint[] {
  if (!samples.length) return [...old];
  let points = [...old];
  const runs: Sample[][] = [];
  let lastCycle: number | undefined;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!;
    const cuts = [a.beat, b.beat];
    for (let at = (Math.floor(Math.min(a.beat, b.beat) / length) + 1) * length; at < Math.max(a.beat, b.beat); at += length) cuts.push(at);
    cuts.sort((x, y) => a.beat <= b.beat ? x - y : y - x);
    for (let k = 1; k < cuts.length; k++) {
      const left = cuts[k - 1]!, right = cuts[k]!, cycle = Math.floor((left + right) / 2 / length);
      const at = (beat: number): Sample => ({ beat: beat - cycle * length, value: a.value + (b.value - a.value) * (a.beat === b.beat ? 1 : (beat - a.beat) / (b.beat - a.beat)) });
      if (lastCycle !== cycle || !runs.length) runs.push([at(left)]);
      runs.at(-1)!.push(at(right)); lastCycle = cycle;
    }
  }
  if (!runs.length) runs.push([{ ...samples[0]!, beat: phase(samples[0]!.beat, length) }]);
  for (const part of runs) {
    const fresh = freehandToPoints(part, { lengthBeats: length, snapEnds: false });
    if (!fresh.length) continue;
    let start = fresh[0]!.beat, end = fresh.at(-1)!.beat;
    let drawn = fresh;
    if (grid && grid > 0) {
      start = Math.floor((start + 1e-9) / grid) * grid;
      end = Math.min(length, (Math.floor((end + 1e-9) / grid) + 1) * grid);
      drawn = [];
      for (let b = start; b < end - 1e-9; b += grid) drawn.push({ beat: b, value: curveAt(fresh, b, length, false), curve: "hold", tension: 0 });
      // The cell ends at the untouched curve; a full pass holds the final step to the seam.
      drawn.push({ beat: end, value: end < length ? curveAt(points, end, length, false) : drawn.at(-1)!.value, curve: "hold", tension: 0 });
    }
    points = replaceSpan(points, drawn, start, end, { length, loop: false });
  }
  return points;
}

export type PointEdit =
  | { kind: "add"; beat: number; value: number }
  | { kind: "move"; index: number; beat: number; value: number }
  | { kind: "delete"; index: number }
  | { kind: "curve"; index: number; curve: ShapePoint["curve"]; tension?: number }
  | { kind: "tension"; index: number; tension: number };
export function editPoints(points: readonly ShapePoint[], edit: PointEdit, length: number, grid: number): ShapePoint[] {
  const opts = { length, grid };
  switch (edit.kind) {
    case "add": return insertPoint(points, edit.beat, edit.value, (b) => curveAt(points, b, length, false), opts).points;
    case "move": return movePoint(points, edit.index, edit.beat, edit.value, opts);
    case "delete": return deletePoint(points, edit.index);
    case "curve": return setTension(setCurve(points, edit.index, edit.curve), edit.index, edit.tension ?? 0);
    case "tension": return setTension(points, edit.index, edit.tension);
  }
}
/** The only song write for a completed gesture. Other layers and z remain intact. */
export function clipEnvelope(shape: Shape, layer: string, points: ShapePoint[]): Command[] {
  if (!shape.layers.some((l) => l.id === layer)) return [];
  const lengthBeats = points.reduce((length, p) => Math.max(length, p.beat), shape.lengthBeats);
  return [{ op: "update", coll: "shapes", id: shape.id, patch: { ...(lengthBeats > shape.lengthBeats ? { lengthBeats } : {}), layers: shape.layers.map((l) => l.id === layer ? { ...l, points } : l) } }];
}
