import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { wamDir, installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { EngineCore, FAUST_MATH } from "../../synth/src/engine/core.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { BLOCK, DRIVE_MODES, openDrive, renderDrive, SR, stabilityMeasurement, aliasMeasurement } from "../scripts/drive-probe.ts";

const latency = JSON.parse(readFileSync(join(wamDir, "drive/descriptor.json"), "utf8")).latency as number;

describe("Drive compiled-WASM contracts", () => {
  it.each(DRIVE_MODES.map((_, i) => i))("mode %s is exact dry at mix zero despite gain, cuts and bias", (mode) => {
    const input = (ch: number, at: number) => Math.fround(0.6 * Math.sin(at * (ch ? 0.177 : 0.237)));
    const out = renderDrive(openDrive({ mode, mix: 0, drive: 24, output: 12, bias: 0.8, tone: 6, low_cut: 2000, high_cut: 2000 }), 4096, input);
    for (let ch = 0; ch < 2; ch++) expect(out[ch]).toEqual(Float32Array.from({ length: 4096 }, (_, i) => i < latency ? 0 : input(ch, i - latency)));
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
  it.each(DRIVE_MODES.map((_, i) => i))("Eco mode %s is exact dry at mix zero, finite, and differs from HQ when driven", (mode) => {
    const input = (ch: number, at: number) => Math.fround(0.6 * Math.sin(at * (ch ? 0.177 : 0.237)));
    const dry = renderDrive(openDrive({ mode, mix: 0, drive: 24, quality: 0 }), 4096, input);
    for (let ch = 0; ch < 2; ch++) expect(dry[ch]).toEqual(Float32Array.from({ length: 4096 }, (_, i) => i < latency ? 0 : input(ch, i - latency)));
    const eco = renderDrive(openDrive({ mode, mix: 1, drive: 24, quality: 0 }), 4096, input)[0]!;
    const hq = renderDrive(openDrive({ mode, mix: 1, drive: 24, quality: 1 }), 4096, input)[0]!;
    expect(eco.every(Number.isFinite)).toBe(true);
    if (mode !== 5) expect(eco.some((v, i) => Math.abs(v - hq[i]!) > 1e-4)).toBe(true);
  });
  it("crossfades between Eco and HQ instead of jumping", () => {
    for (const mode of [0, 4]) for (const [from, to] of [[1, 0], [0, 1]] as const) {
      const m = openDrive({ mode, drive: 24, mix: 1, quality: from });
      const previous = renderDrive(m, SR, () => 0.2)[0]!;
      m.setName("quality", to);
      const changed = renderDrive(m, BLOCK, () => 0.2)[0]!;
      let jump = Math.abs(changed[0]! - previous.at(-1)!);
      for (let i = 1; i < BLOCK; i++) jump = Math.max(jump, Math.abs(changed[i]! - changed[i - 1]!));
      expect(jump, `mode ${mode} quality ${from} -> ${to}`).toBeLessThan(0.01);
    }
  });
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
    for (let ch = 0; ch < 2; ch++) expect(out[ch]!.subarray(latency)).toEqual(Float32Array.from({ length: 1024 - latency }, (_, i) => signal(ch, i)));
    const tiny = renderDrive(m, 256, () => 1e-40);
    expect(tiny[0]!.subarray(128)).toEqual(new Float32Array(128).fill(Math.fround(1e-40)));
  });
  it.each(DRIVE_MODES.slice(0, 5).map((_, i) => i))("mode %s meets the -60 dBc isolated folded-partial gate", (mode) => {
    expect(aliasMeasurement(mode).peakAliasDbc).toBeLessThan(-60);
  });
  it("imports no audio-rate JS powers in any driven mode", () => {
    const original = FAUST_MATH._powf;
    let calls = 0;
    FAUST_MATH._powf = (a, b) => { calls++; return original(a, b); };
    try {
      for (let mode = 0; mode < 6; mode++) {
        const m = openDrive({ mode, drive: 24 });
        calls = 0;
        renderDrive(m, 4096, (_ch, i) => Math.sin(2 * Math.PI * 5000 * i / SR));
        // dB gains and bit-depth conversion: at most a handful per block.
        expect(calls, DRIVE_MODES[mode]).toBeLessThanOrEqual(8 * 4096 / BLOCK);
      }
    } finally { FAUST_MATH._powf = original; }
  });
  it.each(DRIVE_MODES.map((_, i) => i))("mode %s is bit-exact dry through graph compensation", (mode) => {
    const node = (id: string, module: string, params: Record<string, number> = {}) => ({ id, module: { id: module, version: "0.1.0" }, state: { params } });
    const song = (insert: boolean) => Song.parse({ schemaVersion: 1, id: "drive-dry", title: "Dry", created: "x", updated: "x", channels: [{ id: "solo", name: "Psy Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass")] }, ...(insert ? { inserts: { nodes: [node("drive", "drive", { mode, mix: 0, drive: 24, output: 12, bias: 0.8, tone: 6, low_cut: 2000, high_cut: 2000 })] } } : {}) }] });
    const render = (insert: boolean) => {
      const c = compileSong(song(insert), installedModules());
      expect(c.latency).toBe(insert ? latency : 0);
      const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
      core.push([{ frame: 0, key: c.channels.solo!.instrument!, midi: [0x90, 31, 110] }]);
      const frames = 4096 + c.latency, out = [new Float32Array(frames), new Float32Array(frames)];
      for (let at = 0; at < frames; at += BLOCK) core.render(at, Math.min(BLOCK, frames - at), out, at);
      return out.map((ch) => ch.subarray(c.latency));
    };
    expect(render(true)).toEqual(render(false));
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
