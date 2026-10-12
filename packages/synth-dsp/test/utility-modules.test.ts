// DK2 C: the utility modules (Blend, Utility, Crossover, Mix) and comp 2.0's key, run as compiled, block by block.
// Exactness where the maths promises it (pass-through, a crossfade end, a sum); shape checks elsewhere. No measured numbers.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const B = 128;
function open(id: string, params: Record<string, number> = {}) {
  const dir = path.join(wamDir, id);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const m = openInstance(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")), meta);
  const idx = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  for (const [k, v] of Object.entries(params)) { const i = idx.get(k); if (i === undefined) throw new Error(`${id} has no ${k}`); m.set(i, v); }
  /** Run `blocks` blocks; `input(c, k)` gives input channel c at frame k. Returns every output channel. */
  const run = (blocks: number, input: (c: number, k: number) => number) => {
    const out = Array.from({ length: meta.outputs }, () => new Float32Array(blocks * B));
    for (let b = 0; b < blocks; b++) {
      for (let c = 0; c < meta.inputs; c++) { const x = m.input(c); for (let i = 0; i < B; i++) x[i] = input(c, b * B + i); }
      m.compute();
      for (let c = 0; c < meta.outputs; c++) out[c]!.set(m.output(c), b * B);
    }
    return out;
  };
  return { meta, run, descriptor: JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8")) };
}
let seed = 3;
const noise = Array.from({ length: 64 * B }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; });
const sig = (c: number, k: number) => noise[(k * 7 + c * 1013) % noise.length]! * 0.5;
const maxAbs = (a: Float32Array, from = 0) => { let m = 0; for (let k = from; k < a.length; k++) m = Math.max(m, Math.abs(a[k]!)); return m; };

describe("Blend", () => {
  it("names its inputs A (`in`) and B (`b`), neither a key", () => {
    expect(open("blend").descriptor.ports.map((p: { name: string; role: string }) => `${p.name}:${p.role}`)).toEqual(["in:main", "b:main", "out:main"]);
  });
  it("is all A at 0 and all B at 1, exactly; linear at 0.5 is the average", () => {
    const A = (c: number, k: number) => (c < 2 ? sig(c, k) : 0), Bx = (c: number, k: number) => (c >= 2 ? sig(c, k) : 0), both = (c: number, k: number) => sig(c, k);
    const a = open("blend", { mix: 0 }).run(4, both), b = open("blend", { mix: 1 }).run(4, both);
    for (let k = 0; k < 4 * B; k++) { expect(a[0]![k]).toBeCloseTo(A(0, k), 4); expect(b[1]![k]).toBeCloseTo(Bx(3, k), 4); }
    const lin = open("blend", { mix: 0.5, law: 0 }).run(4, both);
    for (let k = 0; k < 4 * B; k++) expect(lin[0]![k]).toBeCloseTo((sig(0, k) + sig(2, k)) / 2, 5);
  });
  it("keeps equal power at the middle (each side about -3 dB)", () => {
    const out = open("blend", { mix: 0.5 }).run(4, (c) => (c === 0 ? 1 : 0));
    expect(out[0]![4 * B - 1]).toBeCloseTo(Math.SQRT1_2, 3);
  });
});

describe("Utility", () => {
  it("passes the input bit for bit at its defaults", () => {
    const out = open("utility").run(8, sig);
    for (let k = 0; k < 8 * B; k++) { expect(out[0]![k]).toBe(Math.fround(sig(0, k))); expect(out[1]![k]).toBe(Math.fround(sig(1, k))); }
  });
  it("makes mono at width 0, and inverts the chosen side", () => {
    const mono = open("utility", { width: 0 }).run(8, sig);
    expect(maxAbs(Float32Array.from(mono[0]!, (x, k) => x - mono[1]![k]!), 4 * B)).toBeLessThan(1e-6);
    const inv = open("utility", { invert_l: 1 }).run(4, sig);
    expect(inv[0]![3 * B]).toBeCloseTo(-sig(0, 3 * B), 5);
    expect(inv[1]![3 * B]).toBeCloseTo(sig(1, 3 * B), 5);
  });
});

describe("Crossover", () => {
  it("has three stereo outputs (low, mid, high), each side on its own channel", () => {
    const out = open("crossover").run(16, (c, k) => (c === 0 && k === 0 ? 1 : 0));
    expect(out).toHaveLength(6);
    for (const right of [1, 3, 5]) expect(maxAbs(out[right]!)).toBe(0);
    for (const left of [0, 2, 4]) expect(maxAbs(out[left]!)).toBeGreaterThan(0);
  });
  it("sums back to the input's energy (an all-pass: flat magnitude)", () => {
    const out = open("crossover").run(64, (c, k) => (k === 0 ? 1 : 0));
    let e = 0;
    for (let k = 0; k < 64 * B; k++) { const s = out[0]![k]! + out[2]![k]! + out[4]![k]!; e += s * s; }
    expect(e).toBeGreaterThan(0.99);
    expect(e).toBeLessThan(1.01);
  });
  it("splits a low tone into the low band and a high tone into the high band", () => {
    const tone = (hz: number) => (c: number, k: number) => (c === 0 ? Math.sin((2 * Math.PI * hz * k) / 48000) : 0);
    const low = open("crossover").run(64, tone(60)), high = open("crossover").run(64, tone(8000));
    expect(maxAbs(low[0]!, 32 * B)).toBeGreaterThan(10 * maxAbs(low[4]!, 32 * B));
    expect(maxAbs(high[4]!, 32 * B)).toBeGreaterThan(10 * maxAbs(high[0]!, 32 * B));
  });
});

describe("Mix", () => {
  it("names four main inputs and sums them at 0 dB", () => {
    const m = open("mix");
    expect(m.descriptor.ports.filter((p: { direction: string }) => p.direction === "in").map((p: { name: string }) => p.name)).toEqual(["in", "in2", "in3", "in4"]);
    const out = m.run(4, sig);
    for (let k = 0; k < 4 * B; k += 37) expect(out[0]![k]).toBeCloseTo(sig(0, k) + sig(2, k) + sig(4, k) + sig(6, k), 4);
  });
});

describe("Comp 2.0", () => {
  const loudKey = (c: number, k: number) => (c < 2 ? 0.05 * Math.sin(k / 9) : 0.9 * Math.sin(k / 5));
  it("has a key port and a hidden key switch the host sets", () => {
    const c = open("comp");
    expect(c.meta.inputs).toBe(4);
    expect(c.descriptor.parameters.find((p: { name: string }) => p.name === "key_on").hidden).toBe(true);
  });
  it("ignores the key unless key_on is set; with it, a loud key turns a quiet input down", () => {
    const off = open("comp", { threshold: -30, ratio: 8 }).run(32, loudKey), on = open("comp", { threshold: -30, ratio: 8, key_on: 1 }).run(32, loudKey);
    expect(maxAbs(on[0]!, 16 * B)).toBeLessThan(0.5 * maxAbs(off[0]!, 16 * B));
  });
});
