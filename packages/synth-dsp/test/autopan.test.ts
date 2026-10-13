// The compiled Auto-Pan, driven directly as the host drives its hidden beat.
// The assertions are contracts (not CPU or loudness goldens).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const SR = 48000, BLOCK = 128;
const dir = path.join(wamDir, "autopan");
const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
const code = fs.readFileSync(path.join(dir, "dsp-module-shared.wasm"));
const index = new Map(parameterList(meta).map((p) => [p.name, p.index]));

function open(params: Record<string, number> = {}) {
  const m = openInstance(code, meta);
  const set = (name: string, value: number) => m.set(index.get(name)!, value);
  for (const [name, value] of Object.entries(params)) set(name, value);
  return { ...m, set };
}
type Pan = ReturnType<typeof open>;
function render(m: Pan, frames: number, input: (ch: number, frame: number) => number) {
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += BLOCK) {
    for (let c = 0; c < 2; c++) for (let i = 0; i < BLOCK; i++) m.input(c)[i] = input(c, at + i);
    m.compute();
    for (let c = 0; c < 2; c++) out[c]!.set(m.output(c).subarray(0, Math.min(BLOCK, frames - at)), at);
  }
  return out;
}
const tone = (c: number, i: number) => Math.fround(0.45 * Math.sin((c ? 0.173 : 0.237) * i));
const power = (x: Float32Array[]) => x.reduce((sum, ch) => sum + ch.reduce((s, v) => s + v * v, 0), 0) / (x.length * x[0]!.length);
const normal = (x: Float32Array[]) => x.flatMap((ch) => [...ch]).every((v) => Number.isFinite(v) && (v === 0 || Math.abs(v) >= 1.17549435e-38));

describe("Auto-Pan compiled WASM", () => {
  it.each([0, 1, 2, 3])("mode %s is exactly dry at depth zero and mix zero", (mode) => {
    for (const params of [{ depth: 0, mix: 1, level: 12 }, { depth: 1, mix: 0, level: -12 }]) {
      const out = render(open({ mode, ...params }), 1024, tone);
      for (let c = 0; c < 2; c++) expect(out[c]).toEqual(Float32Array.from({ length: 1024 }, (_, i) => tone(c, i)));
    }
  });

  it("centres the constant-power mono image at -3 dB per channel", () => {
    // Depth zero is an exact-dry bypass; width zero centres the active law.
    const out = render(open({ mode: 1, depth: 1, width: 0, smooth: 0 }), 1024, () => 0.5);
    for (const ch of out) for (const x of ch) {
      expect(Math.abs(20 * Math.log10(x / 0.5) + 3.0103)).toBeLessThan(0.05);
    }
    expect(out[0]).toEqual(out[1]);
  });

  it.each([0, 0.5])("never inverts either channel at the pan extreme (phase %s)", (phase) => {
    const out = render(open({ mode: 1, depth: 1, width: 1, smooth: 0, sync: 1, bpm: 20, phase }), 128, () => 0.5);
    // Positive DC is its own correlation reference, including the silent side.
    for (const ch of out) expect(ch.reduce((sum, x) => sum + x * 0.5, 0)).toBeGreaterThanOrEqual(0);
  });

  it("keeps constant power within 0.1 dB and rotation power within float error", () => {
    const mono = (_c: number, i: number) => Math.fround(0.4 * Math.sin(2 * Math.PI * 211 * i / SR));
    const cp = render(open({ mode: 1, depth: 1, width: 1, smooth: 0, sync: 0, rate: 1 }), SR, mono);
    const chunks = Array.from({ length: 20 }, (_, n) => power(cp.map((c) => c.subarray(n * SR / 20, (n + 1) * SR / 20))));
    const db = 10 * Math.log10(Math.max(...chunks) / Math.min(...chunks));
    expect(db).toBeLessThan(0.1);

    const stereo = (c: number, i: number) => Math.fround(0.31 * Math.sin((c ? 0.149 : 0.107) * i));
    const rotated = open({ mode: 2, depth: 1, width: 1, smooth: 0, sync: 0, rate: 0.8 });
    render(rotated, SR / 8, stereo); // let the 10 ms law crossfade finish
    const input = render(open({ depth: 0 }), SR / 2, stereo);
    const output = render(rotated, SR / 2, stereo);
    expect(Math.abs(power(output) / power(input) - 1)).toBeLessThan(0.002);
  });

  it("writes the same mono sum in M/S mode", () => {
    const m = open({ mode: 3, depth: 0.9, width: 1, smooth: 0, sync: 0, rate: 0.7 });
    render(m, SR / 8, tone); // finish the mode crossfade
    const out = render(m, 4096, tone);
    // The DSP derives R from the original L+R; the only remaining difference
    // is the final f32 add's one-ulp rounding in the observer's mono bus.
    for (let i = 0; i < 4096; i++) expect(Math.fround(out[0]![i]! + out[1]![i]!)).toBeCloseTo(Math.fround(tone(0, i) + tone(1, i)), 6);
  });

  it("resets phase from each host beat write: integer beats begin at the sine extremum", () => {
    const m = open({ mode: 2, depth: 1, width: 1, smooth: 0, sync: 1, shape: 0, bpm: 145 });
    render(m, SR / 8, tone); // finish crossfade to stereo rotation
    for (const beat of [3, 19, 211]) {
      m.set("beat", beat);
      m.input(0).fill(0); m.input(1).fill(0); m.input(0)[0] = 1;
      m.compute();
      // At p=+1 rotation has sin(pi/4) in the right output. The first frame is
      // the write frame, so this exercises the post-seek sample not a block edge.
      expect(m.output(1)[0]).toBeCloseTo(Math.SQRT1_2, 2);
    }
  });

  it("holds S&H values between wraps, has accurate free rate, and stays normal for 60 seconds", () => {
    const sh = open({ shape: 5, mode: 2, depth: 1, smooth: 0, sync: 0, rate: 0.5 });
    render(sh, SR / 8, tone);
    const held: number[] = [];
    for (let i = 0; i < 12; i++) { render(sh, BLOCK, tone); held.push(sh.get(index.get("pan_out")!)); }
    expect(new Set(held.map((v) => v.toFixed(6))).size).toBe(1);

    const rate = 0.1, m = open({ shape: 0, mode: 2, depth: 1, smooth: 0, sync: 0, rate });
    render(m, SR / 8, tone);
    const samples: { frame: number; value: number }[] = [];
    for (let at = 0; at < 22 * SR; at += BLOCK) {
      render(m, BLOCK, tone);
      samples.push({ frame: at + BLOCK - 1, value: m.get(index.get("pan_out")!) });
    }
    const crossings = samples.flatMap((p, i, all) => {
      const before = all[i - 1];
      if (!before || before.value > 0 || p.value <= 0) return [];
      const at = before.frame + (p.frame - before.frame) * (-before.value / (p.value - before.value));
      return [at];
    });
    expect(crossings.length).toBeGreaterThanOrEqual(2);
    const period = crossings[1]! - crossings[0]!;
    expect(Math.abs(period - 10 * SR) / (10 * SR)).toBeLessThan(0.001);

    for (const mode of [0, 1, 2, 3]) {
      const extreme = open({ mode, shape: 5, depth: 1, width: 1, smooth: 1, sync: 11, bpm: 400, mix: 1, level: 12 });
      const out = render(extreme, 60 * SR, (c, i) => i < SR ? tone(c, i) : 0);
      expect(normal(out)).toBe(true);
    }
  }, 30000);
  it("keeps moving at a free rate past 208 s (a capped frame counter once froze it) and glides depth changes", () => {
    const m = open({ sync: 0, rate: 1, shape: 0, depth: 1, width: 1, smooth: 0, mode: 0, mix: 1 });
    const dc = () => 0.5;
    render(m, 215 * SR, dc); // past 1e7 frames
    const late = render(m, SR, dc)[0]!;
    expect(Math.max(...late) - Math.min(...late)).toBeGreaterThan(0.4); // still panning through a full cycle
    // A depth step is glided: no adjacent-sample jump bigger than a smooth pan produces.
    const g = open({ sync: 0, rate: 0.02, shape: 4, depth: 0.001, smooth: 0.2, mode: 0 });
    render(g, 4 * BLOCK, dc);
    g.set("depth", 1);
    const after = render(g, 8 * BLOCK, dc)[0]!;
    let jump = 0; for (let k = 1; k < after.length; k++) jump = Math.max(jump, Math.abs(after[k]! - after[k - 1]!));
    expect(jump).toBeLessThan(0.05);
  }, 120000);
});
