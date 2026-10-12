// The fixed eight-stage specialization must preserve FX0 arithmetic and state,
// including live coefficient/feedback edits. Never assert measured CPU figures.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
// @ts-expect-error Faust's JS compiler helper has no declarations.
import compile from "@grame/faustwasm/src/faust2wasmFiles.js";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

let scratch: string;
let instance: ReturnType<typeof openInstance>;
let indices: Map<string, number>;
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "cs-psyfx-opt-test-"));
  const dir = path.resolve(import.meta.dirname, "../dsp");
  const source = `import("stdfaust.lib");\n${["vowel.lib", "modfx.lib", "psyfx.lib"].map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n")}
center = hslider("center", 900, 20, 20000, 1);
range = hslider("range", 650, 0, 20000, 1);
feedback = hslider("feedback", 0.35, -0.95, 0.95, 0.01);
rate = hslider("rate", 0.22, 0.03, 20, 0.01);
sync = hslider("sync", 0, 0, 10, 1);
bpm = hslider("bpm", 145, 20, 400, 1);
shape = hslider("shape", 0, 0, 3, 1);
offset = hslider("offset", 0, 0, 1, 0.01);
process = _ <: mfx_phaser(8, feedback, center, range, rate, sync, bpm, shape, offset),
  pfx_phaser8(feedback, center, range, rate, sync, bpm, shape, offset);`;
  const file = path.join(scratch, "compare.dsp"); fs.writeFileSync(file, source);
  await compile(file, scratch, ["-ftz", "2"], true);
  const meta = JSON.parse(fs.readFileSync(path.join(scratch, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  instance = openInstance(fs.readFileSync(path.join(scratch, "dsp-module.wasm")), meta);
  indices = new Map(parameterList(meta).map((p) => [p.name, p.index]));
}, 120000);
afterAll(() => { if (scratch) fs.rmSync(scratch, { recursive: true, force: true }); });

it("is sample-identical to eight enabled stages of FX0 through live edits", () => {
  const set = (params: Record<string, number>) => { for (const [name, value] of Object.entries(params)) instance.set(indices.get(name)!, value); };
  for (let block = 0; block < 600; block++) {
    if (block % 20 === 0) {
      const n = block / 20;
      set({ center: [20, 900, 20000][n % 3]!, range: [0, 650, 20000][n % 3]!,
        feedback: n % 2 ? -0.95 : 0.95, rate: n % 2 ? 0.03 : 20,
        sync: n % 11, bpm: n % 2 ? 20 : 400, shape: n % 4, offset: n % 2 ? 0.5 : 0 });
    }
    for (let i = 0; i < 128; i++) {
      const frame = block * 128 + i;
      instance.input(0)[i] = (Math.imul(frame + 1, 1664525) + 1013904223 | 0) / 2147483648;
    }
    instance.compute();
    expect(instance.output(0).every(Number.isFinite)).toBe(true);
    expect(instance.output(1)).toEqual(instance.output(0));
  }
});

it.each([-0.95, 0.95])("keeps the raw voice computing for a 60 s tail at feedback %s", (feedback) => {
  const dir = path.join(wamDir, "psyfx");
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const voice = openInstance(fs.readFileSync(path.join(dir, "dsp-module.wasm")), meta);
  const byName = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const set = (params: Record<string, number>) => { for (const [name, value] of Object.entries(params)) voice.set(byName.get(name)!, value); };
  set({ freq: 261.626, gain: 1, gate: 1, mode: 4, release: 4, reso: 1, drive: 24, feedback,
    white: 1, pink: 1, crackle: 1, tone: 1, ring: 1, sub: 1, level: 6,
    phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1, fx_depth_start: 1, fx_depth_end: 1 });
  const heldBlocks = Math.ceil(1.5 * 48000 / 128), tailBlocks = Math.ceil(60 * 48000 / 128);
  let invalid = 0, subnormal = 0, peak = 0;
  for (let block = 0; block < heldBlocks + tailBlocks; block++) {
    if (block === heldBlocks) set({ gate: 0 });
    if (block < heldBlocks && block % 60 === 0) set({ filter_mode: Math.floor(block / 60) % 9, tail_mode: Math.floor(block / 60) % 2 });
    voice.compute(); // No EngineCore voice retirement can hide a broken tail.
    for (let c = 0; c < 2; c++) for (const x of voice.output(c)) {
      if (!Number.isFinite(x)) invalid++;
      if (x !== 0 && Math.abs(x) < 1.1754943508222875e-38) subnormal++;
      peak = Math.max(peak, Math.abs(x));
    }
  }
  expect(invalid).toBe(0); expect(subnormal).toBe(0); expect(peak).toBeLessThan(6);
  expect(voice.output(0).every((x) => x === 0)).toBe(true);
  expect(voice.output(1).every((x) => x === 0)).toBe(true);
}, 30000);
