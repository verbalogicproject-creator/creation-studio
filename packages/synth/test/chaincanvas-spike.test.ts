// CC-E Stage 0. Compilation lives only in this test until the coordinator adds
// @grame/faustwasm as a runtime dependency of synth (see cc-engine.md).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FaustCompiler, LibFaust, instantiateFaustModuleFromFile } from "@grame/faustwasm/dist/esm/index.js";
import { canvasEnvironment, inlineCanvasLibraries } from "../src/canvas/source.ts";
import { assertImports, checkParameters, IMPORT_ALLOW, functionImports, openInstance, parameterList, type FaustMetaJson } from "../../synth-dsp/scripts/facts.ts";
import { loadModuleCode, wamDir } from "../src/node/faust.ts";
import { runner, median } from "../../synth-dsp/scripts/measure.ts";
import type { EngineEvent, Program } from "../src/engine/core.ts";

const require = createRequire(import.meta.url);
const dspDir = fileURLToPath(new URL("../../synth-dsp/dsp/", import.meta.url));
const libraries = Object.fromEntries(fs.readdirSync(dspDir).filter((name) => name.endsWith(".lib")).map((name) => [name, fs.readFileSync(path.join(dspDir, name), "utf8")]));
const source = (id: string) => inlineCanvasLibraries(fs.readFileSync(path.join(dspDir, `${id}.dsp`), "utf8"), libraries);
const definitions = [canvasEnvironment("drv", source("drive")), canvasEnvironment("flt", source("profilter")), canvasEnvironment("echo", source("delay"))].join("\n");
const serial = 'vgroup("drive", drv.process) : vgroup("flt", flt.process)';
const spikeCode = `declare name "ChainCanvasSpike";
${definitions}
forward(a,b,L,R) = (L+a,R+b) : ${serial};
// ~ contributes one sample; an edge delay of d uses @(d-1).
process = forward ~ (vgroup("echo", echo.process) : (*(0.5),*(0.5)) : (@(0),@(0)));
`;

type Compiled = { module: WebAssembly.Module; meta: FaustMetaJson };
let spike: Compiled;
let compiler: FaustCompiler;
const measurements: Record<string, unknown> = { compile: [] };
const compileTimes: { milliseconds: number; code: "feedback" | "serial" | "one-sample" }[] = [];

async function compile(code: string, kind: "feedback" | "serial" | "one-sample"): Promise<Compiled> {
  const start = performance.now();
  // Poly factory imports memory, like the DSP build's shared effect variant.
  // It is instantiated as a single effect, with no voice allocator or mixer.
  const factory = await compiler.createPolyDSPFactory("ChainCanvasSpike", code, "-ftz 2");
  if (factory === null) throw new Error(compiler.getErrorMessage());
  const milliseconds = performance.now() - start;
  compileTimes.push({ milliseconds, code: kind });
  console.info(`CC-E ${kind} compile: ${milliseconds.toFixed(1)} ms, Faust ${compiler.version()}`);
  return { module: factory.module, meta: JSON.parse(factory.json) as FaustMetaJson };
}

beforeAll(async () => {
  const start = performance.now();
  const module = await instantiateFaustModuleFromFile(path.join(path.dirname(require.resolve("@grame/faustwasm/package.json")), "libfaust-wasm/libfaust-wasm.js"));
  compiler = new FaustCompiler(new LibFaust(module));
  measurements.compilerInitMs = performance.now() - start;
  measurements.faustVersion = compiler.version();
  console.info(`CC-E compiler init: ${measurements.compilerInitMs} ms`);
  spike = await compile(spikeCode, "feedback");
}, 120000);

afterAll(() => {
  const report = process.env.CC_E_SPIKE_REPORT;
  if (report !== undefined) fs.writeFileSync(report, JSON.stringify({ ...measurements, compile: compileTimes }, null, 2) + "\n");
});

const SR = 48000, BLOCK = 128;
function noise(seconds: number): Float32Array[] {
  let seed = 7;
  return Array.from({ length: 2 }, () => Float32Array.from({ length: seconds * SR }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return 0.1 * (2 * seed / 4294967296 - 1);
  }));
}

function render(code: Compiled, input: Float32Array[], params: Record<string, number> = {}) {
  const instance = openInstance(code.module, code.meta);
  const indices = new Map(parameterList(code.meta).map((p) => [p.name, p.index]));
  for (const [name, value] of Object.entries(params)) {
    const index = indices.get(name);
    if (index === undefined) throw new Error(`Missing parameter ${name}`);
    instance.set(index, value);
  }
  const frames = input[0]!.length;
  const output = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += BLOCK) {
    const count = Math.min(BLOCK, frames - at);
    for (let c = 0; c < 2; c++) {
      instance.input(c).fill(0);
      instance.input(c).set(input[c]!.subarray(at, at + count));
    }
    instance.compute();
    for (let c = 0; c < 2; c++) output[c]!.set(instance.output(c).subarray(0, count), at);
  }
  return output;
}

describe("Chain Canvas Stage 0 Faust composition", () => {
  it("compiles real Drive → Pro Filter with Delay feedback and renders 2 s of finite noise", () => {
    expect([spike.meta.inputs, spike.meta.outputs]).toEqual([2, 2]);
    expect(WebAssembly.Module.imports(spike.module)).toContainEqual({ module: "env", name: "memory", kind: "memory" });
    const imports = functionImports(spike.module);
    assertImports("canvas spike", imports, { ...IMPORT_ALLOW.drive, ...IMPORT_ALLOW.profilter, ...IMPORT_ALLOW.delay });
    expect(checkParameters(spike.module, spike.meta)).toEqual([]);
    const output = render(spike, noise(2));
    expect(output.every((channel) => channel.every(Number.isFinite))).toBe(true);
    expect(output.some((channel) => channel.some((sample) => sample !== 0))).toBe(true);
    measurements.imports = imports;
    measurements.frames = output[0]!.length;
    measurements.parameters = parameterList(spike.meta).map((p) => p.name);
    console.info(`CC-E spike imports: ${imports.join(", ")}; rendered ${output[0]!.length} stereo frames`);
  });

  it("exposes all Drive and Pro Filter parameters under their node names, with writable values", () => {
    const instance = openInstance(spike.module, spike.meta);
    const actual = new Map(parameterList(spike.meta).map((p) => [p.name, p]));
    for (const [module, prefix] of [["drive", "drive"], ["profilter", "flt"]]) {
      const descriptor = JSON.parse(fs.readFileSync(path.join(wamDir, module!, "descriptor.json"), "utf8")) as { parameters: { name: string }[] };
      for (const { name } of descriptor.parameters) {
        const p = actual.get(`${prefix}/${name}`);
        expect(p, `${prefix}/${name}`).toBeDefined();
        instance.set(p!.index, p!.min);
        expect(instance.get(p!.index)).toBeCloseTo(p!.min, 5);
        instance.set(p!.index, p!.max);
        expect(instance.get(p!.index)).toBeCloseTo(p!.max, 5);
      }
    }
  });

  it("node parameters audibly affect their DSP and the Delay feedback path carries signal", () => {
    const input = noise(2), reference = render(spike, input);
    for (const params of [{ "drive/drive": 18 }, { "flt/cutoff": 7000 }, { "echo/level": -40 }]) {
      const output = render(spike, input, params);
      expect(output.every((channel) => channel.every(Number.isFinite))).toBe(true);
      expect(output.some((channel, c) => channel.some((sample, i) => Math.abs(sample - reference[c]![i]!) > 1e-6))).toBe(true);
    }
  });

  it("~ with @(d-1) gives a one-sample loop rather than a block or two samples", async () => {
    const code = await compile("process = (+ ~ (*(0.5) : @(0))), (+ ~ (*(0.5) : @(0)));", "one-sample");
    const impulse = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    impulse[0]![0] = 1;
    impulse[1]![0] = 0.5;
    const output = render(code, impulse);
    for (let c = 0; c < 2; c++) for (let i = 0; i < 16; i++) expect(output[c]![i]).toBe(impulse[c]![0]! * 0.5 ** i);
  }, 120000);

  it("matches the same standalone modules in series without feedback, within float tolerance", async () => {
    const code = await compile(`${definitions}\nprocess = ${serial};`, "serial");
    const input = noise(2);
    const drive = loadModuleCode("drive"), filter = loadModuleCode("profilter");
    const reference = render({ module: filter.module, meta: filter.meta as FaustMetaJson }, render({ module: drive.module, meta: drive.meta as FaustMetaJson }, input));
    const output = render(code, input);
    let error = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < input[c]!.length; i++) error = Math.max(error, Math.abs(output[c]![i]! - reference[c]![i]!));
    console.info(`CC-E composed/insert maximum sample error: ${error}`);
    expect(error).toBeLessThan(1e-5);
    measurements.serialMaxSampleError = error;
    if (process.env.CC_E_SPIKE_REPORT !== undefined) {
      const psybass = loadModuleCode("psybass");
      const src = { kind: "instrument" as const, key: "i", type: "psybass", voices: 1, out: 0 };
      const base: Program = { modules: { psybass }, buffers: 1, output: 0, units: [src], params: { i: { sustain: 1 } } };
      const events: EngineEvent[] = [{ frame: 0, key: "i", midi: [0x90, 31, 110] }];
      const canvasRun = runner({ ...base, modules: { psybass, canvas: code }, buffers: 2, output: 1,
        units: [src, { kind: "effect", key: "canvas", type: "canvas", in: [0], out: 1 }] }, events);
      const plainRun = runner({ ...base, modules: { psybass, drive, profilter: filter }, buffers: 3, output: 2,
        units: [src, { kind: "effect", key: "drive", type: "drive", in: [0], out: 1 }, { kind: "effect", key: "flt", type: "profilter", in: [1], out: 2 }] }, events);
      const baseRun = runner(base, events);
      const seconds = 3, canvasRuns: number[] = [], plainRuns: number[] = [];
      for (let rep = 0; rep < 3; rep++) {
        const canvasMs = canvasRun(seconds), baseA = baseRun(seconds);
        const plainMs = plainRun(seconds), baseB = baseRun(seconds);
        canvasRuns.push((canvasMs - baseA) / (seconds * 1000) * 100);
        plainRuns.push((plainMs - baseB) / (seconds * 1000) * 100);
      }
      measurements.cpu = { seconds, reps: 3, sampleRate: SR, blockFrames: BLOCK, canvasRuns, plainRuns,
        canvasPercentOfPcCore: median(canvasRuns), plainPercentOfPcCore: median(plainRuns),
        method: "EngineCore; one held Psy Bass note minus that note alone; 3 alternating runs of 3 s after 2 s warm-up; median. Serial composition prototype, without canvas controls or feedback." };
    }
  }, 120000);
});
