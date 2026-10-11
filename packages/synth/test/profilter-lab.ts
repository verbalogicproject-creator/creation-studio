// Test helper: run a signal through the real Pro Filter module inside the real EngineCore.
// The signal is a looped Sample Synth note (velocity 0 = unity gain); the dry run through the same
// source gives the reference, so no level is pinned.
import { EngineCore, type EngineEvent, type Program, type SampleData } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

export const SR = 48000;
export type FilterParams = Record<string, number>;

export function program(input: Float32Array | Float32Array[], params: FilterParams, withFilter = true): Program {
  const ch = Array.isArray(input) ? input : [input, input];
  const sample: SampleData = { rate: SR, channels: ch };
  const mods = installedModules();
  const types = withFilter ? ["profilter"] : [];
  const units: Program["units"] = [{ kind: "samplesynth", key: "s", type: "samplesynth", out: 0, sample: "x", root: 60, loop: false }];
  if (withFilter) units.push({ kind: "effect", key: "f", type: "profilter", in: [0], out: 1 });
  void mods;
  return {
    modules: withFilter ? loadModules(new Set(types)) : {}, buffers: withFilter ? 2 : 1, output: withFilter ? 1 : 0, units,
    samples: { x: sample }, params: { s: { velocity: 0, sustain: 1, attack: 0, cutoff: 20000, env_amount: 0, sync: 0, level: 0 }, f: params },
  };
}

/** Render `frames` of the filter on `input`. `events` are filter parameter changes; `chunk` the block size. */
export function run(input: Float32Array | Float32Array[], params: FilterParams, o: { frames?: number; chunk?: number; events?: { frame: number; param: string; value: number }[]; filter?: boolean } = {}) {
  const frames = o.frames ?? (Array.isArray(input) ? input[0]!.length : input.length), chunk = o.chunk ?? 128;
  const core = new EngineCore(program(input, params, o.filter !== false), SR);
  const ev: EngineEvent[] = [{ frame: 0, key: "s", midi: [0x90, 60, 127] }, ...(o.events ?? []).map((e) => ({ frame: e.frame, key: "f", param: e.param, value: e.value }))];
  core.push(ev);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return out;
}
