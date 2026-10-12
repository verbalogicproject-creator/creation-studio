// Raw compiled-WASM probes: independent of engine voice retirement and meter display.
import fs from "node:fs";
import path from "node:path";
import { openInstance, parameterList, type FaustMetaJson } from "./facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

export const SR = 48000;
export const LATENCY = 240;
export function compressor(params: Record<string, number> = {}) {
  const dir = path.join(wamDir, "procomp");
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const m = openInstance(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")), meta);
  const indices = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const set = (name: string, value: number) => {
    const index = indices.get(name);
    if (index === undefined) throw new Error(`Unknown compressor parameter ${name}`);
    m.set(index, value);
  };
  for (const [k, v] of Object.entries(params)) set(k, v);
  let at = 0;
  const run = (seconds: number, signal: (channel: number, frame: number) => number) => {
    const frames = Math.ceil(seconds * SR / 128) * 128;
    const out = [new Float32Array(frames), new Float32Array(frames)];
    const reduction: number[] = [];
    for (let b = 0; b < frames; b += 128) {
      for (let c = 0; c < 4; c++) for (let i = 0; i < 128; i++) m.input(c)[i] = signal(c, at + b + i);
      m.compute();
      out.forEach((x, c) => x.set(m.output(c), b));
      reduction.push(m.get(indices.get("reduction")!));
    }
    at += frames;
    return { out, reduction };
  };
  return { run, set, get: (name: string) => m.get(indices.get(name)!), meta };
}

// The documented quadratic soft-knee formula, evaluated independently in double precision.
export function reductionDb(inputDb: number, threshold: number, ratio: number, knee: number, limit = 0) {
  const over = inputDb - threshold;
  const slope = limit ? 1 : 1 - 1 / ratio;
  if (knee <= 0) return slope * Math.max(0, over);
  if (over <= -knee / 2) return 0;
  if (over >= knee / 2) return slope * over;
  return slope * (over + knee / 2) ** 2 / (2 * knee);
}

export function timeProbe(attack: number, release: number) {
  const rise = 12032, fall = 96000;
  const m = compressor({ key_on: 1, lookahead: 5, threshold: -18, ratio: 4, knee: 0, attack, release });
  const { out } = m.run(3, (c, n) => c < 2 ? 0.1 : (n >= rise && n < fall ? 0.5 : 0.01));
  const target = reductionDb(20 * Math.log10(0.5), -18, 4, 0);
  const db = (n: number) => -20 * Math.log10(out[0]![n]! / Math.fround(0.1));
  let a = rise, r = fall;
  while (a < fall && db(a) < target * (1 - Math.exp(-1))) a++;
  const beforeRelease = db(fall - 1);
  while (r < out[0]!.length && db(r) > beforeRelease * Math.exp(-1)) r++;
  return { attackSetMs: attack, attackMs: (a - rise + 1) / SR * 1000, releaseSetMs: release, releaseMs: (r - fall + 1) / SR * 1000 };
}
