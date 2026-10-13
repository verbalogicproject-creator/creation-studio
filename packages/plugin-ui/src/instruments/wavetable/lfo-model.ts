// One-cycle painted LFO gestures. Phase/height are unit coordinates; no DOM or clocks.
import { curveAt, ShapePoint, SYNC_BEATS } from "@creation-studio/synth";
import type { ParamBridge, TableView } from "../../bridge.ts";
import { MOD_SYNC_NAMES } from "../../layouts/modulators.ts";

export type LfoNumber = 1 | 2 | 3 | 4;
export type LfoShape = { points: ShapePoint[] };
export type LfoGrid = 4 | 8 | 16 | 32;
/** The host's saved node data, read with the table view's existing subscription. */
export type LfoTableView = TableView & { lfoShape?: (lfo: LfoNumber) => unknown };
const unit = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const point = (beat: number, value: number, hold = false): ShapePoint => ({ beat: unit(beat), value: unit(value), curve: hold ? "hold" : "linear", tension: 0 });

export function readLfoDrawing(value: unknown): LfoShape | undefined {
  if (typeof value !== "object" || value === null || !Array.isArray((value as LfoShape).points)) return undefined;
  const points = (value as LfoShape).points;
  if (points.length > 256) return undefined;
  const checked = points.map((p) => ShapePoint.safeParse(p));
  if (checked.some((p) => !p.success || p.data.beat > 1)) return undefined;
  return { points: checked.map((p) => p.success ? p.data : point(0, 0)).sort((a, b) => a.beat - b.beat) };
}

export function lfoDrawingOf(bridge: ParamBridge, lfo: LfoNumber): LfoShape | undefined {
  return readLfoDrawing((bridge.table as LfoTableView | undefined)?.lfoShape?.(lfo));
}

export const snapLfoPhase = (phase: number, grid: LfoGrid) => Math.round(unit(phase) * grid) / grid;

/** Add/replace at a snapped phase, preserving the segment's curve unless stepping. */
export function paintLfoPoint(shape: LfoShape, phase: number, value: number, grid: LfoGrid, stepper = false): LfoShape {
  const beat = snapLfoPhase(phase, grid), previous = shape.points.find((p) => p.beat === beat);
  const next = previous ? { ...previous, value: unit(value), ...(stepper ? { curve: "hold" as const } : {}) } : point(beat, value, stepper);
  const points = shape.points.filter((p) => p.beat !== beat);
  if (points.length >= 256) return shape;
  return { points: [...points, next].sort((a, b) => a.beat - b.beat) };
}

export function moveLfoPoint(shape: LfoShape, index: number, phase: number, value: number, grid: LfoGrid, stepper = false): LfoShape {
  const old = shape.points[index];
  if (!old) return shape;
  const beat = snapLfoPhase(phase, grid);
  const points = shape.points.filter((p, i) => i !== index && p.beat !== beat);
  return { points: [...points, { ...old, beat, value: unit(value), ...(stepper ? { curve: "hold" as const } : {}) }].sort((a, b) => a.beat - b.beat) };
}

export function removeLfoPoint(shape: LfoShape, index: number): LfoShape {
  return { points: shape.points.filter((_, i) => i !== index).map((p) => ({ ...p })) };
}

/** Fill crossed grid columns even when pointer events skip some of them. */
export function paintLfoStroke(shape: LfoShape, from: { phase: number; value: number }, to: { phase: number; value: number }, grid: LfoGrid, stepper = false): LfoShape {
  const a = snapLfoPhase(from.phase, grid), b = snapLfoPhase(to.phase, grid), n = Math.round(Math.abs(b - a) * grid);
  let result = shape;
  for (let i = 0; i <= n; i++) {
    const t = n === 0 ? 1 : i / n;
    result = paintLfoPoint(result, a + (b - a) * t, from.value + (to.value - from.value) * t, grid, stepper);
  }
  return result;
}

export const LFO_PRESETS = ["Sine", "Triangle", "Saw up", "Saw down", "Square", "Kick drop", "Half-time wobble"] as const;
export type LfoPreset = typeof LFO_PRESETS[number];
export function lfoPreset(name: LfoPreset): LfoShape {
  if (name === "Sine") return { points: Array.from({ length: 33 }, (_, i) => point(i / 32, .5 + .5 * Math.sin(i / 32 * Math.PI * 2))) };
  if (name === "Triangle") return { points: [point(0, 0), point(.5, 1), point(1, 0)] };
  if (name === "Saw up") return { points: [point(0, 0), point(1, 1)] };
  if (name === "Saw down") return { points: [point(0, 1), point(1, 0)] };
  if (name === "Square") return { points: [point(0, 1, true), point(.5, 0, true), point(1, 0, true)] };
  if (name === "Kick drop") return { points: [{ ...point(0, 1), curve: "logarithmic", tension: .65 }, point(.25, 0, true), point(1, 0, true)] };
  return { points: [point(0, .15), { ...point(.25, .95), curve: "equal-power", tension: .3 }, { ...point(.5, .25), curve: "logarithmic", tension: -.2 }, point(1, .15)] };
}

/** Static preview only. Random steps have no fabricated waveform. */
export function lfoPreview(shape: LfoShape, kind: number): string {
  if (kind === 4) return "";
  const points = kind === 5 ? shape.points : lfoPreset(kind === 1 ? "Triangle" : kind === 2 ? "Saw up" : kind === 3 ? "Square" : "Sine").points;
  return Array.from({ length: 257 }, (_, i) => {
    // Show the end just before wrapping, including the closing segment of a
    // sparse painted cycle. The model remains the engine's curveAt reader.
    const value = points.length ? curveAt(points, i === 256 ? 1 - Number.EPSILON : i / 256, 1, true) : .5;
    return `${i ? "L" : "M"}${i / 256 * 320} ${120 * (1 - value)}`;
  }).join(" ");
}

/** A stroke has one write. The host atomically saves the curve and selects Drawn. */
export async function commitLfoDrawing(bridge: ParamBridge, lfo: LfoNumber, shape: LfoShape): Promise<boolean> {
  const checked = readLfoDrawing(shape);
  return checked !== undefined && await bridge.action("lfo-shape", { lfo, shape: checked });
}

export const LFO_DIVISIONS = SYNC_BEATS.slice(1).map((beats, i) => ({ beats, name: MOD_SYNC_NAMES[i + 1]! }));
