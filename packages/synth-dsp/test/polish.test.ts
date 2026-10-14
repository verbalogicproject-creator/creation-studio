import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { effect, polish } from "./polish-fixture.ts";
import { reconstructedPeak } from "./truepeak-reference.ts";
import { measureLatency, parameterList } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";
import { FAUST_MATH } from "../../synth/src/engine/core.ts";
import { LoudnessMeter } from "../../analysis/src/live/loudness.ts";

const SR = 48000;
const desc = JSON.parse(fs.readFileSync(path.join(wamDir, "polish/descriptor.json"), "utf8"));
const rms = (x: Float32Array, from = 0) => Math.sqrt(x.slice(from).reduce((s, v) => s + v * v, 0) / (x.length - from));
const stable = (out: Float32Array[]) => {
  for (const ch of out) for (const x of ch) if (!Number.isFinite(x) || (x !== 0 && Math.abs(x) < 1.17549435e-38)) throw new Error(`Non-finite/subnormal ${x}`);
};

/** Deterministic pink fixture (Paul Kellet-style poles); test data, never product DSP. */
function pink(frames: number): Float32Array {
  let seed = 9, a = 0, b = 0, c = 0;
  return Float32Array.from({ length: frames }, () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const w = seed / 2 ** 32 * 2 - 1;
    a = 0.99765 * a + 0.099046 * w; b = 0.963 * b + 0.2965164 * w; c = 0.57 * c + 1.0526913 * w;
    return 0.075 * (a + b + c + 0.1848 * w);
  });
}

describe("Polish master", () => {
  it("Amount zero is an exact compensated null, even at extreme settings and on subnormal floats", () => {
    for (const character of [0, 1, 2, 3]) for (const oversample of [0, 1]) {
      const m = polish({ amount: 0, character, oversample, in_gain: 18, b1_drive: 18, mid_width: 2, ceiling: -12 });
      const source = (c: number, n: number) => Math.fround(n % 19 === 0 ? 1e-40 : 0.4 * Math.sin(n * (0.07 + c * 0.02)));
      const out = m.run(0.1, source).out;
      for (let c = 0; c < 2; c++) for (let n = 0; n < out[c]!.length; n++) expect(out[c]![n]).toBe(n < desc.latency ? 0 : source(c, n - desc.latency));
    }
    const m = polish({ amount: 1 });
    m.run(1, () => 0.1); m.set("amount", 0); m.run(0.5, () => 0.1);
    const out = m.run(0.1, () => 0.1).out;
    expect(out.every((c) => c.every((v) => v === Math.fround(0.1)))).toBe(true);
  });

  it("protects the final parallel mix from +12 dB bursts and clipped sine true peaks in both qualities", () => {
    for (const oversample of [0, 1]) for (const amount of [0.5, 1]) for (const source of [
      (_c: number, n: number) => n >= 1000 && n < 1800 ? 4 * Math.sin(n * 0.71) : 0,
      (_c: number, n: number) => n < 4000 ? Math.max(-1, Math.min(1, 4 * Math.sin(n * 1.3))) : 0,
    ]) {
      const output = polish({ amount, oversample, auto_gain: 0, character: 2 }).run(6000 / SR, source).out;
      expect(reconstructedPeak(output)).toBeLessThanOrEqual(10 ** (-1 / 20));
    }
  });

  it("preserves the mono sum below 120 Hz within 1 dB while changing the side width", () => {
    // Compare stereo shaping with itself: dynamics/drive are identical. Mono
    // compatibility means changing SIDE must not change the MID programme.
    for (const hz of [30, 60, 100, 119]) {
      const signal = (c: number, n: number) => 0.12 * Math.sin(2 * Math.PI * hz * n / SR + c * 0.3);
      const summed = (width: number) => {
        const o = polish({ amount: 1, character: 0, mid_width: width, low_cut: 0, auto_gain: 0 }).run(2, signal).out;
        return Float32Array.from(o[0]!, (v, n) => 0.5 * (v + o[1]![n]!));
      };
      const baseline = rms(summed(1), SR);
      const inputMono = Float32Array.from({ length: 2 * SR }, (_, n) => 0.5 * (signal(0, n) + signal(1, n)));
      expect(20 * Math.log10(baseline / rms(inputMono, SR)), `${hz} Hz mono loss`).toBeGreaterThanOrEqual(-1);
      for (const width of [0, 2]) expect(Math.abs(20 * Math.log10(rms(summed(width), SR) / baseline))).toBeLessThanOrEqual(1);
    }
  });

  it("keeps 60 seconds of full-scale noise and 60 seconds of silence normal or zero in all characters/qualities", () => {
    for (const character of [0, 1, 2, 3]) for (const oversample of [0, 1]) {
      let seed = 10;
      const m = polish({ amount: 1, character, oversample, in_gain: 18, b1_drive: 18, b2_drive: 18, b3_drive: 18 });
      stable(m.run(60, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 * 2 - 1; }).out);
      const quiet = m.run(60, () => 0).out; stable(quiet);
      expect(quiet.every((c) => c.at(-1) === 0)).toBe(true);
      for (const name of ["reduction", "gr_low", "gr_mid", "gr_high"]) expect(m.get(name)).toBe(0);
    }
  });

  it("auto gain matches short-term pink-noise level within ±1 dB after settling", () => {
    const source = pink(20 * SR + 128);
    const input = new LoudnessMeter(SR);
    for (let n = 0; n < 20 * SR; n++) input.push(source[n]!, source[n]!);
    for (const character of [0, 1, 2, 3]) for (const amount of [0.5, 1]) {
      const out = polish({ amount, character, auto_gain: 1 }).run(20, (_c, n) => source[n] ?? 0).out;
      const meter = new LoudnessMeter(SR);
      for (let n = 0; n < 20 * SR; n++) meter.push(out[0]![n]!, out[1]![n]!);
      const delta = meter.read().shortTermLufs! - input.read().shortTermLufs!;
      expect(Math.abs(delta), `character ${character}, amount ${amount}, ${delta} LU`).toBeLessThanOrEqual(1);
    }
  });

  it("glides every character transition without a discontinuity on constant input", () => {
    for (const oversample of [0, 1]) for (const from of [0, 1, 2, 3]) for (const to of [0, 1, 2, 3]) {
      if (from === to) continue;
      const m = polish({ amount: 1, character: from, low_cut: 0, oversample });
      const before = m.run(1, () => 0.08).out[0]!.at(-1)!;
      m.set("character", to);
      const out = m.run(0.2, () => 0.08).out[0]!;
      let jump = Math.abs(out[0]! - before);
      for (let n = 1; n < out.length; n++) jump = Math.max(jump, Math.abs(out[n]! - out[n - 1]!));
      expect(jump, `${from}→${to}, quality ${oversample}`).toBeLessThan(0.003);
    }
  });

  it("Amount changes the gain computers as well as the blend", () => {
    const gr = (amount: number) => {
      const m = polish({ amount, character: 2, auto_gain: 0 });
      m.run(2, (_c, n) => 0.4 * Math.sin(2 * Math.PI * 1000 * n / SR));
      return m.get("gr_mid");
    };
    const half = gr(0.5), full = gr(1);
    expect(half).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(half * 1.8);
  });

  it("keeps JS math at control rate in every character and quality", () => {
    for (const character of [0, 1, 2, 3]) for (const oversample of [0, 1]) {
      const counts: Record<string, number> = {};
      const overrides = Object.fromEntries(desc.imports.map((name: string) => [name, (...args: number[]) => {
        counts[name] = (counts[name] ?? 0) + 1;
        return (FAUST_MATH as Record<string, (...xs: number[]) => number>)[name]!(...args);
      }]));
      const m = effect("polish", { character, oversample, amount: 1, b1_drive: 18, b2_drive: 18, b3_drive: 18 }, SR, undefined, overrides);
      for (const name in counts) counts[name] = 0;
      m.run(0.1, () => 0.3);
      // At most 32 calls of each import per 128-frame block; a per-sample
      // math import would exceed this by 4x. This checks rate, not CPU/levels.
      for (const count of Object.values(counts)) expect(count).toBeLessThanOrEqual(Math.ceil(0.1 * SR / 128) * 32);
    }
  });

  it("uses permanent parameter IDs, hidden meters, explicit ports, and the measured compensation latency", () => {
    const m = polish();
    expect(measureLatency(fs.readFileSync(path.join(wamDir, "polish/dsp-module-shared.wasm")), m.meta, false, { amount: 0 })).toBe(desc.latency);
    for (const name of ["amount", "character", "auto_gain", "low_mono_hz", "mid_width", "ceiling", "oversample", "glue_ratio"]) expect(parameterList(m.meta).some((p) => p.name === name)).toBe(true);
    expect(desc.ports.map((p: { name: string }) => p.name)).toEqual(["in", "out"]);
    for (const name of ["reduction", "gr_low", "gr_mid", "gr_high"]) expect(parameterList(m.meta).find((p) => p.name === name)?.hidden).toBe(true);
  });
});
