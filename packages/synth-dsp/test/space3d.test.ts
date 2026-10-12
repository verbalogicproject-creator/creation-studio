// Offline compiled WASM, in the same memory/128-frame shape as EngineCore.
// Contracts and relative behaviour only: no pinned CPU or measured levels.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules } from "../../synth/src/node/faust.ts";
import { Song } from "../../synth/src/schema/index.ts";

const SR = 48000, B = 128;
const dir = path.join(wamDir, "space3d");
const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
const code = fs.readFileSync(path.join(dir, "dsp-module-shared.wasm"));
const indices = new Map(parameterList(meta).map((p) => [p.name, p.index]));
function open(params: Record<string, number> = {}) {
  const m = openInstance(code, meta);
  const set = (name: string, value: number) => m.set(indices.get(name)!, value);
  for (const [name, value] of Object.entries({ wet: 1, level: 0, ...params })) set(name, value);
  return { ...m, set };
}
type Open = ReturnType<typeof open>;
const silence = () => 0;
const noise = (ch: number, frame: number) => {
  // A reproducible broadband burst; integer hash avoids a periodic saw source.
  let n = Math.imul(frame + 13 * ch + 1, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) / 2147483648) * 0.3;
};
function render(m: Open, seconds: number, input = silence) {
  const blocks = Math.ceil(seconds * SR / B);
  const out = [new Float32Array(blocks * B), new Float32Array(blocks * B)];
  for (let block = 0; block < blocks; block++) {
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < B; i++) m.input(ch)[i] = input(ch, block * B + i);
    m.compute();
    for (let ch = 0; ch < 2; ch++) out[ch]!.set(m.output(ch), block * B);
  }
  return out;
}
function power(out: Float32Array[], from = 0, to = out[0]!.length) {
  let total = 0;
  for (const ch of out) for (let i = from; i < to; i++) total += ch[i]! ** 2;
  return total / (out.length * (to - from));
}
function rt60(out: Float32Array[]) {
  const points: { t: number; db: number }[] = [];
  const win = SR / 10;
  for (let i = SR / 4; i + win <= out[0]!.length; i += win) points.push({ t: i / SR, db: 10 * Math.log10(power(out, i, i + win) + 1e-30) });
  const peak = Math.max(...points.map((p) => p.db));
  const fit = points.filter((p) => p.db < peak - 5 && p.db > peak - 35);
  const mt = fit.reduce((s, p) => s + p.t, 0) / fit.length;
  const md = fit.reduce((s, p) => s + p.db, 0) / fit.length;
  const slope = fit.reduce((s, p) => s + (p.t - mt) * (p.db - md), 0) / fit.reduce((s, p) => s + (p.t - mt) ** 2, 0);
  return -60 / slope;
}
const flat = { predelay: 0, mod_depth: 0, low_mult: 1, high_mult: 1, low_cut: 20, high_cut: 20000 };

describe("Space 3D", () => {
  it("is exactly dry at wet 0, including the first block", () => {
    // Even a tiny dry input must survive the wet path's silence floor intact.
    const dryInput = (ch: number, frame: number) => frame % 3 === 0 ? 1e-35 : noise(ch, frame);
    const out = render(open({ wet: 0 }), 0.1, dryInput);
    let maxError = 0;
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < out[ch]!.length; i++) maxError = Math.max(maxError, Math.abs(out[ch]![i]! - Math.fround(dryInput(ch, i))));
    expect(maxError).toBe(0);
  });

  it("is finite, bounded and has no subnormals through 60 seconds of silence at extremes", () => {
    const cases = [
      { decay: 30, size: 2, low_mult: 2, high_mult: 2, mod_depth: 1, mod_rate: 3, diffusion: 1, width: 2 },
      { decay: 0.2, size: 0.5, low_mult: 0.25, high_mult: 0.25, mod_depth: 1, mod_rate: 3, low_cut: 1000, high_cut: 1000, crossover: 4000 },
    ];
    for (const params of cases) {
      const m = open({ ...params, predelay: 500 });
      render(m, 0.25, (ch, i) => 8 * noise(ch, i));
      const tail = render(m, 60);
      let finite = true, peak = 0, subnormals = 0;
      for (const ch of tail) for (const v of ch) {
        finite &&= Number.isFinite(v); peak = Math.max(peak, Math.abs(v));
        if (v !== 0 && Math.abs(v) < 1.17549435e-38) subnormals++;
      }
      expect(finite).toBe(true);
      expect(peak).toBeLessThan(32);
      expect(subnormals).toBe(0);
    }
  });

  it("holds a frozen tail without growth, rejects fresh input and releases smoothly", () => {
    const params = { ...flat, decay: 3, size: 1.3, mod_depth: 0.5 };
    const m = open(params), silentTwin = open(params);
    const before = render(m, 1, noise); render(silentTwin, 1, noise);
    m.set("freeze", 1); silentTwin.set("freeze", 1);
    const engaged = render(m, 1); render(silentTwin, 1);
    const held = render(m, 20, noise), twin = render(silentTwin, 20);
    expect(held).toEqual(twin); // even buffered input/diffusers cannot enter a frozen tank
    const first = power(held, SR, 3 * SR), last = power(held, 17 * SR, 19 * SR);
    expect(last / first).toBeGreaterThan(0.7);
    expect(last / first).toBeLessThan(1.3);
    m.set("freeze", 0);
    const released = render(m, 8);
    expect(power(released, 7 * SR, 8 * SR)).toBeLessThan(power(released, 0, SR) * 0.01);
    // Compare switch transients to the tail's own ordinary sample differences.
    const deltas = (x: Float32Array, a: number, b: number) => {
      let peak = 0;
      for (let i = a + 1; i < b; i++) peak = Math.max(peak, Math.abs(x[i]! - x[i - 1]!));
      return peak;
    };
    for (let ch = 0; ch < 2; ch++) {
      const attackBaseline = deltas(before[ch]!, SR / 2, before[ch]!.length);
      expect(deltas(engaged[ch]!, 0, SR / 10)).toBeLessThan(attackBaseline * 2);
      expect(Math.abs(engaged[ch]![0]! - before[ch]!.at(-1)!)).toBeLessThan(attackBaseline * 2);
      const baseline = deltas(held[ch]!, held[ch]!.length - SR, held[ch]!.length);
      expect(deltas(released[ch]!, 0, SR / 10)).toBeLessThan(baseline * 2);
      expect(Math.abs(released[ch]![0]! - held[ch]!.at(-1)!)).toBeLessThan(baseline * 2);
    }
  });

  it("longer decay extends RT60; size spreads arrivals and lengthens the crossover tail", () => {
    const impulse = (_ch: number, i: number) => i === 0 ? 1 : 0;
    const short = render(open({ ...flat, decay: 1, size: 1 }), 5, impulse);
    const long = render(open({ ...flat, decay: 3, size: 1 }), 5, impulse);
    expect(rt60(long)).toBeGreaterThan(rt60(short) * 2);
    const small = render(open({ ...flat, decay: 2, size: 0.5, diffusion: 0 }), 5, impulse);
    const big = render(open({ ...flat, decay: 2, size: 2, diffusion: 0 }), 5, impulse);
    const onset = (out: Float32Array[]) => out[0]!.findIndex((v) => Math.abs(v) > 1e-5);
    expect(onset(big)).toBeGreaterThan(onset(small));
    // Per-line T60 compensation must not turn size into a second decay knob.
    expect(rt60(big) / rt60(small)).toBeGreaterThan(0.8);
    expect(rt60(big) / rt60(small)).toBeLessThan(1.2);
    // With unequal decay bands, increasing loop spacing lengthens the blended
    // crossover tail. Taper the probe so its own abrupt end cannot seed low modes.
    const coloured = (size: number) => render(open({ ...flat, decay: 3, size, low_mult: 2, high_mult: 0.25, crossover: 1000 }), 8,
      (_ch, i) => i < SR / 4 ? 0.3 * Math.sin(2 * Math.PI * 1000 * i / SR) * Math.sin(Math.PI * i / (SR / 4)) ** 2 : 0);
    expect(rt60(coloured(2))).toBeGreaterThan(rt60(coloured(0.5)));
  });

  it("the two decay multipliers independently shorten their band", () => {
    const band = (hz: number, params: Record<string, number>) => render(open({ ...flat, decay: 3, crossover: 1000, ...params }), 5,
      (_ch, i) => i < SR / 4 ? 0.3 * Math.sin(2 * Math.PI * hz * i / SR) : 0);
    expect(rt60(band(100, { low_mult: 0.3 }))).toBeLessThan(rt60(band(100, {})) * 0.7);
    expect(rt60(band(9000, { high_mult: 0.3 }))).toBeLessThan(rt60(band(9000, {})) * 0.7);
  });

  it("ducks the wet output during input and recovers after the release", () => {
    const unducked = open({ ...flat, decay: 5 }), ducked = open({ ...flat, decay: 5, duck: 1, duck_release: 0.05 });
    const a = render(unducked, 2, noise), b = render(ducked, 2, noise);
    expect(power(b, SR)).toBeLessThan(power(a, SR) * 0.25);
    const at = render(unducked, 2), bt = render(ducked, 2);
    expect(power(bt, SR) / power(at, SR)).toBeGreaterThan(0.95);
  });

  it("width zero centres the wet and increasing mono_low removes low side energy", () => {
    const centred = render(open({ width: 0 }), 0.5, noise);
    expect(centred[0]).toEqual(centred[1]);
    const low = (_ch: number, i: number) => 0.3 * Math.sin(2 * Math.PI * 50 * i / SR);
    const sidePower = (out: Float32Array[]) => power([Float32Array.from(out[0]!, (v, i) => v - out[1]![i]!)], SR);
    const narrow = render(open({ ...flat, mono_low: 300 }), 2, low);
    const wide = render(open({ ...flat, mono_low: 20 }), 2, low);
    expect(sidePower(narrow)).toBeLessThan(sidePower(wide) * 0.1);
  });

  it("syncs the pre-delay to the host bpm and emits tempo changes on returns", () => {
    const impulse = (_ch: number, i: number) => i === 0 ? 1 : 0;
    const onset = (bpm: number) => render(open({ ...flat, predelay_sync: 5, bpm, diffusion: 0 }), 0.5, impulse)[0]!.findIndex((v) => Math.abs(v) > 1e-5);
    expect(onset(90)).toBeGreaterThan(onset(180));
    const song = Song.parse({ schemaVersion: 1, id: "sync", title: "sync", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 90 }, { beat: 2, bpm: 180 }], channels: [], buses: [{ id: "r", name: "R", kind: "return", inserts: { nodes: [{ id: "s", module: { id: "space3d", version: "0.1.0" }, state: { params: {} } }] } }], patterns: [], lanes: [] });
    const compiled = compileSong(song, installedModules());
    expect(songEvents(song, compiled, 0, 4, SR).filter((e) => e.param === "bpm").map((e) => e.value)).toEqual([90, 180]);
  });
});
