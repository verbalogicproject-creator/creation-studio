// Raw compiled-WASM probe of Pro Multiband at any sample rate (facts.ts openInstance is fixed at 48 kHz).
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

export function promb(params: Record<string, number> = {}, sr = 48000) {
  const dir = path.join(wamDir, "promb");
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const module = new WebAssembly.Module(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")));
  const dsp = 16, ptrs = align(dsp + meta.size), bufs = ptrs + 64, end = bufs + 4 * BLOCK * 4;
  const memory = new WebAssembly.Memory({ initial: Math.ceil(end / 65536) + 1 });
  const x = new WebAssembly.Instance(module, { env: { memory, memoryBase: 0, tableBase: 0, ...FAUST_MATH } }).exports as unknown as Exports;
  const f32 = new Float32Array(memory.buffer), i32 = new Int32Array(memory.buffer);
  for (let c = 0; c < 2; c++) { i32[(ptrs >> 2) + c] = bufs + c * BLOCK * 4; i32[(ptrs >> 2) + 8 + c] = bufs + (2 + c) * BLOCK * 4; }
  x.init(dsp, sr);
  const inp = (c: number) => f32.subarray((bufs >> 2) + c * BLOCK, (bufs >> 2) + (c + 1) * BLOCK);
  const outp = (c: number) => f32.subarray((bufs >> 2) + (2 + c) * BLOCK, (bufs >> 2) + (3 + c) * BLOCK);
  const indices = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const set = (name: string, value: number) => {
    const index = indices.get(name);
    if (index === undefined) throw new Error(`Unknown promb parameter ${name}`);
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

/** In-place radix-2 FFT magnitude spectrum (dB) of a real signal whose length is a power of two. */
export function magnitudeDb(x: Float32Array | number[]): number[] {
  const n = x.length, re = Float64Array.from(x), im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k), a = i + k, b = a + len / 2;
      const tr = re[b]! * wr - im[b]! * wi, ti = re[b]! * wi + im[b]! * wr;
      re[b] = re[a]! - tr; im[b] = im[a]! - ti; re[a]! += tr; im[a]! += ti;
    }
  }
  return Array.from({ length: n / 2 }, (_, k) => 20 * Math.log10(Math.max(1e-12, Math.hypot(re[k]!, im[k]!))));
}

export const NEUTRAL = { b1_ratio: 1, b2_ratio: 1, b3_ratio: 1, b1_up_ratio: 1, b2_up_ratio: 1, b3_up_ratio: 1 };

/** RMS in dB of a stretch of a signal. */
export const rmsDb = (x: ArrayLike<number>, from = 0, to = x.length) => {
  let s = 0; for (let i = from; i < to; i++) s += x[i]! * x[i]!;
  return 10 * Math.log10(Math.max(1e-30, s / (to - from)));
};
