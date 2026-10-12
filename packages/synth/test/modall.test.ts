import { describe, expect, it } from "vitest";
import { BayRuntime, compileSong, EngineCore, modulationOrder, refsTo, Song, songEvents, structureKey, validateSong, valueChanges, type Connection, type Song as SongType } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, BLOCK = 128;
const locations = ["instrument", "insert", "bus", "master"] as const;
const node = (id: string, type = "lfo", params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params, data: {} } });
const ownerOf = (where: typeof locations[number]) => where === "bus" ? "group" : where === "master" ? "master" : "track";
function fixture(where: typeof locations[number], type = "lfo", params: Record<string, number> = {}): SongType {
  const mod = node("mod", type, params);
  return Song.parse({ schemaVersion: 1, id: "modall", title: "Modall", created: "x", updated: "x", seed: 13, tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "track", name: "Track", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { sustain: 1, env_amount: 0 }), ...(where === "instrument" ? [mod] : [])] }, inserts: { nodes: where === "insert" ? [mod] : [] }, output: "group" }],
    buses: [{ id: "group", name: "Group", kind: "group", inserts: { nodes: where === "bus" ? [mod] : [] } }],
    master: { inserts: { nodes: where === "master" ? [mod] : [] } },
    patterns: [{ id: "p", kind: "midi", name: "Pattern", lengthBeats: 16, notes: { track: [{ id: "n", pitch: 45, start: 0, duration: 16, velocity: 1 }] } }],
    lanes: [{ id: "lane", blocks: [{ id: "b", pattern: "p", start: 0, length: 16 }] }],
  });
}
function cable(id: string, owner: string, ref: string, target: Connection["target"], min = 1, max = 9): Connection {
  return { id, source: { kind: "modulator", channel: owner, ref }, target, min, max, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: true };
}
function engine(song: SongType) {
  const compiled = compileSong(song, installedModules());
  return { compiled, core: new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR) };
}
function render(song: SongType, frames: number, chunk: number, notes = true) {
  const { core, compiled } = engine(song);
  if (notes) core.push(songEvents(song, compiled, 0, 16, SR));
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { core, out };
}

for (const where of locations) describe(`modulators in ${where}`, () => {
  for (const type of ["lfo", "random", "envfollow"]) {
    it(`${type}: fresh at beat 8 matches playing there at arbitrary chunk sizes (follower on silence)`, () => {
      const song = fixture(where, type, { rate_hz: 1.3, smooth_ms: 0 });
      const key = `${ownerOf(where)}/mod`, frame = 4 * SR;
      const fresh = engine(song).core;
      fresh.render(frame, BLOCK, [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
      for (const chunk of [100, 333, 4096]) {
        const played = render(song, frame + BLOCK, chunk, false).core;
        expect(played.readParam(key, "value")).toBeCloseTo(fresh.readParam(key, "value")!, 9);
      }
    });
    it(`${type}: cabled audio is bit-identical at every chunk size`, () => {
      const song = fixture(where, type, { rate_hz: 2.7 });
      song.connections = [cable("pan", ownerOf(where), "mod", { kind: "strip", owner: "track", param: "pan" }, -0.8, 0.8)];
      const reference = render(song, 24000, 128).out;
      for (const chunk of [100, 333, 4096]) expect(render(song, 24000, chunk).out).toEqual(reference);
      expect(render({ ...song, connections: [] }, 24000, 128).out).not.toEqual(reference);
    });
  }
  it("parameter edits are values and bypass removes the source", () => {
    const a = fixture(where), b = structuredClone(a);
    const patch = where === "instrument" ? b.channels[0]!.instrument! : where === "insert" ? b.channels[0]!.inserts : where === "bus" ? b.buses[0]!.inserts : b.master.inserts;
    patch.nodes.find((n) => n.id === "mod")!.state.params.rate_hz = 7;
    const ac = compileSong(a, installedModules()), bc = compileSong(b, installedModules());
    expect(structureKey(ac)).toBe(structureKey(bc));
    expect(valueChanges(ac, bc)).toContainEqual({ key: `${ownerOf(where)}/mod`, param: "rate_hz", value: 7 });
    patch.nodes.find((n) => n.id === "mod")!.bypass = true;
    expect(compileSong(b, installedModules()).program.bay).toBeUndefined();
  });
});

for (const where of locations) it(`a modulator-to-modulator cable moves ${where} rate through the log converter`, () => {
  const song = fixture(where, "lfo", { shape: 2, rate_hz: 1 });
  // Put the reader first: the dependency order, rather than node insertion order, must settle it.
  song.master.inserts.nodes.push({ ...node("reader", "lfo", { shape: 2, rate_hz: 0.2 }), bypass: false });
  song.connections = [cable("rate", ownerOf(where), "mod", { kind: "insert", owner: "master", node: "reader", param: "rate_hz" })];
  const { core } = engine(song), out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  for (let k = 0; k <= 94; k++) core.render(k * BLOCK, BLOCK, out);
  // Unit-space interpolation over 1..9 Hz is logarithmic: at t~0.25, 9^0.25 Hz.
  expect(core.appliedValue("master/reader", "rate_hz")).toBeCloseTo(9 ** (94 * BLOCK / SR), 8);
  const value = core.readParam("master/reader", "value");
  expect(value).toBeGreaterThan(0.25);
  expect(value).toBeLessThan(0.5);
  core.push([{ frame: 95 * BLOCK, key: "master/reader", param: "rate_hz", value: 40 }]);
  core.render(95 * BLOCK, BLOCK, out);
  expect(core.appliedValue("master/reader", "rate_hz")).toBeCloseTo(9 ** (95 * BLOCK / SR), 8);
});

it("settles LFO -> control -> LFO in the same block, independent of declaration order", () => {
  const song = fixture("master", "lfo", { shape: 2, phase: 0.5 });
  song.channels[0]!.inserts.nodes.unshift({ ...node("reader", "lfo", { shape: 2 }), bypass: false });
  song.surface.controls.push({ id: "slider", type: "slider", x: 0, y: 0, w: 1, h: 1, name: "", value: 0, latch: false });
  song.connections = [cable("to-control", "master", "mod", { kind: "control", ref: "slider" }, 0, 1), { ...cable("to-reader", "master", "mod", { kind: "insert", owner: "track", node: "reader", param: "rate_hz" }), source: { kind: "control", ref: "slider" } }];
  const { core } = engine(song);
  core.render(0, BLOCK, [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
  expect(core.appliedValue("track/reader", "rate_hz")).toBeCloseTo(3, 9);
});

it("compiler refuses self cables, a two-modulator ring, and a ring through controls, even disabled", () => {
  const song = fixture("insert");
  song.channels[0]!.inserts.nodes.push({ ...node("second"), bypass: false });
  song.surface.controls.push({ id: "slider", type: "slider", x: 0, y: 0, w: 1, h: 1, name: "", value: 0, latch: false });
  song.channels[0]!.instrument!.macros.push({ id: "m1", name: "Macro", value: 0, targets: [] });
  const to = (node: string): Connection["target"] => ({ kind: "insert", owner: "track", node, param: "rate_hz" });
  const mixed: Connection[] = [
    cable("a", "track", "mod", { kind: "control", ref: "slider" }, 0, 1),
    { ...cable("b", "track", "mod", to("second")), source: { kind: "control", ref: "slider" } },
    cable("c", "track", "second", { kind: "macro", channel: "track", ref: "m1" }, 0, 1),
    { ...cable("d", "track", "mod", to("mod")), source: { kind: "macro", channel: "track", ref: "m1" } },
  ];
  for (const connections of [[cable("self", "track", "mod", to("mod"))], [cable("a", "track", "mod", to("second")), { ...cable("b", "track", "second", to("mod")), on: false }], mixed]) {
    expect(modulationOrder({ ...song, connections }).cycle).toBeDefined();
    expect(() => compileSong({ ...song, connections }, installedModules())).toThrow(/Cables loop/);
  }
});

it("reference cleanup resolves a bus source and instrument-modulator target to their actual addresses", () => {
  const song = fixture("instrument");
  song.buses[0]!.inserts.nodes.push({ ...node("driver"), bypass: false });
  song.connections = [cable("c", "group", "driver", { kind: "insert", owner: "track", node: "mod", param: "rate_hz" })];
  expect(refsTo(song, { kind: "node", address: { owner: { kind: "bus", id: "group" }, patch: "inserts", node: "driver" } }).some((r) => r.kind === "connection.source")).toBe(true);
  expect(refsTo(song, { kind: "node", address: { owner: { kind: "channel", id: "track" }, patch: "instrument", node: "mod" } }).some((r) => r.kind === "connection.target")).toBe(true);
});

// Pending: coordinator (main session / Claude) owns validate.ts; INV-016 report specifies predicates/messages.
it.skip("validation refuses a two-modulator ring", () => {
  const song = fixture("insert");
  song.channels[0]!.inserts.nodes.push({ ...node("second"), bypass: false });
  song.connections = [cable("a", "track", "mod", { kind: "insert", owner: "track", node: "second", param: "rate_hz" }), cable("b", "track", "second", { kind: "insert", owner: "track", node: "mod", param: "rate_hz" })];
  expect(validateSong(song).problems.some((p) => p.severity === "error" && /Cables loop/.test(p.message))).toBe(true);
});
// Pending: coordinator (main session / Claude), bus/master sources and instrument modulator targets.
it.skip("validation accepts every location and native modulator parameter targets", () => {
  const song = fixture("instrument");
  song.master.inserts.nodes.push({ ...node("driver"), bypass: false });
  song.connections = [cable("c", "master", "driver", { kind: "insert", owner: "track", node: "mod", param: "rate_hz" })];
  expect(validateSong(song).song).not.toBeNull();
});

it("native control nodes run on audio tracks and when disconnected from the audio graph", () => {
  const song = fixture("insert", "random", { rate_hz: 4 });
  song.channels[0]!.kind = "audio";
  delete song.channels[0]!.instrument;
  song.patterns = []; song.lanes = [];
  song.channels[0]!.inserts.edges = [{ id: "through", kind: "audio", from: { node: "in", port: "out" }, to: { node: "out", port: "in" }, delaySamples: 0 }];
  const { core, compiled } = engine(song);
  core.render(12800, BLOCK, [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
  expect(core.readParam("track/mod", "value")).toBeGreaterThan(0);
  expect(compiled.types).not.toContain("random");
});

it("a modulator passes audio through on the chain without adding a DSP unit or latency", () => {
  for (const where of ["insert", "bus", "master"] as const) {
    const song = fixture(where);
    const modded = compileSong(song, installedModules());
    const plain = compileSong(fixture(where === "insert" ? "bus" : "insert"), installedModules());
    expect(modded.program.units).toEqual(plain.program.units);
    expect(modded.latency).toBe(plain.latency);
  }
});

it("refuses an ambiguous modulator id shared by the channel's two patches", () => {
  const song = fixture("instrument");
  song.channels[0]!.inserts.nodes.push({ ...node("mod"), bypass: false });
  expect(() => compileSong(song, installedModules())).toThrow("ambiguous node id across patches");
});

it("follower history survives plan updates (fresh non-silent seeks need audio preroll)", () => {
  const song = fixture("bus", "envfollow", { attack_ms: 100, release_ms: 1000 });
  const plan = compileSong(song, installedModules()).program.bay!;
  const runtime = new BayRuntime(plan, SR);
  const sink = { stripPeak: () => 0.2, readParam: () => undefined };
  for (let frame = 0; frame < 192000; frame += BLOCK) runtime.tick(sink, frame);
  const played = runtime.modulatorValue("group/mod")!;
  runtime.update(plan);
  expect(runtime.modulatorValue("group/mod")).toBe(played);
  const fresh = new BayRuntime(plan, SR);
  fresh.tick(sink, 192000);
  expect(fresh.modulatorValue("group/mod")).toBeLessThan(played / 2);
});

it("a rate-modulated LFO driving audio stays bit-identical across chunks", () => {
  const song = fixture("bus", "lfo", { shape: 0, rate_hz: 2.7 });
  song.channels[0]!.inserts.nodes.push({ ...node("reader", "lfo", { shape: 2, rate_hz: 0.2 }), bypass: false });
  song.connections = [cable("rate", "group", "mod", { kind: "insert", owner: "track", node: "reader", param: "rate_hz" }), cable("pan", "track", "reader", { kind: "strip", owner: "track", param: "pan" }, -0.8, 0.8)];
  const ref = render(song, 24000, 128).out;
  for (const chunk of [100, 333, 4096]) expect(render(song, 24000, chunk).out).toEqual(ref);
});
