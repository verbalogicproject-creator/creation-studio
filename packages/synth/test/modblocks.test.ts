// Modulation blocks in the engine (A17): a shape with clock `blocks` is active only inside the blocks of automation patterns that place it; outside every
// block its cable lets go and the target returns to its base (for a control target the control's own value, and the control's cables follow).
// Beats are 0.5 s at 120 BPM (24000 frames). The shape is a step (0.2 for the first two beats, 0.8 for the next two) so the values read are exact.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bayChanged, blockClock, compileSong, createShared, EngineCore, FLAG, load, NODE_KEY, HOLD_KEY, RenderAhead, resolve, RING, Song, songEvents, specOf, structureKey, views, type EngineEvent } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, BEAT = 24000;
const mod = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const STEP = [{ beat: 0, value: 0.2, curve: "hold" }, { beat: 2, value: 0.8, curve: "hold" }, { beat: 4, value: 0.8 }];
const shape = { id: "sh", lengthBeats: 4, layers: [{ id: "l1", points: STEP }], clock: { kind: "blocks" } };
const src = { kind: "shape", ref: "sh", layer: "l1", axis: "y" };
const cabl = (id: string, source: unknown, target: unknown, over: Record<string, unknown> = {}) => ({ id, source, target, min: 0, max: 1, ...over });
const toCutoff = cabl("c1", src, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 200, max: 6000, mode: "set" });
type B = { start: number; length: number; offset?: number; muted?: boolean };
const song = (blocks: B[][], over: Record<string, unknown> = {}) => Song.parse({
  schemaVersion: 1, id: "m", title: "M", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
  channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1 })] } }],
  patterns: [
    { id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [{ id: "n0", pitch: 40, start: 0, duration: 4, velocity: 0.9 }] } },
    { id: "mp", kind: "automation", name: "Ride", lengthBeats: 4, shape: "sh" },
  ],
  lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 64 }] }, ...blocks.map((bs, i) => ({ id: `M${i}`, blocks: bs.map((b, j) => ({ id: `m${i}-${j}`, pattern: "mp", ...b })) }))],
  shapes: [shape], connections: [toCutoff], ...over,
});
const cutoffFact = () => installedModules().get("psybass")!.params!.find((p) => p.name === "cutoff")!;
const cutAt = (source: number) => resolve(specOf(cutoffFact()), 400, [{ c: { min: 200, max: 6000, curve: "linear", mode: "set", depth: 1, invert: false }, source }]);
const LO = cutAt(0.2), HI = cutAt(0.8), BASE = 400;

function run(s: Song, frames: number, chunk = 512, events: EngineEvent[] = []) {
  const compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  core.push(songEvents(s, compiled, 0, 40, SR));
  core.push(events);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { core, out, compiled };
}
/** The cutoff the engine has applied at a position `beat` (rendered up to just past it). */
const at = (s: Song, beat: number) => run(s, Math.round(beat * BEAT) + 256).core.appliedValue("bass/inst", "cutoff");
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).digest("hex").slice(0, 16);

describe("blockClock: where a modulation block puts the shape's clock", () => {
  const P = (start: number, length: number, offset = 0) => ({ start, length, offset, patternLength: 4 });
  it("is undefined outside, half-open at the end, and repeats with the pattern", () => {
    expect(blockClock([P(2, 4)], 1.99)).toBeUndefined();
    expect(blockClock([P(2, 4)], 2)).toBe(0);
    expect(blockClock([P(2, 4)], 5.5)).toBeCloseTo(3.5, 9);
    expect(blockClock([P(2, 4)], 6)).toBeUndefined();
    expect(blockClock([P(0, 12)], 9.5)).toBeCloseTo(1.5, 9); // placed longer than the pattern: it repeats
  });
  it("adds the offset, and the later start wins an overlap (equal starts: the later in the list)", () => {
    expect(blockClock([P(0, 8, 1)], 3.5)).toBeCloseTo(0.5, 9);
    expect(blockClock([P(0, 8, 2), P(4, 2, 0)], 5)).toBeCloseTo(1, 9);
    expect(blockClock([P(4, 2, 0), P(0, 8, 2)], 5)).toBeCloseTo(1, 9); // not the list order: the start decides
    expect(blockClock([P(0, 4, 0), P(0, 4, 2)], 1)).toBeCloseTo(3, 9); // equal starts: the later block
    expect(blockClock([P(0, 4)], 1)).toBeCloseTo(1, 9);
  });
});

describe("a modulation block moves its target only inside it", () => {
  const one = song([[{ start: 4, length: 4 }]]); // beats 4 to 8
  it("base before, the shape inside, the base again after", () => {
    expect(at(one, 3)).toBeCloseTo(BASE, 3);
    expect(at(one, 5)).toBeCloseTo(LO, 3); // local 1
    expect(at(one, 7)).toBeCloseTo(HI, 3); // local 3
    expect(at(one, 9)).toBeCloseTo(BASE, 3); // let go
  });
  it("placed twice it plays twice", () => {
    const two = song([[{ start: 4, length: 4 }, { start: 12, length: 4 }]]);
    expect([5, 7, 9, 13, 15, 17].map((b) => Math.round(at(two, b)!))).toEqual([LO, HI, BASE, LO, HI, BASE].map(Math.round));
  });
  it("an offset starts the pattern later, and a longer block repeats it", () => {
    const s = song([[{ start: 4, length: 8, offset: 2 }]]);
    expect([5, 7, 9, 11].map((b) => Math.round(at(s, b)!))).toEqual([HI, LO, HI, LO].map(Math.round)); // clock: 3, 1, 3, 1
  });
  it("where blocks overlap the later start wins, and a muted block is not played", () => {
    const s = song([[{ start: 4, length: 8, offset: 2 }, { start: 8, length: 2 }]]); // at beat 9 the second (clock 1 -> LO), not the first (clock (9-4+2)%4 = 3 -> HI)
    expect(at(s, 9)).toBeCloseTo(LO, 3);
    expect(at(s, 11)).toBeCloseTo(LO, 3); // the first alone again: (11-4+2)%4 = 1 -> LO
    expect(at(s, 7)).toBeCloseTo(LO, 3); // before the second starts: (7-4+2)%4 = 1 -> LO
  });
  it("a muted block does nothing", () => {
    expect(at(song([[{ start: 4, length: 4, muted: true }]]), 5)).toBeCloseTo(BASE, 3);
  });
  it("without any block the shape never plays and the target stays at its base", () => {
    expect(at(song([]), 5)).toBeCloseTo(BASE, 3);
  });
});

describe("a modulation block drives a control: outside it the control's own value, and its cables follow", () => {
  const viaControl = (blocks: B[][]) => song(blocks, { surface: { controls: [{ id: "s1", type: "slider", x: 0, y: 0, value: 0.5 }], pages: 1 }, connections: [cabl("a", src, { kind: "control", ref: "s1" }, { mode: "set" }), cabl("c1", { kind: "control", ref: "s1" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 200, max: 6000, mode: "set" })] });
  const node = (s: Song, beat: number, events: EngineEvent[] = []) => run(s, Math.round(beat * BEAT) + 256, 512, events).core;
  it("the control follows the shape inside the block and returns to its own value outside; the cutoff follows the control", () => {
    const s = viaControl([[{ start: 4, length: 4 }]]);
    expect(node(s, 3).appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.5, 6);
    expect(node(s, 3).appliedValue("bass/inst", "cutoff")).toBeCloseTo(cutAt(0.5), 1);
    expect(node(s, 5).appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.2, 6);
    expect(node(s, 5).appliedValue("bass/inst", "cutoff")).toBeCloseTo(LO, 1);
    expect(node(s, 9).appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.5, 6);
    expect(node(s, 9).appliedValue("bass/inst", "cutoff")).toBeCloseTo(cutAt(0.5), 1);
  });
  it("a hand holding the control wins inside the block, and the block takes it back on release", () => {
    const s = viaControl([[{ start: 4, length: 8 }]]);
    const ev: EngineEvent[] = [{ frame: 4 * BEAT, key: HOLD_KEY, param: "control:s1", value: 1 }, { frame: 4 * BEAT, key: NODE_KEY, param: "control:s1", value: 0.65 }, { frame: 8 * BEAT, key: HOLD_KEY, param: "control:s1", value: 0 }];
    expect(node(s, 5, ev).appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.65, 6); // held: the hand's value, not the block's 0.2
    expect(node(s, 9, ev).appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.2, 6); // released: clock (9-4)%4 = 1 -> 0.2
  });
});

describe("seek, chunk size, live, and what is a value", () => {
  const s = () => song([[{ start: 4, length: 4 }, { start: 12, length: 4 }]]);
  const CAP = 131072;
  const setup = () => { const infos = installedModules(); const v = views(createShared(CAP)); return { v, ra: new RenderAhead(v, { song: s(), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 }) }; };
  const fill = (v: ReturnType<typeof views>, ra: RenderAhead, frames: number) => { Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames); Atomics.store(v.flags, FLAG.FLOOR_FRAMES, 0); ra.step(); const start = load(v, RING.EPOCH_START); return Float32Array.from({ length: Math.min(frames, load(v, RING.WRITTEN) - start) }, (_, i) => v.data[(start + i) & (v.cap - 1)]!); };

  it("a seek into the middle of a block is exact: the value is the shape's there, and the same as playing up to it", () => {
    const { v, ra } = setup();
    fill(v, ra, 2048);
    ra.seek(5); // inside the first block, clock 1 -> LO
    fill(v, ra, 4096);
    expect(ra.appliedValue("bass/inst", "cutoff")).toBeCloseTo(LO, 3);
    ra.seek(7); // clock 3 -> HI
    fill(v, ra, 4096);
    expect(ra.appliedValue("bass/inst", "cutoff")).toBeCloseTo(HI, 3);
    ra.seek(9); // after the block
    fill(v, ra, 4096);
    expect(ra.appliedValue("bass/inst", "cutoff")).toBeCloseTo(BASE, 3);
  });
  it("is the same at any chunk size", () => {
    const ref = hash(run(s(), 16 * BEAT, 512).out);
    for (const c of [64, 100, 128, 1000]) expect(hash(run(s(), 16 * BEAT, c).out)).toBe(ref);
  });
  it("offline equals live: RenderAhead's first second is bit-identical to the offline render", () => {
    const { v, ra } = setup();
    const got = fill(v, ra, 60000), want = run(s(), 60000).out[0]!;
    for (let i = 0; i < 60000; i++) if (got[i] !== want[i]) throw new Error(`differs at ${i}`);
  });
  it("offline equals live across the first block too (a render that crosses beat 4 and beat 8)", () => {
    const { v, ra } = setup();
    ra.seek(3);
    const got = fill(v, ra, 5 * BEAT);
    const compiled = compileSong(s(), installedModules());
    const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
    for (let w = 3; w < 40; w++) core.push(songEvents(s(), compiled, w, w + 1, SR));
    const want = [new Float32Array(5 * BEAT), new Float32Array(5 * BEAT)];
    core.render(3 * BEAT, 5 * BEAT, want);
    expect(got.length).toBe(5 * BEAT);
    for (let i = 0; i < got.length; i++) if (got[i] !== want[0]![i]) throw new Error(`differs at ${i}`);
  });
  it("moving or repeating a block is a value change (no rebuild), and a muted one too", () => {
    const a = compileSong(song([[{ start: 4, length: 4 }]]), installedModules()), b = compileSong(song([[{ start: 6, length: 4 }]]), installedModules());
    const c = compileSong(song([[{ start: 4, length: 4, muted: true }]]), installedModules());
    expect(structureKey(b)).toBe(structureKey(a));
    expect(structureKey(c)).toBe(structureKey(a));
    expect(bayChanged(a, b)).toBe(true);
    expect(bayChanged(a, c)).toBe(true);
    const infos = installedModules(), v = views(createShared(CAP));
    const ra = new RenderAhead(v, { song: song([[{ start: 4, length: 4 }]]), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    expect(ra.setSong(song([[{ start: 6, length: 4 }]]))).toEqual({ rebuild: false, restarted: false });
  });
  it("the render is audible and the cable does move the sound (the block is not decoration)", () => {
    const a = run(song([[{ start: 4, length: 4 }]]), 8 * BEAT).out, b = run(song([]), 8 * BEAT).out;
    expect(hash(a)).not.toBe(hash(b));
  });
});
