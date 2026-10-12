import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openInstance, parameterList, measureLatency, type FaustMetaJson } from "../scripts/facts.ts";
import { hrir } from "../src/hrir-sadie-ku100.mjs";
import { FAUST_MATH } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { installedModules } from "../../synth/src/node/faust.ts";
import { Song } from "../../synth/src/schema/index.ts";
const SR = 48000, B = 128;
const dir = path.resolve(import.meta.dirname, "../../../apps/web/public/wam/delay3d");
const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
const code = new WebAssembly.Module(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")));
const params = parameterList(meta), indices = new Map(params.map((p) => [p.name, p.index]));
function open(p: Record<string, number> = {}) {
  const m = openInstance(code, meta);
  const set = (n: string, v: number) => { if (!indices.has(n)) throw new Error(n); m.set(indices.get(n)!, v); };
  for (const [n, v] of Object.entries({ mix: 1, sync: 0, time_ms: 10, feedback: 0, tap_count: 1, tap1_az: 0, tap1_dist: 0, ...p })) set(n, v);
  return { ...m, set, read: (n: string) => m.get(indices.get(n)!) };
}
function render(m: ReturnType<typeof open>, seconds: number, input = (_ch: number, _i: number) => 0, edits: Record<number, Record<string, number>> = {}) {
  const frames = Math.ceil(seconds * SR / B) * B;
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += B) {
    for (const [n, v] of Object.entries(edits[at / B] ?? {})) m.set(n, v);
    for (let c = 0; c < 4; c++) for (let j = 0; j < B; j++) m.input(c)[j] = input(c, at + j);
    m.compute();
    for (let c = 0; c < 2; c++) out[c]!.set(m.output(c), at);
  }
  return out;
}
const impulse = (ch: number, i: number) => ch < 2 && i === 0 ? 1 : 0;
const power = (c: ArrayLike<number>) => { let s = 0; for (let i = 0; i < c.length; i++) s += c[i]! ** 2; return s / c.length; };
const noise = (ch: number, i: number) => ch > 1 ? 0 : Math.sin(i * 12345.678 + ch) * 0.25;
function peakIndex(c: Float32Array) { let k = 0; for (let i = 0; i < c.length; i++) if (Math.abs(c[i]!) > Math.abs(c[k]!)) k = i; return k; }
// At non-speaker angles several HRIRs sum coherently: their largest impulse peaks need not move.
// Low-frequency phase delay measures the time cue instead of mistaking a pinna peak for an onset.
function phaseDelay(out: Float32Array[], hz = 500) {
  const phase = out.map((c) => {
    let re = 0, im = 0;
    for (let i = 0; i < c.length; i++) { re += c[i]! * Math.cos(2 * Math.PI * hz * i / SR); im -= c[i]! * Math.sin(2 * Math.PI * hz * i / SR); }
    return Math.atan2(im, re);
  });
  let difference = phase[1]! - phase[0]!;
  while (difference > Math.PI) difference -= 2 * Math.PI;
  while (difference < -Math.PI) difference += 2 * Math.PI;
  return difference / (2 * Math.PI * hz);
}
function delta(c: Float32Array) { let max = 0; for (let i = 1; i < c.length; i++) max = Math.max(max, Math.abs(c[i]! - c[i - 1]!)); return max; }

describe("3D Delay", () => {
  it("keeps exact dry floats at mix zero in both modes and declares its zero latency/key", () => {
    for (const mode of [0, 1]) {
      const source = (ch: number, i: number) => ch > 1 ? 0 : i % 3 ? noise(ch, i) : 1e-35;
      const out = render(open({ mode, mix: 0, level: 6, drive: 1, feedback: 0.95 }), 0.1, source);
      for (let c = 0; c < 2; c++) expect(out[c]).toEqual(Float32Array.from(out[c]!, (_, i) => source(c, i)));
    }
    const descriptor = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
    expect(descriptor.latency).toBe(measureLatency(code, meta, false, { mix: 0 }));
    expect(descriptor.version).toBe("0.1.0");
    expect(descriptor.ports.find((p: { name: string }) => p.name === "key").role).toBe("key");
    expect(params.some((p) => p.name === "stub")).toBe(false);
  });
  it("places all eleven static sync values at three tempos, without ramping the initial read from zero", () => {
    const beats = [0, 1, 1.5, 0.5, 0.75, 0.25, 0.375, 1 / 3, 2 / 3, 2, 1 / 6];
    for (const bpm of [90, 145, 180]) for (let sync = 0; sync <= 10; sync++) {
      const d = sync ? beats[sync]! * 60 / bpm * SR : 480;
      const out = render(open({ mode: 1, sync, bpm }), d / SR + 0.02, impulse);
      const first = out[0]!.findIndex((v) => Math.abs(v) > 1e-7);
      expect(Math.abs(first - Math.floor(d)), `sync ${sync}, bpm ${bpm}`).toBeLessThanOrEqual(1);
      const mass = out[0]!.reduce((s, v) => s + v, 0);
      const arrival = out[0]!.reduce((s, v, i) => s + v * i, 0) / mass;
      expect(Math.abs(arrival - d), `fractional arrival, sync ${sync}, bpm ${bpm}`).toBeLessThan(0.05);
    }
  });
  it("bakes a complete symmetric ring with bounded truncation and retains attribution", () => {
    expect(hrir.speakers.map((s) => s.angle)).toEqual([0, 60, 120, 180, 240, 300]);
    expect(hrir.notice).toContain("Copyright 2018 University of York");
    expect(hrir.notice).toContain("10.3390/app8112029");
    for (const s of hrir.speakers) for (let ear = 0; ear < 2; ear++) {
      expect(s.fir[ear]).toHaveLength(hrir.taps);
      expect(s.fir[ear]!.every(Number.isFinite)).toBe(true);
      expect(s.error[ear]!.rmsMagnitudeErrorDb).toBeLessThan(0.7);
      expect(s.error[ear]!.discardedEnergyDb).toBeLessThan(-24);
    }
    expect(hrir.speakers[0]!.fir[0]).toEqual(hrir.speakers[0]!.fir[1]);
  });
  it("has exact centre symmetry and correctly signed ILD/ITD that grows towards the side", () => {
    for (const mode of [0, 1]) {
      const centred = render(open({ mode }), 0.04, impulse);
      expect(centred[0]).toEqual(centred[1]);
    }
    let lastLag = 0, lastILD = 0;
    for (const az of [15, 30, 45, 60, 90]) {
      const right = render(open({ tap1_az: az }), 0.04, impulse), left = render(open({ tap1_az: -az }), 0.04, impulse);
      for (let c = 0; c < 2; c++) {
        let error = 0;
        for (let i = 0; i < right[c]!.length; i++) error = Math.max(error, Math.abs(right[c]![i]! - left[1-c]![i]!));
        expect(error).toBeLessThan(1e-7); // compiler summation order can differ by a float32 ULP
      }
      const lag = phaseDelay(right) * SR;
      const ild = 10 * Math.log10(power(right[1]!) / power(right[0]!));
      expect(lag).toBeGreaterThan(lastLag); expect(ild).toBeGreaterThan(lastILD);
      expect(lag / SR).toBeLessThan(0.0012);
      lastLag = lag; lastILD = ild;
      console.log("delay3d placement", { az, phaseDelay500HzMs: lag * 1000 / SR, impulsePeakLagFrames: peakIndex(right[0]!) - peakIndex(right[1]!), ildDb: ild });
    }
  });
  it("reports mono summation in both modes, with no speaker cancellation", () => {
    for (const mode of [0, 1]) for (const az of [0, 45, 90, 135, 180]) {
      const out = render(open({ mode, tap1_az: az }), 0.04, impulse);
      const mono = Float32Array.from(out[0]!, (v, i) => (v + out[1]![i]!) / 2);
      const ratio = 10 * Math.log10(power(mono) / ((power(out[0]!) + power(out[1]!)) / 2));
      expect(ratio).toBeGreaterThan(-8); expect(ratio).toBeLessThanOrEqual(0.001);
      if (mode === 1) expect(ratio).toBeGreaterThanOrEqual(-3.011);
      console.log("delay3d mono", { mode, az, dbVsStereoMeanPower: ratio });
    }
  });
  it("is finite, bounded and subnormal-free for 60 seconds at extremes in every route/mode", () => {
    for (const mode of [0, 1]) for (const fb_route of [0, 1, 2]) {
      const m = open({ mode, fb_route, tap_count: 4, feedback: 0.95, drive: 1, diffusion: 1, width: 2, level: 6,
        orbit_depth: 90, orbit_rate: 8, fb_lowpass: 20000, fb_highpass: 20, tone: 1, time_ms: 1,
        ...Object.fromEntries([1, 2, 3, 4].flatMap((n) => [[`tap${n}_level`, 0], [`tap${n}_dist`, 0], [`tap${n}_mult`, 0.25]])),
      });
      const out = render(m, 60, (ch, i) => i < SR / 4 ? noise(ch, i) * 8 : 0);
      let max = 0, finite = true, subnormals = 0;
      for (const c of out) for (const v of c) { finite &&= Number.isFinite(v); max = Math.max(max, Math.abs(v)); if (v !== 0 && Math.abs(v) < 1.17549435e-38) subnormals++; }
      expect(finite).toBe(true); expect(max).toBeLessThan(32); expect(subnormals).toBe(0);
      console.log("delay3d extreme", { mode, fb_route, peak: max, subnormals });
    }
  }, 120000);
  it("ducks from dry or the external key, recovers, and ignores key audio when unwired", () => {
    const source = (ch: number, i: number) => ch < 2 ? 0.2 * Math.sin(2 * Math.PI * 440 * i / SR) : i < SR ? 0.8 : 0;
    const clean = render(open({ mode: 1 }), 2, source);
    const keyed = render(open({ mode: 1, duck: 1, key_on: 1, duck_release: 50 }), 2, source);
    const self = render(open({ mode: 1, duck: 1 }), 2, source);
    expect(power(keyed[0]!.subarray(SR / 2, SR))).toBeLessThan(power(clean[0]!.subarray(SR / 2, SR)) * 0.01);
    expect(power(keyed[0]!.subarray(SR * 1.5)) / power(clean[0]!.subarray(SR * 1.5))).toBeGreaterThan(0.95);
    expect(power(self[0]!)).toBeLessThan(power(clean[0]!) * 0.1);
    expect(render(open({ mode: 1, duck: 1 }), 2, (ch, i) => ch > 1 ? 0 : source(ch, i))).toEqual(self);
  });
  it("the real graph compiler wires the kick key and host-owned key_on", () => {
    const node = (id: string, type: string) => ({ id, module: { id: type, version: "0.1.0" }, state: { params: {} } });
    const s = Song.parse({ schemaVersion: 1, id: "key", title: "key", created: "x", updated: "x", channels: [
      { id: "kick", name: "Key", kind: "instrument", mute: true, instrument: { nodes: [node("inst", "kick")] } },
      { id: "lead", name: "Acid lead", kind: "instrument", instrument: { nodes: [node("inst", "acid")] }, inserts: { nodes: [{ ...node("echo", "delay3d"), key: { from: { kind: "channel", id: "kick" }, tap: "pre" } }] } },
    ] });
    const c = compileSong(s, installedModules());
    expect(c.program.params!["lead/echo"]!.key_on).toBe(1);
    expect(c.program.units.find((u) => u.kind === "effect" && u.key === "lead/echo")).toMatchObject({ in: [expect.any(Number), expect.any(Number)] });
  });
  it("keeps imported math at control rate in both driven modes", () => {
    for (const name of ["_expf", "_powf", "_tanf"] as const) {
      const original = FAUST_MATH[name]; let calls = 0;
      FAUST_MATH[name] = (...args: number[]) => { calls++; return original(...args as [number, number]); };
      try {
        for (const mode of [0, 1]) {
          const m = open({ mode, drive: 1, feedback: 0.95, diffusion: 1, orbit_depth: 90, tap_count: 4 });
          calls = 0; render(m, 4096 / SR, noise);
          expect(calls, name).toBeLessThanOrEqual(8 * 4096 / B);
          console.log("delay3d imports", { name, mode, calls, frames: 4096 });
        }
      } finally { FAUST_MATH[name] = original; }
    }
  });
  it("crossfades time, tempo, spatial and mode changes with a bounded adjacent delta", () => {
    const source = (ch: number, i: number) => ch < 2 ? 0.1 * Math.sin(2 * Math.PI * 233 * i / SR) : 0;
    const baseline = render(open(), 2, source);
    const changed = render(open(), 2, source, { 100: { time_ms: 600, tap1_az: 90 }, 200: { sync: 4, bpm: 90, fb_lowpass: 500, fb_highpass: 2000, tone: 0 }, 300: { bpm: 145, orbit_depth: 80, mode: 1 }, 400: { mode: 0, mix: 0 } });
    for (let c = 0; c < 2; c++) {
      expect(delta(changed[c]!)).toBeLessThan(Math.max(0.01, delta(baseline[c]!) * 5));
      console.log("delay3d changes", { ch: c, maxDelta: delta(changed[c]!), baselineDelta: delta(baseline[c]!) });
    }
  });
  it("locks the live orbit readback to the host beat after a seek", () => {
    const m = open({ beat: 0.25, orbit_sync: 1, orbit_depth: 60 });
    render(m, 0.1);
    m.set("beat", 4.25); render(m, B / SR);
    expect(m.read("orbit_az1")).toBeGreaterThan(59);
    expect(m.read("orbit_az3")).toBeLessThan(-59);
  });
  it("integrates the beat without accumulating float increments over a long window", () => {
    const m = open({ beat: 0, bpm: 145, orbit_sync: 1, orbit_depth: 60 });
    const out = render(m, 5);
    const phase = ((out[0]!.length - 1) * 145 / (60 * SR)) % 1;
    const x = phase * 2 - 1, b = 4 * x * (1 - Math.abs(x)), sine = -(0.225 * (b * Math.abs(b) - b) + b);
    expect(Math.abs(m.read("orbit_az1") - sine * 60)).toBeLessThan(0.005);
  });
});
