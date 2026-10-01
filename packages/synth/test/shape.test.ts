// Reading a painted shape: the same numbers for the page's drawing and the engine's modulation.
import { describe, expect, it } from "vitest";
import { bend, curveAt, layerValue, Shape } from "../src/index.ts";

const pt = (beat: number, value: number, extra: Record<string, unknown> = {}) => ({ beat, value, curve: "linear" as const, tension: 0, ...extra });

describe("curveAt", () => {
  it("interpolates straight lines and holds the ends when not looping", () => {
    const p = [pt(1, 0), pt(3, 1)];
    expect(curveAt(p, 0, 4, false)).toBe(0);
    expect(curveAt(p, 2, 4, false)).toBeCloseTo(0.5, 9);
    expect(curveAt(p, 3.5, 4, false)).toBe(1);
    expect(curveAt([], 1, 4, true)).toBe(0);
    expect(curveAt([pt(2, 0.7)], 9, 4, true)).toBe(0.7);
  });
  it("loops: the last point joins the first across the end, and beat wraps", () => {
    const p = [pt(1, 0), pt(3, 1)]; // wrap segment runs 3 -> 5 (= 1 of the next cycle), value 1 -> 0
    expect(curveAt(p, 4, 4, true)).toBeCloseTo(0.5, 9);
    expect(curveAt(p, 0, 4, true)).toBeCloseTo(0.5, 9);
    expect(curveAt(p, 0.5, 4, true)).toBeCloseTo(0.25, 9);
    expect(curveAt(p, 6, 4, true)).toBeCloseTo(curveAt(p, 2, 4, true), 9);
    expect(curveAt(p, -2, 4, true)).toBeCloseTo(curveAt(p, 2, 4, true), 9);
  });
  it("a step lane is points with the hold curve", () => {
    const p = [pt(0, 0.2, { curve: "hold" }), pt(1, 0.9, { curve: "hold" }), pt(2, 0.5, { curve: "hold" })];
    expect(curveAt(p, 0.99, 4, false)).toBe(0.2);
    expect(curveAt(p, 1, 4, false)).toBe(0.9);
    expect(curveAt(p, 3.9, 4, true)).toBe(0.5);
  });
  it("tension bends a segment without moving its ends, and curves shape it", () => {
    expect(bend(0.5, 0)).toBe(0.5);
    expect(bend(0.5, 1)).toBeGreaterThan(0.9);
    expect(bend(0.5, -1)).toBeLessThan(0.1);
    const up = [pt(0, 0, { tension: 1 }), pt(2, 1)];
    expect(curveAt(up, 0, 4, false)).toBe(0);
    expect(curveAt(up, 2, 4, false)).toBe(1);
    expect(curveAt(up, 1, 4, false)).toBeGreaterThan(0.9);
    expect(curveAt([pt(0, 0, { curve: "exponential" }), pt(2, 1)], 1, 4, false)).toBeCloseTo(0.25, 9);
    expect(curveAt([pt(0, 0, { curve: "logarithmic" }), pt(2, 1)], 1, 4, false)).toBeCloseTo(0.75, 9);
  });
  it("two points on one beat are a vertical edge: the later one rules from that beat on (stamps rely on it)", () => {
    const p = [pt(0, 0), pt(2, 1), pt(2, 0), pt(4, 1)]; // a saw: ramp, drop, ramp
    expect(curveAt(p, 1.999, 4, false)).toBeGreaterThan(0.99);
    expect(curveAt(p, 2, 4, false)).toBe(0);
    expect(curveAt(p, 3, 4, false)).toBeCloseTo(0.5, 9);
    const sq = [pt(0, 1, { curve: "hold" }), pt(2, 1, { curve: "hold" }), pt(2, 0, { curve: "hold" })];
    expect(curveAt(sq, 1.5, 4, true)).toBe(1);
    expect(curveAt(sq, 2, 4, true)).toBe(0);
    expect(curveAt(sq, 3.9, 4, true)).toBe(0);
  });
  it("reads unsorted points as if sorted, and is monotone on a rising ramp", () => {
    const p = [pt(3, 1), pt(1, 0)];
    expect(curveAt(p, 2, 4, false)).toBeCloseTo(0.5, 9);
    let last = -1;
    for (let b = 1; b <= 3; b += 0.01) { const v = curveAt([pt(1, 0), pt(3, 1)], b, 4, false); expect(v).toBeGreaterThanOrEqual(last); last = v; }
  });
});

describe("layerValue", () => {
  const shape = Shape.parse({ id: "s", lengthBeats: 4, layers: [
    { id: "red", points: [{ beat: 0, value: 0 }, { beat: 4, value: 1 }], z: [{ beat: 0, value: 1 }, { beat: 4, value: 0 }] },
    { id: "blue", points: [{ beat: 0, value: 0.5 }], muted: true },
  ] });
  it("gives y and z of a layer, undefined for an unpainted axis or a muted layer", () => {
    const [red, blue] = shape.layers;
    expect(layerValue(shape, red!, "y", 1)).toBeCloseTo(0.25, 9);
    expect(layerValue(shape, red!, "z", 1)).toBeCloseTo(0.75, 9);
    expect(layerValue(shape, blue!, "y", 1)).toBeUndefined();
    expect(layerValue(shape, { ...red!, z: undefined }, "z", 1)).toBeUndefined();
  });
  it("a looping song shape repeats; a once shape and a note shape hold their last value", () => {
    const red = shape.layers[0]!;
    expect(layerValue(shape, red, "y", 5)).toBeCloseTo(layerValue(shape, red, "y", 1)!, 9);
    const once = Shape.parse({ ...shape, clock: { kind: "song", mode: "once", start: 8 } });
    expect(layerValue(once, red, "y", 9)).toBe(1);
    const note = Shape.parse({ ...shape, clock: { kind: "note", channel: "bass" } });
    expect(layerValue(note, red, "y", 9)).toBe(1);
    expect(layerValue(note, red, "y", 2)).toBeCloseTo(0.5, 9);
  });
});
