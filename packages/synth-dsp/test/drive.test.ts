import { describe, expect, it } from "vitest";
import { BLOCK, DRIVE_MODES, openDrive, renderDrive, SR, stabilityMeasurement } from "../scripts/drive-probe.ts";

describe("Drive compiled-WASM contracts", () => {
  it.each(DRIVE_MODES.map((_, i) => i))("mode %s is exact dry at mix zero despite gain, cuts and bias", (mode) => {
    const input = (ch: number, at: number) => Math.fround(0.6 * Math.sin(at * (ch ? 0.177 : 0.237)));
    const out = renderDrive(openDrive({ mode, mix: 0, drive: 24, output: 12, bias: 0.8, tone: 6, low_cut: 2000, high_cut: 2000 }), 4096, input);
    for (let ch = 0; ch < 2; ch++) expect(out[ch]).toEqual(Float32Array.from({ length: 4096 }, (_, i) => input(ch, i)));
  });
  it.each(DRIVE_MODES.map((_, i) => i))("mode %s has finite, normal-or-zero output over both 60-second extreme cases", (mode) => {
    for (const high of [false, true]) {
      const r = stabilityMeasurement(mode, high);
      expect(r.nonfinite).toBe(0);
      expect(r.denormals).toBe(0);
      expect(r.peak).toBeLessThan(64);
      expect(r.finalPeak).toBeLessThan(1e-5);
    }
  }, 30000);
  it("crossfades every pair of modes on a constant signal instead of a selector discontinuity", () => {
    for (let from = 0; from < 6; from++) for (let to = 0; to < 6; to++) if (from !== to) {
      const m = openDrive({ mode: from, drive: 24, mix: 1 });
      const previous = renderDrive(m, SR, () => 0.2)[0]!;
      m.setName("mode", to);
      const changed = renderDrive(m, BLOCK, () => 0.2)[0]!;
      let jump = Math.abs(changed[0]! - previous.at(-1)!);
      for (let i = 1; i < BLOCK; i++) jump = Math.max(jump, Math.abs(changed[i]! - changed[i - 1]!));
      expect(jump, `${from} -> ${to}`).toBeLessThan(0.01);
    }
  });
  it("returns to exact dry after a wet-to-dry glide, including subnormal dry input", () => {
    const m = openDrive({ mode: 4, drive: 24, mix: 1 });
    const signal = (ch: number, at: number) => Math.fround(0.3 * Math.sin(at * (ch ? 0.19 : 0.23)));
    renderDrive(m, SR, signal);
    m.setName("mix", 0);
    renderDrive(m, SR, signal);
    const out = renderDrive(m, 1024, signal);
    for (let ch = 0; ch < 2; ch++) expect(out[ch]).toEqual(Float32Array.from({ length: 1024 }, (_, i) => signal(ch, i)));
    const tiny = renderDrive(m, 128, () => 1e-40);
    expect(tiny[0]).toEqual(new Float32Array(128).fill(Math.fround(1e-40)));
  });
  it("Tube creates even harmonics and both Bit controls change the output", () => {
    const input = (_ch: number, at: number) => 0.3 * Math.sin(2 * Math.PI * 1000 * at / SR);
    const tube = renderDrive(openDrive({ mode: 1, drive: 18 }), 2 * SR, input)[0]!.subarray(SR);
    let re = 0, im = 0;
    for (let i = 0; i < tube.length; i++) { re += tube[i]! * Math.cos(2 * Math.PI * 2000 * i / SR); im += tube[i]! * Math.sin(2 * Math.PI * 2000 * i / SR); }
    expect(Math.hypot(re, im) / tube.length).toBeGreaterThan(1e-3);
    const render = (bits: number, rate: number) => renderDrive(openDrive({ mode: 5, drive: 0, bits, rate }), 8192, input)[0]!;
    expect(render(4, 48000)).not.toEqual(render(16, 48000));
    expect(render(16, 48000)).not.toEqual(render(16, 4000));
  });
});
