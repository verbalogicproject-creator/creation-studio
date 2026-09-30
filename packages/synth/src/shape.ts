// Reading a painted shape (schema/bay.ts): the one function the page (to draw and preview) and the
// engine (to modulate) both use, so a line looks exactly like it sounds. Pure; unit space in and out.
import type { Shape, ShapeLayer, ShapePoint } from "./schema/bay.ts";

/** Bend a 0..1 ramp: tension 0 is straight, +1 bows up (fast then slow), -1 bows down (slow then fast). */
export function bend(t: number, tension: number): number {
  if (tension === 0) return t;
  const k = 1 + 3 * Math.abs(tension); // exponent 1..4
  return tension > 0 ? 1 - (1 - t) ** k : t ** k;
}

/** The segment shape between two points, by the first point's curve. */
function segment(a: ShapePoint, b: ShapePoint, t: number): number {
  if (a.curve === "hold") return a.value;
  const u = a.curve === "exponential" ? t * t : a.curve === "logarithmic" ? 1 - (1 - t) * (1 - t) : a.curve === "equal-power" ? Math.sin((t * Math.PI) / 2) : t;
  return a.value + (b.value - a.value) * bend(u, a.tension);
}

/**
 * The value of a curve at `beat` (beats from the shape's start), 0..1. Points are read in beat order.
 * Before the first point the curve holds the first value; after the last it holds the last, unless
 * `loop` is on and the shape has a length: then the last point joins the first across the end.
 * An empty curve reads 0.
 */
export function curveAt(points: readonly ShapePoint[], beat: number, lengthBeats: number, loop: boolean): number {
  const n = points.length;
  if (n === 0) return 0;
  const pts = n > 1 && points.some((p, i) => i > 0 && p.beat < points[i - 1]!.beat) ? [...points].sort((x, y) => x.beat - y.beat) : points;
  let b = beat;
  if (loop && lengthBeats > 0) b = ((beat % lengthBeats) + lengthBeats) % lengthBeats;
  const first = pts[0]!, last = pts[n - 1]!;
  if (b < first.beat) {
    if (!loop || n === 1) return first.value;
    // The wrap segment: from the last point (in the previous cycle) to the first.
    const span = first.beat + (lengthBeats - last.beat);
    return span <= 0 ? first.value : segment(last, first, (b + (lengthBeats - last.beat)) / span);
  }
  if (b >= last.beat) {
    if (!loop || n === 1) return last.value;
    const span = first.beat + (lengthBeats - last.beat);
    return span <= 0 ? last.value : segment(last, first, (b - last.beat) / span);
  }
  // Binary search for the segment that holds b.
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid]!.beat <= b) lo = mid; else hi = mid; }
  const a = pts[lo]!, c = pts[hi]!;
  const span = c.beat - a.beat;
  return span <= 0 ? c.value : segment(a, c, (b - a.beat) / span);
}

/**
 * A layer's value on one axis at a position on the shape's own clock (beats since the shape started:
 * the song position minus `clock.start` for a song clock, the beats since the note-on for a note clock).
 * A looping song shape repeats; a `once` shape and a note shape hold their ends. Undefined when the
 * layer is muted or the axis is not painted.
 */
export function layerValue(shape: Shape, layer: ShapeLayer, axis: "y" | "z", clockBeat: number): number | undefined {
  if (layer.muted) return undefined;
  const points = axis === "z" ? layer.z : layer.points;
  if (!points) return undefined;
  const loop = shape.clock.kind === "song" && shape.clock.mode === "loop";
  return Math.min(1, Math.max(0, curveAt(points, Math.max(0, clockBeat), shape.lengthBeats, loop)));
}
