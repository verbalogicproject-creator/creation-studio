import fs from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EngineCore, type EngineEvent, type Program } from "../src/engine/core.ts";
import { WavetableSynth, WAVETABLE_PARAMS, WT_MOD_TARGETS, wavetableData } from "../src/engine/wavetable.ts";
import { buildMips, factoryFrames, fft, prepareWarp, WT_WARPS, WT_SIZE, WtVoice } from "../src/engine/wt.ts";
const SR = 48000;
const legacy = JSON.parse(fs.readFileSync(new URL("./fixtures/wavetable-w4-legacy.json", import.meta.url), "utf8"));
const quality = JSON.parse(fs.readFileSync(new URL("./fixtures/wavetable-w4-alias.json", import.meta.url), "utf8"));
const table = buildMips([factoryFrames("analog")[0]!], SR);
const hash = (out: Float32Array) => createHash("sha256").update(Buffer.from(out.buffer)).digest("hex");
const newer = WT_WARPS.slice(7);
const oscillator = (warp: typeof WT_WARPS[number], amount: number, frequency = 220, phase = .31, frames = 4096) => {
  const v = new WtVoice(table, { frequency, phase, warp, warpAmount: amount });
  const l = new Float32Array(frames), r = new Float32Array(frames);
  const fm = Float32Array.from({ length: frames }, (_, i) => Math.sin(2 * Math.PI * i * (frequency / 2) / SR));
  if (warp === "am" || warp === "ring") { v.setBandwidth(amount === 0 ? 1 : 2); v.setModulationFrequency(frequency / 2); }
  v.render(frames, l, r, 0, fm); return l;
};
describe("W4 oscillator depth", () => {
  it("preserves the W3 parameter and matrix target prefixes and the seven warp IDs", () => {
    expect(Object.keys(WAVETABLE_PARAMS).slice(0, legacy.parameterNames.length)).toEqual(legacy.parameterNames);
    expect(WT_MOD_TARGETS.slice(0, legacy.targets.length)).toEqual(legacy.targets);
    expect(WT_WARPS.slice(0, 7)).toEqual(["none", "bend", "sync", "pwm", "mirror", "fm", "quantise"]);
  });
  it.each(legacy.fixtures)("is bit-identical to a pre-edit W3 fixture: $params", (f) => {
    for (const defaults of [{}, { osc1_phase: 0, osc2_phase: 0, osc1_rand_phase: 0, osc2_rand_phase: 0 }]) {
      const s = new WavetableSynth(SR, wavetableData(), { ...f.params, ...defaults }); s.noteOn(64, 87);
      const out = new Float32Array(24000); s.render(out, 0, 12000, 0, 12000); expect(hash(out)).toBe(f.sha256);
    }
  });
  it.each(newer)("%s is finite across signed amount/phase/frame ranges; amount zero is exactly dry", (warp) => {
    expect(oscillator(warp, 0)).toEqual(oscillator("none", 0));
    for (const amount of [-1, -.5, -1e-8, 1e-8, .5, 1]) {
      const out = oscillator(warp, amount, 220, .01, 2048);
      expect(out.every(Number.isFinite)).toBe(true);
      if (Math.abs(amount) < 1e-7) {
        const dry = oscillator("none", 0, 220, .01, 2048);
        expect(Math.max(...out.map((v, i) => Math.abs(v - dry[i]!)))).toBeLessThan(1e-6);
      }
    }
    const bank = prepareWarp(table, warp);
    if (bank) for (const mip of bank) for (const level of mip.levels) expect(level.every(Number.isFinite)).toBe(true);
  });
  it.each(newer)("%s keeps high-note out-of-band and folded energy below stored ceilings", (warp) => {
    for (const hz of [6000, 9000, 12000]) for (const amount of [-1, -.37, .37, 1]) {
      const out = oscillator(warp, amount, hz, 0, 4096);
      const re = Float64Array.from(out), im = new Float64Array(out.length); fft(re, im, false);
      let total = 0, high = 0, spur = 0;
      // AM/ring source is half the carrier, so legitimate sidebands lie on that grid.
      const fundamental = (warp === "am" || warp === "ring" ? hz / 2 : hz) * out.length / SR;
      for (let bin = 1; bin <= out.length / 2; bin++) {
        const energy = re[bin]! ** 2 + im[bin]! ** 2; total += energy;
        if (bin * SR / out.length > quality.audibleCeilingHz) high += energy;
        if (bin % fundamental !== 0) spur += energy;
      }
      expect(high / Math.max(total, 1e-20), `${warp} ${hz} ${amount}: high`).toBeLessThan(quality.maxOutOfBandEnergyRatio);
      expect(spur / Math.max(total, 1e-20), `${warp} ${hz} ${amount}: folded`).toBeLessThan(quality.maxOffHarmonicEnergyRatio);
    }
  });
  it("the alias gate rejects a deliberately unfiltered fold", () => {
    const raw = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(2 * Math.PI * 9000 * i / SR) ** 3);
    const re = Float64Array.from(raw), im = new Float64Array(raw.length); fft(re, im, false);
    const bin = 21000 * raw.length / SR;
    expect((re[bin]! ** 2 + im[bin]! ** 2) / (re[768]! ** 2 + im[768]! ** 2)).toBeGreaterThan(quality.maxOutOfBandEnergyRatio);
  });
  it("phase shifts a fresh sine, random phase is seeded per note, and phases are matrix ports", () => {
    const d = wavetableData({ data: { osc1Table: { kind: "factory", id: "sine" } } });
    const run = (phase: number, random: number) => {
      const s = new WavetableSynth(SR, d, { osc1_phase: phase, osc1_rand_phase: random }); s.noteOn(69, 100);
      const out = new Float32Array(1024); s.render(out, 0, 512, 0, 512); return out;
    };
    expect(run(.25, 0)[0]).toBeGreaterThan(run(0, 0)[0]!);
    expect(run(.3, 1)).toEqual(run(.3, 1)); expect(run(.3, 1)).not.toEqual(run(.3, 0));
    for (const osc of [1, 2]) expect(WT_MOD_TARGETS).toContain(`osc${osc}_phase`);
  });
  it.each(newer)("%s remains finite for 60 seconds at extreme pitch, amount and unison", (warp) => {
    const voice = new WtVoice(table, { frequency: 20000, unison: 8, detune: 100, spread: 1, warp, warpAmount: -1 });
    const l = new Float32Array(128), r = new Float32Array(128), fm = new Float32Array(128).fill(-1);
    if (warp === "am" || warp === "ring") { voice.setBandwidth(2); voice.setModulationFrequency(20000); }
    for (let frame = 0; frame < 60 * SR; frame += 128) {
      if (frame === 30 * SR) { voice.setPitch(.001, false); voice.setWarp(warp, 1); voice.setPhaseOffset(1); }
      l.fill(0); r.fill(0); voice.render(128, l, r, 0, fm);
      if (!l.every(Number.isFinite) || !r.every(Number.isFinite)) throw new Error(`Nonfinite ${warp} at ${frame}`);
    }
  });
  it("offline events equal live streaming with warp/phase/clock edits, a seek and meter change", () => {
    const p: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data: wavetableData() }], params: { i: { osc1_warp: 9, osc1_warp_amt: .7, osc1_rand_phase: 1, lfo4_sync: 2, lfo4_bars: 1, lfo4_anchor: 1, lfo4_mode: 0, mod1_source: 14, mod1_target: WT_MOD_TARGETS.indexOf("osc1_phase"), mod1_depth: .3 } } };
    const events: EngineEvent[] = [{ frame: 0, key: "i", midi: [0x90, 60, 100] }, ...[[0, "beat", 7], [0, "beats_per_bar", 3], [2001, "osc1_phase", .8], [4000, "beat", 0], [6001, "bpm", 180], [6001, "beats_per_bar", 5], [6001, "bar_origin", 2], [6001, "beat", 2], [7001, "osc1_warp", 14], [9999, "osc1_warp", 10], [10000, "osc2_level", .4]].map(([frame, param, value]) => ({ frame: frame as number, key: "i", param: param as string, value: value as number }))];
    const off = new EngineCore(p, SR), live = new EngineCore(p, SR), a = [new Float32Array(12000), new Float32Array(12000)], b = a.map((x) => new Float32Array(x.length));
    off.push(events); off.render(0, 12000, a, 0);
    for (let at = 0; at < 12000; at += 128) { const n = Math.min(128, 12000 - at); live.push(events.filter((e) => e.frame >= at && e.frame < at + n)); live.render(at, n, b, at); }
    expect(a).toEqual(b);
  });
  it("bar anchoring follows seeks, bar divisions and meters rather than note age", () => {
    for (const beatsPerBar of [3, 4, 5]) for (const bars of [0, 1, 2, 3]) for (const lfo of [1, 2, 3, 4]) {
      const length = beatsPerBar * (1 << bars), beat = 11 + .25 * length;
      const params = { bpm: 60, beat, beats_per_bar: beatsPerBar, bar_origin: 11, [`lfo${lfo}_sync`]: 2, [`lfo${lfo}_bars`]: bars, [`lfo${lfo}_anchor`]: 1, [`lfo${lfo}_mode`]: 1, [`lfo${lfo}_shape`]: 2, mod1_source: [2, 3, 13, 14][lfo - 1]!, mod1_target: 1, mod1_depth: .2 };
      const s = new WavetableSynth(SR, wavetableData(), params); s.noteOn(60, 100);
      const out = new Float32Array(2); s.render(out, 0, 1, 0, 1);
      expect(s.appliedParam(`mod_value_lfo${lfo}`)).toBeCloseTo(-.5 + 2 / (SR * length), 10);
      s.setParam("beat", 11 + .75 * length); s.render(out, 0, 1, 0, 1);
      expect(s.appliedParam(`mod_value_lfo${lfo}`)).toBeCloseTo(.5 + 2 / (SR * length), 10);
    }
  });
});

it("AM/ring zero-depth continuity holds in the complete instrument with oscillator 2 audible", () => {
  const outputs = [0, 1e-8].map((amount) => {
    const synth = new WavetableSynth(SR, wavetableData(), { osc1_warp: 10, osc1_warp_amt: amount, osc2_level: .4, osc2_warp: 11, osc2_warp_amt: amount });
    synth.noteOn(60, 100); const out = new Float32Array(2400); synth.render(out, 0, 1200, 0, 1200); return out;
  });
  expect(Math.max(...outputs[0]!.map((v, i) => Math.abs(v - outputs[1]![i]!)))).toBeLessThan(1e-6);
});

it("anchored sample-and-hold returns to the same bar value after a seek", () => {
  const synth = new WavetableSynth(SR, wavetableData(), { bpm: 60, lfo4_mode: 0, lfo4_sync: 2, lfo4_anchor: 1, lfo4_shape: 4, mod1_source: 14, mod1_target: 1, mod1_depth: .2 });
  synth.noteOn(60, 100); const out = new Float32Array(2), at = (beat: number) => { synth.setParam("beat", beat); synth.render(out, 0, 1, 0, 1); return synth.appliedParam("mod_value_lfo4"); };
  const first = at(5); expect(at(6)).toBe(first); expect(at(9)).not.toBe(first); expect(at(5)).toBe(first);
});

it("the complete W4 instrument stays finite for 60 seconds with new warps, phase routes and both filters at extremes", () => {
  const synth = new WavetableSynth(SR, wavetableData(), { osc1_warp: 9, osc2_warp: 13, osc1_warp_amt: 1, osc2_warp_amt: -1, osc1_unison: 8, osc2_unison: 8, osc2_level: 1, osc1_phase: 1, osc2_rand_phase: 1, filter_mode: 4, filter2_mode: 5, filter_routing: 2, filter_resonance: 1, filter2_resonance: 1, filter_drive: 1, filter2_drive: 1, lfo4_sync: 2, lfo4_bars: 3, lfo4_anchor: 1, mod16_source: 14, mod16_target: WT_MOD_TARGETS.indexOf("osc1_phase"), mod16_depth: 1, amp_sustain: 1, level: 6 });
  synth.noteOn(127, 127); const out = new Float32Array(256);
  for (let frame = 0; frame < 60 * SR; frame += 128) {
    if (frame === 30 * SR) { synth.setParam("beat", 0); synth.setParam("beats_per_bar", 3); synth.setParam("osc2_warp", 11); }
    out.fill(0); synth.render(out, 0, 128, 0, 128);
    if (!out.every(Number.isFinite)) throw new Error(`Nonfinite W4 instrument at ${frame}`);
  }
  expect(synth.activeVoices).toBe(1);
});
