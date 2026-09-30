// Painted shapes as patch-bay sources in the engine (task A9-shapes): a layer's curve (shape.ts, the one reader) drives a target
// from the song's position or from each note, at block edges (128 frames), per voice where the instrument has voices; the value
// is a function of the song position or the note-on frame, so any chunk size and any seek agree.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bayChanged, compileSong, EngineCore, psyPattern, Song, songEvents, structureKey, validateSong, type EngineEvent } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, BLOCK = 128, BEAT = 24000; // 120 BPM
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const cable = (id: string, source: unknown, target: unknown, over: Record<string, unknown> = {}) => ({ id, source, target, min: 0, max: 1, ...over });
const pt = (beat: number, value: number, curve = "linear") => ({ beat, value, curve });
const fromShape = (layer = "a", axis = "y", ref = "sh") => ({ kind: "shape", ref, layer, axis });
const toCutoff = { kind: "instrument", channel: "bass", param: "cutoff" };
const toReso = { kind: "instrument", channel: "bass", param: "reso" };
const toVol = { kind: "strip", owner: "bass", param: "volDb" };
const songClock = (mode = "loop", start = 0) => ({ kind: "song", mode, start });
const shape = (over: Record<string, unknown> = {}, layers: unknown[] = [{ id: "a", points: [pt(0, 0), pt(4, 1)] }]) => ({ id: "sh", name: "S", lengthBeats: 4, layers, clock: songClock(), ...over });

/** One bass (`notes`: start, duration beats) with the given shapes and cables. */
function song(shapes: unknown[], connections: unknown[], notes: [number, number][] = [[0, 12]], over: Record<string, unknown> = {}, params: Record<string, number> = {}) {
  return Song.parse({
    schemaVersion: 1, id: "s", title: "S", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1, ...params })] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 16, notes: { bass: notes.map(([start, duration], i) => ({ id: `n${i}`, pitch: 45, start, duration, velocity: 1 })) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 16 }] }],
    shapes, connections, ...over,
  });
}

/** The 2-bar psy song (kick into a muted bus, bass audible). */
function psy(shapes: unknown[] = [], connections: unknown[] = [], over: Record<string, unknown> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 2 });
  return Song.parse({
    schemaVersion: 1, id: "psy", title: "Psy", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, output: "kb" },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 500, sustain: 1, env_amount: 0 })] } },
    ],
    buses: [{ id: "kb", name: "Kick bus", kind: "group", mute: true }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 8, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    shapes, connections, ...over,
  });
}

function engine(s: Song, startBeat = 0, endBeat?: number) {
  const compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  core.push(songEvents(s, compiled, startBeat, endBeat ?? 20, SR));
  return { core, compiled };
}

/** Render block by block and read `probe` after each (the parameters as of that block's first frame). */
function probe<T>(s: Song, blocks: number, read: (core: EngineCore) => T, opts: { events?: EngineEvent[]; from?: number } = {}): { values: T[]; out: Float32Array[]; core: EngineCore } {
  const { core } = engine(s);
  if (opts.events) core.push(opts.events);
  const out = [new Float32Array(blocks * BLOCK), new Float32Array(blocks * BLOCK)];
  const values: T[] = [];
  for (let k = 0; k < blocks; k++) { core.render(k * BLOCK, BLOCK, out, k * BLOCK); values.push(read(core)); }
  return { values, out, core };
}
const cutoff = (core: EngineCore, voice = 0) => core.readParam("bass/inst", "cutoff", voice)!;
const blockOf = (beat: number) => Math.round((beat * BEAT) / BLOCK);

function render(s: Song, seconds: number, chunk = 512) {
  const { core, compiled } = engine(s);
  const frames = Math.round(seconds * SR);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, core, compiled };
}
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).update(Buffer.from(a[1]!.buffer, a[1]!.byteOffset, a[1]!.byteLength)).digest("hex").slice(0, 16);
const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
/** Brightness: the energy of the first difference over the energy of the signal (rises with the spectral centroid). */
const brightness = (x: Float32Array, from: number, to: number) => {
  let d = 0, e = 0;
  for (let k = from + 1; k < to; k++) { d += (x[k]! - x[k - 1]!) ** 2; e += x[k]! ** 2; }
  return Math.sqrt(d / e);
};
const maxJump = (x: Float32Array, from: number, to: number) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };

const sweep = cable("c1", fromShape(), toCutoff, { min: 300, max: 6000, mode: "set" });

describe("a song-clock shape", () => {
  it("a looping 1-bar ramp on the bass cutoff sweeps once per bar, and the sound brightens with it", () => {
    const s = song([shape()], [sweep]);
    const { values: cut, out } = probe(s, blockOf(8), (c) => cutoff(c));
    let resets = 0;
    for (let k = 1; k < cut.length; k++) { if (cut[k]! < cut[k - 1]! - 1000) resets++; else expect(cut[k]!).toBeGreaterThanOrEqual(cut[k - 1]! - 1e-3); }
    expect(resets).toBe(1); // 2 bars: one wrap, at beat 4
    expect(cut[0]!).toBeCloseTo(300, 0);
    expect(cut[blockOf(4) - 1]!).toBeGreaterThan(5900);
    expect(cut[blockOf(4)]!).toBeLessThan(400);
    // the audible sweep: the late part of a bar is brighter than its start, in both bars
    for (const bar of [0, 1]) {
      const at = (beat: number) => Math.round((bar * 4 + beat) * BEAT);
      expect(brightness(out[0]!, at(3.5), at(4)), `bar ${bar}`).toBeGreaterThan(brightness(out[0]!, at(0.2), at(0.7)) * 1.3);
    }
  });

  it("`once` from beat 4 holds its first value before, its last after the end", () => {
    const s = song([shape({ clock: songClock("once", 4) })], [sweep]);
    const meter = "shape:sh/a/y";
    const { values } = probe(s, blockOf(12), (c) => [cutoff(c), c.readParam(meter, "value")!] as const);
    const at = (beat: number) => values[blockOf(beat)]!;
    expect(at(1)[0]).toBeCloseTo(300, 0);
    expect(at(3.9)[0]).toBeCloseTo(300, 0);
    expect(at(6)[1]).toBeCloseTo(0.5, 2);
    expect(at(6)[0]).toBeGreaterThan(300);
    expect(at(6)[0]).toBeLessThan(at(7)[0]);
    expect(at(9)[0]).toBeCloseTo(6000, 0);
    expect(at(11.5)[0]).toBeCloseTo(6000, 0);
    expect(at(11.5)[1]).toBe(1);
  });

  it("under a song loop the clock follows the folded song position: a `once` shape starts again at each pass", () => {
    const s = song([shape({ clock: songClock("once", 0) })], [sweep], [[0, 40]], { loop: { enabled: true, start: 0, end: 8 } });
    const { values } = probe(s, blockOf(17), (c) => c.readParam("shape:sh/a/y", "value")!);
    expect(values[blockOf(3)]!).toBeCloseTo(0.75, 2);
    expect(values[blockOf(6)]!).toBe(1); // held after its 4 beats
    expect(values[blockOf(8) + 1]!).toBeLessThan(0.01); // the loop restarts the drawing
    expect(values[blockOf(11)]!).toBeCloseTo(0.75, 2);
  });

  it("a shape that is not cabled still has its meter (the page's moving dot)", () => {
    const { values } = probe(song([shape()], []), 20, (c) => c.readParam("shape:sh/a/y", "value")!);
    expect(values[0]).toBe(0);
    expect(values[19]!).toBeCloseTo((19 * BLOCK) / BEAT / 4, 3);
    const { core } = probe(song([shape()], []), 2, () => 0);
    expect(core.readParam("shape:sh/nope/y", "value")).toBeUndefined();
  });

  it("follows a tempo change (the clock counts beats)", () => {
    const s = song([shape()], [], [[0, 12]], { tempo: [{ beat: 0, bpm: 120 }, { beat: 2, bpm: 60 }] });
    const { values } = probe(s, blockOf(2) + 375 * 2, (c) => c.readParam("shape:sh/a/y", "value")!);
    // beat 2 at 1 s; then one beat per second: 1 s later the position is beat 3
    expect(values[blockOf(2) + 375]!).toBeCloseTo(0.75, 2);
  });
});

describe("a note-clock shape", () => {
  const note = (over: Record<string, unknown> = {}) => shape({ lengthBeats: 1, clock: { kind: "note", channel: "bass" }, ...over }, [{ id: "a", points: [pt(0, 0), pt(1, 1)] }]);
  it("opens the cutoff on each note: it starts from the note's frame and is held at its end; before any note the target keeps its base", () => {
    const s = song([note()], [sweep], [[1, 1], [3, 1]]);
    const { values } = probe(s, blockOf(5), (c) => cutoff(c));
    expect(values[blockOf(0.5)]!).toBeCloseTo(400, 0); // no note yet: the base
    expect(values[blockOf(1) + 2]!).toBeLessThan(400); // restarts at the first note
    expect(values[blockOf(1.5)]!).toBeGreaterThan(values[blockOf(1.1)]!);
    expect(values[blockOf(2.5)]!).toBeCloseTo(6000, 0); // held
    expect(values[blockOf(3) + 2]!).toBeLessThan(1000); // and again
    expect(values[blockOf(4.5)]!).toBeCloseTo(6000, 0);
  });

  it("runs per voice: two overlapping notes each run their own drawn envelope", () => {
    const s = song([note()], [sweep], [[0, 4], [0.5, 4]]);
    const { values } = probe(s, blockOf(2), (c) => [cutoff(c, 0), cutoff(c, 1)] as const);
    const k = blockOf(0.75); // voice 0 is 0.75 beat in, voice 1 is 0.25 beat in
    const [v0, v1] = values[k]!;
    expect(v0).toBeGreaterThan(v1 + 500);
    const a = values[blockOf(1.25)]!, b = values[blockOf(1.5)]!;
    expect(a[0]).toBeCloseTo(6000, 0); // voice 0 finished its drawing...
    expect(a[1]).toBeLessThan(6000 - 200); // ...while voice 1 is still on its way
    expect(b[1]).toBeGreaterThan(a[1]);
    expect(b[0]).toBeCloseTo(6000, 0); // voice 0 was not restarted by the second note
  });

  it("a slid note does not restart it", () => {
    const base = song([note()], [sweep], [[0, 4]]);
    const { core, compiled } = engine(base);
    const pitch = (m: number, frame: number, slide = false): EngineEvent => ({ frame, key: compiled.channels.bass!.instrument!, midi: [0x90, m, 100], ...(slide ? { slide: true } : {}) });
    core.push([pitch(52, BEAT / 2, true)]);
    const v: number[] = [];
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    for (let k = 0; k < blockOf(2); k++) { core.render(k * BLOCK, BLOCK, out); v.push(cutoff(core, 0)); }
    expect(v[blockOf(0.75)]!).toBeGreaterThan(v[blockOf(0.4)]!); // no restart at the slide (beat 0.5)
    expect(v[blockOf(1.5)]!).toBeCloseTo(6000, 0);
  });

  it("drives a target outside the instrument (a strip's volume) unit-wide from the latest note", () => {
    const s = song([note()], [cable("c1", fromShape(), toVol, { min: -30, max: 0, mode: "set" })], [[1, 4]]);
    const { values } = probe(s, blockOf(4), (c) => c.readParam("shape:sh/a/y", "value"));
    expect(values[blockOf(0.5)]).toBeUndefined(); // not yet
    expect(values[blockOf(1.5)]!).toBeCloseTo(0.5, 2);
    expect(values[blockOf(3)]).toBe(1);
  });
});

describe("a step lane and the block rate", () => {
  const steps = Array.from({ length: 8 }, (_, i) => pt(i * 0.25, i % 2 ? 1 : 0, "hold"));
  const lane = shape({ lengthBeats: 2, layers: [{ id: "a", points: steps }] } as never);
  it("changes the level on each 16th, with no click (the strip ramps each step over one block)", () => {
    const s = song([lane], [cable("c1", fromShape(), toVol, { min: -24, max: 0, mode: "set" })], [[0, 12]]);
    const ref = song([], [], [[0, 12]]);
    const { out } = probe(s, blockOf(3), () => 0);
    const { out: flat } = probe(ref, blockOf(3), () => 0);
    const sixteenth = BEAT / 4;
    for (let i = 4; i < 10; i++) {
      const from = i * sixteenth + 1000, to = (i + 1) * sixteenth - 100;
      const loud = i % 2 === 1;
      const level = rms(out[0]!, from, to) / rms(flat[0]!, from, to);
      if (loud) expect(level).toBeGreaterThan(0.85); else expect(level).toBeLessThan(0.2);
      // the step itself: the largest jump at the edge stays within what the full-level sound makes anywhere
      const edge = i * sixteenth;
      expect(maxJump(out[0]!, edge, edge + 600), `step ${i}`).toBeLessThanOrEqual(maxJump(flat[0]!, edge, edge + 600) * 1.5 + 1e-4);
    }
  });
  it("a step from 0 to 1 on the bass cutoff does not click", () => {
    const step = shape({ lengthBeats: 4, clock: songClock("once", 0) }, [{ id: "a", points: [pt(0, 0, "hold"), pt(1, 1, "hold")] }]);
    const s = song([step], [cable("c1", fromShape(), toCutoff, { min: 300, max: 3000, mode: "set" })], [[0, 12]]);
    const open = song([], [], [[0, 12]], {}, { cutoff: 3000 });
    const { out } = probe(s, blockOf(3), () => 0);
    const { out: ref } = probe(open, blockOf(3), () => 0);
    const edge = BEAT;
    const jump = maxJump(out[0]!, edge, edge + 512), steepest = maxJump(ref[0]!, edge - 2400, edge + 2400);
    expect(jump / steepest).toBeLessThan(2);
  });
  it("the step lands at the next block edge: at most 127 frames (2.7 ms) late", () => {
    const step = shape({ clock: songClock("once", 0) }, [{ id: "a", points: [pt(0, 0, "hold"), pt(0.5003, 1, "hold")] }]);
    const { values } = probe(song([step], [], [[0, 12]]), 200, (c) => c.readParam("shape:sh/a/y", "value")!);
    const frameOfStep = 0.5003 * BEAT;
    const k = values.findIndex((v) => v === 1);
    expect(k * BLOCK).toBeGreaterThanOrEqual(frameOfStep);
    expect(k * BLOCK - frameOfStep).toBeLessThan(BLOCK);
  });
  it("evaluates only when the value moved: a step lane costs one evaluation per step, a ramp one per block", () => {
    const hold = render(song([lane], [cable("c1", fromShape(), toVol, { min: -24, max: 0, mode: "set" })]), 2);
    const ramp = render(song([shape()], [sweep]), 2);
    expect(hold.core.bayStats!.evals).toBeLessThan(40);
    expect(ramp.core.bayStats!.evals).toBeGreaterThan(600);
  });
});

describe("layers, axes and the plan", () => {
  it("y and z of one layer drive two targets", () => {
    const layers = [{ id: "a", points: [pt(0, 0), pt(4, 1)], z: [pt(0, 1), pt(4, 0)] }];
    const s = song([shape({}, layers)], [sweep, cable("c2", fromShape("a", "z"), toReso, { min: 0.1, max: 0.9, mode: "set" })]);
    const { values } = probe(s, blockOf(3), (c) => [cutoff(c), c.readParam("bass/inst", "reso")!] as const);
    const a = values[blockOf(0.5)]!, b = values[blockOf(2.5)]!;
    expect(b[0]).toBeGreaterThan(a[0]);
    expect(b[1]).toBeLessThan(a[1]);
    expect(values[blockOf(2)]![1]).toBeCloseTo(0.5, 1);
  });
  it("a muted layer leaves its target at the base (and muting is a value edit); an unpainted z drops the cable", () => {
    const live = song([shape()], [sweep]);
    const muted = song([shape({}, [{ id: "a", muted: true, points: [pt(0, 0), pt(4, 1)] }])], [sweep]);
    const { values } = probe(muted, blockOf(3), (c) => cutoff(c));
    for (const v of values) expect(v).toBeCloseTo(400, 0);
    const a = compileSong(live, installedModules()), b = compileSong(muted, installedModules());
    expect(structureKey(b)).toBe(structureKey(a));
    expect(bayChanged(a, b)).toBe(true);
    expect(b.program.bay!.rows.every((r) => !r.on)).toBe(true);
    const z = song([shape()], [cable("c2", fromShape("a", "z"), toReso)]);
    expect(compileSong(z, installedModules()).program.bay!.rows).toHaveLength(0);
    const missing = song([shape()], [cable("c3", fromShape("nope", "y"), toReso)]);
    expect(compileSong(missing, installedModules()).program.bay!.rows).toHaveLength(0);
    expect(validateSong(missing).problems.length).toBeGreaterThan(0);
  });
  it("a note clock on a channel without an instrument leaves the cable out", () => {
    const bad = song([shape({ clock: { kind: "note", channel: "ghost" } })], [sweep]);
    expect((compileSong(bad, installedModules()).program.bay?.rows ?? [])).toHaveLength(0);
  });
});

describe("repainting while playing", () => {
  it("points, length, mode, start and grid are values: same structure, no rebuild, heard from the next block", () => {
    const a = compileSong(song([shape()], [sweep]), installedModules());
    for (const over of [{ layers: [{ id: "a", points: [pt(0, 1), pt(4, 0)] }] }, { lengthBeats: 2 }, { clock: songClock("once", 2) }, { grid: 0.5 }]) {
      const b = compileSong(song([shape(over)], [sweep]), installedModules());
      expect(structureKey(b), JSON.stringify(over)).toBe(structureKey(a));
    }
    // a new layer is a new source: structure
    const two = compileSong(song([shape({}, [{ id: "a", points: [pt(0, 0), pt(4, 1)] }, { id: "b", points: [pt(0, 0)] }])], [sweep]), installedModules());
    expect(structureKey(two)).not.toBe(structureKey(a));

    const s = song([shape()], [sweep]);
    const { core } = engine(s);
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const cut: number[] = [];
    const repainted = compileSong(song([shape({ layers: [{ id: "a", points: [pt(0, 1), pt(4, 1)] }] })], [sweep]), installedModules());
    expect(bayChanged(a, repainted)).toBe(true);
    for (let k = 0; k < 100; k++) {
      if (k === 50) core.updateBay(repainted.program.bay);
      core.render(k * BLOCK, BLOCK, out);
      cut.push(cutoff(core));
    }
    expect(cut[49]!).toBeLessThan(2000);
    expect(cut[50]!).toBeCloseTo(6000, 0); // the very next block edge
    expect(cut[99]!).toBeCloseTo(6000, 0);
  });
});

describe("determinism", () => {
  it("a fresh engine at beat 8 reads the value of playing to beat 8 (song clock)", () => {
    const s = song([shape({ lengthBeats: 3 })], [sweep], [[0, 40]]);
    const frame = 8 * BEAT;
    const played = probe(s, frame / BLOCK + 1, (c) => [c.readParam("shape:sh/a/y", "value")!, cutoff(c)] as const).values[frame / BLOCK]!;
    const { core } = engine(s, 8);
    core.render(frame, BLOCK, [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
    expect(core.readParam("shape:sh/a/y", "value")).toBeCloseTo(played[0], 9);
    expect(cutoff(core)).toBeCloseTo(played[1], 3);
  });

  const mix = () => {
    const note = shape({ id: "n", lengthBeats: 0.5, clock: { kind: "note", channel: "bass" } }, [{ id: "e", points: [pt(0, 0), pt(0.5, 1, "exponential")] }]);
    const lane = shape({ id: "l", lengthBeats: 1, layers: [{ id: "a", points: [pt(0, 0, "hold"), pt(0.25, 1, "hold"), pt(0.5, 0.3, "hold")] }] } as never);
    return psy([shape({ id: "sh" }), note, lane], [
      cable("c1", fromShape("a", "y", "sh"), toCutoff, { min: 200, max: 3000, mode: "set" }),
      cable("c2", fromShape("e", "y", "n"), toReso, { min: 0.1, max: 0.8, mode: "set" }),
      cable("c3", fromShape("a", "y", "l"), toVol, { min: -12, max: 0, mode: "set" }),
    ]);
  };
  it("any chunk size gives the same samples (a song shape, a per-voice note shape and a step lane at once)", () => {
    const seconds = (60 / 145) * 8;
    const ref = hash(render(mix(), seconds, 512).out);
    for (const chunk of [100, 128, 333, 4096]) expect(hash(render(mix(), seconds, chunk).out), `chunk ${chunk}`).toBe(ref);
  });
  it("the shapes are heard: the same song without cables sounds different", () => {
    const seconds = (60 / 145) * 8;
    expect(hash(render(mix(), seconds).out)).not.toBe(hash(render(psy([], []), seconds).out));
  });
  it("golden: a 2-bar psy song with a looping sweep, a drawn per-note envelope and a step lane", () => {
    golden("shapes-2bars", hash(render(mix(), (60 / 145) * 8).out));
  });
});

describe("cost", () => {
  it("8 shape cables on a busy bar", () => {
    const shapes = Array.from({ length: 4 }, (_, i) => shape({ id: `s${i}`, lengthBeats: 1 + i, clock: i % 2 ? { kind: "note", channel: "bass" } : songClock() }, [{ id: "a", points: [pt(0, 0), pt(0.5 + i * 0.3, 1, "exponential"), pt(1 + i, 0.2)] }]));
    const conns = shapes.flatMap((sh, i) => [
      cable(`a${i}`, fromShape("a", "y", sh.id), toCutoff, { min: 200, max: 4000, depth: 0.25 }),
      cable(`b${i}`, fromShape("a", "y", sh.id), toReso, { min: 0.1, max: 0.7, depth: 0.5 }),
    ]);
    const seconds = (60 / 145) * 4;
    const time = (s: Song) => { const t0 = performance.now(); render(s, seconds, 128); return performance.now() - t0; };
    time(psy());
    const plain: number[] = [], shaped: number[] = [];
    for (let i = 0; i < 3; i++) { plain.push(time(psy())); shaped.push(time(psy(shapes, conns))); }
    const extra = Math.min(...shaped) - Math.min(...plain);
    const cores = (extra / (seconds * 1000)) * 100;
    console.log(`shapes cost: 8 shape cables (4 shapes, 2 per-voice) add ${extra.toFixed(1)} ms per ${seconds.toFixed(2)} s of audio (${cores.toFixed(2)} % of a core); plain ${Math.min(...plain).toFixed(0)} ms, shaped ${Math.min(...shaped).toFixed(0)} ms`);
    expect(render(psy(shapes, conns), seconds).core.bayStats!.evals).toBeGreaterThan(100);
    expect(cores).toBeLessThan(5);
  });
});
