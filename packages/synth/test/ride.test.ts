// recordedRide (A17): a touched control's motion becomes a shape, the span snapped, the line anchored, and playing it back through a modulation block gives the ride.
import { describe, expect, it } from "vitest";
import { compileSong, curveAt, EngineCore, NODE_KEY, recordedRide, resolve, simplifyRide, Song, songEvents, specOf, type RideSample, type ShapePoint } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const ramp = (from: number, to: number, a = 0, b = 1, n = 100): RideSample[] => Array.from({ length: n + 1 }, (_, i) => ({ beat: from + ((to - from) * i) / n, value: a + (b - a) * (i / n) }));
const read = (pts: ShapePoint[], len: number, beat: number) => curveAt(pts, beat, len, false);

describe("recordedRide", () => {
  it("nothing recorded gives nothing", () => {
    expect(recordedRide([])).toBeUndefined();
    expect(recordedRide([{ beat: Number.NaN, value: 0.5 }])).toBeUndefined();
  });
  it("a straight ride is two points, a triangle three", () => {
    const r = recordedRide(ramp(4, 8))!;
    expect(r.start).toBe(4);
    expect(r.lengthBeats).toBe(4);
    expect(r.points.map((p) => [p.beat, p.value])).toEqual([[0, 0], [4, 1]]);
    const tri = recordedRide([...ramp(4, 6, 0, 1), ...ramp(6, 8, 1, 0).slice(1)])!;
    expect(tri.points.map((p) => [p.beat, p.value])).toEqual([[0, 0], [2, 1], [4, 0]]);
  });
  it("snaps the span out to the grid (the start down, the end up) and keeps beats relative to the start", () => {
    const r = recordedRide(ramp(4.1, 7.9))!;
    expect(r.start).toBe(4);
    expect(r.lengthBeats).toBe(4);
    expect(r.points[0]!.beat).toBe(0);
    expect(r.points.at(-1)!.beat).toBe(4);
    const g = recordedRide(ramp(4.1, 7.9), { grid: 1 })!;
    expect([g.start, g.lengthBeats]).toEqual([4, 4]);
  });
  it("anchors both ends: the first value holds from the start of the span, the last to its end", () => {
    const r = recordedRide(ramp(4.1, 7.9, 0.3, 0.7))!;
    expect(r.points[0]).toMatchObject({ beat: 0, value: 0.3 });
    expect(r.points.at(-1)).toMatchObject({ beat: 4, value: 0.7 });
  });
  it("a tap is still a shape of one grid step, a held value a flat line", () => {
    const r = recordedRide([{ beat: 2.3, value: 0.6 }])!;
    expect([r.start, r.lengthBeats]).toEqual([2.25, 0.25]);
    expect(r.points.map((p) => [p.beat, p.value])).toEqual([[0, 0.6], [0.25, 0.6]]);
    const flat = recordedRide(Array.from({ length: 50 }, (_, i) => ({ beat: i * 0.1, value: 0.4 })))!;
    expect(flat.points.length).toBe(2);
  });
  it("sorts unordered samples, lets the later of two at one beat win, and clamps values", () => {
    const r = recordedRide([{ beat: 3, value: 1.5 }, { beat: 1, value: -1 }, { beat: 2, value: 0.5 }, { beat: 2, value: 0.9 }])!;
    expect(r.start).toBe(1);
    expect(r.points.map((p) => [p.beat, p.value])).toEqual([[0, 0], [1, 0.9], [2, 1]]);
  });
  it("reads back within the tolerance of every sample, and keeps to the point limit", () => {
    const wobble = Array.from({ length: 800 }, (_, i) => ({ beat: 8 + i * 0.01, value: 0.5 + 0.4 * Math.sin(i * 0.05) * Math.cos(i * 0.011) }));
    const r = recordedRide(wobble, { maxPoints: 24 })!;
    expect(r.points.length).toBeLessThanOrEqual(24);
    const tight = recordedRide(wobble, { tolerance: 0.01, maxPoints: 200 })!;
    for (const s of wobble) expect(Math.abs(read(tight.points, tight.lengthBeats, s.beat - tight.start) - s.value)).toBeLessThanOrEqual(0.0101);
    expect(tight.points.every((p) => p.curve === "linear" && p.tension === 0 && p.value >= 0 && p.value <= 1)).toBe(true);
  });
  it("simplifyRide keeps the ends and the corners", () => {
    const k = simplifyRide([{ beat: 0, value: 0 }, { beat: 1, value: 0.5 }, { beat: 2, value: 1 }, { beat: 3, value: 0 }], 0.01);
    expect(k.map((s) => s.beat)).toEqual([0, 2, 3]);
  });
});

describe("a ride played back through a modulation block (the recorder's whole path, no page)", () => {
  it("the control follows the recorded line inside the block and is back at its own value outside", () => {
    const samples = ramp(4, 8, 0.1, 0.9);
    const ride = recordedRide(samples)!;
    const s = Song.parse({
      schemaVersion: 1, id: "r", title: "R", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
      channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.1.0" }, state: { params: { cutoff: 400, sustain: 1, env_amount: 0 } } }] } }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [{ id: "n0", pitch: 40, start: 0, duration: 4, velocity: 0.9 }] } }, { id: "mp", kind: "automation", name: "Ride", lengthBeats: ride.lengthBeats, shape: "ride" }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 16 }] }, { id: "M", blocks: [{ id: "m1", pattern: "mp", start: ride.start, length: ride.lengthBeats }] }],
      shapes: [{ id: "ride", lengthBeats: ride.lengthBeats, layers: [{ id: "l1", points: ride.points }], clock: { kind: "blocks" } }],
      surface: { controls: [{ id: "s1", type: "slider", x: 0, y: 0, value: 0.5 }], pages: 1 },
      connections: [
        { id: "a", source: { kind: "shape", ref: "ride", layer: "l1", axis: "y" }, target: { kind: "control", ref: "s1" }, min: 0, max: 1, mode: "set" },
        { id: "c1", source: { kind: "control", ref: "s1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 6000, mode: "set" },
      ],
    });
    const compiled = compileSong(s, installedModules());
    const valueAt = (beat: number) => {
      const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, 48000);
      core.push(songEvents(s, compiled, 0, 20, 48000));
      const frames = Math.round(beat * 24000) + 256, out = [new Float32Array(frames), new Float32Array(frames)];
      for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
      return core.appliedValue(NODE_KEY, "control:s1")!;
    };
    expect(valueAt(3)).toBeCloseTo(0.5, 6);
    for (const beat of [4.5, 6, 7.5]) expect(valueAt(beat)).toBeCloseTo(0.1 + 0.8 * ((beat - 4) / 4), 2);
    expect(valueAt(9)).toBeCloseTo(0.5, 6);
    const spec = specOf(installedModules().get("psybass")!.params!.find((p) => p.name === "cutoff")!);
    expect(resolve(spec, 400, [{ c: { min: 200, max: 6000, curve: "linear", mode: "set", depth: 1, invert: false }, source: 0.5 }])).toBeGreaterThan(400);
  });
});
