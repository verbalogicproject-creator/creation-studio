import fs from "node:fs";
import path from "node:path";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { ChainCanvasData } from "../src/schema/chaincanvas.ts";
import { PatchNode, PatchEdge } from "../src/schema/patch.ts";
import { Song } from "../src/schema/song.ts";
import { canvasProgram, canvasValues, CANVAS_PORTS, type CanvasSources } from "../src/canvas/faust.ts";
import { canvasParam, canvasEnvironment, isolateCanvasControls } from "../src/canvas/source.ts";
import { canvasStructureKey, retainCanvasPrograms } from "../src/canvas/live.ts";
import { compileSong, structureKey, valueChanges } from "../src/engine/compile.ts";
import { EngineCore, type ModuleCode } from "../src/engine/core.ts";
import { cableNode } from "../src/engine/modulation.ts";
import { resolve, specOf } from "../src/engine/convert.ts";
import { installedModules, loadModuleCode, loadModules } from "../src/node/faust.ts";
import { CanvasCompileService, canvasCacheDir, canvasSources, closeCanvasCompiler, compileCanvas, readCanvasFacts, prepareCanvasSong, renderCanvasSongToFile, type CanvasResult } from "../src/node/canvas-compile.ts";
import { openInstance, parameterList, type FaustMetaJson } from "../../synth-dsp/scripts/facts.ts";
import { runner, median } from "../../synth-dsp/scripts/measure.ts";

const SR = 48000, B = 128;
const node = (id: string, module = "cc-gain", params: Record<string, number> = {}) => PatchNode.parse({ id, module: { id: module, version: "0.1.0" }, state: { params } });
const edge = (id: string, from: string, to: string, fromPort = "out", toPort = "in", delaySamples = 0, gain = 1) => PatchEdge.parse({ id, kind: "audio", from: { node: from, port: fromPort }, to: { node: to, port: toPort }, delaySamples, gain });
const serial = (nodes: PatchNode[]) => ChainCanvasData.parse({ graph: { nodes, edges: ["in", ...nodes.map((n) => n.id), "out"].slice(1).map((to, i) => edge(`e${i}`, ["in", ...nodes.map((n) => n.id)][i]!, to)) } });
const ports = CANVAS_PORTS.filter((p) => p.name !== "tap");
const fixtures: CanvasSources = {
  "cc-gain": { code: 'gain=hslider("gain",1,0,2,0.001); process(L,R)=L*gain,R*gain;', descriptor: { parameters: [{ name: "gain", min: 0, max: 2, default: 1, step: 0.001 }], inputs: 2, outputs: 2, ports, latency: 0, licence: "MIT" } },
  "cc-latent": { code: "process = @(16),@(16);", descriptor: { parameters: [], inputs: 2, outputs: 2, ports, latency: 16, licence: "MIT" } },
};
const ownAllow = { _powf: "canvas out_gain: control rate" };
const service = new CanvasCompileService();
let realData: ChainCanvasData, real: CanvasResult, gain: CanvasResult, latent: CanvasResult, loop: CanvasResult, bands: CanvasResult;
let bandData: ChainCanvasData;
let realSources: Awaited<ReturnType<typeof canvasSources>>;

function noise(frames: number): Float32Array[] {
  let seed = 72;
  return Array.from({ length: 2 }, () => Float32Array.from({ length: frames }, () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return 0.1 * (2 * seed / 4294967296 - 1); }));
}
function bare(code: ModuleCode, input: Float32Array[], values: Record<string, number> = {}) {
  const meta = code.meta as FaustMetaJson, instance = openInstance(code.module, meta);
  const parameters = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  for (const [name, value] of Object.entries(values)) {
    const index = parameters.get(name);
    if (index === undefined) throw new Error(`No parameter ${name}`);
    instance.set(index, value);
  }
  const frames = input[0]!.length, out = Array.from({ length: meta.outputs }, () => new Float32Array(frames));
  for (let at = 0; at < frames; at += B) {
    const count = Math.min(B, frames - at);
    for (let c = 0; c < meta.inputs; c++) { instance.input(c).fill(0); if (input[c]) instance.input(c).set(input[c]!.subarray(at, at + count)); }
    instance.compute();
    for (let c = 0; c < out.length; c++) out[c]!.set(instance.output(c).subarray(0, count), at);
  }
  return out;
}
const canvasCode = (result: CanvasResult) => loadModuleCode(`canvas:${result.hash}`);
function canvasSong(data: ChainCanvasData, compiled?: CanvasResult, params: Record<string, number> = {}) {
  return Song.parse({ schemaVersion: 2, id: "cc-engine", title: "Canvas engine", created: "x", updated: "x",
    channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [{ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { params, data: { ...data, ...(compiled ? { compiled: { hash: compiled.hash } } : {}) } } }], edges: [edge("in", "in", "cc1"), edge("out", "cc1", "out")] } }] });
}
function coreOf(song: Song, input: Float32Array[]) {
  const compiled = compileSong(song, installedModules());
  const strip = compiled.program.units.find((u) => u.kind === "strip" && u.key === "lead/strip");
  if (!strip || strip.kind !== "strip") throw new Error("No channel strip");
  const core = new EngineCore({ ...compiled.program, output: strip.in, modules: loadModules(compiled.types), samples: { noise: { rate: SR, channels: input } } }, SR);
  core.push([{ frame: 0, key: "lead/audio", audio: { id: "n", asset: "noise", startFrame: 0, endFrame: input[0]!.length, src0: 0, srcIn: 0, rate: 1, loop: false, fadeIn: false, fadeOut: false } }]);
  return { core, compiled };
}
function renderCore(core: EngineCore, frames: number, from = 0) {
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += B) core.render(from + at, Math.min(B, frames - at), out, at);
  return out;
}
function error(a: Float32Array[], b: Float32Array[]): number {
  let worst = 0;
  for (let c = 0; c < a.length; c++) for (let i = 0; i < a[c]!.length; i++) worst = Math.max(worst, Math.abs(a[c]![i]! - b[c]![i]!));
  return worst;
}

beforeAll(async () => {
  realData = serial([node("drive", "drive"), node("flt", "profilter")]);
  realSources = await canvasSources(realData);
  real = await service.compile(realData, realSources.sources, realSources.allow);
  gain = await service.compile(serial([node("x")]), fixtures, ownAllow);
  latent = await service.compile(ChainCanvasData.parse({ graph: { nodes: [node("late", "cc-latent"), node("early")], edges: [edge("i1", "in", "late"), edge("i2", "in", "early"), edge("o1", "late", "out"), edge("o2", "early", "out")] } }), fixtures, ownAllow);
  loop = await service.compile(ChainCanvasData.parse({ graph: { nodes: [node("x")], edges: [edge("i", "in", "x"), edge("o", "x", "out"), edge("fb", "x", "x", "out", "in", 1, 0.95)] } }), fixtures, ownAllow);
  bandData = ChainCanvasData.parse({ graph: { nodes: [node("cross", "crossover"), node("lo"), node("mid"), node("hi"), node("sum", "mix")], edges: [edge("i", "in", "cross"), edge("l", "cross", "lo"), edge("m", "cross", "mid", "out2"), edge("h", "cross", "hi", "out3"), edge("ol", "lo", "sum"), edge("om", "mid", "sum", "out", "in2"), edge("oh", "hi", "sum", "out", "in3"), edge("dry", "in", "sum", "out", "in4"), edge("o", "sum", "out")] } });
  const bandSources = await canvasSources(ChainCanvasData.parse({ graph: { nodes: [node("cross", "crossover"), node("sum", "mix")], edges: [] } }));
  bands = await service.compile(bandData, { ...fixtures, ...bandSources.sources }, { ...ownAllow, ...bandSources.allow });
}, 120000);
afterAll(async () => { await service.close(); await closeCanvasCompiler(); });

describe("one-program canvas rendering", () => {
  it("Drive → Pro Filter matches the same two plain engine inserts", () => {
    const input = noise(2 * SR), withCanvas = canvasSong(realData, real);
    const plain = Song.parse({ ...withCanvas, channels: [{ ...withCanvas.channels[0]!, inserts: { nodes: realData.graph.nodes, edges: realData.graph.edges } }] });
    const output = renderCore(coreOf(withCanvas, input).core, input[0]!.length), reference = renderCore(coreOf(plain, input).core, input[0]!.length);
    expect(output.every((c) => c.every(Number.isFinite))).toBe(true);
    expect(error(output, reference)).toBeLessThan(1e-5);
  });
  it("aligns a 16-sample latent branch at the sum and probes the main output", () => {
    const input = noise(2048), output = bare(canvasCode(latent), input);
    expect(latent.facts.latency).toBe(16);
    expect(latent.facts.firstSound).toBe(16);
    for (let c = 0; c < 2; c++) for (let i = 0; i < input[c]!.length; i++) expect(output[c]![i]).toBe(i < 16 ? 0 : Math.fround(2 * input[c]![i - 16]!));
    const mixed = bare(canvasCode(latent), input, { mix: 0.5 });
    for (let c = 0; c < 2; c++) for (let i = 0; i < input[c]!.length; i++) expect(mixed[c]![i]).toBeCloseTo(i < 16 ? 0 : input[c]![i - 16]! * 1.5, 6);
  });
  it("keeps a forward terminal delay out of feedback, preserving module timeline latency", async () => {
    const data = serial([node("x", "cc-latent")]);
    data.graph.edges[1]!.delaySamples = 1; data.graph.edges[1]!.gain = 0.5;
    const built = await service.compile(data, fixtures, ownAllow);
    expect(built.facts.latency).toBe(16);
    expect(built.facts.firstSound).toBe(17);
    const input = noise(1024), output = bare(canvasCode(built), input, canvasValues(data, {}, built.facts.params));
    for (let i = 0; i < input[0]!.length; i++) expect(output[0]![i]).toBe(i < 17 ? 0 : Math.fround(input[0]![i - 17]! * 0.5));
  });
  it("uses all three crossover outputs on separate branches and four Mix inputs", () => {
    const input = noise(4096), split = bare(loadModuleCode("crossover"), input);
    const levels = [0.2, 0.5, 1.3];
    const mixed = split.map((channel, i) => channel.map((sample) => sample * levels[Math.floor(i / 2)]!));
    mixed.push(...input);
    const reference = bare(loadModuleCode("mix"), mixed);
    const output = bare(canvasCode(bands), input, { "lo/gain": levels[0]!, "mid/gain": levels[1]!, "hi/gain": levels[2]! });
    expect(error(output.slice(0, 2), reference)).toBeLessThan(1e-5);
  });
  it("retains native controls for unconnected Mix ports, with no writable zero anchors", async () => {
    const data = serial([node("sum", "mix")]), sources = await canvasSources(data);
    const built = await service.compile(data, sources.sources, sources.allow);
    expect(built.facts.params.map((p) => p.name)).toEqual(expect.arrayContaining(["sum/level1", "sum/level2", "sum/level3", "sum/level4"]));
    const info = installedModules().get(`canvas:${built.hash}`)!;
    expect(info.params?.some((p) => p.name.startsWith("__canvas_zero/"))).toBe(false);
    const input = noise(1024), output = bare(canvasCode(built), input);
    expect(output.slice(0, 2)).toEqual(input);
  });
  it("a one-sample loop at gain 0.95 remains finite for 60 seconds", () => {
    const input = noise(60 * SR), output = bare(canvasCode(loop), input, { "e/fb/gain": 0.95 });
    expect(output.slice(0, 2).every((c) => c.every(Number.isFinite))).toBe(true);
    // The analytical unit-impulse recurrence is independent of the generator.
    const singleImpulse = [new Float32Array(128), new Float32Array(128)];
    singleImpulse[0]![0] = 1; singleImpulse[1]![0] = -1;
    const response = bare(canvasCode(loop), singleImpulse, { "e/fb/gain": 0.95 });
    for (let c = 0; c < 2; c++) for (let i = 0; i < 16; i++) expect(response[c]![i]).toBeCloseTo(singleImpulse[c]![0]! * 0.95 ** i, 5);
  });
  it("canvas mix zero is bit-exact dry, including signed zero", () => {
    const input = noise(2048); input[0]![50] = -0;
    const output = bare(canvasCode(real), input, { mix: 0 });
    for (let c = 0; c < 2; c++) expect(Buffer.from(output[c]!.buffer)).toEqual(Buffer.from(input[c]!.buffer));
  });
  it("has a separate post-gain wire tap, with the face's stored 1-based edge indices", () => {
    const data = serial([node("x", "cc-gain", { gain: 0.5 })]);
    const song = canvasSong(data, gain, { tap: 2 }), input = noise(1024);
    const { core } = coreOf(song, input);
    const tapped: number[] = [];
    expect(core.tapAudio("lead/cc1/tap", "post", (pcm, l, _r, n) => { for (let i = 0; i < n; i++) tapped.push(pcm[l + i]!); })).toBe(true);
    const output = renderCore(core, input[0]!.length);
    expect(tapped).toEqual([...output[0]!]);
    const off = bare(canvasCode(gain), input, { tap: 0 });
    expect(off[2]!.every((v) => v === 0) && off[3]!.every((v) => v === 0)).toBe(true);
    const before = bare(canvasCode(gain), input, { tap: 1, "x/gain": 0.5 });
    expect(before[2]).toEqual(input[0]);
    const wireGain = bare(canvasCode(gain), input, { tap: 2, "e/e1/gain": 0.25 });
    expect(wireGain[2]).toEqual(input[0]!.map((v) => v * 0.25));
  });
});

describe("canvas values, cables and macros", () => {
  it("bypass, mix, solo, parameters and edge gain change values, not Faust source or structureKey", () => {
    const original = serial([node("x")]), changed = structuredClone(original);
    changed.graph.nodes[0]!.bypass = true;
    changed.graph.nodes[0]!.state.params.gain = 0.7;
    changed.graph.edges[1]!.gain = 0.3;
    changed.mix.x = 0.4; changed.solo = "x";
    expect(canvasProgram(original, fixtures).code).toBe(canvasProgram(changed, fixtures).code);
    const a = compileSong(canvasSong(original, gain), installedModules()), b = compileSong(canvasSong(changed, gain, { mix: 0.5 }), installedModules());
    expect(structureKey(a)).toBe(structureKey(b));
    expect(valueChanges(a, b)).toEqual(expect.arrayContaining([{ key: "lead/cc1", param: "x/bypass", value: 1 }, { key: "lead/cc1", param: "x/mix", value: 0.4 }, { key: "lead/cc1", param: "solo", value: 1 }, { key: "lead/cc1", param: "e/e1/gain", value: 0.3 }, { key: "lead/cc1", param: "mix", value: 0.5 }]));
  });
  it("bypass reaches the dry endpoint after precisely the 5 ms crossfade", () => {
    const input = [new Float32Array(1024).fill(0.125), new Float32Array(1024).fill(-0.125)];
    const { core } = coreOf(canvasSong(serial([node("x", "cc-gain", { gain: 0 })]), gain), input);
    core.push([{ frame: 256, key: "lead/cc1", param: "x/bypass", value: 1 }]);
    const output = renderCore(core, 1024);
    expect(output[0]![255]).toBe(0);
    expect(output[0]![256]).toBeGreaterThan(0);
    expect(output[0]![495]).toBe(input[0]![495]);
    expect(output[0]![496]).toBe(input[0]![496]);
  });
  it("a song cable to cc1:x moves the composite x/gain parameter", () => {
    const song = canvasSong(serial([node("x", "cc-gain", { gain: 0 })]), gain);
    song.connections = Song.parse({ ...song, connections: [{ id: "drive-x", source: { kind: "song", ref: "section" }, target: { kind: "insert", owner: "lead", node: "cc1:x", param: "gain" }, min: 0, max: 2, mode: "set", smoothMs: 0 }], sections: [{ id: "section", name: "A", start: 0, length: 4 }] }).connections;
    song.sections = Song.parse({ ...song, sections: [{ id: "section", name: "A", start: 0, length: 4 }] }).sections;
    expect(cableNode(song, "lead", "cc1:x")?.module.id).toBe("cc-gain");
    const { core, compiled } = coreOf(song, noise(2048));
    expect(compiled.program.bay?.targets).toEqual(expect.arrayContaining([expect.objectContaining({ key: "lead/cc1", param: "x/gain" })]));
    core.setBayClock(SR);
    core.render(0, B, [new Float32Array(B), new Float32Array(B)]);
    const expected = resolve(specOf({ min: 0, max: 2, step: 0.001 }), 0, [{ source: song.tempo[0]!.bpm / (60 * song.sections[0]!.length), c: { min: 0, max: 2, curve: "linear", mode: "set", depth: 1, invert: false } }]);
    expect(core.readParam("lead/cc1", "x/gain")).toBeCloseTo(expected, 5);
    expect(core.readParam("lead/cc1", "x/gain")).not.toBe(0);
  });
  it("macro sliders move their targets using the shared converter, and mappings never change code", () => {
    const data = serial([node("x")]);
    data.macros = [{ slot: 1, name: "Drive", targets: [{ node: "x", param: "gain", min: 0.2, max: 1.8, curve: "exponential", invert: true }] }];
    expect(canvasProgram(data, fixtures).code).toBe(canvasProgram(serial([node("x")]), fixtures).code);
    const { core } = coreOf(canvasSong(data, gain, { macro1: 0.25 }), noise(2048));
    core.render(0, B, [new Float32Array(B), new Float32Array(B)]);
    const target = data.macros[0]!.targets[0]!;
    const expected = (value: number) => resolve(specOf({ min: 0, max: 2, step: 0.001 }), 1, [{ source: value, c: { ...target, mode: "set", depth: 1 } }]);
    expect(core.readParam("lead/cc1", "x/gain")).toBeCloseTo(expected(0.25), 5);
    core.push([{ frame: B, key: "lead/cc1", param: "macro1", value: 0.8 }]);
    core.render(B, 2 * B, [new Float32Array(2 * B), new Float32Array(2 * B)]);
    expect(core.readParam("lead/cc1", "x/gain")).toBeCloseTo(expected(0.8), 5);
  });
  it("keeps native mix separate from wrapper mix and maps all other native parameters directly", () => {
    expect(canvasParam("drive", "drive")).toBe("drive/drive");
    expect(canvasParam("drive", "mix")).toBe("drive/params/mix");
    const values = canvasValues(realData, {}, real.facts.params);
    expect(values["drive/mix"]).toBe(1);
    expect(values["drive/params/mix"]).toBe(1);
    expect(real.facts.params.filter((p) => p.name === "drive/mix")).toHaveLength(1);
  });
  it("passes through before the first hash, and rejects an unavailable saved hash", () => {
    const input = noise(1024), { core, compiled } = coreOf(canvasSong(serial([node("x")])), input);
    expect(compiled.program.units.some((u) => u.kind === "effect" && u.key === "lead/cc1")).toBe(false);
    expect(renderCore(core, 1024)).toEqual(input);
    const missing = canvasSong(serial([node("x")]), { hash: "f".repeat(64), facts: gain.facts });
    expect(() => compileSong(missing, installedModules())).toThrow(/isn't installed/);
  });
  it("retains the old graph across pending edits/presets, and swaps only for a ready new hash", async () => {
    const previous = canvasSong(serial([node("x", "cc-gain", { gain: 0.5 })]), gain);
    const changedData = serial([node("x"), node("y")]), next = canvasSong(changedData, gain, { out_gain: -3 });
    const kept = retainCanvasPrograms(previous, next);
    expect(canvasStructureKey(kept.channels[0]!.inserts.nodes[0]!.state.data)).toBe(canvasStructureKey(previous.channels[0]!.inserts.nodes[0]!.state.data));
    expect(kept.channels[0]!.inserts.nodes[0]!.state.params.out_gain).toBe(-3);
    const input = noise(1024), old = coreOf(previous, input), waiting = coreOf(kept, input);
    expect(structureKey(waiting.compiled)).toBe(structureKey(old.compiled));
    const preset = canvasSong(changedData), presetKept = retainCanvasPrograms(previous, preset);
    expect(presetKept.channels[0]!.inserts.nodes[0]!.state.data.compiled).toEqual({ hash: gain.hash });
    const built = await service.compile(changedData, fixtures, ownAllow), ready = canvasSong(changedData, built);
    expect(retainCanvasPrograms(kept, ready)).toBe(ready);
    expect(structureKey(compileSong(ready, installedModules()))).not.toBe(structureKey(old.compiled));
  });
});

describe("canvas compile and offline cache", () => {
  it("hits the cache on a second compile and shares concurrent identical requests", async () => {
    const data = serial([node("cached")]), before = service.compilations;
    const [a, b] = await Promise.all([service.compile(data, fixtures, ownAllow), service.compile(data, fixtures, ownAllow)]);
    expect(a.hash).toBe(b.hash);
    const second = await service.compile(data, fixtures, ownAllow);
    expect(second).toEqual(a);
    expect(service.compilations - before).toBe(1);
    expect(await readCanvasFacts(a.hash)).toEqual(a.facts);
  });
  it("rejects cycles, invalid ports, unsafe feedback and corrupt cache entries explicitly", async () => {
    const invalid = serial([node("x")]);
    invalid.graph.edges.push(edge("bad", "x", "x"));
    expect(() => canvasProgram(invalid, fixtures)).toThrow(/loop without a delay/);
    invalid.graph.edges[2]!.delaySamples = 1;
    expect(() => canvasProgram(invalid, fixtures)).toThrow(/gain at most/);
    invalid.graph.edges[2]!.gain = 0.95; invalid.graph.edges[2]!.from.port = "missing";
    expect(() => canvasProgram(invalid, fixtures)).toThrow(/no audio output/);
    const hash = "e".repeat(64), root = path.join(canvasCacheDir(), "corrupt-fixture");
    fs.mkdirSync(path.join(root, hash), { recursive: true });
    fs.writeFileSync(path.join(root, hash, "facts.json"), "{}");
    await expect(readCanvasFacts(hash, root)).rejects.toThrow();
  });
  it("prepares current offline structure and loads the published cache in the existing renderer", async () => {
    const song = canvasSong(realData), prepared = await prepareCanvasSong(song);
    expect(prepared.channels[0]!.inserts.nodes[0]!.state.data.compiled).toEqual({ hash: real.hash });
    expect(song.channels[0]!.inserts.nodes[0]!.state.data.compiled).toBeUndefined();
    const file = path.join(canvasCacheDir(), "offline-test.wav");
    const result = await renderCanvasSongToFile(prepared, file, { to: 1, tailSeconds: 0 });
    expect(result.frames).toBeGreaterThan(0);
    expect(fs.statSync(file).size).toBeGreaterThan(44);
    expect((await compileCanvas(song, { owner: { kind: "channel", id: "lead" }, patch: "inserts", node: "cc1" })).hash).toBe(real.hash);
  });
});

// Optional report run: time actual wrappers, option trials and flat definition
// composition. It does not pin CPU or compilation duration in the test gate.
it("records compiler option trials and a short EngineCore CPU comparison when requested", async () => {
  const report = process.env.CC_E_ENGINE_REPORT;
  if (!report) return;
  const program = canvasProgram(realData, realSources.sources), trials: Record<string, unknown>[] = [];
  const cpuOnly = process.env.CC_E_CPU_ONLY === "1";
  let heartbeat = 0;
  const timer = setInterval(() => heartbeat++, 5);
  try {
    if (!cpuOnly) {
    for (const option of ["-O0", "-O1", "-mcd"]) {
      const id = `option-${trials.length}`, dir = path.join(canvasCacheDir(), id);
      try {
        const reply = await service.client.request({ kind: "compile", id, name: "ChainCanvas", code: program.code, outputDir: dir, options: ["-ftz", "2", option, ...(option === "-mcd" ? ["0"] : [])], allow: realSources.allow, probe: { params: { "drive/mix": 0, "flt/mix": 0 }, frames: 1024 } });
        if (reply.kind !== "compiled") throw new Error("No compiled option reply");
        const code = { module: new WebAssembly.Module(fs.readFileSync(reply.wasm)), meta: reply.meta };
        const input = noise(4096), difference = error(bare(code, input).slice(0, 2), bare(canvasCode(real), input).slice(0, 2));
        trials.push({ option, compileMs: reply.compileMs, maxSampleError: difference });
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        trials.push({ option, error: error.message });
      }
    }
    let flat = program.code;
    for (const [i, id] of ["drive", "profilter"].entries()) {
      const symbol = `cc_module${i}`, text = canvasEnvironment(symbol, isolateCanvasControls(realSources.sources[id]!.code));
      const body = text.slice(text.indexOf("{") + 1, text.lastIndexOf("}"));
      const names = new Set([...body.matchAll(/^([A-Za-z_]\w*)\s*(?:\([^\n=;]*\))?\s*=/gm)].map((m) => m[1]!));
      const prefixed = body.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|\b[A-Za-z_]\w*\b/g, (token) => names.has(token) ? `${symbol}_${token}` : token);
      flat = flat.replace(text, prefixed).replaceAll(`${symbol}.process`, `${symbol}_process`);
    }
    try {
      const reply = await service.client.request({ kind: "compile", id: "flat-definitions", name: "ChainCanvas", code: flat, outputDir: path.join(canvasCacheDir(), "flat-trial"), options: ["-ftz", "2"], allow: realSources.allow, probe: { params: { "drive/mix": 0, "flt/mix": 0 }, frames: 1024 } });
      if (reply.kind !== "compiled") throw new Error("No flat definition reply");
      const input = noise(4096), code = { module: new WebAssembly.Module(fs.readFileSync(reply.wasm)), meta: reply.meta };
      trials.push({ option: "flat definitions", compileMs: reply.compileMs, maxSampleError: error(bare(code, input).slice(0, 2), bare(canvasCode(real), input).slice(0, 2)) });
    } catch (error) { if (!(error instanceof Error)) throw error; trials.push({ option: "flat definitions", error: error.message }); }
    }
  } finally { clearInterval(timer); }
  if (!cpuOnly) expect(heartbeat).toBeGreaterThan(1);
  const psybass = loadModuleCode("psybass"), drive = loadModuleCode("drive"), filter = loadModuleCode("profilter");
  const src = { kind: "instrument" as const, key: "i", type: "psybass", voices: 1, out: 0 }, params = { i: { sustain: 1 } };
  const events = [{ frame: 0, key: "i", midi: [0x90, 31, 110] }];
  const base = runner({ modules: { psybass }, buffers: 1, output: 0, units: [src], params }, events);
  const type = `canvas:${real.hash}`;
  const canvas = runner({ modules: { psybass, [type]: canvasCode(real), utility: loadModuleCode("utility") }, buffers: 4, output: 1, units: [src, { kind: "effect", key: "cc", type, in: [0], out: 1, outs: [2] }, { kind: "effect", key: "tap", type: "utility", in: [2], out: 3 }], params: { ...params, cc: canvasValues(realData, {}, real.facts.params) } }, events);
  const plain = runner({ modules: { psybass, drive, profilter: filter }, buffers: 3, output: 2, units: [src, { kind: "effect", key: "drive", type: "drive", in: [0], out: 1 }, { kind: "effect", key: "flt", type: "profilter", in: [1], out: 2 }], params }, events);
  const canvasRuns: number[] = [], plainRuns: number[] = [], seconds = 3;
  for (let rep = 0; rep < 3; rep++) { const a = canvas(seconds), b = base(seconds), c = plain(seconds), d = base(seconds); canvasRuns.push((a - b) / (seconds * 1000) * 100); plainRuns.push((c - d) / (seconds * 1000) * 100); }
  fs.writeFileSync(report, JSON.stringify({ version: real.facts.version, normalCompileMs: real.facts.compileMs, trials, heartbeat, cpu: { seconds, reps: 3, sampleRate: SR, blockFrames: B, canvasRuns, plainRuns, canvasPercentOfPcCore: median(canvasRuns), plainPercentOfPcCore: median(plainRuns) } }, null, 2) + "\n");
}, 120000);
