import { describe, expect, it } from "vitest";
import { db, gate, LATENCY, SR } from "../scripts/progate-fixture.ts";

const normalOrZero = (x: number) => Number.isFinite(x) && (x === 0 || Math.abs(x) >= 1.17549435e-38);

describe("Pro Gate's compiled gate and expander", () => {
  it("starts below threshold at the range floor on every fresh instance", () => {
    for (const lookahead of [0, 1, 5]) for (let fresh = 0; fresh < 2; fresh++) {
      const { out } = gate({ threshold: -20, range: -60, release: 120, lookahead }).run(0.03, (c) => c < 2 ? 0.001 : 0);
      // The first audible sample is delayed by 5 ms; no startup leak in its first 10 ms.
      for (const ch of out) for (const x of ch.subarray(LATENCY, LATENCY + SR / 100)) expect(db(x / 0.001)).toBeLessThanOrEqual(-59);
    }
  });
  it("still opens a loud startup signal with the selected attack time", () => {
    const response = (attack: number) => gate({ threshold: -20, range: -60, attack, lookahead: 0 }).run(0.3, (c) => c < 2 ? 0.8 : 0).out[0]!;
    const fast = response(0.5), slow = response(50);
    expect(db(slow[LATENCY + 48]! / 0.8)).toBeLessThan(-50);
    expect(fast[LATENCY + 480]!).toBeGreaterThan(slow[LATENCY + 480]! * 10);
    expect(db(slow.at(-1)! / 0.8)).toBeGreaterThan(-1);
  });
  it("has the fixed delay and exact delayed dry path for every lookahead", () => {
    for (const lookahead of [0, 1.37, 5]) {
      const source = (c: number, n: number) => Math.fround(Math.sin(n * (0.039 + c / 100)) * 0.7);
      const { out } = gate({ mix: 0, lookahead, makeup: 12, listen: 1, threshold: -80 }).run(0.05, source);
      for (let c = 0; c < 2; c++) for (let n = 0; n < out[c]!.length; n++) expect(out[c]![n]).toBe(n < LATENCY ? 0 : source(c, n - LATENCY));
    }
  });
  it("opens above and closes below the separate Schmitt lines exactly once on a slow ramp", () => {
    const frames = SR * 2;
    const m = gate({ threshold: -30, hysteresis: 6, range: -60, attack: 0.05, hold: 0, release: 5, lookahead: 5 });
    const { out } = m.run(2, (c, n) => {
      if (c >= 2) return 0;
      const phase = n < frames / 2 ? n / (frames / 2) : 2 - n / (frames / 2);
      return 10 ** ((-60 + 50 * phase) / 20);
    });
    const state = out[0]!.map((x, n) => n > LATENCY && Math.abs(x) > 1e-4 ? 1 : 0);
    let transitions = 0; for (let n = 1; n < state.length; n++) if (state[n] !== state[n - 1]) transitions++;
    expect(transitions).toBe(2);
  });
  it("holds an audible low signal before applying release", () => {
    const hold = 80, change = SR / 4;
    const m = gate({ threshold: -24, hysteresis: 4, range: -60, attack: 0.05, hold, release: 5, lookahead: 5 });
    const { out } = m.run(0.7, (c, n) => c < 2 ? (n < change ? 0.8 : 0.02) : 0);
    const ratio = (n: number) => Math.abs(out[0]![n]!) / 0.02;
    const start = change + LATENCY;
    expect(ratio(start + Math.round((hold - 10) * SR / 1000))).toBeGreaterThan(0.7);
    expect(ratio(start + Math.round((hold + 40) * SR / 1000))).toBeLessThan(0.1);
  });
  it("moves the detector forward without changing the latency, preserving a fast onset", () => {
    const onset = 4000;
    const response = (lookahead: number) => gate({ threshold: -30, hysteresis: 3, range: -60, attack: 0.05, hold: 20, release: 20, lookahead }).run(0.2, (c, n) => c < 2 && n >= onset ? 0.8 : 0).out[0]![onset + LATENCY]!;
    expect(Math.abs(response(1))).toBeGreaterThan(Math.abs(response(0)) * 3);
  });
  it("reaches its selected floor and full-mute reaches exact zero", () => {
    const signal = (c: number) => c < 2 ? 0.01 : 0;
    const finiteFloor = gate({ threshold: -20, range: -36, ratio: 20, attack: 0.05, hold: 0, release: 10, lookahead: 5 }).run(0.5, signal).out[0]!.at(-1)!;
    expect(db(finiteFloor / 0.01)).toBeCloseTo(-36, 1);
    const mute = gate({ threshold: -20, range: -80, ratio: 20, attack: 0.05, hold: 0, release: 10, lookahead: 5 }).run(0.5, signal).out[0]!;
    expect(mute.at(-1)).toBe(0);
  });
  it("filters external keys, and silent main audio reports no reduction", () => {
    const lowKey = (c: number, n: number) => c < 2 ? 0.01 : 0.8 * Math.sin(2 * Math.PI * 30 * n / SR);
    const flat = gate({ key_on: 1, threshold: -30, lookahead: 5 }).run(0.5, lowKey).out[0]!.at(-1)!;
    const cut = gate({ key_on: 1, threshold: -30, sc_hp: 1000, lookahead: 5 }).run(0.5, lowKey).out[0]!.at(-1)!;
    expect(Math.abs(cut)).toBeLessThan(Math.abs(flat) / 3);
    const m = gate({ key_on: 1, threshold: -60, range: -80 });
    m.run(0.1, () => 1);
    const silent = m.run(0.1, (c) => c < 2 ? 0 : 1);
    expect(silent.reduction.at(-1)).toBe(0);
  });
  it("keeps 60 seconds of extreme programme and silence finite, normal or zero", () => {
    const m = gate({ threshold: -60, range: -80, ratio: 20, detector: 1, sc_hp: 500, sc_lp: 1200, attack: 0.05, hold: 500, release: 2000, makeup: 12, lookahead: 5 });
    m.run(0.25, (c, n) => c < 2 ? 4 * Math.sin(n * (0.039 + c * 0.023)) : 0);
    const { out, reduction } = m.run(60, () => 0);
    for (const channel of out) for (const x of channel) expect(normalOrZero(x)).toBe(true);
    expect(out[0]!.at(-1)).toBe(0); expect(reduction.at(-1)).toBe(0);
  });
  it("glides control changes without a discontinuity on a constant signal", () => {
    for (const [param, value] of Object.entries({ threshold: -50, hysteresis: 20, range: -80, ratio: 1, knee: 12, attack: 50, hold: 500, release: 2000, lookahead: 5, detector: 1, sc_hp: 500, sc_lp: 1200, listen: 1, stereo_link: 0, makeup: 12, mix: 0 })) {
      const m = gate({ threshold: -24, lookahead: 5 });
      const signal = (c: number) => c < 2 ? 0.2 : 0.5;
      const before = m.run(0.5, signal).out[0]!.at(-1)!;
      m.set(param, value); const x = m.run(0.25, signal).out[0]!;
      let jump = Math.abs(x[0]! - before); for (let n = 1; n < x.length; n++) jump = Math.max(jump, Math.abs(x[n]! - x[n - 1]!));
      expect(jump, param).toBeLessThan(0.03);
    }
  });
});
