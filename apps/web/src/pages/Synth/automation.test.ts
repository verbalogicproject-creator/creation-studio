import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { curveAt, moduleSpec, type NodeAddress } from "@creation-studio/synth";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { studioBridge, parameterMenu } from "./pluginbridge.ts";
import { rideCommands, replaceSpan } from "./automation.ts";
import { useAudio } from "./audio.ts";
import { rangeOf, startDrag, stepParam } from "@creation-studio/plugin-ui";

function fixture() {
  const raw = JSON.parse(readFileSync(new URL("../../../public/wam/psybass/descriptor.json", import.meta.url), "utf8"));
  setModuleFacts(parseDescriptor("psybass", raw));
  const spec = moduleSpec("psybass", raw), store = createSynthStore(psyTemplate());
  const channel = store.getState().song.channels.find((c) => c.instrument?.nodes[0]?.module.id === "psybass")!;
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: channel.instrument!.nodes[0]!.id };
  let beat = 1, playing = true;
  const hold = vi.fn(), live = vi.fn();
  const adapter = studioBridge(address, spec, { store, engine: { live, hold, touch: vi.fn(), applied: async () => undefined, ready: () => false, playing: () => playing, beat: () => beat } });
  return { ...adapter, store, spec, address, hold, live, beat: (n: number) => { beat = n; }, stop: () => { playing = false; useAudio.setState({ playing: true }); useAudio.setState({ playing: false }); } };
}
afterEach(() => { vi.useRealTimers(); });
describe("knob automation recorder", () => {
  it("takes over at touch-down and starts a drag from the playing value", async () => {
    const f = fixture();
    expect(f.store.getState().edit("Automate", parameterMenu(f.store.getState().song, f.address, f.spec, "cutoff").commands("automate")!)).toBe(true);
    f.moveApplied("cutoff", 900);
    const knob = f.spec.params.find((p) => p.name === "cutoff")!;
    const drag = startDrag(f.bridge, "cutoff", rangeOf(knob));
    expect(f.hold).toHaveBeenCalledWith(`${f.address.owner.kind === "channel" ? f.address.owner.id : ""}/${f.address.node}`, "cutoff", true);
    drag.move(1);
    expect(f.bridge.get("cutoff").gesture).toBeGreaterThan(900);
    drag.cancel();
    expect(f.hold.mock.calls.at(-1)![2]).toBe(false);
    expect(f.store.getState().undoStack).toHaveLength(1);
    f.dispose();
  });
  it("steps wheel and arrow automation from the playing value", async () => {
    const f = fixture();
    expect(f.store.getState().edit("Automate", parameterMenu(f.store.getState().song, f.address, f.spec, "cutoff").commands("automate")!)).toBe(true);
    f.moveApplied("cutoff", 900);
    const knob = f.spec.params.find((p) => p.name === "cutoff")!;
    expect(await stepParam(f.bridge, "cutoff", rangeOf(knob), 1)).toBe(true);
    expect(f.live.mock.calls.some((call) => call[1] > 900)).toBe(true);
    expect(f.store.getState().undoStack).toHaveLength(2);
    f.dispose();
  });
  it("arms without editing, samples at 10 ms, and creates one undoable take", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const f = fixture();
    expect(await f.bridge.menu!.run("cutoff", "record-automation")).toBe(true);
    expect(f.store.getState().undoStack).toHaveLength(0);
    expect(f.bridge.get("cutoff").automation?.armed).toBe(true);
    const g = f.bridge.begin(["cutoff"]);
    g.set("cutoff", 500); f.beat(1.1); vi.advanceTimersByTime(5);
    g.set("cutoff", 1000); f.beat(1.5); vi.advanceTimersByTime(5);
    g.set("cutoff", 4000); f.beat(2); vi.advanceTimersByTime(10);
    expect(g.commit()).toBe(true);
    expect(f.store.getState().undoStack).toHaveLength(1);
    const song = f.store.getState().song, shape = song.shapes.at(-1)!;
    expect(shape.layers[0]!.points.some((p) => p.beat === 0.1)).toBe(false);
    expect(f.bridge.get("cutoff").base).toBe(250);
    expect(shape.clock.kind).toBe("blocks"); expect(shape.lengthBeats).toBe(1);
    expect(shape.layers[0]!.points.at(-1)!.value).toBeGreaterThan(shape.layers[0]!.points[0]!.value);
    expect(song.connections.at(-1)!.source.kind).toBe("shape");
    expect(f.hold.mock.calls.map((x) => x[2])).toEqual([true, false]);
    expect(g.commit()).toBe(false);
    f.store.getState().undo(); expect(f.store.getState().song.shapes).toHaveLength(0);
    f.dispose();
  });
  it("stopping finishes the take once; cancellation discards it and releases touch", async () => {
    const f = fixture(); await f.bridge.menu!.run("cutoff", "record-automation");
    let g = f.bridge.begin(["cutoff"]); g.set("cutoff", 800); f.stop();
    expect(f.store.getState().undoStack).toHaveLength(1); expect(g.commit()).toBe(false);
    g = f.bridge.begin(["cutoff"]); g.set("cutoff", 900); g.cancel();
    expect(f.store.getState().undoStack).toHaveLength(1); f.dispose();
  });
  it("touching an automated knob punches only the ridden span, without arming or adding a cable", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const f = fixture();
    expect(f.store.getState().edit("Automate", parameterMenu(f.store.getState().song, f.address, f.spec, "cutoff").commands("automate")!)).toBe(true);
    const old = f.store.getState().song.shapes[0]!.layers[0]!.points;
    f.beat(2); const g = f.bridge.begin(["cutoff"]); g.set("cutoff", 600);
    f.beat(3); vi.advanceTimersByTime(10); g.set("cutoff", 1000);
    expect(g.commit(), f.store.getState().error).toBe(true);
    const song = f.store.getState().song, points = song.shapes[0]!.layers[0]!.points;
    expect(song.shapes).toHaveLength(1); expect(song.connections).toHaveLength(1);
    expect(f.store.getState().undoStack).toHaveLength(2);
    expect(points[0]).toEqual(old[0]); expect(points.at(-1)).toEqual(old.at(-1));
    expect(curveAt(points, 1, 16, false)).toBe(curveAt(old, 1, 16, false));
    expect(curveAt(points, 4, 16, false)).toBe(curveAt(old, 4, 16, false));
    f.dispose();
  });
  it("places a wrapped take over the loop and keeps both sides of its seam", () => {
    const f = fixture(); const song = f.store.getState().song;
    const start = song.loop.start, end = song.loop.end;
    const commands = rideCommands(song, f.address, f.spec, "cutoff", { wrapped: true, samples: [{ beat: end - 0.5, value: 500 }, { beat: end - 0.1, value: 800 }, { beat: start + 0.1, value: 1500 }, { beat: start + 0.5, value: 3000 }] })!;
    expect(f.store.getState().edit("wrapped", commands), f.store.getState().error).toBe(true);
    const next = f.store.getState().song, shape = next.shapes[0]!;
    expect(shape.lengthBeats).toBe(end - start);
    const pattern = next.patterns.find((p) => p.kind === "automation")!;
    expect(next.lanes.flatMap((l) => l.blocks).find((b) => b.pattern === pattern.id)).toMatchObject({ start, length: end - start });
    expect(shape.layers[0]!.points[0]!.value).toBeGreaterThan(shape.layers[0]!.points.at(-1)!.value);
    f.dispose();
  });
  it("keeps outside points and vertical punch boundaries", () => {
    const point = (beat: number, value: number) => ({ beat, value, curve: "linear" as const, tension: 0 });
    const old = [point(0, 0.2), point(1, 0.4), point(4, 0.7)];
    const points = replaceSpan(old, [point(2, 1), point(3, 0)], 2, 3, 4);
    expect(points.filter((p) => p.beat < 2 || p.beat > 3)).toEqual(old);
    expect(curveAt(points, 0.5, 4, false)).toBeCloseTo(0.3);
    expect(curveAt(points, 3.5, 4, false)).toBeCloseTo(curveAt(old, 3.5, 4, false));
  });
});

it("engine parameter touch wins over cables, survives a plan update, and releases at the next edge", async () => {
  const { BayRuntime } = await import("@creation-studio/synth");
  const plan = {
    targets: [{ id: "fx\0gain", key: "fx", param: "gain", spec: { kind: "param" as const, facts: { name: "gain", min: 0, max: 1 } }, offset: 0, initial: 0.2 }],
    rows: [{ id: "r", source: { kind: "level" as const, strip: "master" }, target: "fx\0gain", c: { min: 0, max: 1, curve: "linear" as const, mode: "set" as const, depth: 1, invert: false }, smoothMs: 0, on: true }],
    song: { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: false, start: 0, end: 16 }, sections: [], meter: [{ beat: 0, numerator: 4, denominator: 4 }] },
  };
  const runtime = new BayRuntime(plan, 48000), sink = { stripPeak: () => 0.8, readParam: () => 0 };
  expect(runtime.tick(sink, 0)[0]!.value).toBeCloseTo(0.8);
  runtime.holdNode("fx\0gain", true);
  expect(runtime.base("fx", "gain", 0.3)).toBeCloseTo(0.3);
  runtime.update(plan);
  expect(runtime.tick(sink, 128)[0]!.value).toBeCloseTo(0.3);
  runtime.holdNode("fx\0gain", false);
  expect(runtime.tick(sink, 256)[0]!.value).toBeCloseTo(0.8);
});

it("punches both sides of a loop wrap while keeping the middle of existing automation", () => {
  const f = fixture(), song = f.store.getState().song;
  f.store.getState().edit("Automate", parameterMenu(song, f.address, f.spec, "cutoff").commands("automate")!);
  const before = f.store.getState().song, length = before.shapes[0]!.lengthBeats;
  const commands = rideCommands(before, f.address, f.spec, "cutoff", { wrapped: true, samples: [{ beat: length - 0.5, value: 700 }, { beat: length - 0.1, value: 900 }, { beat: 0.1, value: 2000 }, { beat: 0.5, value: 3000 }] })!;
  expect(f.store.getState().edit("Punch", commands), f.store.getState().error).toBe(true);
  const after = f.store.getState().song, pts = after.shapes[0]!.layers[0]!.points;
  expect(curveAt(pts, length / 2, length, false)).toBeCloseTo(curveAt(before.shapes[0]!.layers[0]!.points, length / 2, length, false), 6);
  expect(curveAt(pts, 0.2, length, false)).toBeGreaterThan(curveAt(pts, length - 0.2, length, false));
  expect(after.connections).toEqual(before.connections);
  f.dispose();
});

it("maps a punch into the offset and repeating phase of its existing block", () => {
  const f = fixture(), original = f.store.getState().song;
  f.store.getState().edit("Automate", parameterMenu(original, f.address, f.spec, "cutoff").commands("automate")!);
  const song = f.store.getState().song, shape = song.shapes[0]!;
  const lane = song.lanes.find((l) => l.blocks.some((b) => song.patterns.some((p) => p.id === b.pattern && p.kind === "automation")))!;
  const block = lane.blocks.find((b) => song.patterns.some((p) => p.id === b.pattern && p.kind === "automation"))!;
  f.store.getState().edit("Offset", [{ op: "update", coll: `lanes/${lane.id}/blocks`, id: block.id, patch: { start: 8, length: shape.lengthBeats * 2, offset: 4 } }]);
  const before = f.store.getState().song;
  const commands = rideCommands(before, f.address, f.spec, "cutoff", { wrapped: false, samples: [{ beat: 9, value: 1000 }, { beat: 10, value: 2000 }] })!;
  expect(f.store.getState().edit("Punch", commands)).toBe(true);
  const points = f.store.getState().song.shapes[0]!.layers[0]!.points;
  expect(points.some((p) => p.beat === 5)).toBe(true);
  expect(points.some((p) => p.beat === 6)).toBe(true);
  expect(curveAt(points, 1, shape.lengthBeats, false)).toBeCloseTo(shape.layers[0]!.points[0]!.value);
  f.dispose();
});

it("inverts a shaped, reversed cable when encoding recorded knob values", () => {
  const f = fixture(), song = f.store.getState().song;
  f.store.getState().edit("Automate", parameterMenu(song, f.address, f.spec, "cutoff").commands("automate")!);
  const cable = f.store.getState().song.connections[0]!;
  f.store.getState().edit("Curve", [{ op: "update", coll: "connections", id: cable.id, patch: { curve: "exponential", invert: true } }]);
  const before = f.store.getState().song;
  const plan = rideCommands(before, f.address, f.spec, "cutoff", { wrapped: false, samples: [{ beat: 2, value: 800 }, { beat: 3, value: 4000 }] })!;
  expect(f.store.getState().edit("Punch", plan)).toBe(true);
  const points = f.store.getState().song.shapes[0]!.layers[0]!.points;
  expect(curveAt(points, 2, 64, false)).toBeGreaterThan(curveAt(points, 2.9, 64, false));
  f.dispose();
});

it("preserves nonlinear automation outside both punch edges within the curve tolerance", () => {
  const old = [{ beat: 0, value: 0, curve: "exponential" as const, tension: 0.4 }, { beat: 4, value: 1, curve: "hold" as const, tension: 0 }];
  const points = replaceSpan(old, [{ beat: 1, value: 0.8, curve: "linear", tension: 0 }, { beat: 2, value: 0.1, curve: "linear", tension: 0 }], 1, 2, 4);
  expect(points).toContainEqual(old[0]); expect(points).toContainEqual(old[1]);
  for (const beat of [0.1, 0.3, 0.7, 0.95, 2.1, 2.5, 3, 3.7]) {
    expect(Math.abs(curveAt(points, beat, 4, false) - curveAt(old, beat, 4, false))).toBeLessThan(2e-5);
  }
});

it("punches an existing song-clock shape as well as a placed automation shape", () => {
  const f = fixture(), song = f.store.getState().song;
  f.store.getState().edit("Automate", parameterMenu(song, f.address, f.spec, "cutoff").commands("automate")!);
  const shape = f.store.getState().song.shapes[0]!;
  const placed = f.store.getState().song;
  const pattern = placed.patterns.find((p) => p.kind === "automation" && p.shape === shape.id)!;
  const removes = placed.lanes.flatMap((l) => l.blocks.filter((b) => b.pattern === pattern.id).map((b) => ({ op: "remove" as const, coll: `lanes/${l.id}/blocks`, id: b.id })));
  expect(f.store.getState().edit("Song clock", [...removes, { op: "remove", coll: "patterns", id: pattern.id }, { op: "update", coll: "shapes", id: shape.id, patch: { clock: { kind: "song", start: 0, mode: "loop" } } }]), f.store.getState().error).toBe(true);
  const before = f.store.getState().song;
  const plan = rideCommands(before, f.address, f.spec, "cutoff", { wrapped: false, samples: [{ beat: 2, value: 800 }, { beat: 3, value: 4000 }] })!;
  expect(f.store.getState().edit("Punch", plan), f.store.getState().error).toBe(true);
  expect(f.store.getState().song.shapes).toHaveLength(1);
  expect(f.store.getState().song.shapes[0]!.layers[0]!.points).not.toEqual(shape.layers[0]!.points);
  f.dispose();
});

it("a grouped gesture records several parameters in one envelope", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  const f = fixture();
  await f.bridge.menu!.run("cutoff", "record-automation");
  await f.bridge.menu!.run("reso", "record-automation");
  const g = f.bridge.begin(["cutoff", "reso"]);
  g.set("cutoff", 800); g.set("reso", 0.2); f.beat(2); vi.advanceTimersByTime(10);
  g.set("cutoff", 1500); g.set("reso", 0.4);
  expect(g.commit(), f.store.getState().error).toBe(true);
  expect(f.store.getState().undoStack).toHaveLength(1);
  expect(f.store.getState().song.shapes).toHaveLength(2);
  expect(f.store.getState().song.connections).toHaveLength(2);
  f.dispose();
});

it("disarming leaves no undo step, and a stopped knob remains an ordinary base edit", async () => {
  const f = fixture();
  await f.bridge.menu!.run("cutoff", "record-automation");
  expect(f.bridge.menu!.items("cutoff").find((i) => i.id === "record-automation")!.label).toBe("Stop recording automation");
  await f.bridge.menu!.run("cutoff", "record-automation");
  expect(f.bridge.get("cutoff").automation?.armed).toBe(false);
  expect(f.store.getState().undoStack).toHaveLength(0);
  f.stop(); expect(f.bridge.set("cutoff", 900)).toBe(true);
  expect(f.store.getState().song.shapes).toHaveLength(0);
  expect(f.bridge.get("cutoff").base).toBe(900);
  f.dispose();
});
