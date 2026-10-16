// Shapes on the page: the model of a painted movement (commands over `song.shapes`), and everything that turns a gesture into points: freehand (the finger's
// path, simplified), stamps (sine, saw, ramp, square, steps, each reading EXACTLY through `curveAt`), the step lane, recording a control, and painting the
// second value z. A line is always drawn with the reader the engine modulates with (`curveAt` and `layerValue` from @creation-studio/synth), so it looks exactly
// like it sounds: this file never interpolates on its own. The page draws and edits; it does not apply shape cables (the engine owns them, like meters).
// Pure, no DOM.
import { applyCommands, curveAt, type Command, type Connection, type Shape, type ShapeLayer, type ShapePoint, type Song } from "@creation-studio/synth";
import { addControl, type ControlType } from "./surface.ts";
import { sourceName } from "./bay.ts";

export type Axis = "y" | "z";
export type Clock = Shape["clock"];

/** Layers are told apart by hue (and always by name and position too, never by colour alone). */
export const LAYER_COLOURS = ["amber", "blue", "green", "red", "yellow"] as const;
export const LAYER_COLOUR_LABEL: Record<string, string> = { amber: "Amber", blue: "Blue", green: "Green", red: "Red", yellow: "Yellow" };
/** The design token of a layer's hue. */
export const colourVar = (colour: string): string => (colour === "amber" ? "var(--cs-amber)" : `var(--cs-cap-${["red", "yellow", "blue", "white", "green"].includes(colour) ? colour : "white"})`);

const EPS = 1e-3;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number, d = 6) => Number(v.toFixed(d));
const pt = (beat: number, value: number, curve: ShapePoint["curve"] = "linear", tension = 0): ShapePoint => ({ beat: round(beat), value: round(clamp01(value)), curve, tension });

/** The layer's points on an axis (z may be absent). */
export const pointsOf = (layer: ShapeLayer, axis: Axis): ShapePoint[] => (axis === "z" ? (layer.z ?? []) : layer.points);

/** Whether the shape's clock repeats it (`curveAt`'s `loop`). */
export const loops = (shape: Pick<Shape, "clock">): boolean => shape.clock.kind === "song" && shape.clock.mode === "loop";

/** The value of a line at a beat, through the one reader. */
export const readAt = (shape: Shape, points: readonly ShapePoint[], beat: number): number => clamp01(curveAt(points, Math.max(0, beat), shape.lengthBeats, loops(shape)));

// ---------- reading the song ----------

export const shapeOf = (song: Song, id: string): Shape | undefined => song.shapes.find((s) => s.id === id);
export const layerOf = (shape: Shape | undefined, id: string): ShapeLayer | undefined => shape?.layers.find((l) => l.id === id);

const freeId = (prefix: string, taken: readonly string[]) => {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** The cables whose source is this shape (any layer, y or z), or one layer of it. */
export const cablesOfShape = (song: Song, shapeId: string, layerId?: string): Connection[] => song.connections.filter((c) => c.source.kind === "shape" && c.source.ref === shapeId && (layerId === undefined || c.source.layer === layerId));

// ---------- the model: commands ----------

/** A starter curve: a ramp up over the whole shape. */
export const starterPoints = (length: number): ShapePoint[] => [pt(0, 0), pt(length, 1)];

const newLayer = (shape: { layers: ShapeLayer[]; lengthBeats: number }, points?: ShapePoint[]): ShapeLayer => {
  const used = shape.layers.map((l) => l.colour);
  return { id: freeId("l", shape.layers.map((l) => l.id)), name: "", colour: LAYER_COLOURS.find((c) => !used.includes(c)) ?? LAYER_COLOURS[shape.layers.length % LAYER_COLOURS.length]!, points: points ?? starterPoints(shape.lengthBeats), muted: false };
};

/** A new shape: one layer with a starter curve, a song clock that loops, one bar long on a 1/16 grid. */
export function newShape(song: Song, o: { lengthBeats?: number; name?: string } = {}): Shape {
  const lengthBeats = o.lengthBeats ?? 4;
  const shell = { layers: [] as ShapeLayer[], lengthBeats };
  return { id: freeId("shape", song.shapes.map((s) => s.id)), name: o.name ?? "", lengthBeats, layers: [newLayer(shell)], clock: { kind: "song", mode: "loop", start: 0 }, grid: 0.25 };
}

export const addShapeCommand = (shape: Shape): Command => ({ op: "add", coll: "shapes", item: shape });

/** A shape and its tile on the Macros canvas, in ONE envelope. `cols` is the grid showing. */
export function addShapeTile(song: Song, cols: number, fromPage = 0): { commands: Command[]; shape: string; control: string; problem?: undefined } | { commands?: undefined; shape?: undefined; control?: undefined; problem: string } {
  const shape = newShape(song);
  const r = addControl({ ...song, shapes: [...song.shapes, shape] } as Song, "shape" as ControlType, cols, fromPage);
  if (r.commands === undefined) return { problem: r.problem };
  const commands: Command[] = r.commands.map((c) => (c.op === "add" && c.coll === "surface/controls" ? { ...c, item: { ...c.item, shape: shape.id } } : c));
  return { commands: [addShapeCommand(shape), ...commands], shape: shape.id, control: r.id };
}

/**
 * Keep both shapes reachable from Macros when a tiled automation clip becomes unique. One combined envelope. When the Macros
 * surface is full, the clip is still made unique (with its curve and cables) and `notice` says the tile was not copied.
 */
export function uniqueShapeTileCommands(song: Song, command: Command): { commands: Command[]; notice?: string } {
  if (command.op !== "make_unique") return { commands: [command] };
  const block = song.lanes.find((l) => l.id === command.lane)?.blocks.find((b) => b.id === command.block);
  const pattern = song.patterns.find((p) => p.id === block?.pattern);
  if (pattern?.kind !== "automation" || !song.surface.controls.some((c) => c.type === "shape" && c.shape === pattern.shape)) return { commands: [command] };
  const next = applyCommands(song, [command]).song;
  const shape = next.shapes.find((s) => s.id === `${command.newPattern}-shape`)!;
  // Four columns fit both portrait and landscape; layoutFor reflows the existing canvas without moving saved controls.
  const tile = addControl(next, "shape", 4);
  if (!tile.commands) return { commands: [command], notice: `The clip is unique, with its own curve; its Macros tile was not copied (${tile.problem})` };
  return { commands: [command, ...tile.commands.map((c) => c.op === "add" && c.coll === "surface/controls" ? { ...c, item: { ...c.item, shape: shape.id, name: shape.name.slice(0, 40) } } : c)] };
}

const updateShape = (id: string, patch: Record<string, unknown>): Command => ({ op: "update", coll: "shapes", id, patch });
const withLayers = (song: Song, shapeId: string, f: (layers: ShapeLayer[], shape: Shape) => ShapeLayer[] | undefined): Command | undefined => {
  const shape = shapeOf(song, shapeId);
  if (shape === undefined) return undefined;
  const layers = f(structuredClone(shape.layers), shape);
  return layers === undefined ? undefined : updateShape(shapeId, { layers });
};
const editLayer = (song: Song, shapeId: string, layerId: string, f: (l: ShapeLayer, shape: Shape) => ShapeLayer): Command | undefined =>
  withLayers(song, shapeId, (layers, shape) => (layers.some((l) => l.id === layerId) ? layers.map((l) => (l.id === layerId ? f(l, shape) : l)) : undefined));

/** Add a layer (a flat line in the next unused hue). One command. */
export function addLayerCommand(song: Song, shapeId: string): Command | undefined {
  return withLayers(song, shapeId, (layers, shape) => {
    if (layers.length >= 8) return undefined;
    return [...layers, newLayer({ layers, lengthBeats: shape.lengthBeats }, [pt(0, 0.5), pt(shape.lengthBeats, 0.5)])];
  });
}

/** Why a layer or a shape cannot be removed: cables use it. A sentence, or undefined. */
export function removeProblem(song: Song, shapeId: string, layerId?: string): string | undefined {
  const n = cablesOfShape(song, shapeId, layerId).length;
  if (n === 0) return undefined;
  const what = layerId === undefined ? "This shape" : "This layer";
  return `${what} drives ${n} ${n === 1 ? "cable" : "cables"}. Remove ${n === 1 ? "it" : "them"} too, or keep the ${layerId === undefined ? "shape" : "layer"}.`;
}

/** Remove a layer. Refused (undefined) while cables use it unless `withCables`, which removes the cables first in the same envelope. The last layer stays. */
export function removeLayerCommands(song: Song, shapeId: string, layerId: string, o: { withCables?: boolean } = {}): Command[] | undefined {
  const shape = shapeOf(song, shapeId);
  if (shape === undefined || shape.layers.length <= 1 || !shape.layers.some((l) => l.id === layerId)) return undefined;
  if (removeProblem(song, shapeId, layerId) !== undefined && o.withCables !== true) return undefined;
  const cmd = withLayers(song, shapeId, (layers) => layers.filter((l) => l.id !== layerId));
  return [...(o.withCables === true ? cablesOfShape(song, shapeId, layerId).map((c): Command => ({ op: "remove", coll: "connections", id: c.id })) : []), ...(cmd === undefined ? [] : [cmd])];
}

export const renameLayerCommand = (song: Song, shapeId: string, layerId: string, name: string) => editLayer(song, shapeId, layerId, (l) => ({ ...l, name: name.trim().slice(0, 40) }));
export const recolourLayerCommand = (song: Song, shapeId: string, layerId: string, colour: string) => editLayer(song, shapeId, layerId, (l) => ({ ...l, colour }));
export const muteLayerCommand = (song: Song, shapeId: string, layerId: string, muted: boolean) => editLayer(song, shapeId, layerId, (l) => ({ ...l, muted }));
export const renameShapeCommand = (song: Song, shapeId: string, name: string): Command | undefined => (shapeOf(song, shapeId) === undefined ? undefined : updateShape(shapeId, { name: name.trim().slice(0, 60) }));

/**
 * Set the points of one axis of a layer: the WHOLE line replaced, in ONE command per gesture. Points are sorted by beat, held to 0..1 and to the shape's
 * length. An empty z takes the z axis away again (no shade and thickness).
 */
export function setPointsCommand(song: Song, shapeId: string, layerId: string, axis: Axis, points: readonly ShapePoint[]): Command | undefined {
  return editLayer(song, shapeId, layerId, (l, shape) => {
    const clean = tidyPoints(points, shape.lengthBeats);
    if (axis === "z") {
      const { z: _z, ...rest } = l;
      return clean.length === 0 ? rest : { ...rest, z: clean };
    }
    return { ...l, points: clean.length === 0 ? [pt(0, 0)] : clean };
  });
}

/** Points in beat order (stable for equal beats: a vertical edge), values in 0..1, beats inside 0..length. */
export function tidyPoints(points: readonly ShapePoint[], length: number): ShapePoint[] {
  return points
    .map((p) => ({ beat: round(Math.min(length, Math.max(0, p.beat))), value: round(clamp01(p.value)), curve: p.curve, tension: round(Math.min(1, Math.max(-1, p.tension)), 3) }))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.beat - b.p.beat || a.i - b.i)
    .map((x) => x.p);
}

/** The points that remain when a shape gets a new length: later points go, and an end point is added where the line crossed the new end, so it reads the same. */
export function fitToLength(points: readonly ShapePoint[], oldLength: number, newLength: number, loop: boolean): ShapePoint[] {
  if (newLength >= oldLength) return points.map((p) => ({ ...p }));
  const kept = points.filter((p) => p.beat < newLength - EPS).map((p) => ({ ...p }));
  if (points.length === 0) return kept;
  const last = kept.at(-1);
  if (last === undefined || last.beat < newLength - EPS) kept.push(pt(newLength, curveAt(points, newLength, oldLength, loop)));
  return kept;
}

export type ShapeSettings = { lengthBeats?: number; clock?: Clock; grid?: number };

/** Length, clock and grid of a shape: ONE command. A shorter length trims every layer's points (y and z) to it. */
export function setSettingsCommand(song: Song, shapeId: string, s: ShapeSettings): Command | undefined {
  const shape = shapeOf(song, shapeId);
  if (shape === undefined) return undefined;
  const patch: Record<string, unknown> = {};
  if (s.clock !== undefined) patch.clock = s.clock;
  if (s.grid !== undefined) patch.grid = Math.max(1 / 64, Math.min(4, s.grid));
  if (s.lengthBeats !== undefined && s.lengthBeats !== shape.lengthBeats) {
    const length = Math.max(0.25, Math.min(1024, s.lengthBeats));
    const loop = loops({ clock: s.clock ?? shape.clock });
    patch.lengthBeats = length;
    patch.layers = shape.layers.map((l) => ({ ...l, points: fitToLength(l.points, shape.lengthBeats, length, loop), ...(l.z === undefined ? {} : { z: fitToLength(l.z, shape.lengthBeats, length, loop) }) }));
  }
  return Object.keys(patch).length === 0 ? undefined : updateShape(shapeId, patch);
}

/** The length choices: from a quarter of a beat to 64 bars (4/4). */
export const LENGTH_PRESETS: readonly { label: string; beats: number }[] = [
  { label: "1/4 beat", beats: 0.25 }, { label: "1/2 beat", beats: 0.5 }, { label: "1 beat", beats: 1 }, { label: "2 beats", beats: 2 },
  { label: "1 bar", beats: 4 }, { label: "2 bars", beats: 8 }, { label: "4 bars", beats: 16 }, { label: "8 bars", beats: 32 }, { label: "16 bars", beats: 64 }, { label: "32 bars", beats: 128 }, { label: "64 bars", beats: 256 },
];
export const GRID_PRESETS: readonly { label: string; beats: number }[] = [{ label: "1/4", beats: 1 }, { label: "1/8", beats: 0.5 }, { label: "1/16", beats: 0.25 }, { label: "1/32", beats: 0.125 }];

/** "1 bar", "3 beats", "2.5 bars". */
export function lengthLabel(beats: number): string {
  const preset = LENGTH_PRESETS.find((p) => p.beats === beats);
  if (preset !== undefined) return preset.label;
  return beats >= 4 && beats % 4 === 0 ? `${beats / 4} bars` : `${round(beats, 3)} beats`;
}

/** Delete a shape (its tiles go with it). Refused with `removeProblem`'s sentence while cables use it, unless `withCables`: then the cables go first, in the same envelope. */
export function deleteShapeCommands(song: Song, shapeId: string, o: { withCables?: boolean } = {}): Command[] | undefined {
  if (shapeOf(song, shapeId) === undefined) return undefined;
  if (removeProblem(song, shapeId) !== undefined && o.withCables !== true) return undefined;
  return [
    ...cablesOfShape(song, shapeId).map((c): Command => ({ op: "remove", coll: "connections", id: c.id })),
    ...song.surface.controls.filter((c) => c.type === "shape" && c.shape === shapeId).map((c): Command => ({ op: "remove", coll: "surface/controls", id: c.id })),
    { op: "remove", coll: "shapes", id: shapeId },
  ];
}

/** The shape's name for a person. */
export const shapeName = (s: Pick<Shape, "id" | "name">, index?: number): string => (s.name.trim() !== "" ? s.name : index === undefined ? "Shape" : `Shape ${index + 1}`);
export const layerName = (l: ShapeLayer, index: number): string => (l.name.trim() !== "" ? l.name : `${LAYER_COLOUR_LABEL[l.colour] ?? l.colour} ${index + 1}`);

/** What a cable from this layer says it is (for the cables key's count). */
export const layerCableCount = (song: Song, shapeId: string, layerId: string): number => cablesOfShape(song, shapeId, layerId).length;
void sourceName;

// ---------- editing points ----------

export type EditOpts = { grid: number; length: number; fine?: boolean };
const snap = (beat: number, o: EditOpts) => (o.fine === true || o.grid <= 0 ? beat : Math.round(beat / o.grid) * o.grid);

/** Insert a point at a beat (snapped to the grid unless fine), its value read from the line so the curve does not jump. Returns the points and the new point's index. */
export function insertPoint(points: readonly ShapePoint[], beat: number, value: number | undefined, read: (beat: number) => number, o: EditOpts): { points: ShapePoint[]; index: number } {
  const b = round(Math.min(o.length, Math.max(0, snap(beat, o))));
  const next = [...points.map((p) => ({ ...p })), pt(b, value ?? read(b))].map((p, i) => ({ p, i })).sort((a, c) => a.p.beat - c.p.beat || a.i - c.i).map((x) => x.p);
  return { points: next, index: next.findIndex((p) => p.beat === b && p.value === round(clamp01(value ?? read(b)))) };
}

/** Move a point: its beat is held between its neighbours (a hair from each) and inside the shape, snapped to the grid unless fine; its value to 0..1. */
export function movePoint(points: readonly ShapePoint[], i: number, beat: number, value: number, o: EditOpts): ShapePoint[] {
  if (i < 0 || i >= points.length) return points.map((p) => ({ ...p }));
  const lo = i === 0 ? 0 : points[i - 1]!.beat + (o.fine === true ? 0 : 0), hi = i === points.length - 1 ? o.length : points[i + 1]!.beat;
  let b = snap(beat, o);
  if (i > 0 && b < lo + (o.fine === true ? EPS : 0)) b = o.fine === true ? lo + EPS : lo;
  if (i < points.length - 1 && b > hi - (o.fine === true ? EPS : 0)) b = o.fine === true ? hi - EPS : hi;
  b = Math.min(o.length, Math.max(0, b));
  return points.map((p, k) => (k === i ? { ...p, beat: round(b), value: round(clamp01(value)) } : { ...p }));
}

/** Delete a point (a line keeps at least one). */
export const deletePoint = (points: readonly ShapePoint[], i: number): ShapePoint[] => (points.length <= 1 || i < 0 || i >= points.length ? points.map((p) => ({ ...p })) : points.filter((_, k) => k !== i).map((p) => ({ ...p })));
/** The curve leaving a point. */
export const setCurve = (points: readonly ShapePoint[], i: number, curve: ShapePoint["curve"]): ShapePoint[] => points.map((p, k) => (k === i ? { ...p, curve } : { ...p }));
/** The bend of the segment leaving a point, -1 to 1. */
export const setTension = (points: readonly ShapePoint[], i: number, tension: number): ShapePoint[] => points.map((p, k) => (k === i ? { ...p, tension: round(Math.min(1, Math.max(-1, tension)), 3) } : { ...p }));

/** The keyboard on a selected point: Left and Right move it a grid step earlier or later (Shift: a hundredth of a beat), Up and Down its value by 5 % (Shift: 1 %). */
export function keyPoint(points: readonly ShapePoint[], i: number, key: string, shift: boolean, o: EditOpts): ShapePoint[] | undefined {
  const p = points[i];
  if (p === undefined) return undefined;
  const dir = key === "ArrowRight" || key === "ArrowUp" ? 1 : key === "ArrowLeft" || key === "ArrowDown" ? -1 : 0;
  if (dir === 0) return undefined;
  if (key === "ArrowLeft" || key === "ArrowRight") return movePoint(points, i, p.beat + dir * (shift ? 0.01 : o.grid), p.value, { ...o, fine: shift || o.fine });
  return movePoint(points, i, p.beat, p.value + dir * (shift ? 0.01 : 0.05), { ...o, fine: true });
}

// ---------- freehand ----------

export type Sample = { beat: number; value: number };

/** Ramer–Douglas–Peucker on the VALUE axis: the points kept are the fewest for which the straight lines between them stay within `tol` of every sample. */
export function simplify(samples: readonly Sample[], tol: number): Sample[] {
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

export const MAX_POINTS = 64;
export const FREEHAND_TOLERANCE = 0.02;

/**
 * The finger's path (beat from x, value from y) as points: sorted by beat (the later of two samples at one beat wins), simplified to a tolerance of 2 % of the
 * height (raised until at most 64 points remain), held to the shape, and the ends snapped to the shape's start and end when the path began or finished within
 * 2 % of the length of them. Every point is a straight segment.
 */
export function freehandToPoints(samples: readonly Sample[], o: { lengthBeats: number; tolerance?: number; maxPoints?: number; snapEnds?: boolean }): ShapePoint[] {
  const max = o.maxPoints ?? MAX_POINTS;
  const sorted = samples
    .map((s, i) => ({ s: { beat: Math.min(o.lengthBeats, Math.max(0, s.beat)), value: clamp01(s.value) }, i }))
    .sort((a, b) => a.s.beat - b.s.beat || a.i - b.i)
    .map((x) => x.s);
  const merged: Sample[] = [];
  for (const s of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && Math.abs(last.beat - s.beat) < 1e-9) merged[merged.length - 1] = s;
    else merged.push(s);
  }
  if (merged.length === 0) return [];
  let tol = o.tolerance ?? FREEHAND_TOLERANCE;
  let out = simplify(merged, tol);
  while (out.length > max) {
    tol *= 1.5;
    out = simplify(merged, tol);
  }
  if (o.snapEnds !== false) {
    const edge = 0.02 * o.lengthBeats;
    if (out[0]!.beat <= edge) out[0] = { ...out[0]!, beat: 0 };
    const last = out.length - 1;
    if (out[last]!.beat >= o.lengthBeats - edge) out[last] = { ...out[last]!, beat: o.lengthBeats };
  }
  return out.map((s) => pt(s.beat, s.value));
}

/** Keep the old points outside the punch. Nonlinear segments crossing its edges are sampled to preserve their audible tails. */
function punchSpan(old: readonly ShapePoint[], points: readonly ShapePoint[], start: number, end: number, length: number): ShapePoint[] {
  const segmentAt = (beat: number) => old.findLast((p) => p.beat <= beat);
  const boundary = (beat: number): ShapePoint => {
    const segment = segmentAt(beat);
    return { beat, value: curveAt(old, beat, length, false), curve: segment?.curve ?? "hold", tension: segment?.tension ?? 0 };
  };
  const nonlinear = (p: ShapePoint | undefined) => p && (p.curve !== "hold" && (p.curve !== "linear" || p.tension !== 0));
  const sampled = (a: number, b: number, depth = 0): ShapePoint[] => {
    const first = { ...boundary(a), curve: "linear" as const, tension: 0 };
    const last = { ...boundary(b), curve: "linear" as const, tension: 0 };
    const error = Math.max(...[0.25, 0.5, 0.75].map((t) => Math.abs(curveAt(old, a + (b - a) * t, length, false) - (first.value + (last.value - first.value) * t))));
    if (error <= 1e-5 || depth >= 12) return [first, last];
    const mid = (a + b) / 2;
    return [...sampled(a, mid, depth + 1).slice(0, -1), ...sampled(mid, b, depth + 1)];
  };
  const left = old.filter((p) => p.beat < start), right = old.filter((p) => p.beat > end);
  const previous = left.at(-1), following = right[0];
  const leftEdge = start <= 0 ? [] : previous && nonlinear(previous) ? sampled(previous.beat, start) : [boundary(start)];
  const rightEdge = end >= length ? [] : following && nonlinear(segmentAt(end)) ? sampled(end, following.beat).slice(0, -1) : [boundary(end)];
  return [...left, ...leftEdge, ...points, ...rightEdge, ...right].filter((p, i, all) => {
    const previous = all[i - 1];
    return !previous || p.beat !== previous.beat || p.value !== previous.value || p.curve !== previous.curve || p.tension !== previous.tension;
  });
}

/**
 * Put new points over a span [from, to]: the old points inside it go, the ones outside stay, and the line keeps reading exactly as it did outside the span:
 * a point is added on each edge carrying the OLD line's value there (so the segment from the last point before the span, and the one to the first point
 * after it, are as they were). `length` and `loop` are the shape's, for reading the old line.
 */
export function replaceSpan(points: readonly ShapePoint[], fresh: readonly ShapePoint[], from: number, to: number, ctx: { length: number; loop: boolean }): ShapePoint[] {
  if (!ctx.loop) return punchSpan(points, fresh, from, to, ctx.length);
  const before = points.filter((p) => p.beat < from - 1e-9).map((p) => ({ ...p }));
  const after = points.filter((p) => p.beat > to + 1e-9).map((p) => ({ ...p }));
  const leaving = (beat: number) => [...points].reverse().find((p) => p.beat <= beat + 1e-9);
  const edge = (beat: number): ShapePoint => {
    const l = leaving(beat);
    return pt(beat, curveAt(points, beat, ctx.length, ctx.loop), l?.curve ?? "linear", l?.tension ?? 0);
  };
  const out: ShapePoint[] = [...before];
  if (before.length > 0 && fresh.length > 0 && Math.abs(edge(from).value - fresh[0]!.value) > 1e-9) out.push(edge(from));
  out.push(...fresh.map((p) => ({ ...p })));
  if (after.length > 0 && fresh.length > 0 && Math.abs(edge(to).value - fresh.at(-1)!.value) > 1e-9) out.push(edge(to));
  out.push(...after);
  return out;
}

/** Freehand onto a line: the drawn span replaces what was there (the whole line when the path ran from edge to edge). */
export function drawOnto(points: readonly ShapePoint[], samples: readonly Sample[], o: { lengthBeats: number; loop?: boolean }): ShapePoint[] {
  const fresh = freehandToPoints(samples, o);
  if (fresh.length === 0) return points.map((p) => ({ ...p }));
  return replaceSpan(points, fresh, fresh[0]!.beat, fresh.at(-1)!.beat, { length: o.lengthBeats, loop: o.loop === true });
}

// ---------- stamps ----------

export type StampKind = "sine" | "triangle" | "sawUp" | "sawDown" | "square" | "rampUp" | "rampDown" | "steps";
export const STAMPS: readonly { id: StampKind; label: string; hint: string }[] = [
  { id: "sine", label: "Sine", hint: "Smooth up and down, starting low." },
  { id: "triangle", label: "Triangle", hint: "Straight up, straight down." },
  { id: "sawUp", label: "Saw up", hint: "Rises, then drops at once." },
  { id: "sawDown", label: "Saw down", hint: "Jumps up, then falls." },
  { id: "square", label: "Square", hint: "Low, then high, then low." },
  { id: "rampUp", label: "Ramp up", hint: "One rise over the whole span." },
  { id: "rampDown", label: "Ramp down", hint: "One fall over the whole span." },
  { id: "steps", label: "Steps", hint: "Level after level, like a staircase." },
];

export const SINE_POINTS_PER_CYCLE = 32;

/**
 * The points of a stamp over [start, start + length]: `low` to `high`, `cycles` repeats (whole or not; ramps and steps ignore it), `steps` the levels of the
 * staircase (0..1 each, scaled between low and high). Every stamp is made of `linear` and `hold` points (a jump is two points on one beat), so it reads
 * through `curveAt` exactly as its closed form says: a sine to within a quarter of a percent of the height.
 */
export function stamp(kind: StampKind, o: { start: number; length: number; low?: number; high?: number; cycles?: number; steps?: readonly number[] }): ShapePoint[] {
  const low = clamp01(o.low ?? 0), high = clamp01(o.high ?? 1);
  const cycles = Math.max(0.25, o.cycles ?? 1);
  const { start, length } = o;
  const at = (t: number) => start + t * length;
  const v = (u: number) => low + (high - low) * u;
  const out: ShapePoint[] = [];
  switch (kind) {
    case "sine": {
      const n = Math.max(2, Math.round(cycles * SINE_POINTS_PER_CYCLE));
      for (let i = 0; i <= n; i++) out.push(pt(at(i / n), v((1 - Math.cos((2 * Math.PI * cycles * i) / n)) / 2)));
      break;
    }
    case "triangle": {
      const n = Math.max(1, Math.round(cycles * 2));
      for (let i = 0; i <= n; i++) out.push(pt(at(i / n), v(i % 2 === 0 ? 0 : 1)));
      break;
    }
    case "sawUp":
    case "sawDown": {
      const n = Math.max(1, Math.round(cycles));
      const up = kind === "sawUp";
      for (let k = 0; k < n; k++) {
        out.push(pt(at(k / n), v(up ? 0 : 1)), pt(at((k + 1) / n), v(up ? 1 : 0), k < n - 1 ? "hold" : "linear"));
        if (k < n - 1) out.push(pt(at((k + 1) / n), v(up ? 0 : 1)));
      }
      break;
    }
    case "square": {
      const n = Math.max(1, Math.round(cycles));
      for (let k = 0; k < n; k++) out.push(pt(at(k / n), low, "hold"), pt(at((k + 0.5) / n), high, "hold"));
      out.push(pt(at(1), low, "hold"));
      break;
    }
    case "rampUp":
      out.push(pt(at(0), low), pt(at(1), high));
      break;
    case "rampDown":
      out.push(pt(at(0), high), pt(at(1), low));
      break;
    case "steps": {
      const levels = o.steps !== undefined && o.steps.length > 0 ? o.steps : [0, 0.33, 0.66, 1];
      levels.forEach((u, i) => out.push(pt(at(i / levels.length), v(clamp01(u)), "hold")));
      out.push(pt(at(1), v(clamp01(levels.at(-1)!)), "hold"));
      break;
    }
  }
  return out;
}

/** The closed form of a stamp at a position 0..1 of its span (for checking the points against; `steps` needs its levels). */
export function stampValue(kind: StampKind, t: number, o: { low?: number; high?: number; cycles?: number; steps?: readonly number[] }): number {
  const low = clamp01(o.low ?? 0), high = clamp01(o.high ?? 1), cycles = Math.max(0.25, o.cycles ?? 1);
  const v = (u: number) => low + (high - low) * u;
  const frac = (x: number) => x - Math.floor(x);
  switch (kind) {
    case "sine": return v((1 - Math.cos(2 * Math.PI * cycles * t)) / 2);
    case "triangle": { const n = Math.max(1, Math.round(cycles * 2)); const x = t * n; const f = frac(x); return v(Math.floor(x) % 2 === 0 ? f : 1 - f); }
    case "sawUp": return v(frac(Math.max(1, Math.round(cycles)) * t));
    case "sawDown": return v(1 - frac(Math.max(1, Math.round(cycles)) * t));
    case "square": return frac(Math.max(1, Math.round(cycles)) * t) < 0.5 ? low : high;
    case "rampUp": return v(t);
    case "rampDown": return v(1 - t);
    case "steps": { const l = o.steps !== undefined && o.steps.length > 0 ? o.steps : [0, 0.33, 0.66, 1]; return v(clamp01(l[Math.min(l.length - 1, Math.floor(t * l.length))]!)); }
  }
}

/** Place a stamp over [start, start + length] of a line: the points in that span are replaced. */
export function placeStamp(points: readonly ShapePoint[], kind: StampKind, o: { start: number; length: number; low?: number; high?: number; cycles?: number; steps?: readonly number[]; shapeLength: number; loop?: boolean }): ShapePoint[] {
  return replaceSpan(points, stamp(kind, o), o.start, o.start + o.length, { length: o.shapeLength, loop: o.loop === true });
}

// ---------- the step lane ----------

/** The number of steps a shape has on its grid. */
export const stepCount = (length: number, grid: number): number => Math.max(1, Math.round(length / grid));
export const MAX_STEPS = 128;

/** The levels of a line on the grid: its value at the middle of each step, through the reader. */
export function stepLevels(shape: Shape, points: readonly ShapePoint[]): number[] {
  const n = stepCount(shape.lengthBeats, shape.grid);
  return Array.from({ length: n }, (_, k) => round(readAt(shape, points, (k + 0.5) * shape.grid)));
}

/** A line as steps: one `hold` point on every grid step. Refused (undefined) when there would be more than 128 steps. */
export function toSteps(shape: Shape, levels: readonly number[]): ShapePoint[] | undefined {
  if (levels.length > MAX_STEPS) return undefined;
  const g = shape.lengthBeats / levels.length;
  return levels.map((u, k) => pt(k * g, u, "hold"));
}

/** Converting a free curve to steps samples it on the grid. */
export const curveToSteps = (shape: Shape, points: readonly ShapePoint[]): ShapePoint[] | undefined => toSteps(shape, stepLevels(shape, points));

/** Set one step's height (and rebuild the lane). */
export function setStep(shape: Shape, points: readonly ShapePoint[], k: number, value: number): ShapePoint[] | undefined {
  const levels = stepLevels(shape, points);
  if (k < 0 || k >= levels.length) return undefined;
  levels[k] = clamp01(value);
  return toSteps(shape, levels);
}

/** Is the line a step lane (every point holds and they sit on the grid)? */
export const isSteps = (shape: Shape, points: readonly ShapePoint[]): boolean => points.length > 0 && points.every((p) => p.curve === "hold" && Math.abs(p.beat / shape.grid - Math.round(p.beat / shape.grid)) < 1e-6);

// ---------- recording a control ----------

/** Where the song position lands on the shape's clock: a looping shape wraps from its start beat, a once shape holds its ends, a note shape counts from the take's start. */
export function clockBeat(shape: Shape, songBeat: number, startedAt = 0): number {
  if (shape.clock.kind === "note") return Math.min(shape.lengthBeats, Math.max(0, songBeat - startedAt));
  // Placed by blocks: the editor shows one pass from its start (where the blocks are is the playlist's business).
  if (shape.clock.kind === "blocks") return Math.min(shape.lengthBeats, Math.max(0, songBeat - startedAt));
  const b = songBeat - shape.clock.start;
  return shape.clock.mode === "loop" ? ((b % shape.lengthBeats) + shape.lengthBeats) % shape.lengthBeats : Math.min(shape.lengthBeats, Math.max(0, b));
}

/** A recorder for one layer: feed it the song position and the control's value as the transport plays; `finish` gives the simplified line. */
export function createRecorder(shape: Shape) {
  const samples: Sample[] = [];
  let first: number | undefined;
  return {
    get count() {
      return samples.length;
    },
    sample(songBeat: number, value: number) {
      first ??= songBeat;
      samples.push({ beat: clockBeat(shape, songBeat, first), value: clamp01(value) });
    },
    /** The recorded line (the recorded span only when the take was shorter than the shape: `span`), or undefined with nothing recorded. */
    finish(): { points: ShapePoint[]; span: [number, number] } | undefined {
      if (samples.length === 0) return undefined;
      const points = freehandToPoints(samples, { lengthBeats: shape.lengthBeats });
      return points.length === 0 ? undefined : { points, span: [points[0]!.beat, points.at(-1)!.beat] };
    },
  };
}

/** Recording replaces the layer's y or z over the recorded span. */
export const recordOnto = (points: readonly ShapePoint[], rec: { points: ShapePoint[]; span: [number, number] }, ctx: { length: number; loop: boolean }): ShapePoint[] => replaceSpan(points, rec.points, rec.span[0], rec.span[1], ctx);

// ---------- painting z ----------

/** A flat z line (halfway) for a layer that has none yet. */
export const flatZ = (length: number): ShapePoint[] => [pt(0, 0.5), pt(length, 0.5)];

/** Paint z: a vertical drag sets z at the beats it passes; y is not touched. */
export function paintZ(layer: ShapeLayer, samples: readonly Sample[], o: { lengthBeats: number; loop?: boolean }): ShapePoint[] {
  return drawOnto(layer.z ?? flatZ(o.lengthBeats), samples, { lengthBeats: o.lengthBeats });
}

// ---------- drawing ----------

/** Geometry of the editor's plot: beats across, value up (1 at the top). */
export type Plot = { width: number; height: number; length: number };
export const xOf = (p: Plot, beat: number) => (beat / p.length) * p.width;
export const yOf = (p: Plot, value: number) => (1 - value) * p.height;
export const beatOf = (p: Plot, x: number) => Math.min(p.length, Math.max(0, (x / p.width) * p.length));
export const valueOf = (p: Plot, y: number) => clamp01(1 - y / p.height);

/** A line's thickness (1 to 6 px) and lightness (0.35 to 1) from its z: light and thick is high. */
export const zThickness = (z: number) => 1 + 5 * clamp01(z);
export const zLightness = (z: number) => 0.35 + 0.65 * clamp01(z);

/**
 * The line as short segments, each with the z at its middle: `y` from the layer's y through the reader, `z` (when the layer has one) from the same reader.
 * Sampled `n` times across the shape; a jump (two points on one beat) stays vertical because the sample before and after it read either side.
 */
export function layerSegments(shape: Shape, layer: ShapeLayer, plot: Plot, n = 160): { x1: number; y1: number; x2: number; y2: number; z: number | undefined }[] {
  const out: { x1: number; y1: number; x2: number; y2: number; z: number | undefined }[] = [];
  const beats = Array.from({ length: n + 1 }, (_, i) => (i / n) * shape.lengthBeats);
  // A vertical edge: add a sample a hair before and after each beat where two points meet.
  for (const p of layer.points) for (let k = 0; k < layer.points.length; k++) if (layer.points[k] !== p && layer.points[k]!.beat === p.beat) beats.push(p.beat - 1e-6, p.beat);
  const sorted = [...new Set(beats.map((b) => round(Math.min(shape.lengthBeats, Math.max(0, b)), 6)))].sort((a, b) => a - b);
  const ys = sorted.map((b) => readAt(shape, layer.points, b));
  for (let i = 1; i < sorted.length; i++) {
    const mid = (sorted[i]! + sorted[i - 1]!) / 2;
    out.push({ x1: xOf(plot, sorted[i - 1]!), y1: yOf(plot, ys[i - 1]!), x2: xOf(plot, sorted[i]!), y2: yOf(plot, ys[i]!), z: layer.z === undefined ? undefined : readAt(shape, layer.z, mid) });
  }
  return out;
}

/** The value of a layer on an axis at a beat, as the tooltip says it: "62 %". */
export const percentText = (v: number): string => `${Math.round(v * 100)} %`;
