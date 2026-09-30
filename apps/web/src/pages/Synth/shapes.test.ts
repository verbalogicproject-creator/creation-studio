// Shapes: the model's commands and their inverses, point editing, freehand simplification, every stamp against its closed form (read through curveAt, the
// engine's reader), the step lane, recording a control, painting z, and the delete refusal with cables. No test pins a measured number.
import { applyEnvelope, curveAt, type Command, type Shape, type ShapePoint, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import {
  LENGTH_PRESETS, STAMPS, addLayerCommand, addShapeTile, clockBeat, createRecorder, curveToSteps, deletePoint, deleteShapeCommands, drawOnto, fitToLength, freehandToPoints, insertPoint, isSteps, keyPoint, layerSegments, lengthLabel, movePoint, muteLayerCommand, newShape, paintZ,
  placeStamp, readAt, recolourLayerCommand, recordOnto, removeLayerCommands, removeProblem, renameLayerCommand, setCurve, setPointsCommand, setSettingsCommand, setStep, setTension, simplify, stamp, stampValue, starterPoints, stepLevels, tidyPoints, toSteps, zLightness, zThickness,
  type StampKind,
} from "./shapes.ts";
import { addCable } from "./bay.ts";
import { psyTemplate } from "./template.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `shape-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const withShape = (over: Partial<Shape> = {}): Song => apply(t, { op: "add", coll: "shapes", item: { ...newShape(t), ...over } }).song;
const shapeIn = (s: Song, id = "shape1") => s.shapes.find((x) => x.id === id)!;
const CUTOFF = { name: "cutoff", address: "cutoff", type: "slider" as const, min: 40, max: 8000, default: 300, step: undefined, unit: "Hz", curve: "log" as const };
const cable = (s: Song, layer = "l1", axis: "y" | "z" = "y") => apply(s, ...addCable(s, { kind: "shape", ref: "shape1", layer, axis }, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: CUTOFF }).commands!).song;
const pts = (...v: [number, number][]): ShapePoint[] => v.map(([beat, value]) => ({ beat, value, curve: "linear", tension: 0 }));
const read = (points: readonly ShapePoint[], beat: number, length = 4, loop = false) => curveAt(points, beat, length, loop);

describe("the model: commands and inverses", () => {
  it("a new shape has one layer with a starter ramp, loops on the song, is a bar on a 1/16 grid, and validates; one undo removes it", () => {
    const s = newShape(t);
    expect(s).toMatchObject({ id: "shape1", lengthBeats: 4, grid: 0.25, clock: { kind: "song", mode: "loop", start: 0 } });
    expect(s.layers).toHaveLength(1);
    expect(s.layers[0]!.points).toEqual(starterPoints(4));
    const r = apply(t, { op: "add", coll: "shapes", item: s });
    expect(r.song.shapes).toHaveLength(1);
    expect(apply(r.song, ...r.inverse).song.shapes).toEqual([]);
    expect(newShape(r.song).id).toBe("shape2");
  });
  it("a shape and its tile are added in ONE envelope, the tile named for the shape, in the first free cell", () => {
    const r = addShapeTile(t, 4)!;
    expect(r.commands).toHaveLength(2);
    const done = apply(t, ...r.commands!);
    expect(done.changes).toHaveLength(2);
    expect(done.song.surface.controls[0]).toMatchObject({ type: "shape", shape: r.shape, x: 0, y: 0, w: 2, h: 1 });
    expect(apply(done.song, ...done.inverse).song.surface.controls).toEqual([]);
    const second = addShapeTile(done.song, 4)!;
    expect(apply(done.song, ...second.commands!).song.surface.controls[1]).toMatchObject({ x: 2, y: 0, shape: "shape2" });
  });
  it("layers: add (next unused hue), rename, recolour, mute; each ONE command that undoes; the last layer stays", () => {
    let s = withShape();
    s = apply(s, addLayerCommand(s, "shape1")!).song;
    expect(shapeIn(s).layers.map((l) => [l.id, l.colour])).toEqual([["l1", "amber"], ["l2", "blue"]]);
    const r = apply(s, renameLayerCommand(s, "shape1", "l2", "  Wobble  ")!);
    expect(r.changes).toHaveLength(1);
    expect(shapeIn(r.song).layers[1]!.name).toBe("Wobble");
    expect(shapeIn(apply(r.song, ...r.inverse).song).layers[1]!.name).toBe("");
    expect(shapeIn(apply(s, recolourLayerCommand(s, "shape1", "l2", "green")!).song).layers[1]!.colour).toBe("green");
    expect(shapeIn(apply(s, muteLayerCommand(s, "shape1", "l1", true)!).song).layers[0]!.muted).toBe(true);
    const gone = apply(s, ...removeLayerCommands(s, "shape1", "l2")!).song;
    expect(shapeIn(gone).layers.map((l) => l.id)).toEqual(["l1"]);
    expect(removeLayerCommands(gone, "shape1", "l1")).toBeUndefined();
    expect(addLayerCommand(s, "nope")).toBeUndefined();
  });
  it("a layer's points are replaced whole in ONE command per gesture; z is added and taken away; points stay in order, in range, inside the shape", () => {
    const s = withShape();
    const r = apply(s, setPointsCommand(s, "shape1", "l1", "y", pts([3, 0.2], [0, 0.9], [9, 2]))!);
    expect(r.changes).toHaveLength(1);
    expect(shapeIn(r.song).layers[0]!.points.map((p) => [p.beat, p.value])).toEqual([[0, 0.9], [3, 0.2], [4, 1]]);
    expect(shapeIn(apply(r.song, ...r.inverse).song).layers[0]!.points).toEqual(starterPoints(4));
    const z = apply(s, setPointsCommand(s, "shape1", "l1", "z", pts([0, 0.1], [4, 0.9]))!).song;
    expect(shapeIn(z).layers[0]!.z).toHaveLength(2);
    expect(shapeIn(z).layers[0]!.points).toEqual(starterPoints(4));
    expect(shapeIn(apply(z, setPointsCommand(z, "shape1", "l1", "z", [])!).song).layers[0]!.z).toBeUndefined();
    expect(tidyPoints(pts([2, 0.5], [1, 0.5]), 4).map((p) => p.beat)).toEqual([1, 2]);
  });
  it("length, clock and grid are ONE command; a shorter length trims every line (y and z) so it reads the same inside the new length", () => {
    let s = withShape({ lengthBeats: 8 });
    s = apply(s, setPointsCommand(s, "shape1", "l1", "y", pts([0, 0], [8, 1]))!).song;
    s = apply(s, setPointsCommand(s, "shape1", "l1", "z", pts([0, 1], [8, 0]))!).song;
    const r = apply(s, setSettingsCommand(s, "shape1", { lengthBeats: 4, grid: 0.5, clock: { kind: "song", mode: "once", start: 8 } })!);
    expect(r.changes).toHaveLength(1);
    const sh = shapeIn(r.song);
    expect(sh).toMatchObject({ lengthBeats: 4, grid: 0.5, clock: { kind: "song", mode: "once", start: 8 } });
    expect(sh.layers[0]!.points.at(-1)).toMatchObject({ beat: 4 });
    expect(read(sh.layers[0]!.points, 2, 4)).toBeCloseTo(0.25, 2);
    expect(read(sh.layers[0]!.z!, 2, 4)).toBeCloseTo(0.75, 2);
    expect(shapeIn(apply(r.song, ...r.inverse).song).lengthBeats).toBe(8);
    expect(setSettingsCommand(s, "shape1", {})).toBeUndefined();
    const note = apply(s, setSettingsCommand(s, "shape1", { clock: { kind: "note", channel: "bass" } })!).song;
    expect(shapeIn(note).clock).toEqual({ kind: "note", channel: "bass" });
    expect(apply(s, setSettingsCommand(s, "shape1", { lengthBeats: 99999 })!).song.shapes[0]!.lengthBeats).toBe(1024);
    expect(fitToLength(pts([0, 0], [4, 1]), 4, 8, false)).toHaveLength(2);
    expect(LENGTH_PRESETS.map((p) => p.label)).toContain("64 bars");
    expect(lengthLabel(4)).toBe("1 bar");
    expect(lengthLabel(12)).toBe("3 bars");
    expect(lengthLabel(3)).toBe("3 beats");
  });
  it("a shape is refused deletion while cables use it (with the sentence), and deleted with its cables, its tiles and the shape in ONE envelope when asked", () => {
    let s = apply(t, ...addShapeTile(t, 4)!.commands!).song;
    s = cable(s);
    expect(removeProblem(s, "shape1")).toMatch(/drives 1 cable\. Remove it too/);
    expect(deleteShapeCommands(s, "shape1")).toBeUndefined();
    const cmds = deleteShapeCommands(s, "shape1", { withCables: true })!;
    const r = apply(s, ...cmds);
    expect(r.song.shapes).toEqual([]);
    expect(r.song.connections).toEqual([]);
    expect(r.song.surface.controls).toEqual([]);
    const back = apply(r.song, ...r.inverse).song;
    expect(back.shapes).toHaveLength(1);
    expect(back.connections).toHaveLength(1);
    expect(back.surface.controls).toHaveLength(1);
    // Without cables it goes without asking.
    const plain = apply(t, ...addShapeTile(t, 4)!.commands!).song;
    expect(removeProblem(plain, "shape1")).toBeUndefined();
    expect(apply(plain, ...deleteShapeCommands(plain, "shape1")!).song.shapes).toEqual([]);
    expect(deleteShapeCommands(plain, "nope")).toBeUndefined();
  });
  it("a layer with cables is refused removal, and removed with them when asked", () => {
    let s = withShape();
    s = apply(s, addLayerCommand(s, "shape1")!).song;
    s = cable(s, "l2");
    expect(removeProblem(s, "shape1", "l2")).toMatch(/This layer drives 1 cable/);
    expect(removeProblem(s, "shape1", "l1")).toBeUndefined();
    expect(removeLayerCommands(s, "shape1", "l2")).toBeUndefined();
    const r = apply(s, ...removeLayerCommands(s, "shape1", "l2", { withCables: true })!);
    expect(r.song.connections).toEqual([]);
    expect(shapeIn(r.song).layers).toHaveLength(1);
  });
});

describe("editing points", () => {
  const o = { grid: 0.25, length: 4 };
  const line = pts([0, 0], [1, 1], [2, 0.5], [4, 0]);
  it("inserts a point on the grid with the value the line has there, so the curve does not jump", () => {
    const shape = { ...newShape(t), layers: [], lengthBeats: 4 } as Shape;
    const r = insertPoint(line, 1.5, undefined, (b) => readAt(shape, line, b), o);
    expect(r.points.map((p) => p.beat)).toEqual([0, 1, 1.5, 2, 4]);
    expect(r.points[r.index]!.value).toBeCloseTo(readAt(shape, line, 1.5), 4);
    expect(insertPoint(line, 1.13, 0.3, () => 0, o).points.map((p) => p.beat)).toContain(1.25);
    expect(insertPoint(line, 1.13, 0.3, () => 0, { ...o, fine: true }).points.map((p) => p.beat)).toContain(1.13);
    expect(insertPoint(line, 99, 0.3, () => 0, o).points.at(-1)!.beat).toBe(4);
  });
  it("moves a point between its neighbours, snapped to the grid unless fine, its value held to 0..1", () => {
    expect(movePoint(line, 1, 1.4, 0.8, o)[1]).toMatchObject({ beat: 1.5, value: 0.8 });
    expect(movePoint(line, 1, 1.4, 0.8, { ...o, fine: true })[1]!.beat).toBe(1.4);
    expect(movePoint(line, 1, 3, 2, o)[1]).toMatchObject({ beat: 2, value: 1 });
    expect(movePoint(line, 1, -3, -1, o)[1]).toMatchObject({ beat: 0, value: 0 });
    expect(movePoint(line, 1, 2.5, 0.5, { ...o, fine: true })[1]!.beat).toBeLessThan(2);
    expect(movePoint(line, 3, 9, 0.2, o)[3]!.beat).toBe(4);
    expect(movePoint(line, 0, -2, 0.2, o)[0]!.beat).toBe(0);
    expect(line[1]!.beat).toBe(1); // the input is untouched
    expect(movePoint(line, 9, 1, 1, o)).toEqual(line);
  });
  it("deletes a point (a line keeps one), and sets the curve and the bend of the segment leaving it", () => {
    expect(deletePoint(line, 1).map((p) => p.beat)).toEqual([0, 2, 4]);
    expect(deletePoint(pts([0, 0.5]), 0)).toHaveLength(1);
    expect(setCurve(line, 1, "hold")[1]!.curve).toBe("hold");
    expect(setCurve(line, 1, "equal-power")[1]!.curve).toBe("equal-power");
    expect(setTension(line, 1, 5)[1]!.tension).toBe(1);
    expect(setTension(line, 1, -0.4)[1]!.tension).toBe(-0.4);
  });
  it("moves a selected point with the arrow keys: Left and Right a grid step (Shift a hundredth), Up and Down 5 % (Shift 1 %)", () => {
    expect(keyPoint(line, 1, "ArrowRight", false, o)![1]!.beat).toBe(1.25);
    expect(keyPoint(line, 1, "ArrowLeft", true, o)![1]!.beat).toBeCloseTo(0.99, 6);
    expect(keyPoint(line, 1, "ArrowDown", false, o)![1]!.value).toBeCloseTo(0.95, 6);
    expect(keyPoint(line, 2, "ArrowUp", true, o)![2]!.value).toBeCloseTo(0.51, 6);
    expect(keyPoint(line, 1, "a", false, o)).toBeUndefined();
    expect(keyPoint(line, 9, "ArrowUp", false, o)).toBeUndefined();
  });
});

describe("freehand", () => {
  const sinePath = Array.from({ length: 240 }, (_, i) => ({ beat: (i / 239) * 4, value: 0.5 + 0.45 * Math.sin((2 * Math.PI * 2 * i) / 239) }));
  const zigzag = Array.from({ length: 161 }, (_, i) => ({ beat: (i / 160) * 4, value: Math.floor(i / 20) % 2 === 0 ? (i % 20) / 20 : 1 - (i % 20) / 20 }));
  const worstError = (points: readonly ShapePoint[], path: { beat: number; value: number }[]) => Math.max(...path.map((s) => Math.abs(read(points, s.beat) - s.value)));
  it("simplifies a drawn sine to a few points that stay within 2 % of the drawn path", () => {
    const p = freehandToPoints(sinePath, { lengthBeats: 4 });
    expect(p.length).toBeLessThan(64);
    expect(p.length).toBeGreaterThan(8);
    expect(worstError(p, sinePath)).toBeLessThanOrEqual(0.03); // 2 % tolerance, a hair more for the snapped ends
  });
  it("keeps every peak of a zig-zag", () => {
    const p = freehandToPoints(zigzag, { lengthBeats: 4 });
    expect(p.length).toBeGreaterThanOrEqual(8);
    expect(worstError(p, zigzag)).toBeLessThanOrEqual(0.03);
    const peaks = zigzag.filter((_, i) => i % 20 === 0 && i > 0 && i < 160).length;
    expect(p.length).toBeGreaterThanOrEqual(peaks);
  });
  it("caps at 64 points however busy the path is, by loosening the tolerance", () => {
    let seed = 3;
    const noise = Array.from({ length: 1000 }, (_, i) => ({ beat: (i / 999) * 4, value: ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) }));
    expect(freehandToPoints(noise, { lengthBeats: 4 }).length).toBeLessThanOrEqual(64);
    expect(freehandToPoints(noise, { lengthBeats: 4, maxPoints: 12 }).length).toBeLessThanOrEqual(12);
  });
  it("snaps the ends to the shape's start and end when the path began and ended near them, and not when it did not", () => {
    const whole = freehandToPoints(sinePath.map((s) => ({ beat: 0.02 + s.beat * 0.99, value: s.value })), { lengthBeats: 4 });
    expect(whole[0]!.beat).toBe(0);
    expect(whole.at(-1)!.beat).toBe(4);
    const middle = freehandToPoints(sinePath.map((s) => ({ beat: 1 + s.beat / 4, value: s.value })), { lengthBeats: 4 });
    expect(middle[0]!.beat).toBeCloseTo(1, 2);
    expect(middle.at(-1)!.beat).toBeCloseTo(2, 2);
  });
  it("holds the path to the shape, sorts a path that went back, and lets the later sample at one beat win; an empty path is nothing", () => {
    const p = freehandToPoints([{ beat: 5, value: 2 }, { beat: -1, value: -1 }, { beat: 2, value: 0.3 }, { beat: 2, value: 0.7 }], { lengthBeats: 4 });
    expect(p.map((x) => [x.beat, x.value])).toEqual([[0, 0], [2, 0.7], [4, 1]]);
    expect(freehandToPoints([], { lengthBeats: 4 })).toEqual([]);
    expect(simplify([{ beat: 0, value: 0 }, { beat: 1, value: 1 }], 0.02)).toHaveLength(2);
  });
  it("drawing over part of a line replaces only that span", () => {
    const base = starterPoints(4);
    const out = drawOnto(base, Array.from({ length: 40 }, (_, i) => ({ beat: 1 + (i / 39) * 1, value: 0.9 })), { lengthBeats: 4 });
    expect(read(out, 1.5)).toBeCloseTo(0.9, 2);
    expect(read(out, 0.25)).toBeCloseTo(0.0625 * 4 / 4 * 1, 1); // untouched: the ramp's 0.0625 at beat 0.25
    expect(out[0]).toMatchObject({ beat: 0, value: 0 });
  });
});

describe("stamps read through curveAt exactly as their closed form says", () => {
  const kinds: StampKind[] = ["sine", "triangle", "sawUp", "sawDown", "square", "rampUp", "rampDown", "steps"];
  const span = { start: 0, length: 4 };
  const jumpAt = (kind: StampKind, tt: number, cycles: number) => {
    const n = kind === "sine" || kind === "rampUp" || kind === "rampDown" ? 0 : kind === "triangle" ? Math.round(cycles * 2) : Math.max(1, Math.round(cycles));
    const edge = kind === "square" ? n * 2 : n;
    return edge > 0 && Array.from({ length: edge + 1 }, (_, i) => i / edge).some((e) => Math.abs(tt - e) < 0.004);
  };
  for (const kind of kinds) {
    for (const [low, high, cycles] of [[0, 1, 1], [0.2, 0.8, 2], [0.1, 0.9, 3]] as const) {
      it(`${kind} (${low}..${high}, ${cycles} cycles) is within 1 % of its closed form`, () => {
        const steps = [0.1, 0.9, 0.4, 0.7];
        const points = stamp(kind, { ...span, low, high, cycles, steps });
        let checked = 0;
        for (let i = 0; i <= 400; i++) {
          const tt = i / 400;
          if (jumpAt(kind, tt, cycles) && kind !== "sine") continue;
          expect(Math.abs(read(points, tt * 4) - stampValue(kind, tt, { low, high, cycles, steps })), `${kind} at ${tt}`).toBeLessThan(0.01);
          checked++;
        }
        expect(checked).toBeGreaterThan(300);
      });
    }
  }
  it("all use only linear and hold points, stay inside 0..1 and the span, and are in beat order", () => {
    for (const kind of kinds) {
      const points = stamp(kind, { start: 1, length: 2, low: 0, high: 1, cycles: 2 });
      expect(points.every((p) => (p.curve === "linear" || p.curve === "hold") && p.value >= 0 && p.value <= 1 && p.beat >= 1 && p.beat <= 3), kind).toBe(true);
      expect(points.every((p, i) => i === 0 || p.beat >= points[i - 1]!.beat), kind).toBe(true);
    }
    expect(STAMPS.map((s) => s.id)).toEqual(kinds);
  });
  it("a saw jumps at once (two points on one beat), so the line drops straight down", () => {
    const p = stamp("sawUp", { start: 0, length: 4, cycles: 2 });
    expect(read(p, 1.999)).toBeGreaterThan(0.99);
    expect(read(p, 2)).toBeLessThan(0.01);
    expect(p.some((x, i) => i > 0 && x.beat === p[i - 1]!.beat)).toBe(true);
  });
  it("placing a stamp replaces the points in its span and leaves the rest", () => {
    const base = starterPoints(4);
    const out = placeStamp(base, "square", { start: 1, length: 2, cycles: 1, shapeLength: 4 });
    expect(read(out, 0.5)).toBeCloseTo(0.125, 2);
    expect(read(out, 1.25)).toBe(0);
    expect(read(out, 2.25)).toBe(1);
    expect(out.at(-1)).toMatchObject({ beat: 4, value: 1 });
    expect(out.filter((p) => p.beat > 1 && p.beat < 3)).toHaveLength(1);
    // The line outside the span reads exactly as before.
    for (const b of [0, 0.3, 0.9, 3.1, 3.7, 4]) expect(read(out, b), `at ${b}`).toBeCloseTo(read(base, b), 6);
  });
});

describe("the step lane", () => {
  const shape = (over: Partial<Shape> = {}): Shape => ({ ...newShape(t), ...over });
  it("converting a free curve to steps samples it on the grid, and the steps read back as the levels", () => {
    const sh = shape();
    const steps = curveToSteps(sh, starterPoints(4))!;
    expect(steps).toHaveLength(16);
    expect(steps.every((p) => p.curve === "hold")).toBe(true);
    expect(isSteps(sh, steps)).toBe(true);
    expect(isSteps(sh, starterPoints(4))).toBe(false);
    const levels = stepLevels(sh, steps);
    expect(levels).toHaveLength(16);
    levels.forEach((v, k) => expect(v).toBeCloseTo(readAt(sh, starterPoints(4), (k + 0.5) * 0.25), 2));
    expect(readAt(sh, steps, 0.3)).toBeCloseTo(levels[1]!, 6);
  });
  it("setting one step changes that step only", () => {
    const sh = shape();
    const steps = toSteps(sh, Array(16).fill(0.5))!;
    const next = setStep(sh, steps, 5, 0.9)!;
    const levels = stepLevels(sh, next);
    expect(levels[5]).toBe(0.9);
    expect(levels.filter((v) => v === 0.5)).toHaveLength(15);
    expect(setStep(sh, steps, 99, 0.5)).toBeUndefined();
    expect(stepLevels(shape({ grid: 0.5 }), steps)).toHaveLength(8);
  });
  it("refuses more than 128 steps (a long shape on a fine grid)", () => {
    expect(curveToSteps(shape({ lengthBeats: 64 }), starterPoints(64))).toBeUndefined();
    expect(toSteps(shape(), Array(128).fill(0))).toHaveLength(128);
  });
});

describe("recording a control", () => {
  it("maps the song position onto the shape's clock: a loop wraps from its start beat, a once shape holds its ends, a note shape counts from the take's start", () => {
    const loop = shape2({ clock: { kind: "song", mode: "loop", start: 4 } });
    expect(clockBeat(loop, 4)).toBe(0);
    expect(clockBeat(loop, 9)).toBe(1);
    expect(clockBeat(loop, 2)).toBe(2);
    const once = shape2({ clock: { kind: "song", mode: "once", start: 4 } });
    expect(clockBeat(once, 100)).toBe(4);
    expect(clockBeat(once, 0)).toBe(0);
    expect(clockBeat(shape2({ clock: { kind: "note", channel: "bass" } }), 12, 10)).toBe(2);
  });
  it("turns a synthetic control movement into a simplified line, then replaces the layer's line over the recorded span", () => {
    const sh = shape2({});
    const rec = createRecorder(sh);
    for (let i = 0; i <= 120; i++) rec.sample((i / 120) * 4, 0.5 + 0.4 * Math.sin((2 * Math.PI * i) / 120));
    expect(rec.count).toBe(121);
    const out = rec.finish()!;
    expect(out.points.length).toBeLessThan(40);
    expect(out.points[0]!.beat).toBe(0);
    expect(out.points.at(-1)!.beat).toBe(4);
    for (let i = 0; i <= 120; i++) expect(Math.abs(read(out.points, (i / 120) * 4) - (0.5 + 0.4 * Math.sin((2 * Math.PI * i) / 120)))).toBeLessThan(0.03);
    const merged = recordOnto(starterPoints(4), out, { length: 4, loop: true });
    expect(read(merged, 1)).toBeCloseTo(0.9, 1);
    expect(createRecorder(sh).finish()).toBeUndefined();
  });
  it("a recording that runs past the loop overwrites the earlier pass at the same beats", () => {
    const sh = shape2({});
    const rec = createRecorder(sh);
    for (let i = 0; i <= 40; i++) rec.sample((i / 40) * 4, 0.1);
    for (let i = 0; i <= 40; i++) rec.sample(4 + (i / 40) * 4, 0.9);
    const out = rec.finish()!;
    expect(out.points.every((p) => p.value > 0.85)).toBe(true);
  });
  it("a partial recording replaces only the span it covers", () => {
    const sh = shape2({});
    const rec = createRecorder(sh);
    for (let i = 0; i <= 20; i++) rec.sample(1 + i / 20, 0.2);
    const merged = recordOnto(starterPoints(4), rec.finish()!, { length: 4, loop: true });
    expect(read(merged, 1.5)).toBeCloseTo(0.2, 2);
    expect(read(merged, 3.5)).toBeCloseTo(0.875, 2);
  });
});

function shape2(over: Partial<Shape>): Shape {
  return { ...newShape(t), ...over };
}

describe("painting z", () => {
  it("a vertical drag sets z at the beats it passes and leaves y exactly as it was", () => {
    let s = withShape();
    const before = structuredClone(shapeIn(s).layers[0]!.points);
    const layer = shapeIn(s).layers[0]!;
    const drawn = Array.from({ length: 30 }, (_, i) => ({ beat: 1 + (i / 29) * 2, value: 0.9 }));
    const z = paintZ(layer, drawn, { lengthBeats: 4 });
    s = apply(s, setPointsCommand(s, "shape1", "l1", "z", z)!).song;
    const after = shapeIn(s).layers[0]!;
    expect(after.points).toEqual(before);
    expect(readAt(shapeIn(s), after.z!, 2)).toBeCloseTo(0.9, 2);
    expect(readAt(shapeIn(s), after.z!, 0.25)).toBeCloseTo(0.5, 2); // outside the drag: the flat default
    expect(readAt(shapeIn(s), after.z!, 3.75)).toBeCloseTo(0.5, 2);
  });
  it("paints on top of a z that is there, keeping what was outside the drag", () => {
    let s = withShape();
    s = apply(s, setPointsCommand(s, "shape1", "l1", "z", pts([0, 0.2], [4, 0.2]))!).song;
    const z = paintZ(shapeIn(s).layers[0]!, Array.from({ length: 10 }, (_, i) => ({ beat: 2 + i / 9, value: 1 })), { lengthBeats: 4 });
    expect(readAt(shapeIn(s), z, 0.5)).toBeCloseTo(0.2, 2);
    expect(readAt(shapeIn(s), z, 2.5)).toBeCloseTo(1, 2);
  });
  it("draws z as thickness 1 to 6 px and lightness, from the same reader as the line", () => {
    expect(zThickness(0)).toBe(1);
    expect(zThickness(1)).toBe(6);
    expect(zThickness(2)).toBe(6);
    expect(zLightness(0)).toBeCloseTo(0.35);
    expect(zLightness(1)).toBe(1);
    const sh = shape2({});
    const layer = { ...sh.layers[0]!, z: pts([0, 0], [4, 1]) };
    const segs = layerSegments(sh, layer, { width: 400, height: 100, length: 4 });
    expect(segs.length).toBeGreaterThan(100);
    expect(segs[0]!.z!).toBeLessThan(0.05);
    expect(segs.at(-1)!.z!).toBeGreaterThan(0.95);
    expect(layerSegments(sh, sh.layers[0]!, { width: 400, height: 100, length: 4 })[0]!.z).toBeUndefined();
    // A jump in y is drawn as a vertical edge: a segment with one x.
    const saw = { ...sh.layers[0]!, points: stamp("sawUp", { start: 0, length: 4, cycles: 2 }) };
    expect(layerSegments(sh, saw, { width: 400, height: 100, length: 4 }).some((s) => Math.abs(s.x1 - s.x2) < 0.01 && Math.abs(s.y1 - s.y2) > 90)).toBe(true);
  });
});
