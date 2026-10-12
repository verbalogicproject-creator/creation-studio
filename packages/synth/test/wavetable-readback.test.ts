import { expect, it } from "vitest";
import { EngineCore, WavetableSynth, wavetableData, WT_MOD_TARGETS, type Program } from "../src/index.ts";

const SR = 48000;
it("WT3 reads a native matrix's applied frame without changing its saved target or audio", () => {
  const params = { osc1_pos: 0.5, mod1_source: 2, mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: 0.3, lfo1_rate: 2 };
  const make = () => new WavetableSynth(SR, wavetableData(), params);
  const observed = make(), control = make(); observed.noteOn(60, 100); control.noteOn(60, 100);
  const a = new Float32Array(256), b = new Float32Array(256), positions: number[] = [];
  for (let i = 0; i < 100; i++) {
    a.fill(0); b.fill(0); observed.render(a, 0, 128, 0, 128); control.render(b, 0, 128, 0, 128);
    const now = observed.appliedParam("osc1_pos")!; positions.push(now);
    expect(now).toBe(observed.voiceState[0]!.position);
    expect(observed.param("osc1_pos")).toBe(0.5);
    expect(a).toEqual(b);
  }
  expect(Math.max(...positions) - Math.min(...positions)).toBeGreaterThan(0.15);
  expect(observed.appliedParam("missing")).toBeUndefined();
  observed.panic(true); expect(observed.appliedParam("osc1_pos")).toBe(0.5);
});
it("the engine exposes matrix read-back on appliedValue and keeps base parameter reads for the patch bay", () => {
  const p: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data: wavetableData() }], params: { i: { osc1_pos: 0.2, macro1: 1, mod1_source: 7, mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: 0.3 } } };
  const core = new EngineCore(p, SR); const out = [new Float32Array(4800), new Float32Array(4800)];
  core.push([{ frame: 0, key: "i", midi: [0x90, 60, 100] }]); core.render(0, 4800, out, 0);
  expect(core.readParam("i", "osc1_pos")).toBe(0.2);
  expect(core.appliedValue("i", "osc1_pos")).toBeGreaterThan(0.45);
  expect(core.appliedValue("i", "unknown")).toBeUndefined();
});
