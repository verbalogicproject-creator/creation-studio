// Task A11: the Room reverb (our own FDN, packages/synth-dsp/dsp/room.dsp): golden, no jump on any control, reverberation time
// against `decay`, stereo decorrelation, no DC, stability at the longest decay.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadModuleCode } from "../src/node/index.ts";
import { openInstance, parameterList } from "../../synth-dsp/scripts/facts.ts";

const SR = 48000;
const B = 128;
type Change = { at: number; name: string; value: number };
function room(input: Float32Array[], params: Record<string, number> = {}, changes: Change[] = []) {
  const code = loadModuleCode("room");
  const inst = openInstance(code.module, code.meta as never);
  const idx = new Map(parameterList(code.meta as never).map((p) => [p.name, p.index]));
  const set = (name: string, v: number) => { const i = idx.get(name); if (i === undefined) throw new Error(`room has no ${name}`); inst.set(i, v); };
  for (const [k, v] of Object.entries(params)) set(k, v);
  const n = input[0]!.length;
  const out = [new Float32Array(n), new Float32Array(n)];
  const pending = [...changes].sort((a, b) => a.at - b.at);
  for (let at = 0; at < n; at += B) {
    while (pending.length && pending[0]!.at < at + B) { const c = pending.shift()!; set(c.name, c.value); }
    const len = Math.min(B, n - at);
    for (let c = 0; c < 2; c++) { inst.input(c).fill(0); inst.input(c).set(input[c]!.subarray(at, at + len)); }
    inst.compute();
    for (let c = 0; c < 2; c++) out[c]!.set(inst.output(c).subarray(0, len), at);
  }
  return out;
}
let seed = 11;
const noise = (n: number, amp: number) => Float32Array.from({ length: n }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return amp * ((seed / 4294967296) * 2 - 1); });
const sine = (n: number, hz: number, amp: number) => Float32Array.from({ length: n }, (_, k) => amp * Math.sin((2 * Math.PI * hz * k) / SR));
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).update(Buffer.from(a[1]!.buffer, a[1]!.byteOffset, a[1]!.byteLength)).digest("hex").slice(0, 16);
const burst = (n: number, ms = 10, amp = 0.8) => Float32Array.from(noise(n, amp), (v, k) => (k < (ms * SR) / 1000 ? v : 0));

const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}

describe("room", () => {
  it("golden: a stab of noise and a sine through the default room", () => {
    const n = SR;
    const l = Float32Array.from(noise(n, 0.4), (v, k) => (k < 4800 ? v : 0) + (k > 9600 && k < 30000 ? 0.4 * Math.sin((2 * Math.PI * 110 * k) / SR) : 0));
    const r = Float32Array.from(noise(n, 0.3), (v, k) => (k < 4800 ? v : 0) + (k > 9600 && k < 30000 ? 0.3 * Math.sin((2 * Math.PI * 165 * k) / SR) : 0));
    golden("room-v1", hash(room([l, r], { wet: 1, low_cut: 120 })));
  });

  it("wet 0 is the input, unchanged (the dry path is untouched)", () => {
    const x = [noise(8000, 0.5), noise(8000, 0.5)];
    const y = room(x, { wet: 0, level: 0 });
    expect(Buffer.from(y[0]!.buffer).equals(Buffer.from(x[0]!.buffer))).toBe(true);
    expect(Buffer.from(y[1]!.buffer).equals(Buffer.from(x[1]!.buffer))).toBe(true);
  });

  /** Reverberation time from a burst: Schroeder backward integration of the left channel, a line fitted from -5 to -35 dB, extrapolated to -60 dB. */
  function rt60(decay: number, extra: Record<string, number> = {}) {
    const n = Math.round((decay * 1.6 + 1.5) * SR);
    const x = burst(n);
    const y = room([x, x], { wet: 1, decay, damping: 0, low_cut: 20, ...extra })[0]!;
    const edc = new Float64Array(n);
    let acc = 0;
    for (let k = n - 1; k >= 0; k--) { acc += y[k]! * y[k]!; edc[k] = acc; }
    const db = (k: number) => 10 * Math.log10(edc[k]! / edc[0]!);
    let a = 0, b = 0;
    for (let k = 0; k < n; k++) { if (!a && db(k) <= -5) a = k; if (!b && db(k) <= -35) { b = k; break; } }
    return ((b - a) / SR) * 2;
  }
  for (const decay of [0.8, 2.5, 6]) {
    it(`the measured reverberation time follows decay = ${decay} s (within 15 %)`, () => {
      const t = rt60(decay);
      console.log(`room decay ${decay} s: measured RT60 ${t.toFixed(2)} s (${((t / decay - 1) * 100).toFixed(1)} %)`);
      expect(Math.abs(t / decay - 1)).toBeLessThan(0.15);
    });
  }
  it("size changes the sound but the reverberation time stays at decay (the line gains follow the lengths)", () => {
    for (const size of [0.6, 1.8]) expect(Math.abs(rt60(2.5, { size }) / 2.5 - 1)).toBeLessThan(0.2);
  });

  it("the two sides are decorrelated for a mono input (correlation of the tails below 0.3)", () => {
    const n = 3 * SR, x = Float32Array.from(noise(n, 0.5), (v, k) => (k < 9600 ? v : 0));
    const [l, r] = room([x, x], { wet: 1, decay: 2 }) as [Float32Array, Float32Array];
    let sl = 0, sr = 0, slr = 0;
    for (let k = 12000; k < n; k++) { sl += l[k]! * l[k]!; sr += r[k]! * r[k]!; slr += l[k]! * r[k]!; }
    expect(Math.abs(slr / Math.sqrt(sl * sr))).toBeLessThan(0.3);
    expect(sl).toBeGreaterThan(0);
  });

  it("has no DC: a constant offset on the input leaves a tail whose mean is near zero", () => {
    const n = 4 * SR, x = Float32Array.from(noise(n, 0.2), (v, k) => 0.4 + (k < 4800 ? v : 0));
    const y = room([x, x], { wet: 1, decay: 3 })[0]!;
    let mean = 0;
    for (let k = 2 * SR; k < n; k++) mean += y[k]!;
    expect(Math.abs(mean / (2 * SR))).toBeLessThan(2e-3);
  });

  it("is stable at the longest decay and the largest room: after loud noise it only decays, and never blows up", () => {
    const n = 20 * SR, x = Float32Array.from(noise(n, 1), (v, k) => (k < SR ? v : 0));
    const y = room([x, x], { wet: 1, decay: 30, size: 2, damping: 0, level: 6 });
    const peak = (a: Float32Array, from: number, to: number) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(a[k]!)); return m; };
    const early = peak(y[0]!, 2 * SR, 4 * SR), late = peak(y[0]!, 18 * SR, 20 * SR);
    expect(Number.isFinite(late)).toBe(true);
    expect(early).toBeLessThan(4);
    expect(late).toBeLessThan(early);
  });

  // ---------- no jump ----------
  const WINDOW = 64, LIMIT = 2, N = 40000, AT = 25600;
  const s220 = sine(N, 220, 0.5);
  const cases: { param: string; to: number; base?: Record<string, number> }[] = [
    { param: "wet", to: 1 }, { param: "level", to: -20, base: { wet: 1 } }, { param: "predelay", to: 30, base: { wet: 1 } },
    { param: "decay", to: 8, base: { wet: 1 } }, { param: "decay", to: 0.3, base: { wet: 1 } }, { param: "size", to: 1.9, base: { wet: 1 } }, { param: "size", to: 0.5, base: { wet: 1 } },
    { param: "damping", to: 1, base: { wet: 1 } }, { param: "low_cut", to: 400, base: { wet: 1 } },
  ];
  for (const c of cases) {
    it(`moving ${c.param} to ${c.to} during a signal does not step`, () => {
      const base = c.base ?? {};
      const ref = room([s220, s220], base)[0]!;
      const stepped = room([s220, s220], base, [{ at: AT, name: c.param, value: c.to }])[0]!;
      let slope = 0;
      for (let k = AT - 1200; k < AT + 1200; k++) slope = Math.max(slope, Math.abs(ref[k]! - ref[k - 1]!));
      let jump = 0;
      for (let k = AT; k < AT + WINDOW; k++) jump = Math.max(jump, Math.abs(stepped[k]! - stepped[k - 1]!));
      expect(slope).toBeGreaterThan(0);
      expect(jump / slope).toBeLessThan(LIMIT);
    });
  }
});
