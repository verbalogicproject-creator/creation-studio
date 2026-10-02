// Controls and macros in the engine (A16): the cables whose source is a slider, knob, XY pad or macro (or whose target is one) are evaluated by the
// engine, so an offline render and an export include them, and a live move reaches the engine as ONE value per control. Behind parity tests: a cable
// renders as the parameter set directly, live equals offline, nothing jumps, the chunk size does not matter.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compileSong, createShared, evaluateNodes, EngineCore, FLAG, load, MACRO_SPEC, nodeOrder, nodeValues, NODE_KEY, HOLD_KEY, RenderAhead, resolve, RING, Song, songEvents, specOf, validateSong, views, writeParam, type EngineEvent, type Program } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const mod = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const cable = (id: string, source: unknown, target: unknown, over: Record<string, unknown> = {}) => ({ id, source, target, min: 0, max: 1, ...over });
const control = (id: string, value: number, extra: Record<string, unknown> = {}) => ({ id, type: "slider", x: 0, y: 0, value, ...extra });
const MACROS = [1, 2, 3, 4].map((n) => ({ id: `m${n}`, name: `Macro ${n}`, value: 0, targets: [] }));
const toCutoff = (source: unknown, over: Record<string, unknown> = {}, id = "c1") => cable(id, source, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 200, max: 6000, mode: "set", ...over });
const slider = (ref = "s1") => ({ kind: "control", ref });

type Over = { type?: string; params?: Record<string, number>; connections?: unknown[]; controls?: unknown[]; macros?: unknown[]; inserts?: unknown[]; volDb?: number; shapes?: unknown[]; extra?: Record<string, unknown> };
function song(o: Over = {}) {
  const type = o.type ?? "psybass";
  return Song.parse({
    schemaVersion: 1, id: "n", title: "N", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", ...(o.volDb === undefined ? {} : { volDb: o.volDb }), instrument: { nodes: [mod("inst", type, { ...(type === "psybass" ? { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1 } : { cutoff: 600, reso: 0.5, env_mod: 0.3 }), ...o.params })], macros: o.macros ?? [] }, inserts: { nodes: o.inserts ?? [] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 8, notes: { bass: [0, 1, 2, 3].map((i) => ({ id: `n${i}`, pitch: 33 + i * 3, start: i * 2, duration: 1.5, velocity: 0.9 })) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 8 }] }],
    surface: { controls: o.controls ?? [], pages: 1 },
    connections: o.connections ?? [],
    shapes: o.shapes ?? [],
    ...o.extra,
  });
}

function render(s: Song, seconds = 2, chunk = 512, events: EngineEvent[] = [], setup?: (core: EngineCore) => void) {
  const compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  setup?.(core);
  const frames = Math.round(seconds * SR);
  core.push(songEvents(s, compiled, 0, seconds * 2 + 1, SR));
  core.push(events);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, core, compiled };
}
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).update(Buffer.from(a[1]!.buffer, a[1]!.byteOffset, a[1]!.byteLength)).digest("hex").slice(0, 16);
const same = (a: Float32Array[], b: Float32Array[]) => a[0]!.every((v, i) => v === b[0]![i]);
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((t, v) => t + v * v, 0) / (to - from));
const factOf = (type: string, name: string) => installedModules().get(type)!.params!.find((p) => p.name === name)!;
/** The cutoff a set cable of 200..6000 gives at `source` (the cutoff runs on a log track, so not a straight line). */
const cutAt = (source: number, over: Record<string, unknown> = {}, base = 400) => resolve(specOf(factOf("psybass", "cutoff")), base, [{ c: { min: 200, max: 6000, curve: "linear", mode: "set", depth: 1, invert: false, ...over } as never, source }]);
const expectSame = (cabled: Song, direct: Song, seconds = 2) => {
  const a = render(cabled, seconds), b = render(direct, seconds);
  expect(a.out[0]!.some((v) => Math.abs(v) > 0.01)).toBe(true);
  expect(same(a.out, b.out)).toBe(true);
};

describe("the check that failed before A16: a control's cable renders as the parameter set directly", () => {
  for (const type of ["psybass", "acid"]) {
    const [lo, hi] = type === "acid" ? [300, 2400] : [200, 6000];
    it(`${type}: a slider at 1 cabled to cutoff (set) equals cutoff set to ${hi}`, () => {
      const cabled = song({ type, controls: [control("s1", 1)], connections: [toCutoff(slider(), { min: lo, max: hi })] });
      expectSame(cabled, song({ type, params: { cutoff: hi } }));
      // and it does something: not the same as no cable
      expect(same(render(cabled).out, render(song({ type })).out)).toBe(false);
    });
    it(`${type}: a slider in the middle with an add cable equals the value the converter gives`, () => {
      const fact = factOf(type, "cutoff"), base = type === "acid" ? 600 : 400;
      const row = toCutoff(slider(), { mode: "add", min: fact.min, max: fact.max, depth: 0.5 });
      const want = resolve(specOf(fact), base, [{ c: { min: fact.min, max: fact.max, curve: "linear", mode: "add", depth: 0.5, invert: false }, source: 0.4 }]);
      expectSame(song({ type, controls: [control("s1", 0.4)], connections: [row] }), song({ type, params: { cutoff: want } }));
    });
  }

  it("an XY pad drives two targets, one per axis", () => {
    const xy = control("pad", 0.8, { type: "xy", value2: 0.3 });
    const cabled = song({ controls: [xy], connections: [toCutoff({ kind: "control", ref: "pad" }), cable("c2", { kind: "control", ref: "pad", axis: "y" }, { kind: "instrument", channel: "bass", param: "reso" }, { min: 0, max: 0.9, mode: "set" })] });
    const x = cutAt(0.8), y = 0.3 * 0.9;
    expectSame(cabled, song({ params: { cutoff: x, reso: y } }));
  });

  it("an instrument macro drives a target", () => {
    const macros = MACROS.map((m) => (m.id === "m2" ? { ...m, value: 0.6 } : m));
    const cabled = song({ macros, connections: [toCutoff({ kind: "macro", channel: "bass", ref: "m2" })] });
    expectSame(cabled, song({ params: { cutoff: cutAt(0.6) } }));
  });

  it("a chain, control to control to a parameter, is evaluated in order", () => {
    const controls = [control("a", 1), control("b", 0.1)];
    const connections = [
      toCutoff({ kind: "control", ref: "b" }, { id: "x" }),
      cable("link", { kind: "control", ref: "a" }, { kind: "control", ref: "b" }, { min: 0, max: 0.5, mode: "set" }), // b becomes 0.5
    ];
    expectSame(song({ controls, connections }), song({ params: { cutoff: cutAt(0.5) } }));
    // listed the other way round too: the order of the table does not matter
    expectSame(song({ controls, connections: [...connections].reverse() }), song({ params: { cutoff: cutAt(0.5) } }));
  });

  it("control to macro to parameter", () => {
    const connections = [cable("l1", slider(), { kind: "macro", channel: "bass", ref: "m1" }, { mode: "set" }), toCutoff({ kind: "macro", channel: "bass", ref: "m1" })];
    expectSame(song({ macros: MACROS, controls: [control("s1", 0.25)], connections }), song({ params: { cutoff: cutAt(0.25) } }));
  });

  it("an insert target", () => {
    const row = cable("c1", slider(), { kind: "insert", owner: "bass", node: "eq", param: "mid_gain" }, { min: -15, max: 15, mode: "set" });
    const insert = (params: Record<string, number>) => [mod("eq", "eq3", params)];
    expectSame(song({ controls: [control("s1", 1)], inserts: insert({}), connections: [row] }), song({ inserts: insert({ mid_gain: 15 }) }));
  });

  it("a strip target (the fader) reaches the level the cable says", () => {
    const row = cable("c1", slider(), { kind: "strip", owner: "bass", param: "volDb" }, { min: -60, max: 0, mode: "set" });
    const a = render(song({ controls: [control("s1", 0.5)], connections: [row] })), b = render(song({ volDb: -30 }));
    const level = (r: ReturnType<typeof render>) => rms(r.out[0]!, 20000, 90000);
    expect(Math.abs(20 * Math.log10(level(a) / level(b)))).toBeLessThan(0.05);
    expect(a.core.appliedValue("bass/strip", "gainDb")).toBeCloseTo(-30, 3);
  });

  it("one control on two targets with different curves", () => {
    const connections = [toCutoff(slider(), { curve: "exponential" }), cable("c2", slider(), { kind: "instrument", channel: "bass", param: "reso" }, { min: 0, max: 0.9, mode: "set", curve: "logarithmic" })];
    expectSame(song({ controls: [control("s1", 0.5)], connections }), song({ params: { cutoff: cutAt(0.5, { curve: "exponential" }), reso: resolve(specOf(factOf("psybass", "reso")), 0.3, [{ c: { min: 0, max: 0.9, curve: "logarithmic", mode: "set", depth: 1, invert: false }, source: 0.5 }]) } }));
  });

  it("a row that is off does nothing; depth and invert work", () => {
    const base = song({ controls: [control("s1", 1)] });
    expectSame(song({ controls: [control("s1", 1)], connections: [toCutoff(slider(), { on: false })] }), base);
    const fact = factOf("psybass", "cutoff");
    const add = (extra: Record<string, unknown>) => toCutoff(slider(), { mode: "add", min: fact.min, max: fact.max, ...extra });
    const want = (c: Record<string, unknown>, source: number) => resolve(specOf(fact), 400, [{ c: { min: fact.min, max: fact.max, curve: "linear", mode: "add", depth: 1, invert: false, ...c } as never, source }]);
    expectSame(song({ controls: [control("s1", 0.3)], connections: [add({ depth: 0.4 })] }), song({ params: { cutoff: want({ depth: 0.4 }, 0.3) } }));
    expectSame(song({ controls: [control("s1", 0.3)], connections: [add({ invert: true })] }), song({ params: { cutoff: want({ invert: true }, 0.3) } }));
  });

  it("a cable on the master is capped as the page caps it (20 % of the range, 6 dB on a level)", () => {
    const row = cable("c1", slider(), { kind: "strip", owner: "master", param: "volDb" }, { min: -60, max: 0, mode: "set" });
    const a = render(song({ controls: [control("s1", 0)], connections: [row] }));
    expect(a.core.appliedValue("master/strip", "gainDb")).toBeCloseTo(-60, 3); // the set row's min end is where it is, the cap moves the max end
    const b = render(song({ controls: [control("s1", 1)], connections: [row] }));
    expect(b.core.appliedValue("master/strip", "gainDb")).toBeCloseTo(-54, 3);
  });
});

describe("moving a control during playback", () => {
  const cabled = (v = 0) => song({ controls: [control("s1", v)], connections: [toCutoff(slider())] });
  const node = (frame: number, key: string, value: number): EngineEvent => ({ frame, key: NODE_KEY, param: key, value });

  it("a move event is taken at the next block edge: bit-identical to a cutoff event at that edge", () => {
    const AT = 24064; // a block start
    const live = render(cabled(0), 1.5, 512, [node(AT, "control:s1", 1)]);
    const edited = render(song({ controls: [control("s1", 0)], connections: [toCutoff(slider())] }), 1.5, 512, [{ frame: AT + 128, key: "bass/inst", param: "cutoff", value: 6000, bay: true }]);
    expect(same(live.out, edited.out)).toBe(true);
  });

  it("does not jump: the largest step after a move is no more than the signal's own steepest slope", () => {
    const AT = 24064, WINDOW = 64, LIMIT = 2;
    const ref = render(cabled(0), 1.5).out[0]!, moved = render(cabled(0), 1.5, 512, [node(AT, "control:s1", 1)]).out[0]!;
    let slope = 0, jump = 0;
    for (let k = AT - 1200; k < AT + 1200; k++) slope = Math.max(slope, Math.abs(ref[k]! - ref[k - 1]!));
    for (let k = AT; k < AT + WINDOW; k++) jump = Math.max(jump, Math.abs(moved[k]! - moved[k - 1]!));
    expect(slope).toBeGreaterThan(0);
    expect(jump / slope).toBeLessThan(LIMIT);
  });

  it("is the same at any chunk size", () => {
    const ev = [node(10000, "control:s1", 0.7), node(30000, "control:s1", 0.2), node(50000, "control:s1", 1)];
    const ref = hash(render(cabled(0), 1.5, 512, ev).out);
    for (const c of [64, 100, 128, 1000]) expect(hash(render(cabled(0), 1.5, c, ev).out)).toBe(ref);
  });

  it("a move that arrives mid-block is taken at the next block edge, the same wherever in the block it lands", () => {
    const a = hash(render(cabled(0), 1.5, 512, [node(24064 + 1, "control:s1", 1)]).out), b = hash(render(cabled(0), 1.5, 512, [node(24064 + 127, "control:s1", 1)]).out);
    expect(a).toBe(b);
  });

  it("a song edit that changes a control's value is a value change: no rebuild, the engine takes it", () => {
    const a = compileSong(cabled(0), installedModules()), b = compileSong(cabled(1), installedModules());
    expect(a.program.bay?.nodes).toEqual([{ key: "control:s1", value: 0 }]);
    expect(b.program.bay?.nodes).toEqual([{ key: "control:s1", value: 1 }]);
  });

  it("read-back: the engine tells the value it applied, a node's value, and the cutoff", () => {
    const r = render(cabled(0), 1, 512, [node(1000, "control:s1", 0.5)]);
    expect(r.core.appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.5, 6);
    expect(r.core.appliedValue("bass/inst", "cutoff")).toBeCloseTo(cutAt(0.5), 1);
    expect(r.core.appliedValue("bass/inst", "nothing")).toBeUndefined();
    expect(r.core.appliedValue("nobody/inst", "cutoff")).toBeUndefined();
  });

  it("the page's hand-over: with the engine's controls off, the rows do not run (the page pushes the values) and with them on they do", () => {
    const off = render(cabled(1), 1, 512, [], (core) => core.setEngineControls(false)), none = render(song(), 1);
    expect(same(off.out, none.out)).toBe(true);
    const on = render(cabled(1), 1, 512, [], (core) => { core.setEngineControls(false); core.setEngineControls(true); });
    expect(same(on.out, render(cabled(1), 1).out)).toBe(true);
    expect(same(on.out, none.out)).toBe(false);
  });
});

describe("shape to control to parameter", () => {
  const shape = { id: "sh", lengthBeats: 4, layers: [{ id: "l1", points: [{ beat: 0, value: 0 }, { beat: 2, value: 1 }, { beat: 4, value: 0.2 }] }], clock: { kind: "song", mode: "loop", start: 0 } };
  const src = { kind: "shape", ref: "sh", layer: "l1", axis: "y" };
  const viaControl = () => song({ shapes: [shape], controls: [control("s1", 0)], connections: [cable("a", src, { kind: "control", ref: "s1" }, { mode: "set" }), toCutoff(slider())] });
  const direct = () => song({ shapes: [shape], connections: [toCutoff(src)] });

  it("renders as the shape cabled directly with the same range (to the quantisation of the block-rate gate)", () => {
    const a = render(viaControl(), 3), b = render(direct(), 3);
    expect(a.out[0]!.some((v) => Math.abs(v) > 0.01)).toBe(true);
    let worst = 0, peak = 0;
    for (let k = 0; k < a.out[0]!.length; k++) { worst = Math.max(worst, Math.abs(a.out[0]![k]! - b.out[0]![k]!)); peak = Math.max(peak, Math.abs(b.out[0]![k]!)); }
    expect(worst / peak).toBeLessThan(0.02);
  });

  it("the control's own value follows the shape, and a hand holding it wins until released", () => {
    const AT = 24064;
    const held = render(viaControl(), 3, 512, [{ frame: 0, key: HOLD_KEY, param: "control:s1", value: 1 }, { frame: 0, key: NODE_KEY, param: "control:s1", value: 0.5 }, { frame: AT + 128 * 40, key: HOLD_KEY, param: "control:s1", value: 0 }]);
    // while held the node is the hand's value; after release the shape's value is back
    const early = render(viaControl(), 0.4, 512, [{ frame: 0, key: HOLD_KEY, param: "control:s1", value: 1 }, { frame: 0, key: NODE_KEY, param: "control:s1", value: 0.5 }]);
    expect(early.core.appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.5, 6);
    expect(early.core.appliedValue("bass/inst", "cutoff")).toBeCloseTo(cutAt(0.5), 1);
    const free = render(viaControl(), 0.4);
    expect(free.core.appliedValue(NODE_KEY, "control:s1")).not.toBeCloseTo(0.5, 2);
    expect(held.out[0]!.some((v) => Math.abs(v) > 0.01)).toBe(true);
  });

  it("a modulator or a note into a control works too (the control then drives its own cables)", () => {
    const lfo = mod("lfo1", "lfo", { rate: 2, depth: 1, shape: 0 });
    const s = Song.parse({ ...JSON.parse(JSON.stringify(song())), channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 400, sustain: 1, env_amount: 0 }), lfo] } }], surface: { controls: [control("s1", 0)], pages: 1 }, connections: [cable("a", { kind: "modulator", channel: "bass", ref: "lfo1" }, { kind: "control", ref: "s1" }, { mode: "set" }), toCutoff(slider())] });
    const r = render(s, 1.5);
    expect(r.out[0]!.some((v) => Math.abs(v) > 0.01)).toBe(true);
    expect(r.core.appliedValue(NODE_KEY, "control:s1")).not.toBeUndefined();
  });
});

describe("live equals offline", () => {
  const CAP = 131072;
  const cabled = () => song({ controls: [control("s1", 0)], connections: [toCutoff(slider())] });
  function liveSetup(s: Song) {
    const v = views(createShared(CAP)), infos = installedModules();
    const ra = new RenderAhead(v, { song: s, modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    return { v, ra };
  }
  const fill = (v: ReturnType<typeof views>, ra: RenderAhead, frames: number) => {
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames);
    Atomics.store(v.flags, FLAG.FLOOR_FRAMES, 0);
    ra.step();
    const start = load(v, RING.EPOCH_START), n = Math.min(frames, load(v, RING.WRITTEN) - start);
    return Float32Array.from({ length: n }, (_, i) => v.data[(start + i) & (v.cap - 1)]!);
  };

  it("a control moved through a slot at the render cursor is bit-identical to an offline render with the same move at that frame", () => {
    const { v, ra } = liveSetup(cabled());
    ra.setEngineControls(true);
    ra.bind(0, NODE_KEY, "control:s1");
    fill(v, ra, 4096);
    const at = (ra as unknown as { songFrame: number }).songFrame;
    writeParam(v, 0, 0.8);
    const got = fill(v, ra, 30000);
    const want = render(cabled(), 30000 / SR + 0.1, 512, [{ frame: at, key: NODE_KEY, param: "control:s1", value: 0.8 }]).out[0]!;
    for (let i = 0; i < 30000; i++) if (got[i] !== want[i]) throw new Error(`differs at ${i}: ${got[i]} vs ${want[i]}`);
    expect(at).toBeGreaterThan(0);
  });

  it("the live value survives a seek, and a song edit of the control's value replaces it", () => {
    const { v, ra } = liveSetup(cabled());
    ra.setEngineControls(true);
    ra.bind(0, NODE_KEY, "control:s1");
    writeParam(v, 0, 0.8);
    fill(v, ra, 4096);
    ra.seek(0);
    fill(v, ra, 4096);
    expect(ra.appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.8, 6);
    ra.setSong(song({ controls: [control("s1", 0.2)], connections: [toCutoff(slider())] }));
    ra.seek(0);
    fill(v, ra, 4096);
    expect(ra.appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.2, 6);
  });

  it("with the page still in charge (the default) the engine leaves the control's cables alone: nothing is applied twice", () => {
    const { v, ra } = liveSetup(cabled());
    ra.bind(0, NODE_KEY, "control:s1");
    writeParam(v, 0, 1);
    const withCable = fill(v, ra, 12000);
    const { v: v2, ra: ra2 } = liveSetup(song());
    expect(Array.from(withCable).every((x, i) => x === fill(v2, ra2, 12000)[i])).toBe(true);
  });
});

describe("a control edited in the song and a control moved live end in the same place", () => {
  it("the song edit is a value change (no rebuild); both give the same applied cutoff and render, one block apart at most", () => {
    const cabled = (v: number) => song({ controls: [control("s1", v)], connections: [toCutoff(slider())] });
    const infos = installedModules(), CAP = 131072;
    const make = () => { const v = views(createShared(CAP)); const ra = new RenderAhead(v, { song: cabled(0), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 }); ra.setEngineControls(true); return { v, ra }; };
    const fill = (v: ReturnType<typeof views>, ra: RenderAhead, frames: number) => { Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames); Atomics.store(v.flags, FLAG.FLOOR_FRAMES, 0); ra.step(); const start = load(v, RING.EPOCH_START); return Float32Array.from({ length: Math.min(frames, load(v, RING.WRITTEN) - start) }, (_, i) => v.data[(start + i) & (v.cap - 1)]!); };
    const a = make(), b = make();
    fill(a.v, a.ra, 4096); fill(b.v, b.ra, 4096);
    expect(a.ra.setSong(cabled(0.7))).toEqual({ rebuild: false, restarted: false }); // edited in the song
    b.ra.bind(0, NODE_KEY, "control:s1"); writeParam(b.v, 0, 0.7); // moved live
    const x = fill(a.v, a.ra, 30000), y = fill(b.v, b.ra, 30000);
    expect(a.ra.appliedValue("bass/inst", "cutoff")).toBeCloseTo(b.ra.appliedValue("bass/inst", "cutoff")!, 6);
    expect(a.ra.appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.7, 6);
    // the tail is the same sound: after the move has settled the two renders match to the last sample
    for (let i = 20000; i < 30000; i++) if (Math.abs(x[i]! - y[i]!) > 1e-4) throw new Error(`differs at ${i}: ${x[i]} vs ${y[i]}`);
  });
});

describe("the shared module", () => {
  it("evaluates the chain in order and refuses to run a loop", () => {
    const s = song({ controls: [control("a", 1), control("b", 0), control("c", 0.5)], connections: [cable("x", { kind: "control", ref: "b" }, { kind: "control", ref: "c" }, { mode: "set" }), cable("y", { kind: "control", ref: "a" }, { kind: "control", ref: "b" }, { mode: "set", min: 0, max: 0.4 })] });
    const e = evaluateNodes(s);
    expect(e.nodes.get("control:b")).toBeCloseTo(0.4, 9);
    expect(e.nodes.get("control:c")).toBeCloseTo(0.4, 9);
    expect(e.cycle).toBeUndefined();
    const order = nodeOrder(s).order;
    expect(order.indexOf("control:a")).toBeLessThan(order.indexOf("control:b"));
    expect(order.indexOf("control:b")).toBeLessThan(order.indexOf("control:c"));
    const loop = { ...s, connections: [...s.connections, { ...s.connections[0]!, id: "z", source: { kind: "control" as const, ref: "c" }, target: { kind: "control" as const, ref: "b" } }] };
    expect(evaluateNodes(loop).cycle).toBeDefined();
    expect(validateSong(loop as never).problems.some((p) => p.severity === "error")).toBe(true);
    expect(nodeValues(s).get("control:c")).toBe(0.5);
  });

  it("an XY pad has two nodes and a channel's macros are made up (four, value 0) where the patch has none", () => {
    const s = song({ controls: [control("p", 0.2, { type: "xy", value2: 0.9 })] });
    const v = nodeValues(s);
    expect(v.get("control:p")).toBe(0.2);
    expect(v.get("control:p/y")).toBe(0.9);
    expect([...v.keys()].filter((k) => k.startsWith("macro:bass/")).length).toBe(4);
    expect(MACRO_SPEC.min).toBe(0);
  });
});
