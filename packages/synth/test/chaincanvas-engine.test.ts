import fs from "node:fs";
import path from "node:path";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { ChainCanvasData } from "../src/schema/chaincanvas.ts";
import { PatchNode, PatchEdge } from "../src/schema/patch.ts";
import { Song } from "../src/schema/song.ts";
import { canvasProgram, CANVAS_PORTS, type CanvasSources } from "../src/canvas/faust.ts";
import { canvasStructureKey, retainCanvasPrograms } from "../src/canvas/live.ts";
import { canvasLoops, TIGHT_LOOP_WARNING } from "../src/canvas/loops.ts";
import { canvasTarget } from "../src/canvas/target.ts";
import { compileSong, structureKey, valueChanges } from "../src/engine/compile.ts";
import { EngineCore, type ModuleCode, type Program, type EngineEvent } from "../src/engine/core.ts";
import { songEvents } from "../src/engine/events.ts";
import { channelFreezeHash, type FreezeChannel } from "../src/freeze.ts";
import { unroll } from "../src/unroll.ts";
import { cableNode } from "../src/engine/modulation.ts";
import { resolve, specOf } from "../src/engine/convert.ts";
import { installedModules, loadModuleCode, loadModules } from "../src/node/faust.ts";
import { CanvasCompileService, canvasCacheDir, closeCanvasCompiler, compileCanvas, readCanvasFacts, prepareCanvasSong, renderCanvasSongToFile, type CanvasResult } from "../src/node/canvas-compile.ts";
import { openInstance, parameterList, type FaustMetaJson } from "../../synth-dsp/scripts/facts.ts";
import { runner, median } from "../../synth-dsp/scripts/measure.ts";

const SR = 48000, B = 128;
const node = (id: string, module = "utility", params: Record<string, number> = {}) => PatchNode.parse({ id, module: { id: module, version: "0.1.0" }, state: { params } });
const edge = (id: string, from: string, to: string, fromPort = "out", toPort = "in", delaySamples = 0, gain = 1) => PatchEdge.parse({ id, kind: "audio", from: { node: from, port: fromPort }, to: { node: to, port: toPort }, delaySamples, gain });
const serial = (nodes: PatchNode[]) => ChainCanvasData.parse({ graph: { nodes, edges: ["in", ...nodes.map((n) => n.id), "out"].slice(1).map((to, i) => edge(`e${i}`, ["in", ...nodes.map((n) => n.id)][i]!, to)) } });
const address = { owner: { kind: "channel" as const, id: "lead" }, patch: "inserts" as const, node: "cc1" };
const loopData = () => { const data = serial([node("x")]); data.graph.edges.push(edge("fb", "x", "x", "out", "in", 1, 0.95)); return data; };
const service = new CanvasCompileService();
const ports = CANVAS_PORTS.filter((p) => p.name !== "tap");
const fixtures: CanvasSources = {
  gain: { code: 'gain=hslider("gain",1,0,2,0.001); process(L,R)=L*gain,R*gain;', descriptor: { parameters: [{ name: "gain", min: 0, max: 2, default: 1, step: 0.001 }], inputs: 2, outputs: 2, ports, latency: 0, licence: "MIT" } },
  latent: { code: "process = @(16),@(16);", descriptor: { parameters: [], inputs: 2, outputs: 2, ports, latency: 16, licence: "MIT" } },
};
let tight: CanvasResult, tightKey: string, fixtureLoop: CanvasResult, latent: CanvasResult;
const realData = ChainCanvasData.parse((JSON.parse(fs.readFileSync(new URL("../../../apps/web/public/presets/chaincanvas/psy-lead.json", import.meta.url), "utf8")) as { data: unknown }).data);
function noise(frames: number): Float32Array[] {
  let seed = 72;
  return Array.from({ length: 2 }, () => Float32Array.from({ length: frames }, () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return 0.1 * (2 * seed / 4294967296 - 1); }));
}
function canvasSong(data: ChainCanvasData, compiled?: CanvasResult, params: Record<string, number> = {}) {
  const loops = compiled ? { [canvasLoops(data)[0]!.key]: compiled.hash } : undefined;
  return Song.parse({ schemaVersion: 2, id: "cc-engine", title: "Canvas engine", created: "x", updated: "x", channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [{ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { params, data: { ...data, ...(loops ? { compiled: { loops } } : {}) } } }], edges: [edge("in", "in", "cc1"), edge("out", "cc1", "out")] } }] });
}
function coreOf(song: Song, input: Float32Array[], canvasFastPath = true) {
  const compiled = compileSong(song, installedModules());
  const strip = compiled.program.units.find((u) => u.kind === "strip" && u.key === "lead/strip");
  if (!strip || strip.kind !== "strip") throw new Error("No channel strip");
  const core = new EngineCore({ ...compiled.program, output: strip.in, modules: loadModules(compiled.types), samples: { noise: { rate: SR, channels: input } } }, SR, { canvasFastPath });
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
function bare(code: ModuleCode, input: Float32Array[], values: Record<string, number> = {}) {
  const meta = code.meta as FaustMetaJson, instance = openInstance(code.module, meta), parameters = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  for (const [name, value] of Object.entries(values)) { const index = parameters.get(name); if (index === undefined) throw new Error(`No parameter ${name}`); instance.set(index, value); }
  const frames = input[0]!.length, out = Array.from({ length: meta.outputs }, () => new Float32Array(frames));
  for (let at = 0; at < frames; at += B) {
    const count = Math.min(B, frames - at);
    for (let c = 0; c < meta.inputs; c++) { instance.input(c).fill(0); if (input[c]) instance.input(c).set(input[c]!.subarray(at, at + count)); }
    instance.compute(); for (let c = 0; c < out.length; c++) out[c]!.set(instance.output(c).subarray(0, count), at);
  }
  return out;
}
const canvasCode = (result: CanvasResult) => loadModuleCode(`canvas:${result.hash}`);
beforeAll(async () => {
  const result = await compileCanvas(canvasSong(loopData()), address); expect(result.errors).toEqual([]);
  tight = result.loops[0]!; tightKey = result.loops[0]!.key;
  const data = serial([node("x", "gain")]); data.graph.edges.push(edge("fb", "x", "x", "out", "in", 1, 0.95));
  fixtureLoop = await service.compile(data, fixtures, { _powf: "output gain, control rate" });
  latent = await service.compile(ChainCanvasData.parse({ graph: { nodes: [node("late", "latent"), node("early", "gain")], edges: [edge("i1", "in", "late"), edge("i2", "in", "early"), edge("o1", "late", "out"), edge("o2", "early", "out")] } }), fixtures, { _powf: "output gain, control rate" });
}, 30000);
afterAll(async () => { await service.close(); await closeCanvasCompiler(); });

describe("hybrid playback", () => {
  it("inlines Drive, Pro Filter, 3D Delay and Blend, equal to plain inserts without compilation", async () => {
    const song = canvasSong(realData), prepared = await prepareCanvasSong(song), input = noise(2 * SR);
    expect((await compileCanvas(song, address)).loops).toEqual([]);
    const plain = Song.parse({ ...song, channels: [{ ...song.channels[0]!, inserts: { nodes: realData.graph.nodes, edges: realData.graph.edges } }] });
    const canvas = coreOf(prepared, input), reference = coreOf(plain, input);
    expect(canvas.compiled.types.some((t) => t.startsWith("canvas:"))).toBe(false);
    const actual = renderCore(canvas.core, input[0]!.length);
    expect(actual.every((c) => c.every(Number.isFinite))).toBe(true);
    expect(error(actual, renderCore(reference.core, input[0]!.length))).toBeLessThan(1e-5);
  });
  it("mix zero is bit-exact undelayed dry through the latent Drive, including signed zero", () => {
    const input = noise(2048); input[0]![50] = -0;
    const output = renderCore(coreOf(canvasSong(realData, undefined, { mix: 0 }), input).core, 2048);
    // The audio player's own float output is our reference (rather than its source allocation).
    const plain = canvasSong(ChainCanvasData.parse({}));
    const reference = renderCore(coreOf(plain, input).core, 2048);
    for (let c = 0; c < 2; c++) expect(Buffer.from(output[c]!.buffer)).toEqual(Buffer.from(reference[c]!.buffer));
  });
  it("neutral routing is bit-exact against running every wrapper, with post taps and meters", () => {
    const input = noise(4096); input[0]!.set([-0, 0, 1e-40, -1e-40], 700);
    for (const mix of [0, 1]) {
      const song = canvasSong(realData, undefined, { mix });
      const fast = coreOf(song, input).core, reference = coreOf(song, input, false).core;
      const taps = (core: EngineCore) => {
        const samples: number[] = [];
        core.tapAudio("lead/cc1:drv:mix", "post", (pcm, l, r, n) => {
          for (let i = 0; i < n; i++) samples.push(pcm[l + i]!, pcm[r + i]!);
        });
        return samples;
      };
      const a = taps(fast), b = taps(reference);
      const output = renderCore(fast, 4096), expected = renderCore(reference, 4096);
      for (let c = 0; c < 2; c++) expect(Buffer.from(output[c]!.buffer)).toEqual(Buffer.from(expected[c]!.buffer));
      expect(Buffer.from(new Float32Array(a).buffer)).toEqual(Buffer.from(new Float32Array(b).buffer));
      for (const key of ["lead/cc1:main", "lead/cc1:drv:mix:solo", "lead/strip"]) expect(fast.takePeaks(key)).toEqual(reference.takePeaks(key));
      expect(fast.stats.canvasCopies).toBeGreaterThan(0);
      expect(fast.stats.canvasMuted).toBeGreaterThan(0);
      expect(reference.stats.canvasCopies).toBe(0);
    }
  });
  it("resumes Faust fades bit-exactly after neutral copies, including events inside a block", () => {
    const song = canvasSong(realData), input = noise(8192);
    const fast = coreOf(song, input).core, reference = coreOf(song, input, false).core;
    const events = [
      { frame: 1024, key: "lead/cc1:drv:mix", param: "mix", value: 0.3 },
      { frame: 1409, key: "lead/cc1:drv:mix", param: "mix", value: 1 },
      { frame: 2304, key: "lead/cc1", param: "mix", value: 0 },
      { frame: 3077, key: "lead/cc1", param: "mix", value: 0.8 },
      { frame: 3100, key: "lead/cc1", param: "mix", value: 0 },
      { frame: 3840, key: "lead/cc1", param: "out_gain", value: -3 },
      { frame: 4001, key: "lead/cc1", param: "out_gain", value: 0 },
      { frame: 4096, key: "lead/cc1", param: "mix", value: 1 },
      { frame: 5000, key: "lead/cc1:drv:mix:solo", param: "mute", value: 0 },
      { frame: 5300, key: "lead/cc1:drv:mix:solo", param: "mute", value: 1 },
    ];
    fast.push(events); reference.push(events);
    const actual = renderCore(fast, 8192), expected = renderCore(reference, 8192);
    for (let c = 0; c < 2; c++) expect(Buffer.from(actual[c]!.buffer)).toEqual(Buffer.from(expected[c]!.buffer));
    expect(fast.stats.canvasComputes).toBeLessThan(reference.stats.blocks * 5);
    expect(fast.stats.canvasCopies).toBeGreaterThan(0);
  });
  it("solo selects a node and per-node mix/bypass reaches dry", () => {
    const data = serial([node("x", "utility", { gain: -12 }), node("y", "utility", { gain: 6 })]); data.solo = "x";
    const input = noise(2048), output = renderCore(coreOf(canvasSong(data), input).core, 2048), reference = bare(loadModuleCode("utility"), input, { gain: -12 });
    expect(error(output, reference)).toBeLessThan(1e-6);
    delete data.solo; data.mix.x = 0; data.graph.nodes[1]!.bypass = true;
    const dry = renderCore(coreOf(canvasSong(data), input).core, 2048);
    expect(error(dry, input)).toBe(0);
  });
  it("keeps bypass, mix, solo, macro, edge gain and parameter changes out of structureKey", () => {
    const original = serial([node("x")]), changed = structuredClone(original);
    changed.graph.nodes[0]!.bypass = true; changed.graph.nodes[0]!.state.params.gain = -6; changed.graph.edges[1]!.gain = 0; changed.mix.x = 0.4; changed.solo = "x";
    const a = compileSong(canvasSong(original), installedModules()), b = compileSong(canvasSong(changed, undefined, { mix: 0.5, macro1: 0.2, out_gain: -3 }), installedModules());
    expect(structureKey(a)).toBe(structureKey(b));
    const bypassed = canvasSong(original); bypassed.channels[0]!.inserts.nodes[0]!.bypass = true;
    expect(structureKey(compileSong(bypassed, installedModules()))).toBe(structureKey(a));
    expect(valueChanges(a, b)).toEqual(expect.arrayContaining([{ key: "lead/cc1:x", param: "gain", value: -6 }, { key: "lead/cc1:x:mix", param: "mix", value: 0 }, { key: "lead/cc1", param: "mix", value: 0.5 }]));
  });
  it("inner external keys retain the ordinary owner order and key parameter", () => {
    const inner = node("x", "procomp"); inner.key = { from: { kind: "channel", id: "key" }, tap: "pre" };
    const data = serial([inner]), base = canvasSong(data), song = Song.parse({ ...base, channels: [...base.channels, { id: "key", name: "Key", kind: "audio" }] });
    const plain = Song.parse({ ...song, channels: [{ ...song.channels[0]!, inserts: data.graph }, song.channels[1]!] });
    const input = noise(2048), actual = coreOf(song, input), reference = coreOf(plain, input);
    expect(actual.compiled.program.units.findIndex((u) => u.kind === "audio" && u.key === "key/audio")).toBeLessThan(actual.compiled.program.units.findIndex((u) => u.kind === "audio" && u.key === "lead/audio"));
    expect(actual.compiled.program.params?.["lead/cc1:x"]?.key_on).toBe(1);
    const event = { frame: 0, key: "key/audio", audio: { id: "key", asset: "noise", startFrame: 0, endFrame: 2048, src0: 0, srcIn: 0, rate: 1, loop: false, fadeIn: false, fadeOut: false } };
    actual.core.push([event]); reference.core.push([event]);
    expect(error(renderCore(actual.core, 2048), renderCore(reference.core, 2048))).toBeLessThan(1e-5);
  });
  it("a live node bypass Blend reaches dry after five milliseconds", () => {
    const data = serial([node("x", "utility", { gain: -12 })]), input = [new Float32Array(1024).fill(0.125), new Float32Array(1024).fill(-0.125)];
    const { core } = coreOf(canvasSong(data), input);
    core.push([{ frame: 256, key: "lead/cc1:x:mix", param: "mix", value: 0 }]);
    const output = renderCore(core, 1024), wet = bare(loadModuleCode("utility"), input, { gain: -12 });
    expect(output[0]![255]).toBe(wet[0]![255]);
    expect(output[0]![256]).toBeGreaterThan(wet[0]![256]!);
    expect(output[0]![495]).toBe(input[0]![495]); expect(output[0]![496]).toBe(input[0]![496]);
  });
  it("aligns parallel real modules before their merge", () => {
    const data = ChainCanvasData.parse({ graph: { nodes: [node("d", "drive"), node("u")], edges: [edge("i1", "in", "d"), edge("i2", "in", "u"), edge("o1", "d", "out"), edge("o2", "u", "out")] } });
    const song = canvasSong(data), plain = Song.parse({ ...song, channels: [{ ...song.channels[0]!, inserts: data.graph }] }), input = noise(4096);
    const actual = coreOf(song, input), reference = coreOf(plain, input);
    expect(actual.compiled.channels.lead!.latency).toBe(reference.compiled.channels.lead!.latency);
    expect(error(renderCore(actual.core, 4096), renderCore(reference.core, 4096))).toBeLessThan(1e-5);
  });
  it("routes all crossover outputs to the four-input Mix", () => {
    const data = ChainCanvasData.parse({ graph: { nodes: [node("cross", "crossover"), node("sum", "mix")], edges: [edge("i", "in", "cross"), edge("l", "cross", "sum"), edge("m", "cross", "sum", "out2", "in2"), edge("h", "cross", "sum", "out3", "in3"), edge("dry", "in", "sum", "out", "in4"), edge("o", "sum", "out")] } });
    const song = canvasSong(data), plain = Song.parse({ ...song, channels: [{ ...song.channels[0]!, inserts: data.graph }] }), input = noise(4096);
    expect(canvasTarget("lead", "cc1", "tap:3", song)).toEqual({ key: "lead/cc1:cross:mix:out2", param: "post" });
    expect(error(renderCore(coreOf(song, input).core, 4096), renderCore(coreOf(plain, input).core, 4096))).toBeLessThan(1e-5);
  });
  it("observes the post source of the face's 1-based wire tap", () => {
    const data = serial([node("x", "utility", { gain: -6 }), node("y")]), song = canvasSong(data), input = noise(1024);
    const target = canvasTarget("lead", "cc1", "tap:2", song);
    expect(target).toEqual({ key: "lead/cc1:x:mix", param: "post" });
    const { core } = coreOf(song, input); const seen: number[] = [];
    expect(core.tapAudio(target.key, "post", (pcm, l, _r, n) => { for (let i = 0; i < n; i++) seen.push(pcm[l + i]!); })).toBe(true);
    renderCore(core, 1024); expect(seen).toEqual([...bare(loadModuleCode("utility"), input, { gain: -6 })[0]!]);
  });
});

describe("tight components and compilation", () => {
  it("compiles just a one-sample SCC and stays finite for 60 seconds", () => {
    const input = [new Float32Array(60 * SR), new Float32Array(60 * SR)]; input[0]![0] = 0.1; input[1]![0] = -0.1;
    const song = canvasSong(loopData(), tight), { core, compiled } = coreOf(song, input);
    expect(compiled.program.units.filter((u) => u.kind === "effect" && u.type.startsWith("canvas:"))).toHaveLength(1);
    expect(tight.facts.nodeIds).toEqual(["x"]);
    const output = renderCore(core, input[0]!.length);
    expect(output.every((c) => c.every(Number.isFinite))).toBe(true);
    const reference = bare(canvasCode(fixtureLoop), input, { "e/fb/gain": 0.95 }).slice(0, 2);
    expect(error(output, reference)).toBeLessThan(1e-5);
  });
  it("plays pending/missing programs at 128 samples, and raises unsupported loops with a warning", async () => {
    const data = loopData(), pending = coreOf(canvasSong(data), noise(2048));
    expect(pending.compiled.program.units).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "ringread", samples: B })]));
    expect(renderCore(pending.core, 2048).every((c) => c.every(Number.isFinite))).toBe(true);
    const missing = coreOf(canvasSong(data, { ...tight, hash: "f".repeat(64) }), noise(2048));
    expect(missing.compiled.program.units.some((u) => u.kind === "ringread" && u.samples === B)).toBe(true);
    data.graph.edges.push(edge("another-entry", "in", "x"));
    const result = await compileCanvas(canvasSong(data), address);
    expect(result.loops).toEqual([]); expect(result.warnings[0]).toContain(TIGHT_LOOP_WARNING);
    expect(() => compileSong(canvasSong(data), installedModules())).not.toThrow();
  });
  it("outside structural edits never alter the loop fingerprint or freeze unrelated nodes", () => {
    const before = canvasSong(loopData(), tight), data = loopData(); data.graph.nodes.push(node("outside", "drive"));
    data.graph.edges[1]!.to.node = "outside"; data.graph.edges.push(edge("last", "outside", "out"));
    expect(canvasStructureKey(data)).toBe(canvasStructureKey(loopData()));
    const retained = retainCanvasPrograms(before, canvasSong(data));
    expect(retained.channels[0]!.inserts.nodes[0]!.state.data.compiled).toEqual({ loops: { [tightKey]: tight.hash } });
    expect(compileSong(retained, installedModules()).types).toContain("drive");
    data.graph.edges.find((e) => e.id === "fb")!.delaySamples = 2;
    const changed = retainCanvasPrograms(before, canvasSong(data));
    expect(compileSong(changed, installedModules()).program.units.some((u) => u.kind === "ringread" && u.samples === B)).toBe(true);
  });
  it("one request prepares every separate tight component", async () => {
    const data = serial([node("x"), node("y")]);
    data.graph.edges.push(edge("fx", "x", "x", "out", "in", 1, 0.5), edge("fy", "y", "y", "out", "in", 2, 0.5));
    const song = canvasSong(data), batch = await compileCanvas(song, address);
    expect(batch.errors).toEqual([]); expect(batch.loops).toHaveLength(2);
    expect(batch.loops.map((l) => l.facts.nodeIds)).toEqual([["x"], ["y"]]);
    const prepared = await prepareCanvasSong(song), input = noise(1024), { core, compiled } = coreOf(prepared, input);
    expect(compiled.program.units.filter((u) => u.kind === "effect" && u.type.startsWith("canvas:"))).toHaveLength(2);
    expect(renderCore(core, 1024).every((c) => c.every(Number.isFinite))).toBe(true);
  });
  it("loop values use the same loaded program and keep structureKey", () => {
    const before = loopData(), after = structuredClone(before);
    after.graph.edges.find((e) => e.id === "fb")!.gain = 0.7;
    after.graph.nodes[0]!.bypass = true; after.mix.x = 0.4; after.solo = "x";
    for (const ready of [false, true]) {
      const a = compileSong(canvasSong(before, ready ? tight : undefined), installedModules());
      const b = compileSong(canvasSong(after, ready ? tight : undefined), installedModules());
      expect(structureKey(a)).toBe(structureKey(b)); expect(valueChanges(a, b).length).toBeGreaterThan(0);
    }
  });
  it("remaps a compiled loop tap to its local stored wire index", () => {
    const song = canvasSong(loopData(), tight), loop = canvasLoops(loopData())[0]!;
    expect(canvasTarget("lead", "cc1", "tap:3", song)).toEqual({ key: `lead/cc1:${loop.id}/tap`, param: "1" });
    const { core } = coreOf(song, noise(1024));
    expect(core.tapAudio(`lead/cc1:${loop.id}/tap`, "post", () => {})).toBe(true);
  });
  it("hits the content cache and deduplicates concurrent requests", async () => {
    const data = serial([node("cached", "gain")]), before = service.compilations;
    const [a, b] = await Promise.all([service.compile(data, fixtures, { _powf: "control" }), service.compile(data, fixtures, { _powf: "control" })]);
    expect(a.hash).toBe(b.hash); expect(await service.compile(data, fixtures, { _powf: "control" })).toEqual(a);
    expect(service.compilations - before).toBe(1); expect(await readCanvasFacts(a.hash)).toEqual(a.facts);
  });
  it("retains sample-program branch alignment, exact dry, and validation", () => {
    const input = noise(2048), output = bare(canvasCode(latent), input);
    expect(latent.facts.latency).toBe(16); expect(latent.facts.firstSound).toBe(16);
    for (let c = 0; c < 2; c++) for (let i = 0; i < 2048; i++) expect(output[c]![i]).toBe(i < 16 ? 0 : Math.fround(2 * input[c]![i - 16]!));
    expect(bare(canvasCode(latent), input, { mix: 0 }).slice(0, 2)).toEqual(input);
    const bad = serial([node("x", "gain")]); bad.graph.edges.push(edge("bad", "x", "x"));
    expect(() => canvasProgram(bad, fixtures)).toThrow(/loop without a delay/);
    bad.graph.edges[2]!.delaySamples = 1; expect(() => canvasProgram(bad, fixtures)).toThrow(/gain at most/);
  });
  it("never prepares source graphs hidden by a current freeze", async () => {
    const data = loopData(); data.graph.nodes[0]!.module.id = "missing-source-module";
    const song = canvasSong(data);
    (song.channels[0] as FreezeChannel).frozen = { asset: { id: "frozen-audio", provider: "local-synth", sensitive: false, retention: "keep" }, hash: channelFreezeHash(song, "lead"), endBeat: 4, seconds: 4 };
    expect(await prepareCanvasSong(song)).toEqual(song);
  });
  it("preparation preserves ordinary data and ready quiet-command manifests", async () => {
    const ordinary = canvasSong(realData); expect(await prepareCanvasSong(ordinary)).toEqual(ordinary);
    const song = canvasSong(loopData());
    song.channels[0]!.inserts.nodes[0]!.state.data.compiled = { hash: tight.hash, structure: JSON.stringify({ fingerprint: canvasStructureKey(loopData()), loops: { [tightKey]: tight.hash } }) };
    expect(await prepareCanvasSong(song)).toEqual(song);
  });
  it("prepares only tight loops for async offline render", async () => {
    const song = canvasSong(loopData()), prepared = await prepareCanvasSong(song);
    expect(prepared.channels[0]!.inserts.nodes[0]!.state.data.compiled).toEqual({ loops: { [tightKey]: tight.hash } });
    expect(song.channels[0]!.inserts.nodes[0]!.state.data.compiled).toBeUndefined();
    const file = path.join(canvasCacheDir(), "hybrid-offline-test.wav");
    const result = await renderCanvasSongToFile(prepared, file, { to: 1, tailSeconds: 0 });
    expect(result.frames).toBeGreaterThan(0); expect(fs.statSync(file).size).toBeGreaterThan(44);
  });
});

for (const compiledLoop of [false, true]) describe(compiledLoop ? "loop targets" : "inlined targets", () => {
  it("a song cable resolves and moves cc1:x", () => {
    const data = compiledLoop ? loopData() : serial([node("x")]), song = canvasSong(data, compiledLoop ? tight : undefined);
    song.connections = Song.parse({ ...song, connections: [{ id: "move", source: { kind: "song", ref: "section" }, target: { kind: "insert", owner: "lead", node: "cc1:x", param: "gain" }, min: -12, max: 0, mode: "set", smoothMs: 0 }] }).connections;
    expect(cableNode(song, "lead", "cc1:x")?.module.id).toBe("utility");
    const resolved = canvasTarget("lead", "cc1:x", "gain", song), { core, compiled } = coreOf(song, noise(1024));
    expect(compiled.program.bay?.targets).toEqual(expect.arrayContaining([expect.objectContaining(resolved)]));
    core.render(0, B, [new Float32Array(B), new Float32Array(B)]);
    expect(core.readParam(resolved.key, resolved.param)).not.toBe(0);
  });
  it("a cable into a canvas macro reaches its mapped inner parameter", () => {
    const data = compiledLoop ? loopData() : serial([node("x")]);
    data.macros = [{ slot: 1, name: "Gain", targets: [{ node: "x", param: "gain", min: -12, max: 0, curve: "linear", invert: false }] }];
    const base = canvasSong(data, compiledLoop ? tight : undefined), song = Song.parse({ ...base, connections: [{ id: "macro-cable", source: { kind: "song", ref: "section" }, target: { kind: "insert", owner: "lead", node: "cc1", param: "macro1" }, min: 0.5, max: 1, mode: "set", smoothMs: 0 }] });
    const target = canvasTarget("lead", "cc1:x", "gain", song), { core } = coreOf(song, noise(1024));
    core.render(0, B, [new Float32Array(B), new Float32Array(B)]);
    expect(core.readParam(target.key, target.param)).toBeCloseTo(-6, 5);
  });
  it("a macro uses the shared converter and accepts live/cabled values", () => {
    const data = compiledLoop ? loopData() : serial([node("x")]);
    data.macros = [{ slot: 1, name: "Gain", targets: [{ node: "x", param: "gain", min: -12, max: 0, curve: "exponential", invert: true }] }];
    const song = canvasSong(data, compiledLoop ? tight : undefined, { macro1: 0.25 }), { core } = coreOf(song, noise(1024));
    const resolved = canvasTarget("lead", "cc1:x", "gain", song), target = data.macros[0]!.targets[0]!;
    const expected = (value: number) => resolve(specOf({ min: -48, max: 24, step: 0.1 }), 0, [{ source: value, c: { ...target, mode: "set", depth: 1 } }]);
    core.render(0, B, [new Float32Array(B), new Float32Array(B)]);
    expect(core.readParam(resolved.key, resolved.param)).toBeCloseTo(expected(0.25), 5);
    core.push([{ frame: B, key: "lead/cc1", param: "macro1", value: 0.8 }]);
    core.render(B, 2 * B, [new Float32Array(2 * B), new Float32Array(2 * B)]);
    expect(core.readParam(resolved.key, resolved.param)).toBeCloseTo(expected(0.8), 5);
  });
});

it("writes hidden clocks of compiled loops at window starts and tempo points", async () => {
  const data = serial([node("echo", "delay3d")]); data.graph.edges.push(edge("fb", "echo", "echo", "out", "in", 1, 0.5));
  const batch = await compileCanvas(canvasSong(data), address); expect(batch.errors).toEqual([]);
  const song = canvasSong(data, batch.loops[0]); song.tempo = [{ beat: 0, bpm: 120 }, { beat: 2, bpm: 145 }];
  const compiled = compileSong(song, installedModules()), events = songEvents(song, compiled, 1, 3, SR, unroll(song));
  expect(events.filter((e) => e.param === "echo/bpm").map((e) => e.value)).toEqual([120, 145]);
  expect(events.filter((e) => e.param === "echo/beat").map((e) => e.value)).toEqual([1, 2]);
}, 30000);

it("records hybrid versus plain insert CPU on request", () => {
  const file = process.env.CC_E_HYBRID_REPORT; if (!file) return;
  const song = canvasSong(realData), plain = Song.parse({ ...song, channels: [{ ...song.channels[0]!, inserts: realData.graph }] });
  const program = (s: Song) => {
    const compiled = compileSong(s, installedModules()), strip = compiled.program.units.find((u) => u.kind === "strip" && u.key === "lead/strip");
    if (!strip || strip.kind !== "strip") throw new Error("No strip");
    return { ...compiled.program, output: strip.in, modules: loadModules(compiled.types), buffers: compiled.program.buffers + 1, units: [{ kind: "instrument" as const, key: "source", type: "psybass", voices: 1, out: compiled.program.buffers }, ...compiled.program.units.map((u) => u.kind === "audio" && u.key === "lead/audio" ? { kind: "strip" as const, key: "source-copy", in: compiled.program.buffers, out: u.out } : u)], params: { ...compiled.program.params, source: { sustain: 1 } } };
  };
  // Same warmed runner method, with the reference core's optimization disabled.
  const referenceRunner = (p: Program, events: EngineEvent[]) => {
    const core = new EngineCore(p, SR, { canvasFastPath: false }); core.push(events);
    const out = [new Float32Array(B), new Float32Array(B)]; let at = 0;
    const run = (seconds: number) => { for (const end = at + Math.round(seconds * SR); at < end; at += B) core.render(at, B, out); };
    run(2);
    return (seconds: number) => { const start = performance.now(); run(seconds); return performance.now() - start; };
  };
  const make = (s: Song, reference = false) => { const p = program(s); p.modules.psybass = loadModuleCode("psybass"); return (reference ? referenceRunner : runner)(p, [{ frame: 0, key: "source", midi: [0x90, 48, 100] }]); };
  const baseSong = Song.parse({ ...plain, channels: [{ ...plain.channels[0]!, inserts: { nodes: [], edges: [edge("base", "in", "out")] } }] });
  const canvas = make(song), inserts = make(plain), base = make(baseSong), original = make(song, true), a: number[] = [], b: number[] = [], effectsA: number[] = [], effectsB: number[] = [], effectsOriginal: number[] = [];
  for (let i = 0; i < 5; i++) {
    const cc = canvas(2), dry1 = base(2), fx = inserts(2), dry2 = base(2), old = original(2), dry3 = base(2);
    a.push(cc / 2000 * 100); b.push(fx / 2000 * 100);
    effectsA.push((cc - dry1) / 2000 * 100); effectsB.push((fx - dry2) / 2000 * 100); effectsOriginal.push((old - dry3) / 2000 * 100);
  }
  fs.writeFileSync(file, JSON.stringify({ canvasPc: median(a), insertsPc: median(b), canvasRuns: a, insertRuns: b, effectsCanvasPc: median(effectsA), effectsInsertsPc: median(effectsB), effectsOriginalPc: median(effectsOriginal), effectsRuns: { canvas: effectsA, inserts: effectsB, original: effectsOriginal }, loopCompileMs: tight.facts.compileMs }, null, 2));
});
