// Raw compiled-WASM probe of Polish/Limiter at any sample rate (facts.ts openInstance is fixed at 48 kHz).
import fs from "node:fs";
import path from "node:path";
import { parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { FAUST_MATH } from "../../synth/src/engine/core.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

export const BLOCK = 128;
const align = (n: number) => (n + 15) & ~15;
type Exports = {
  init(dsp: number, sr: number): void;
  compute(dsp: number, n: number, ins: number, outs: number): void;
  setParamValue(dsp: number, index: number, value: number): void;
  getParamValue(dsp: number, index: number): number;
};

export function effect(id: string, params: Record<string, number> = {}, sr = 48000, dir = path.join(wamDir, id), mathOverrides: Record<string, (...args: number[]) => number> = {}) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const module = new WebAssembly.Module(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")));
  const dsp = 16, ptrs = align(dsp + meta.size), bufs = ptrs + 64, end = bufs + 4 * BLOCK * 4;
  const memory = new WebAssembly.Memory({ initial: Math.ceil(end / 65536) + 1 });
  const x = new WebAssembly.Instance(module, { env: { memory, memoryBase: 0, tableBase: 0, ...FAUST_MATH, ...mathOverrides } }).exports as unknown as Exports;
  const f32 = new Float32Array(memory.buffer), i32 = new Int32Array(memory.buffer);
  for (let c = 0; c < 2; c++) { i32[(ptrs >> 2) + c] = bufs + c * BLOCK * 4; i32[(ptrs >> 2) + 8 + c] = bufs + (2 + c) * BLOCK * 4; }
  x.init(dsp, sr);
  const inp = (c: number) => f32.subarray((bufs >> 2) + c * BLOCK, (bufs >> 2) + (c + 1) * BLOCK);
  const outp = (c: number) => f32.subarray((bufs >> 2) + (2 + c) * BLOCK, (bufs >> 2) + (3 + c) * BLOCK);
  const indices = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const set = (name: string, value: number) => {
    const index = indices.get(name);
    if (index === undefined) throw new Error(`Unknown ${id} parameter ${name}`);
    x.setParamValue(dsp, index, value);
  };
  const get = (name: string) => x.getParamValue(dsp, indices.get(name)!);
  for (const [k, v] of Object.entries(params)) set(k, v);
  let at = 0;
  /** Render `seconds` (rounded up to whole blocks); `perBlock` may set parameters before each block. */
  const run = (seconds: number, signal: (channel: number, frame: number) => number, perBlock?: (block: number, frame: number) => void, keep: string[] = []) => {
    const frames = Math.ceil(seconds * sr / BLOCK) * BLOCK;
    const out = [new Float32Array(frames), new Float32Array(frames)];
    const meters: Record<string, number[]> = Object.fromEntries(["reduction", ...keep].map((k) => [k, []]));
    for (let b = 0; b < frames; b += BLOCK) {
      perBlock?.(b / BLOCK, at + b);
      for (let c = 0; c < 2; c++) for (let i = 0; i < BLOCK; i++) inp(c)[i] = signal(c, at + b + i);
      x.compute(dsp, BLOCK, ptrs, ptrs + 32);
      out.forEach((o, c) => o.set(outp(c), b));
      for (const k in meters) meters[k]!.push(get(k));
    }
    at += frames;
    return { out, meters };
  };
  return { run, set, get, meta, sr };
}


export const polish = (params: Record<string, number> = {}, sr = 48000) => effect("polish", params, sr);
export const limiter = (params: Record<string, number> = {}, sr = 48000, dir?: string) => effect("limiter", params, sr, dir);
