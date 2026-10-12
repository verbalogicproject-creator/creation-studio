// Raw compiled-WASM harness: it keeps the DSP contracts independent of EngineCore.
import fs from "node:fs";
import path from "node:path";
import { openInstance, parameterList, type FaustMetaJson } from "./facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

export const SR = 48000;
export const LATENCY = 240;

export function gate(params: Record<string, number> = {}) {
  const dir = path.join(wamDir, "progate");
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const m = openInstance(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")), meta);
  const indices = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const set = (name: string, value: number) => {
    const index = indices.get(name); if (index === undefined) throw new Error(`Unknown Pro Gate parameter ${name}`); m.set(index, value);
  };
  for (const [name, value] of Object.entries(params)) set(name, value);
  let at = 0;
  const run = (seconds: number, signal: (channel: number, frame: number) => number) => {
    const frames = Math.ceil(seconds * SR / 128) * 128;
    const out = [new Float32Array(frames), new Float32Array(frames)], reduction: number[] = [];
    for (let b = 0; b < frames; b += 128) {
      for (let c = 0; c < 4; c++) for (let i = 0; i < 128; i++) m.input(c)[i] = signal(c, at + b + i);
      m.compute(); out.forEach((x, c) => x.set(m.output(c), b)); reduction.push(m.get(indices.get("reduction")!));
    }
    at += frames;
    return { out, reduction };
  };
  return { run, set, get: (name: string) => m.get(indices.get(name)!), meta };
}

export const db = (x: number) => 20 * Math.log10(Math.max(1e-12, Math.abs(x)));
