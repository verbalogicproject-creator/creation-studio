// A Wavetable LFO's painted one-cycle curve.  The song stores ordinary ShapePoint
// records; compilation is deliberately outside the sample loop.
import { curveAt } from "../shape.ts";
import type { ShapePoint } from "../schema/bay.ts";

export const LFO_SHAPE_TABLE_SIZE = 1024;
export type LfoShape = { points: ShapePoint[] };

const finitePoint = (v: unknown): v is ShapePoint => {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Partial<ShapePoint>;
  return typeof p.beat === "number" && Number.isFinite(p.beat) && p.beat >= 0 && p.beat <= 1
    && typeof p.value === "number" && Number.isFinite(p.value) && p.value >= 0 && p.value <= 1
    && (p.curve === undefined || ["linear", "exponential", "logarithmic", "equal-power", "hold"].includes(p.curve))
    && (p.tension === undefined || typeof p.tension === "number" && Number.isFinite(p.tension) && p.tension >= -1 && p.tension <= 1);
};

/** Tolerant reader for node data.  Invalid/missing drawings are a flat, centred LFO. */
export function parseLfoShape(value: unknown): LfoShape | undefined {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { points?: unknown }).points)) return undefined;
  const points = (value as { points: unknown[] }).points;
  if (points.length > 256 || !points.every(finitePoint)) return undefined;
  return { points: points.map((p) => ({ beat: p.beat, value: p.value, curve: p.curve ?? "linear", tension: p.tension ?? 0 })) };
}

export function compileLfoShape(shape: LfoShape | undefined): Float64Array {
  const table = new Float64Array(LFO_SHAPE_TABLE_SIZE);
  if (!shape?.points.length) return table;
  for (let i = 0; i < table.length; i++) table[i] = curveAt(shape.points, i / table.length, 1, true) * 2 - 1;
  return table;
}

/** Periodic linear lookup, matching a table oscillator's phase convention. */
export function readLfoShape(table: Float64Array, phase: number): number {
  const p = phase - Math.floor(phase), x = p * table.length, i = Math.floor(x), t = x - i;
  return table[i]! + (table[(i + 1) % table.length]! - table[i]!) * t;
}
