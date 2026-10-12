import { describe, expect, it } from "vitest";
import { compressor, LATENCY, reductionDb, SR, timeProbe } from "../scripts/procomp-fixture.ts";

describe("Pro Compressor's compiled detector and gain computer", () => {
  it("matches the static formula below, inside and above hard/soft knees, ratio one and limit", () => {
    for (const knee of [0, 6, 24]) for (const ratio of [1, 3, 20]) for (const limit of [0, 1]) {
      for (const db of [-54, -32, -24, -21, -18, -15, -12, -3, 6]) {
        const input = 10 ** (db / 20);
        const { out } = compressor({ threshold: -18, ratio, knee, limit, attack: 0.1, release: 10 }).run(0.1, () => input);
        const measured = -20 * Math.log10(out[0]!.at(-1)! / Math.fround(input));
        expect(measured, `${db} dB, knee ${knee}, ratio ${ratio}, limit ${limit}`).toBeCloseTo(reductionDb(db, -18, ratio, knee, limit), 2);
      }
    }
  });
  it("measures attack and release at 63.2% of dB reduction within ten percent", () => {
    for (const [attack, release] of [[0.1, 10], [10, 120], [100, 500]]) {
      const p = timeProbe(attack!, release!);
      expect(Math.abs(p.attackMs / attack! - 1)).toBeLessThanOrEqual(0.1);
      expect(Math.abs(p.releaseMs / release! - 1)).toBeLessThanOrEqual(0.1);
    }
  });
  it("passes exact stereo dry at mix zero, compensated by its fixed latency, for every lookahead", () => {
    for (const lookahead of [0, 1.37, 5]) {
      const source = (c: number, n: number) => Math.fround(Math.sin(n * (0.039 + c / 100)) * 0.7);
      const { out } = compressor({ mix: 0, lookahead, makeup: 24, auto_gain: 1, listen: 1, threshold: -60 }).run(0.05, source);
      for (let c = 0; c < 2; c++) for (let n = 0; n < out[c]!.length; n++) expect(out[c]![n]).toBe(n < LATENCY ? 0 : source(c, n - LATENCY));
    }
  });
  it("ignores unwired keys and compresses quiet main audio from a wired loud key", () => {
    const signal = (c: number) => c < 2 ? 0.05 : 0.8;
    const off = compressor({ threshold: -18 }).run(0.5, signal);
    const on = compressor({ threshold: -18, key_on: 1 }).run(0.5, signal);
    expect(off.out[0]!.at(-1)).toBe(Math.fround(0.05));
    expect(on.out[0]!.at(-1)).toBeLessThan(0.02);
  });
  it("advances the gain response by the selected five milliseconds without moving the main path", () => {
    const start = 16000;
    const cross = (lookahead: number) => {
      const x = compressor({ key_on: 1, lookahead, attack: 1, knee: 0, ratio: 4 }).run(0.5, (c, n) => c < 2 ? 0.1 : (n >= start ? 0.8 : 0.01)).out[0]!;
      let n = start;
      while (n < x.length && x[n]! > 0.1 * 10 ** (-1 / 20)) n++;
      return n;
    };
    expect(cross(0) - cross(5)).toBe(LATENCY);
  });
  it("links stereo attenuation at 100% and keeps channels independent at zero", () => {
    const signal = (c: number) => c === 0 ? 0.8 : 0.05;
    const linked = compressor().run(0.5, signal).out;
    const split = compressor({ stereo_link: 0 }).run(0.5, signal).out;
    expect(linked[0]!.at(-1)! / 0.8).toBeCloseTo(linked[1]!.at(-1)! / 0.05, 5);
    expect(split[1]!.at(-1)).toBe(Math.fround(0.05));
    expect(split[0]!.at(-1)).toBeLessThan(0.4);
  });
  it("integrates RMS power and blends detection in the amplitude domain", () => {
    // Alternating pulse train: peak=.8, RMS=.4; a short attack makes the steady
    // average reduction follow the expected RMS gain. DC tests both blend endpoints exactly.
    for (const detector of [0, 0.5, 1]) {
      const m = compressor({ detector, key_on: 1, threshold: -24, attack: 0.1, knee: 0, ratio: 4, lookahead: 5 });
      const dc = m.run(0.4, (c) => c < 2 ? 0.1 : 0.4);
      const loss = -20 * Math.log10(dc.out[0]!.at(-1)! / 0.1);
      expect(loss).toBeCloseTo(reductionDb(20 * Math.log10(0.4), -24, 4, 0), 2);
    }
    const rms = compressor({ detector: 1, key_on: 1, threshold: -24, attack: 0.1, knee: 0, ratio: 4, lookahead: 5 });
    const x = rms.run(0.4, (c, n) => c < 2 ? 0.1 : (n % 4 === 0 ? 0.8 : 0));
    expect(-20 * Math.log10(x.out[0]!.at(-1)! / 0.1)).toBeCloseTo(reductionDb(20 * Math.log10(0.4), -24, 4, 0), 1);
  });
  it("high-passes the detector and listen exposes that filtered key", () => {
    const signal = (c: number, n: number) => c < 2 ? 0.1 : 0.8 * Math.sin(2 * Math.PI * 30 * n / SR);
    const flat = compressor({ key_on: 1, lookahead: 5 }).run(0.5, signal);
    const cut = compressor({ key_on: 1, lookahead: 5, sc_hp: 500 }).run(0.5, signal);
    expect(cut.out[0]!.at(-1)).toBeGreaterThan(flat.out[0]!.at(-1)! * 2);
    const listen = compressor({ key_on: 1, listen: 1, sc_hp: 500, lookahead: 5 }).run(0.5, signal);
    const peak = Math.max(...listen.out[0]!.slice(-4096).map(Math.abs));
    expect(peak).toBeLessThan(0.06);
    expect(peak).toBeGreaterThan(0.02);
  });
  it("auto release recovers transients faster and retains sustained programme memory", () => {
    const probe = (sustain: number, auto_release: number) => {
      const m = compressor({ key_on: 1, auto_release, lookahead: 5, attack: 0.1, release: 120, knee: 0 });
      m.run(sustain, (c) => c < 2 ? 0.1 : 0.8);
      return m.run(0.05, (c) => c < 2 ? 0.1 : 0).out[0]!.at(-1)!;
    };
    expect(probe(0.03, 1)).toBeGreaterThan(probe(0.03, 0));
    expect(probe(0.03, 1)).toBeGreaterThan(probe(2, 1));
  });
  it("reports no reduction on silent main audio, including a loud external key", () => {
    const m = compressor({ key_on: 1, threshold: -60, ratio: 20 });
    m.run(0.2, () => 1);
    const silence = m.run(0.1, (c) => c < 2 ? 0 : 1);
    expect(silence.reduction.at(-1)).toBe(0);
    expect(silence.out[0]!.at(-1)).toBe(0);
  });
  it("keeps 60 seconds of extreme processing and silence finite and normal or zero", () => {
    const m = compressor({ threshold: -60, ratio: 20, auto_release: 1, detector: 1, makeup: 24, auto_gain: 1, sc_hp: 500 });
    m.run(0.25, (c, n) => 4 * Math.sin(n * (0.2 + c * 0.003)));
    const { out, reduction } = m.run(60, () => 0);
    for (const channel of out) for (const x of channel) {
      if (!Number.isFinite(x) || (x !== 0 && Math.abs(x) < 1.17549435e-38)) throw new Error(`Non-finite/subnormal ${x}`);
    }
    expect(out[0]!.at(-1)).toBe(0);
    expect(reduction.at(-1)).toBe(0);
    expect(m.get("input_level")).toBe(0);
    expect(m.get("output_level")).toBe(0);
  });
  it("keeps 60 seconds of loud linked and unlinked programme finite and without subnormals", () => {
    for (const stereo_link of [0, 1]) {
      const m = compressor({ threshold: -60, ratio: 20, auto_release: 1, detector: 0.5, makeup: 24, auto_gain: 1, sc_hp: 500, stereo_link, lookahead: 5 });
      const { out } = m.run(60, (c, n) => 4 * Math.sin(n * (0.039 + c * 0.023)));
      for (const channel of out) for (const x of channel) {
        if (!Number.isFinite(x) || (x !== 0 && Math.abs(x) < 1.17549435e-38)) throw new Error(`Non-finite/subnormal ${x}`);
      }
    }
  });
  it("glides continuous and switched parameters without a single-frame gain step", () => {
    for (const [param, value] of Object.entries({ threshold: -50, ratio: 20, knee: 24, makeup: 24, mix: 0, limit: 1, auto_gain: 1, detector: 1, stereo_link: 0, listen: 1, lookahead: 5, sc_hp: 500, auto_release: 1, attack: 0.1, release: 10 })) {
      const m = compressor({ key_on: 1, release: 100 });
      const signal = (c: number) => c < 2 ? 0.25 : 0.5;
      const before = m.run(0.5, signal).out[0]!.at(-1)!;
      m.set(param, value);
      const x = m.run(0.25, signal).out[0]!;
      let jump = Math.abs(x[0]! - before);
      for (let n = 1; n < x.length; n++) jump = Math.max(jump, Math.abs(x[n]! - x[n - 1]!));
      expect(jump, param).toBeLessThan(0.015);
    }
  });
});
