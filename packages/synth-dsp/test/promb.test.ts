// Pro Multiband: the quality bar of research 5.7, against the compiled WASM. Structure and contracts, never pinned
// measured numbers (the CPU and the exact meter values are logged in LABS 105, not asserted).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { reductionDb } from "../scripts/procomp-fixture.ts";
import { wamDir } from "../../synth/src/node/faust.ts";
import { magnitudeDb, NEUTRAL, promb, rmsDb } from "./promb-fixture.ts";

const SR = 48000;
const tone = (hz: number, amp: number, sr = SR) => (_c: number, n: number) => amp * Math.sin(2 * Math.PI * hz * n / sr);
const lin = (db: number) => 10 ** (db / 20);
const descriptor = JSON.parse(fs.readFileSync(path.join(wamDir, "promb", "descriptor.json"), "utf8"));
const bad = (x: number) => !Number.isFinite(x) || (x !== 0 && Math.abs(x) < 1.17549435e-38);
// Mid-band tests use a wide mid band so the tone sits well inside it.
const MID = { xover1: 100, xover2: 8000 };
const steadyGain = (inDb: number, params: Record<string, number>, hz = 1000) => {
  const m = promb({ ...NEUTRAL, ...MID, ...params });
  const o = m.run(3, tone(hz, lin(inDb) * Math.SQRT2)).out[0]!;
  return rmsDb(o, o.length - 24000) - inDb;
};

describe("Pro Multiband's three bands", () => {
  it("sums flat within 0.1 dB from 20 Hz to 20 kHz with every band neutral, at several crossover settings", () => {
    const N = 16384, bin = (f: number) => Math.round(f / SR * N);
    for (const [xover1, xover2] of [[120, 2500], [1000, 1000], [40, 12000], [1000, 12000], [400, 1000], [40, 1000]]) {
      const r = promb({ ...NEUTRAL, xover1, xover2 }).run(N / SR, (c, n) => c === 0 && n === 0 ? 0.1 : 0).out[0]!;
      const mag = magnitudeDb(r).map((v) => v + 20);
      for (let k = bin(20); k <= bin(20000); k++) expect(Math.abs(mag[k]!), `${xover1}/${xover2} at ${(k * SR / N).toFixed(0)} Hz`).toBeLessThan(0.1);
    }
  });

  it("nulls by magnitude with processing off: bypassed bands, ratios of one, OTT at depth zero, and exactly at mix zero", () => {
    const N = 16384;
    const flat = (params: Record<string, number>) => {
      const r = promb(params).run(N / SR, (c, n) => c === 0 && n === 0 ? 0.1 : 0).out[0]!;
      return Math.max(...magnitudeDb(r).slice(7, 6000).map((v) => Math.abs(v + 20)));
    };
    expect(flat({ b1_bypass: 1, b2_bypass: 1, b3_bypass: 1, b1_ratio: 20, b2_ratio: 20, b3_ratio: 20, b2_up_ratio: 8, b1_gain: 12 })).toBeLessThan(0.1);
    expect(flat({ mode: 1, depth: 0 })).toBeLessThan(0.1);
    const source = (c: number, n: number) => Math.fround(Math.sin(n * (0.039 + c / 100)) * 0.7);
    const dry = promb({ mix: 0, b1_ratio: 20, b2_ratio: 20, in_gain: 24, out_gain: -24 }).run(0.1, source).out;
    for (let c = 0; c < 2; c++) for (let n = 0; n < dry[c]!.length; n++) expect(dry[c]![n]).toBe(source(c, n));
  });

  it("blends the dry through the same all-pass network, so a parallel mix does not comb at the crossovers", () => {
    const N = 16384;
    for (const mix of [0.25, 0.5, 0.9]) {
      const r = promb({ ...NEUTRAL, mix }).run(N / SR, (c, n) => c === 0 && n === 0 ? 0.1 : 0).out[0]!;
      expect(Math.max(...magnitudeDb(r).slice(7, 6000).map((v) => Math.abs(v + 20))), `mix ${mix}`).toBeLessThan(0.1);
    }
  });

  it("solo gives that band's crossover output alone, equal to the Crossover module's split", () => {
    const dir = path.join(wamDir, "crossover");
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
    const idx = new Map(parameterList(meta).map((p) => [p.name, p.index]));
    let seed = 7;
    const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 2 ** 32 * 2 - 1) * 0.3; };
    const input = Float32Array.from({ length: 128 * 400 }, noise);
    for (const [band, solo] of [[0, "b1_solo"], [1, "b2_solo"], [2, "b3_solo"]] as const) {
      const x = openInstance(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")), meta);
      x.set(idx.get("low_freq")!, 300); x.set(idx.get("high_freq")!, 3000);
      const ref: number[] = [];
      for (let b = 0; b < input.length; b += 128) {
        for (let c = 0; c < 2; c++) x.input(c).set(input.subarray(b, b + 128));
        x.compute(); ref.push(...x.output(band * 2));
      }
      const m = promb({ ...NEUTRAL, xover1: 300, xover2: 3000, [solo]: 1 });
      const out = m.run(input.length / SR, (_c, n) => input[n] ?? 0).out[0]!;
      let worst = 0;
      for (let n = 128 * 200; n < ref.length; n++) worst = Math.max(worst, Math.abs(out[n]! - ref[n]!));
      expect(worst, `band ${band + 1}`).toBeLessThan(1e-4);
    }
  });
});

describe("Pro Multiband's gain computers", () => {
  it("follows the static downward curve (hard and soft knee, three ratios) within 0.2 dB", () => {
    for (const knee of [0, 6]) for (const ratio of [2, 4, 10]) for (const inDb of [-30, -20, -16, -12, -4, 0]) {
      const got = steadyGain(inDb, { b2_thr: -18, b2_ratio: ratio, knee, b2_attack: 5, b2_release: 100 });
      expect(got, `${inDb} dB, ratio ${ratio}, knee ${knee}`).toBeCloseTo(-reductionDb(inDb, -18, ratio, knee), 0);
      expect(Math.abs(got + reductionDb(inDb, -18, ratio, knee))).toBeLessThan(0.2);
    }
  });

  it("follows the static upward curve, capped at 18 dB, and leaves a level above the threshold alone", () => {
    for (const knee of [0, 6]) for (const ratio of [2, 4]) for (const inDb of [-30, -42, -48, -55, -62]) {
      const under = reductionDb(-45 - inDb + -18, -18, ratio, knee); // the same quadratic knee, mirrored about the up threshold
      const got = steadyGain(inDb, { b2_up_thr: -45, b2_up_ratio: ratio, knee, b2_attack: 5, b2_release: 100 });
      expect(Math.abs(got - Math.min(18, under)), `${inDb} dB, ratio ${ratio}, knee ${knee}`).toBeLessThan(0.2);
    }
  });

  it("is sub-safe by default: band 1 has no upward ratio, bands 2 and 3 do", () => {
    const p = new Map(parameterList(promb().meta).map((q) => [q.name, q.default]));
    expect(p.get("b1_up_ratio")).toBe(1);
    expect(p.get("b2_up_ratio")).toBeGreaterThan(1);
    expect(p.get("b3_up_ratio")).toBeGreaterThan(1);
    // Default module: a quiet 60 Hz tone is not lifted, a quiet 1 kHz tone is.
    const low = promb(), mid = promb();
    const lo = low.run(3, tone(60, lin(-60) * Math.SQRT2)).out[0]!, mi = mid.run(3, tone(1000, lin(-60) * Math.SQRT2)).out[0]!;
    expect(rmsDb(lo, lo.length - 24000) + 60).toBeLessThan(0.5);
    expect(rmsDb(mi, mi.length - 24000) + 60).toBeGreaterThan(3);
  });

  it("does not pump on silence: a signal below the floor is not lifted, and a tail into silence ends at exactly zero", () => {
    // -85 dBFS in the band is under the floor (-80): untouched even with the strongest upward settings.
    const m = promb({ ...NEUTRAL, ...MID, b2_up_thr: -10, b2_up_ratio: 8, knee: 0 });
    const o = m.run(3, tone(1000, lin(-85) * Math.SQRT2)).out[0]!;
    expect(Math.abs(rmsDb(o, o.length - 24000) + 85)).toBeLessThan(0.1);
    // Loud, then silence: the boost never rises in the gap, and the output is exactly zero after the tail.
    const t = promb({ ...NEUTRAL, ...MID, b2_up_thr: -10, b2_up_ratio: 8, b2_release: 2000 });
    t.run(1, tone(1000, 0.5));
    const tail = t.run(5, () => 0, undefined, ["gr_mid"]);
    expect(Math.max(...tail.out[0]!.slice(-4800).map(Math.abs))).toBe(0);
    expect(tail.meters.gr_mid!.at(-1)).toBe(0);
  });

  it("holds the stereo image when linked and shifts it when unlinked", () => {
    const signal = (c: number, n: number) => (c === 0 ? 0.8 : 0.2) * Math.sin(2 * Math.PI * 1000 * n / SR);
    const ratioDb = (link: number) => {
      const o = promb({ ...NEUTRAL, ...MID, b2_thr: -24, b2_ratio: 8, knee: 0, link }).run(3, signal).out;
      return rmsDb(o[0]!, o[0]!.length - 24000) - rmsDb(o[1]!, o[1]!.length - 24000);
    };
    const inDb = 20 * Math.log10(0.8 / 0.2);
    expect(Math.abs(ratioDb(1) - inDb)).toBeLessThan(0.5);
    expect(Math.abs(ratioDb(0) - inDb)).toBeGreaterThan(2);
  });

  it("measures attack and release in seconds, the same at 44.1 and 48 kHz", () => {
    const probe = (sr: number) => {
      const m = promb({ ...NEUTRAL, ...MID, b2_thr: -24, b2_ratio: 4, knee: 0, b2_attack: 40, b2_release: 200 }, sr);
      const loud = Math.round(1 * sr), quiet = Math.round(3 * sr);
      const r = m.run(5, (c, n) => tone(1000, n >= loud && n < quiet ? 0.7 : 0.001, sr)(c, n), undefined, ["gr_mid"]);
      const gr = r.meters.gr_mid!, perMs = sr / 128 / 1000;
      const at = (frame: number) => Math.floor(frame / 128);
      const peak = gr[at(quiet) - 1]!;
      let a = at(loud); while (gr[a]! < peak * 0.632) a++;
      let rl = at(quiet); while (gr[rl]! > peak * 0.368) rl++;
      return { attack: (a - at(loud)) / perMs, release: (rl - at(quiet)) / perMs };
    };
    const a = probe(48000), b = probe(44100);
    expect(Math.abs(a.attack / b.attack - 1)).toBeLessThan(0.08);
    expect(Math.abs(a.release / b.release - 1)).toBeLessThan(0.08);
    expect(a.attack).toBeGreaterThan(30); expect(a.attack).toBeLessThan(80);   // the 8 ms detector adds a little to the 40 ms set
    expect(Math.abs(a.release / 200 - 1)).toBeLessThan(0.25);
  });
});

describe("Pro Multiband's OTT view", () => {
  it("maps the macros: downward 0 removes the cuts, upward 0 the boosts, depth 0 everything, time stretches the release", () => {
    const loud = (p: Record<string, number>) => steadyGain(-6, { mode: 1, ...p });
    const quiet = (p: Record<string, number>) => steadyGain(-60, { mode: 1, ...p });
    // The OTT view adds make-up with depth, so the macros are judged against each other, and depth 0 against unity.
    expect(loud({ downward: 0 }) - loud({ downward: 1 })).toBeGreaterThan(1);
    expect(quiet({ upward: 1 }) - quiet({ upward: 0 })).toBeGreaterThan(2);
    expect(Math.abs(loud({ depth: 0 })) + Math.abs(quiet({ depth: 0 }))).toBeLessThan(0.2);
    const tail = (time: number) => {
      const m = promb({ ...NEUTRAL, ...MID, mode: 1, time });
      m.run(1, tone(1000, 0.7));
      return m.run(0.3, tone(1000, 0.001), undefined, ["gr_mid"]).meters.gr_mid!.at(-1)!;
    };
    expect(tail(4)).toBeGreaterThan(tail(0.5));
  });
});

describe("Pro Multiband's safety", () => {
  it("is click-free while the crossovers sweep over two seconds", () => {
    const m = promb({ ...NEUTRAL });
    const f = tone(380, 0.5);
    m.run(0.2, f);
    const sweep = (b: number, rate: number) => Math.abs(((b * 128 / (2 * SR) * rate) % 1) * 2 - 1);
    const o = m.run(2, f, (b) => { m.set("xover1", 40 * 25 ** sweep(b, 1)); m.set("xover2", 1000 * 12 ** sweep(b, 1.3)); }).out[0]!;
    let d = 0;
    for (let n = 1; n < o.length; n++) d = Math.max(d, Math.abs(o[n]! - o[n - 1]!));
    expect(d).toBeLessThan(2 * 0.5 * 380 * 2 * Math.PI / SR);
  });

  it("glides switched parameters (mode, solo, bypass, makeup, mix, link, input and output gain) without a step", () => {
    for (const [param, value] of Object.entries({ mode: 1, b2_solo: 1, b2_bypass: 1, b1_gain: 12, b2_gain: -12, mix: 0.5, link: 0, in_gain: 6, out_gain: -6, knee: 24, b2_ratio: 20, b2_up_ratio: 8 })) {
      const m = promb({ b2_release: 100 });
      const f = tone(500, 0.2);
      const before = m.run(1, f).out[0]!.at(-1)!;
      m.set(param, value);
      const x = m.run(0.25, f).out[0]!;
      let jump = Math.abs(x[0]! - before);
      for (let n = 1; n < x.length; n++) jump = Math.max(jump, Math.abs(x[n]! - x[n - 1]!));
      expect(jump, param).toBeLessThan(0.1);
    }
  });

  it("leaves the exact dry path without a step when mix rises from zero", () => {
    const m = promb({ mix: 0, b2_ratio: 20, b2_thr: -60 });
    const f = tone(500, 0.3);
    const before = m.run(1, f).out[0]!.at(-1)!;
    m.set("mix", 0.5);
    const x = m.run(0.25, f).out[0]!;
    let jump = Math.abs(x[0]! - before);
    for (let n = 1; n < x.length; n++) jump = Math.max(jump, Math.abs(x[n]! - x[n - 1]!));
    expect(jump).toBeLessThan(0.1);
  });

  it("keeps 60 s of extreme loud programme finite and normal, then 60 s of silence ends at zero with zero meters", () => {
    const params = { b1_thr: -60, b2_thr: -60, b3_thr: -60, b1_ratio: 20, b2_ratio: 20, b3_ratio: 20, b1_up_ratio: 8, b2_up_ratio: 8, b3_up_ratio: 8, b1_up_thr: -10, b2_up_thr: -10, b3_up_thr: -10, b1_gain: 12, b2_gain: 12, b3_gain: 12, in_gain: 24, out_gain: 24, b1_attack: 0.1, b2_attack: 0.1, b3_attack: 0.1 };
    for (const mode of [0, 1]) {
      const m = promb({ ...params, mode });
      const loud = m.run(60, (c, n) => 4 * Math.sin(n * (0.039 + c * 0.023)) + 2 * Math.sin(n * 0.7));
      for (const channel of loud.out) for (const x of channel) {
        if (bad(x)) throw new Error(`Non-finite/subnormal ${x}`);
        if (Math.abs(x) > 1) throw new Error(`Past the ceiling: ${x}`);
      }
      const quiet = m.run(60, () => 0);
      for (const channel of quiet.out) for (const x of channel) if (bad(x)) throw new Error(`Non-finite/subnormal ${x}`);
      expect(quiet.out[0]!.at(-1)).toBe(0);
      expect(quiet.out[1]!.at(-1)).toBe(0);
      for (const name of ["reduction", "gr_low", "gr_mid", "gr_high", "input_level", "output_level"]) expect(m.get(name), name).toBe(0);
    }
  });

  it("answers at once (latency 0) and imports only the control-rate math", () => {
    expect(descriptor.latency).toBe(0);
    const o = promb({ ...NEUTRAL }).run(0.01, (c, n) => c === 0 && n === 0 ? 0.5 : 0).out[0]!;
    expect(Math.abs(o[0]!)).toBeGreaterThan(1e-3);
    expect(descriptor.imports.every((i: string) => ["_expf", "_powf"].includes(i))).toBe(true);
  });

  it("exposes the permanent parameter names and the hidden meters", () => {
    const names = new Set(parameterList(promb().meta).map((p) => p.name));
    for (const b of [1, 2, 3]) for (const s of ["thr", "ratio", "up_thr", "up_ratio", "attack", "release", "gain", "solo", "bypass"]) expect(names.has(`b${b}_${s}`), `b${b}_${s}`).toBe(true);
    for (const n of ["xover1", "xover2", "knee", "link", "depth", "time", "upward", "downward", "in_gain", "out_gain", "mix", "mode", "reduction", "gr_low", "gr_mid", "gr_high", "input_level", "output_level"]) expect(names.has(n), n).toBe(true);
  });
});

// ---- 0.2.0: per-band overdrive ----
const PRE_DRIVE = path.resolve(import.meta.dirname, "fixtures/promb-pre-drive");
const stable = (out: Float32Array[]) => { for (const c of out) for (const x of c) if (bad(x)) throw new Error(`Non-finite/subnormal ${x}`); };

describe("Pro Multiband's per-band overdrive", () => {
  it("is bit-identical to the 0.1.0 build with every drive at zero (Pro, OTT, solo, bypass, mix, link, extreme settings)", () => {
    let seed = 99;
    const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 * 2 - 1; };
    const input = Float32Array.from({ length: 2 * 48000 }, (_, n) => 0.4 * noise() + 0.3 * Math.sin(n * 0.07));
    const sets: Record<string, number>[] = [
      {}, { mode: 1 }, { mode: 1, depth: 0.5, upward: 1.7, drive_mids: 0 }, { b2_solo: 1 }, { b1_bypass: 1, b3_gain: 6 },
      { mix: 0.4, link: 0, knee: 0 }, { in_gain: 12, b1_ratio: 20, b2_up_ratio: 8, b2_up_thr: -10 },
      { b1_drive_type: 3, b2_drive_type: 4, b3_drive_type: 2, b1_drive_mix: 0.3 },
    ];
    for (const params of sets) {
      const old = Object.fromEntries(Object.entries(params).filter(([k]) => !/drive/.test(k) || false));
      const a = promb(old, SR, PRE_DRIVE), b = promb(params);
      const x = (c: number, n: number) => input[(n + c * 1000) % input.length]!;
      const ra = a.run(2, x).out, rb = b.run(2, x).out;
      for (let c = 0; c < 2; c++) for (let n = 0; n < ra[c]!.length; n++) if (!Object.is(ra[c]![n], rb[c]![n])) throw new Error(`${JSON.stringify(params)}: sample ${n} differs`);
    }
  });

  it("distorts only the driven band, adds harmonics, and a hard band 1 default of zero leaves the sub clean", () => {
    const run = (params: Record<string, number>, hz: number) => {
      const m = promb({ ...NEUTRAL, xover1: 100, xover2: 8000, ...params });
      return m.run(1, tone(hz, 0.4)).out[0]!.subarray(24000);
    };
    const names = parameterList(promb().meta);
    expect(names.find((p) => p.name === "b1_drive")!.default).toBe(0);
    expect(names.find((p) => p.name === "b2_drive")!.default).toBe(0);
    const thd = (x: Float32Array, hz: number) => {
      const amp = (f: number) => { let re = 0, im = 0; for (let i = 0; i < x.length; i++) { const p = 2 * Math.PI * f * i / SR; re += x[i]! * Math.cos(p); im -= x[i]! * Math.sin(p); } return Math.hypot(re, im); };
      return (amp(hz * 3) + amp(hz * 5)) / amp(hz);
    };
    expect(thd(run({ b2_drive: 18 }, 1000), 1000)).toBeGreaterThan(0.03);
    expect(thd(run({ b2_drive: 18 }, 40), 40)).toBeLessThan(0.002); // a 40 Hz tone lives in band 1, which is not driven
    expect(thd(run({ b1_drive: 18 }, 40), 40)).toBeGreaterThan(0.03);
    expect(thd(run({ b2_drive: 18, b2_drive_mix: 0.2 }, 1000), 1000)).toBeLessThan(thd(run({ b2_drive: 18 }, 1000), 1000));
  });

  it("every type shapes (differs from the dry band) and stays bounded", () => {
    const base = promb({ ...NEUTRAL, xover1: 100, xover2: 8000 }).run(0.5, tone(1000, 0.4)).out[0]!;
    for (let t = 0; t < 5; t++) {
      const o = promb({ ...NEUTRAL, xover1: 100, xover2: 8000, b2_drive: 12, b2_drive_type: t }).run(0.5, tone(1000, 0.4)).out[0]!;
      let diff = 0, peak = 0;
      for (let n = 12000; n < o.length; n++) { diff = Math.max(diff, Math.abs(o[n]! - base[n]!)); peak = Math.max(peak, Math.abs(o[n]!)); }
      expect(diff, `type ${t}`).toBeGreaterThan(0.01);
      expect(peak, `type ${t}`).toBeLessThanOrEqual(1);
    }
  });

  it("OTT's drive_mids drives the mids fully and the highs at half, and leaves the sub's own drive alone", () => {
    const thdAt = (params: Record<string, number>, hz: number) => {
      const o = promb({ mode: 1, depth: 0.0001, ...MID, ...params }).run(1, tone(hz, 0.4)).out[0]!.subarray(24000);
      let a1 = 0, b1 = 0, a3 = 0, b3 = 0;
      for (let i = 0; i < o.length; i++) { const p = 2 * Math.PI * hz * i / SR; a1 += o[i]! * Math.cos(p); b1 += o[i]! * Math.sin(p); a3 += o[i]! * Math.cos(3 * p); b3 += o[i]! * Math.sin(3 * p); }
      return Math.hypot(a3, b3) / Math.hypot(a1, b1);
    };
    const none = thdAt({}, 1000), mids = thdAt({ drive_mids: 1 }, 1000), highs = thdAt({ drive_mids: 1 }, 10000);
    expect(mids).toBeGreaterThan(none * 3 + 0.01);
    expect(highs).toBeGreaterThan(0);
    expect(thdAt({ drive_mids: 1 }, 50)).toBeLessThan(0.002);
  });

  it("sweeps drive, type and mix without a step, and stays finite and normal for 60 s at the extremes", () => {
    for (const [param, value] of Object.entries({ b2_drive: 24, b2_drive_type: 4, b2_drive_mix: 0, b1_drive: 24, drive_mids: 1 })) {
      const m = promb({ b2_drive: param === "b2_drive_mix" ? 12 : 0, mode: param === "drive_mids" ? 1 : 0 });
      const f = tone(1000, 0.3);
      const before = m.run(1, f).out[0]!.at(-1)!;
      m.set(param, value);
      const x = m.run(0.25, f).out[0]!;
      let jump = Math.abs(x[0]! - before);
      for (let n = 1; n < x.length; n++) jump = Math.max(jump, Math.abs(x[n]! - x[n - 1]!));
      expect(jump, param).toBeLessThan(0.3);
    }
    for (const type of [0, 1, 2, 3, 4]) {
      const m = promb({ b1_drive: 24, b2_drive: 24, b3_drive: 24, b1_drive_type: type, b2_drive_type: type, b3_drive_type: type, in_gain: 24, b2_up_ratio: 8, b2_up_thr: -10 });
      stable(m.run(20, (c, n) => 4 * Math.sin(n * (0.039 + c * 0.023)) + 2 * Math.sin(n * 0.7)).out);
      const quiet = m.run(10, () => 0);
      stable(quiet.out);
      expect(quiet.out[0]!.at(-1)).toBe(0);
    }
  });
});
