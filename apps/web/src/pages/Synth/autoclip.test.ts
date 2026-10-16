import { beforeEach, describe, expect, it } from "vitest";
import { curveAt, type Shape, type ShapePoint } from "@creation-studio/synth";
import { clipEnvelope, editPoints, hitClip, localBeat, strokePoints, valueAtY, visiblePoints, type PointEdit } from "./autoclip.ts";
import { modMini, placeShapeCommands } from "./playlist.ts";
import { addShapeCommand, uniqueShapeTileCommands } from "./shapes.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { automationOn, rideCore, targetAutomationCommands } from "./automation.ts";
import { targetCatalog } from "./bay.ts";
import { resetPlaylist, setPlaylist } from "./playlistui.ts";
import { specOf } from "@creation-studio/synth";

const pt = (beat: number, value: number, curve: ShapePoint["curve"] = "linear"): ShapePoint => ({ beat, value, curve, tension: 0 });
const shape = (): Shape => ({ id: "auto", name: "Sweep", lengthBeats: 8, clock: { kind: "blocks" }, grid: 0.25, layers: [{ id: "line", name: "Cutoff", colour: "amber", muted: false, points: [pt(0, 0), pt(4, 1)], z: [pt(0, 0.5)] }] });
beforeEach(resetPlaylist);

function placed() {
  const store = createSynthStore(psyTemplate());
  const sh = shape();
  expect(store.getState().edit("Place", [addShapeCommand(sh), ...placeShapeCommands({ ...store.getState().song, shapes: [sh] }, sh.id)!.commands])).toBe(true);
  return { store, sh };
}

describe("automation clip clock", () => {
  it("maps x across offset, slices and repeated pattern clocks, without scaling to shape length", () => {
    const c = { offset: 3, length: 10, patternLength: 4, ppb: 20 };
    expect([0, 10, 20, 40, 100, 200].map((x) => localBeat(x, c))).toEqual([3, 3.5, 0, 1, 0, 1]);
    expect(localBeat(-20, c)).toBe(3);
    expect(localBeat(9999, c)).toBe(1);
    expect([valueAtY(-1, 40), valueAtY(20, 40), valueAtY(50, 40)]).toEqual([1, 0.5, 0]);
  });
  it("hit tests repeated points by source index, and segments through the shared curve reader", () => {
    const points = [pt(0, 0), pt(2, 1), pt(4, 0)], c = { offset: 1, length: 7, patternLength: 4, ppb: 20 };
    expect(visiblePoints(points, c).filter((p) => p.index === 1).map((p) => p.x)).toEqual([20, 100]);
    expect(hitClip(points, 100, 0, 40, c)).toMatchObject({ kind: "point", index: 1, cycle: 1 });
    expect(hitClip(points, 80, 20, 40, c)).toMatchObject({ kind: "segment", index: 0 });
    expect(hitClip(points, 80, 2, 40, c)).toBeUndefined();
  });
});

describe("paint automation", () => {
  it("smooths a stroke to points, replaces only its span and keeps reverse strokes", () => {
    const old = [pt(0, 0), pt(4, 0)];
    const samples = Array.from({ length: 101 }, (_, i) => ({ beat: 1 + i / 50, value: 0.2 + i / 200 }));
    for (const stroke of [samples, [...samples].reverse()]) {
      const next = strokePoints(old, stroke, 4);
      expect(next.length).toBeLessThan(10);
      expect(curveAt(next, 2, 4, false)).toBeCloseTo(0.45);
      expect(curveAt(next, 0.5, 4, false)).toBe(0);
      expect(curveAt(next, 3.5, 4, false)).toBe(0);
    }
  });
  it("preserves nonlinear tails outside a painted span", () => {
    const old = [{ ...pt(0, 0), curve: "exponential" as const, tension: 0.4 }, pt(4, 1)];
    const next = strokePoints(old, [{ beat: 1, value: 0.8 }, { beat: 2, value: 0.1 }], 4);
    for (const beat of [0.1, 0.4, 0.9, 2.1, 2.7, 3.9]) expect(Math.abs(curveAt(next, beat, 4, false) - curveAt(old, beat, 4, false))).toBeLessThan(2e-5);
  });
  it("splits sparse strokes at repeats without drawing a line backwards across the pattern", () => {
    const next = strokePoints([pt(0, 0), pt(4, 0)], [{ beat: 3, value: 0.2 }, { beat: 5, value: 0.8 }], 4);
    expect(curveAt(next, 3.5, 4, false)).toBeCloseTo(0.35);
    expect(curveAt(next, 0.5, 4, false)).toBeCloseTo(0.65);
    expect(curveAt(next, 2, 4, false)).toBe(0);
    const back = strokePoints([pt(0, 0), pt(4, 0)], [{ beat: 5, value: 0.8 }, { beat: 3, value: 0.2 }], 4);
    expect(curveAt(back, 3.5, 4, false)).toBeCloseTo(0.35);
    expect(curveAt(back, 0.5, 4, false)).toBeCloseTo(0.65);
  });
  it("finishes a whole pass at its endpoint rather than repainting beat zero with the end value", () => {
    const next = strokePoints([], [{ beat: 0, value: 0 }, { beat: 4, value: 1 }], 4);
    expect(next).toEqual([pt(0, 0), pt(4, 1)]);
  });
  it("step mode fills every touched grid cell with hold points, including cells skipped by the pointer", () => {
    const next = strokePoints([], [{ beat: 0.12, value: 0.2 }, { beat: 0.88, value: 0.8 }], 4, 0.25);
    expect(next.every((p) => p.curve === "hold" && Math.abs(p.beat / 0.25 - Math.round(p.beat / 0.25)) < 1e-9)).toBe(true);
    expect(next.map((p) => p.beat)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(curveAt(next, 0.51, 4, false)).toBe(curveAt(next, 0.74, 4, false));
  });
});

describe("one completed gesture, one envelope", () => {
  const edits: PointEdit[] = [
    { kind: "add", beat: 2, value: 0.3 },
    { kind: "move", index: 0, beat: 1, value: 0.7 },
    { kind: "delete", index: 1 },
    { kind: "tension", index: 0, tension: 0.75 },
    { kind: "curve", index: 0, curve: "hold" },
  ];
  for (const edit of edits) it(`${edit.kind} commits once and undo restores every layer and z`, () => {
    const { store, sh } = placed(), before = store.getState().song;
    const commands = clipEnvelope(sh, "line", editPoints(sh.layers[0]!.points, edit, 4, 0.25));
    expect(commands).toHaveLength(1);
    expect(store.getState().edit("Gesture", JSON.parse(JSON.stringify(commands)))).toBe(true);
    expect(store.getState().undoStack).toHaveLength(2);
    expect(store.getState().song.shapes[0]!.layers[0]!.z).toEqual(sh.layers[0]!.z);
    store.getState().undo();
    expect(store.getState().song.shapes).toEqual(before.shapes);
  });
  it("extends a shorter shape when editing a longer pattern without changing the pattern clock", () => {
    const { store, sh } = placed();
    store.getState().edit("Longer pattern", [{ op: "update", coll: "patterns", id: "m1", patch: { lengthBeats: 12 } }]);
    const before = store.getState().song;
    const commands = clipEnvelope(sh, "line", [pt(0, 0), pt(10, 1)]);
    expect(commands).toHaveLength(1);
    expect(store.getState().edit("Extend shape", commands)).toBe(true);
    expect(store.getState().song.shapes[0]!.lengthBeats).toBe(10);
    expect(store.getState().song.patterns).toEqual(before.patterns);
    store.getState().undo();
    expect(store.getState().song.shapes).toEqual(before.shapes);
  });
  it("a tiled clip made unique keeps an independently editable Macros tile for each shape", () => {
    const { store, sh } = placed();
    const lane = store.getState().song.lanes.find((l) => l.blocks.some((b) => b.pattern === "m1"))!;
    const block = lane.blocks[0]!;
    store.getState().edit("Tile", [{ op: "add", coll: "surface/controls", item: { id: "tile", type: "shape", name: "Sweep", shape: sh.id, x: 0, y: 0, w: 2, h: 1, value: 0, latch: false } }]);
    const before = store.getState().song;
    const commands = uniqueShapeTileCommands(before, { op: "make_unique", lane: lane.id, block: block.id, newPattern: "unique" });
    if (!Array.isArray(commands)) throw new Error(commands.problem);
    expect(store.getState().edit("Unique", commands)).toBe(true);
    expect(store.getState().song.surface.controls.filter((c) => c.type === "shape").map((c) => c.shape)).toEqual([sh.id, "unique-shape"]);
    store.getState().undo();
    expect(store.getState().song.surface).toEqual(before.surface);
    expect(store.getState().song.shapes).toEqual(before.shapes);
  });
  it("clamps a moved point between its neighbours and tension to its range", () => {
    const points = [pt(0, 0), pt(2, 0.5), pt(4, 1)];
    expect(editPoints(points, { kind: "move", index: 1, beat: 9, value: -1 }, 4, 0.25)[1]).toMatchObject({ beat: 4, value: 0 });
    expect(editPoints(points, { kind: "tension", index: 0, tension: 9 }, 4, 0.25)[0]!.tension).toBe(1);
  });
  it("a painted stroke updates shared copies; make_unique edits only the copy, with one undo", () => {
    const { store, sh } = placed();
    const lane = store.getState().song.lanes.find((l) => l.blocks.some((b) => b.pattern === "m1"))!;
    const block = lane.blocks[0]!;
    store.getState().edit("Copy", [{ op: "add", coll: `lanes/${lane.id}/blocks`, item: { ...block, id: "copy", start: 12 } }]);
    const points = strokePoints(sh.layers[0]!.points, [{ beat: 0, value: 0.8 }, { beat: 4, value: 0.2 }], 4);
    const undoCount = store.getState().undoStack.length;
    store.getState().edit("Stroke", clipEnvelope(sh, "line", points));
    expect(store.getState().undoStack).toHaveLength(undoCount + 1);
    const shared = store.getState().song.shapes[0]!;
    expect(store.getState().song.patterns.filter((p) => p.kind === "automation").every((p) => p.kind === "automation" && p.shape === shared.id)).toBe(true);
    store.getState().edit("Unique", [{ op: "make_unique", lane: lane.id, block: "copy", newPattern: "unique" }]);
    const unique = store.getState().song.shapes.find((s) => s.id === "unique-shape")!;
    store.getState().edit("Copy stroke", clipEnvelope(unique, "line", [pt(0, 0.4)]));
    expect(store.getState().song.shapes.find((s) => s.id === sh.id)).toEqual(shared);
    store.getState().undo();
    expect(store.getState().song.shapes.find((s) => s.id === unique.id)).toEqual(unique);
  });
});

describe("clip preview", () => {
  it("samples a slice with its offset and a repeated block on the pattern clock", () => {
    const s = shape(); // shape length 8; pattern length 4
    const slice = modMini(s, 3, { offset: 1, length: 2, patternLength: 4 });
    [0.25, 0.5, 0.75].forEach((v, i) => expect(slice[i]).toBeCloseTo(v));
    const repeat = modMini(s, 5, { offset: 3, length: 8, patternLength: 4 });
    [0.75, 0.25, 0.75, 0.25, 0.75].forEach((v, i) => expect(repeat[i]).toBeCloseTo(v));
    expect(modMini(s, 3, { offset: 1, length: 2, patternLength: 4 })).toBe(slice);
    const revision = { ...s, layers: [{ ...s.layers[0]!, points: [pt(0, 1)] }] };
    expect(modMini(revision, 3, { offset: 1, length: 2, patternLength: 4 })).toEqual([1, 1, 1]);
  });
});

describe("automation cable follows the clip", () => {
  function fixture() {
    const store = createSynthStore(psyTemplate());
    const entry = targetCatalog(store.getState().song).find((e) => e.target.kind === "strip" && e.target.owner === "bass" && e.target.param === "pan")!;
    const plan = targetAutomationCommands(store.getState().song, entry, "Pan", 0, { start: 0, lengthBeats: 4 });
    expect(Array.isArray(plan)).toBe(true);
    store.getState().edit("Automate", plan as import("@creation-studio/synth").Command[]);
    const song = store.getState().song, pattern = song.patterns.find((p) => p.kind === "automation")!;
    const lane = song.lanes.find((l) => l.blocks.some((b) => b.pattern === pattern.id))!;
    const block = lane.blocks.find((b) => b.pattern === pattern.id)!;
    store.getState().edit("Copy", [{ op: "add", coll: `lanes/${lane.id}/blocks`, item: { ...block, id: "copy", start: 8 } }]);
    store.getState().edit("Unique", [{ op: "make_unique", lane: lane.id, block: "copy", newPattern: "unique" }]);
    return { store, entry, shape: song.shapes.at(-1)!.id };
  }
  it("uses the clip at the playhead, or the selected clip when dormant, rather than the last copied cable", () => {
    const { store, entry, shape } = fixture(), song = store.getState().song;
    expect(automationOn(song, entry.target, { beat: 1 })!.source).toMatchObject({ ref: shape });
    expect(automationOn(song, entry.target, { beat: 9 })!.source).toMatchObject({ ref: "unique-shape" });
    expect(automationOn(song, entry.target, { beat: 20, selected: ["copy"] })!.source).toMatchObject({ ref: "unique-shape" });
    setPlaylist({ selected: ["copy"] });
    expect(automationOn(song, entry.target, { beat: 20 })!.source).toMatchObject({ ref: "unique-shape" });
  });
  it("a long ride follows both the original and its unique copy in a single edit", () => {
    const { store, entry, shape } = fixture(), before = store.getState().song;
    const commands = rideCore(before, { target: entry.target, converter: specOf(entry.param), base: 0, build: () => undefined }, { samples: [{ beat: 1, value: -0.4 }, { beat: 9, value: 0.4 }], wrapped: false })!;
    expect(commands.some((c) => c.op === "update" && c.id === shape)).toBe(true);
    expect(commands.some((c) => c.op === "update" && c.id === "unique-shape")).toBe(true);
    const undoCount = store.getState().undoStack.length;
    expect(store.getState().edit("Ride across copies", commands)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(undoCount + 1);
    store.getState().undo();
    expect(store.getState().song.shapes).toEqual(before.shapes);
  });
  it("punches a recorded ride into the made-unique shape and keeps the original", () => {
    const { store, entry, shape } = fixture(), before = store.getState().song;
    const commands = rideCore(before, { target: entry.target, converter: specOf(entry.param), base: 0, build: () => undefined }, { samples: [{ beat: 8.5, value: -0.3 }, { beat: 9.5, value: 0.3 }], wrapped: false })!;
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ op: "update", coll: "shapes", id: "unique-shape" });
    expect(store.getState().edit("Ride", commands)).toBe(true);
    expect(store.getState().song.shapes.find((s) => s.id === shape)).toEqual(before.shapes.find((s) => s.id === shape));
  });
});
