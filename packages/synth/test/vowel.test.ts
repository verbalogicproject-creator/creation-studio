// Vowel (A15): the formant effect (packages/synth-dsp/dsp/vowel.dsp) and its table (src/vowels.ts). Measured, never pinned: the peaks of a noise
// spectrum, ratios, jumps, determinism, one golden, the licence and the cost in the descriptor.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fft } from "../../analysis/src/dsp.ts";
import { EngineCore, VOWEL_LETTERS, VOWEL_TABLE_NAMES, vowel, type EngineEvent, type Program } from "../src/index.ts";
import { loadModuleCode, loadModules } from "../src/node/index.ts";
import { openInstance, parameterList } from "../../synth-dsp/scripts/facts.ts";
import { rank, STK } from "../../synth-dsp/scripts/licence.ts";

const SR = 48000, B = 128;

// ---------- the effect alone, block by block (changes at block starts, as a shape writes them) ----------
type Change = { at: number; name: string; value: number };
function fx(input: Float32Array[], params: Record<string, number> = {}, changes: Change[] = []) {
  const code = loadModuleCode("vowel");
  const inst = openInstance(code.module, code.meta as never);
  const idx = new Map(parameterList(code.meta as never).map((p) => [p.name, p.index]));
  const set = (name: string, v: number) => { const i = idx.get(name); if (i === undefined) throw new Error(`vowel has no ${name}`); inst.set(i, v); };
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
const noise = (n: number, amp = 0.5) => Float32Array.from({ length: n }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return amp * ((seed / 4294967296) * 2 - 1); });
const sine = (n: number, hz: number, amp = 0.5) => Float32Array.from({ length: n }, (_, k) => amp * Math.sin((2 * Math.PI * hz * k) / SR));
const stereo = (x: Float32Array) => [x, x];
const rms = (x: Float32Array, from = 0, to = x.length) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
const hash = (x: Float32Array[]) => createHash("sha256").update(Buffer.from(x[0]!.buffer, x[0]!.byteOffset, x[0]!.byteLength)).update(Buffer.from(x[1]!.buffer, x[1]!.byteOffset, x[1]!.byteLength)).digest("hex").slice(0, 16);

/** Averaged Hann power spectrum (4096 points) of x from `from` on. */
function psd(x: Float32Array, from = 8192) {
  const N = 4096, acc = new Float64Array(N / 2);
  let count = 0;
  for (let at = from; at + N <= x.length; at += N / 2, count++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let k = 0; k < N / 2; k++) acc[k]! += re[k]! ** 2 + im[k]! ** 2;
  }
  return acc.map((v) => v / count);
}
/** The frequency of the strongest 3-bin-smoothed bin within [lo, hi] Hz. */
function peakHz(p: Float64Array, lo: number, hi: number) {
  let best = 0, bestV = -1;
  for (let k = Math.ceil((lo * 4096) / SR); k <= Math.floor((hi * 4096) / SR); k++) {
    const v = p[k - 1]! + p[k]! + p[k + 1]!;
    if (v > bestV) { bestV = v; best = k; }
  }
  return (best * SR) / 4096;
}
const NOISE = noise(SR * 3);
const spectrum = (params: Record<string, number>) => psd(fx(stereo(NOISE), params)[0]!);
const peakPair = (p: Float64Array, f1: number, f2: number): [number, number] => [peakHz(p, f1 * 0.7, f1 * 1.4), peakHz(p, f2 * 0.8, f2 * 1.25)];

describe("the vowel table (A15)", () => {
  it("holds the Csound bass and tenor rows (https://csound.com/manual/misc/formants/) for a, e, i, o, u", () => {
    expect(vowel("a", "bass")).toMatchObject({ f1: 600, f2: 1040, f3: 2250, level: [0, -7, -9], bw: [60, 70, 110] });
    expect(vowel("i", "bass")).toMatchObject({ f1: 250, f2: 1750, level: [0, -30, -16] });
    expect(vowel("u", "tenor")).toMatchObject({ f1: 350, f2: 600, f3: 2700, level: [0, -20, -17], bw: [40, 60, 100] });
    expect(vowel("o", "tenor")).toMatchObject({ f1: 400, f2: 800 });
  });
  it("every vowel lies inside the module's f1 and f2 ranges, and F1 < F2 < F3", () => {
    for (const t of VOWEL_TABLE_NAMES) for (const l of VOWEL_LETTERS) {
      const v = vowel(l, t);
      expect(v.f1).toBeGreaterThanOrEqual(200); expect(v.f1).toBeLessThanOrEqual(1000);
      expect(v.f2).toBeGreaterThanOrEqual(500); expect(v.f2).toBeLessThanOrEqual(2500);
      expect(v.f1).toBeLessThan(v.f2); expect(v.f2).toBeLessThan(v.f3);
    }
  });
  it("returns a copy: changing it does not change the table", () => {
    const v = vowel("a", "bass"); v.f1 = 1; v.level[1] = 0;
    expect(vowel("a", "bass").f1).toBe(600); expect(vowel("a", "bass").level[1]).toBe(-7);
  });
});

describe("the ports are the contract with the page", () => {
  const ps = parameterList(loadModuleCode("vowel").meta as never);
  const get = (n: string) => ps.find((p) => p.name === n)!;
  it("f1, f2, mouth, bite, mix and level, with these ranges and a neutral ah as the default", () => {
    expect(ps.map((p) => p.name).sort()).toEqual(["bite", "f1", "f2", "level", "mix", "mouth"]);
    expect([get("f1").min, get("f1").max, get("f1").curve]).toEqual([200, 1000, "log"]);
    expect([get("f2").min, get("f2").max, get("f2").curve]).toEqual([500, 2500, "log"]);
    expect([get("mouth").min, get("mouth").max, get("mouth").default]).toEqual([0.5, 2, 1]);
    expect([get("bite").min, get("bite").max]).toEqual([0, 1]);
    expect([get("mix").min, get("mix").max, get("mix").default]).toEqual([0, 1, 1]);
    expect(get("level").unit).toBe("dB");
    expect([get("f1").default, get("f2").default]).toEqual([vowel("a", "bass").f1, vowel("a", "bass").f2]);
  });
});

describe("formants (A15)", () => {
  for (const [f1, f2] of [[300, 1800], [500, 1500], [800, 2000], [250, 1750], [400, 800]] as const) {
    it(`noise in: the spectrum peaks within 5 % of f1 = ${f1} and f2 = ${f2}`, () => {
      const [a, b] = peakPair(spectrum({ f1, f2, bite: 0.6, mouth: 1 }), f1, f2);
      expect(Math.abs(a / f1 - 1)).toBeLessThan(0.05);
      expect(Math.abs(b / f2 - 1)).toBeLessThan(0.05);
    });
  }
  it("mouth shifts both peaks by the same ratio", () => {
    const base = peakPair(spectrum({ f1: 500, f2: 1500, bite: 0.6, mouth: 1 }), 500, 1500);
    for (const m of [0.7, 1.4, 2]) {
      const q = peakPair(spectrum({ f1: 500, f2: 1500, bite: 0.6, mouth: m }), 500 * m, 1500 * m);
      expect(Math.abs(q[0] / base[0] / m - 1)).toBeLessThan(0.05);
      expect(Math.abs(q[1] / base[1] / m - 1)).toBeLessThan(0.05);
      expect(Math.abs(q[1] / q[0] / (base[1] / base[0]) - 1)).toBeLessThan(0.05);
    }
  });
  it("bite narrows the peaks and the level on noise stays about even as it rises", () => {
    const lv = [0.1, 0.4, 0.7, 1].map((bite) => rms(fx(stereo(NOISE), { bite })[0]!, 8192));
    for (const v of lv) expect(Math.abs(20 * Math.log10(v / lv[1]!))).toBeLessThan(3);
    const width = (bite: number) => {
      const p = spectrum({ f1: 500, f2: 1500, bite });
      const k0 = Math.round((500 * 4096) / SR);
      let hi = 0;
      for (let k = k0 - 3; k <= k0 + 3; k++) hi = Math.max(hi, p[k]!);
      let w = 0;
      for (let k = 2; k < 400; k++) if (p[k]! > hi / 2) w++;
      return w;
    };
    expect(width(0.9)).toBeLessThan(width(0.2));
  });
  it("mix 0 with level 0 dB returns the input bit for bit", () => {
    const x = stereo(noise(20000));
    const y = fx(x, { mix: 0 })[0]!;
    for (let k = 0; k < y.length; k++) expect(y[k]).toBe(x[0]![k]);
  });
  it("is stereo: both channels are filtered the same way", () => {
    const y = fx([noise(8000), noise(8000)], {});
    expect(rms(y[1]!, 2000)).toBeGreaterThan(0.01);
    const z = fx(stereo(NOISE.subarray(0, 8000)), {});
    expect(hash(z)).toBe(hash([z[0]!, z[0]!]));
  });
});

describe("moving a control during a signal does not step (A15)", () => {
  const N = 40000, AT = 25600, WINDOW = 64, LIMIT = 2;
  const cases: [string, number, number][] = [["f1", 950, 600], ["f2", 2400, 1200], ["mouth", 2, 700], ["bite", 1, 600], ["mix", 0, 700], ["level", -20, 700]];
  for (const [param, to, hz] of cases) {
    it(param, () => {
      const x = stereo(sine(N, hz));
      const ref = fx(x)[0]!, stepped = fx(x, {}, [{ at: AT, name: param, value: to }])[0]!;
      let slope = 0;
      for (let k = AT - 1200; k < AT + 1200; k++) slope = Math.max(slope, Math.abs(ref[k]! - ref[k - 1]!));
      let jump = 0;
      for (let k = AT; k < AT + WINDOW; k++) jump = Math.max(jump, Math.abs(stepped[k]! - stepped[k - 1]!));
      expect(slope).toBeGreaterThan(0);
      expect(jump / slope).toBeLessThan(LIMIT);
    });
  }
  it("a fast sweep (f1 and f2 moved every 128 frames) makes no step on a saw", () => {
    const n = SR, saw = Float32Array.from({ length: n }, (_, k) => 0.5 * (2 * (((55 * k) / SR) % 1) - 1));
    const changes: Change[] = [];
    for (let at = 0; at < n; at += 128) { const t = at / n; changes.push({ at, name: "f1", value: 250 * 2 ** (2 * t) }, { at, name: "f2", value: 700 * 2 ** (1.8 * (1 - t)) }); }
    const y = fx(stereo(saw), {}, changes)[0]!;
    const still = fx(stereo(saw), { f1: 600, f2: 1040 })[0]!;
    let a = 0, b = 0;
    for (let k = 1; k < n; k++) { a = Math.max(a, Math.abs(y[k]! - y[k - 1]!)); b = Math.max(b, Math.abs(still[k]! - still[k - 1]!)); }
    expect(Number.isFinite(a)).toBe(true);
    expect(a).toBeLessThan(3 * b + 0.05); // no sample-to-sample step beyond what the still filter does with the saw's own jumps
  });
});

describe("through the engine: determinism and a golden (A15)", () => {
  const events: EngineEvent[] = [{ frame: 0, key: "i", midi: [0x90, 28, 100] }, { frame: 20000, key: "i", midi: [0x80, 28, 0] }, { frame: 24000, key: "i", midi: [0x90, 33, 100] }];
  for (let at = 0; at < 48000; at += 128) { const t = at / 48000; events.push({ frame: at, key: "v", param: "f1", value: 250 * 2 ** (2 * t) }, { frame: at, key: "v", param: "f2", value: 700 * 2 ** (1.8 * (1 - t)) }); }
  const play = (chunk: number) => {
    const p: Program = { modules: loadModules(["litesynth", "vowel"]), buffers: 2, output: 1, units: [{ kind: "instrument", key: "i", type: "litesynth", voices: 1, out: 0 }, { kind: "effect", key: "v", type: "vowel", in: [0], out: 1 }], params: { i: {}, v: { bite: 0.4 } } };
    const core = new EngineCore(p, SR);
    core.push(events);
    const out = [new Float32Array(chunk), new Float32Array(chunk)], all = [new Float32Array(48000), new Float32Array(48000)];
    for (let at = 0; at < 48000; ) { const n = Math.min(chunk, 48000 - at); core.render(at, n, out); for (let c = 0; c < 2; c++) all[c]!.set(out[c]!.subarray(0, n), at); at += n; }
    return all;
  };
  it("the same output whatever the chunk size", () => {
    const ref = hash(play(512));
    for (const c of [64, 100, 128, 1000]) expect(hash(play(c))).toBe(ref);
  });
  it("golden vowel-v1: a Lite Synth line through the sweeping vowel", () => {
    const x = play(512);
    expect(rms(x[0]!)).toBeGreaterThan(0.001);
    const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
    const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
    const h = hash(x);
    if (process.env.UPDATE_GOLDENS || !g["vowel-v1"]) { g["vowel-v1"] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
    expect(h).toBe(g["vowel-v1"]);
  });
});

describe("the descriptor records the licence and the cost (A15)", () => {
  const d = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/wam/vowel/descriptor.json"), "utf8"));
  it("a recorded, permissive licence, our own code among the parts, version 0.1.0", () => {
    expect(rank(d.licence)).toBeLessThanOrEqual(rank(STK));
    expect(JSON.stringify(d.licenceDetail)).toContain("LicenseRef-Creation-Studio-Original");
    expect(d.version).toBe("0.1.0");
  });
  it("the cost per instance is in the facts, and the imports are control-rate and listed", () => {
    expect(d.cpu.percentOfCore).toBeGreaterThan(0);
    expect(d.cpu.per).toBe("instance");
    expect([...d.imports].sort()).toEqual(["_expf", "_powf", "_tanf"]);
  });
});
