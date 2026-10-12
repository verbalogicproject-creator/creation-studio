import { describe, expect, it } from "vitest";
import { EngineCore, type EngineEvent, type Program } from "../src/index.ts";
import { assetFrames, loadWavetable, wavetableData } from "../src/engine/wavetable.ts";
import { tableFromHarmonics, WT_SIZE } from "../src/engine/wt.ts";
import type { SampleData } from "../src/engine/sampler.ts";

const SR = 48000;
/** A fixture table: 3 frames, the fundamental, then 2 harmonics, then 3. */
const fixture = (): SampleData => {
  const frames = [tableFromHarmonics((h) => (h === 1 ? 1 : 0)), tableFromHarmonics((h) => (h <= 2 ? 1 / h : 0)), tableFromHarmonics((h) => (h <= 3 ? 1 / h : 0))];
  const ch = new Float32Array(frames.length * WT_SIZE);
  frames.forEach((f, i) => ch.set(f, i * WT_SIZE));
  return { rate: 48000, channels: [ch] };
};
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const noteOn: EngineEvent = { frame: 0, key: "i", midi: [0x90, 57, 100], slide: false };
const program = (samples: Record<string, SampleData>, id = "tbl"): Program => ({
  modules: {}, buffers: 1, output: 0, samples,
  units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data: wavetableData({ data: { osc1Table: { kind: "asset", id }, osc2Table: { kind: "factory", id: "sine" } } }) }],
  params: { i: { amp_sustain: 1, level: -6, osc1_pos: 0.5 } },
});
function render(p: Program, frames: number, chunk: number) {
  const core = new EngineCore(p, SR), out = [new Float32Array(frames), new Float32Array(frames)]; core.push([noteOn]);
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return out;
}

describe("WT2 asset tables", () => {
  it("cuts a sample into 2048-sample frames and refuses what is not a table", () => {
    expect(assetFrames(fixture())).toHaveLength(3);
    expect(assetFrames(undefined)).toBeUndefined();
    expect(assetFrames({ rate: 48000, channels: [new Float32Array(3000)] })).toBeUndefined();
    expect(assetFrames({ rate: 48000, channels: [new Float32Array(WT_SIZE * 257)] })).toBeUndefined();
    const bad = new Float32Array(WT_SIZE); bad[5] = NaN;
    expect(assetFrames({ rate: 48000, channels: [bad] })).toBeUndefined();
  });
  it("builds mips from the decoded sample and caches them by buffer and rate", () => {
    const d = fixture();
    const a = loadWavetable({ kind: "asset", id: "x" }, SR, { x: d });
    expect(a.frameCount).toBe(3);
    expect(loadWavetable({ kind: "asset", id: "x" }, SR, { x: d })).toBe(a);
    expect(loadWavetable({ kind: "asset", id: "x" }, 44100, { x: d })).not.toBe(a);
  });
  it("plays, identically in any chunk size", () => {
    const p = program({ tbl: fixture() });
    const a = render(p, 9600, 128), b = render(program({ tbl: fixture() }), 9600, 480);
    expect(rms(a[0])).toBeGreaterThan(0.01);
    expect(a[0]).toEqual(b[0]);
  });
  it("a missing or malformed table plays silence for that oscillator, never another table", () => {
    const missing = render(program({}), 9600, 128);
    const odd = render(program({ tbl: { rate: 48000, channels: [new Float32Array(1000).fill(0.5)] } }), 9600, 128);
    expect(rms(missing[0])).toBeLessThan(1e-6);
    expect(rms(odd[0])).toBeLessThan(1e-6);
  });
});
