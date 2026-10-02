// Acid (A12): the one-voice acid bass module (packages/synth-dsp/dsp/acid.dsp). Measured, not pinned: slopes, peaks, times and ratios.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fft } from "../../analysis/src/dsp.ts";
import { compileSong, EngineCore, psyPattern, Song, songEvents, type EngineEvent, type Program } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const midiHz = (n: number) => 440 * 2 ** ((n - 69) / 12);
const on = (frame: number, note: number, vel = 127, slide = false): EngineEvent => ({ frame, key: "i", midi: [0x90, note, vel], ...(slide ? { slide: true } : {}) });
const off = (frame: number, note: number): EngineEvent => ({ frame, key: "i", midi: [0x80, note, 0] });
const set = (frame: number, param: string, value: number): EngineEvent => ({ frame, key: "i", param, value });

/** The module alone, with `params` before the first frame; blocks of `chunk` frames. */
function render(events: EngineEvent[], frames: number, params: Record<string, number> = {}, chunk = 512, level = -6) {
  const p: Program = { modules: loadModules(["acid"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "acid", voices: 1, out: 0 }], params: { i: { level, ...params } } };
  const core = new EngineCore(p, SR);
  core.push(events);
  const out = [new Float32Array(chunk), new Float32Array(chunk)], all = new Float32Array(frames);
  for (let at = 0; at < frames; ) {
    const n = Math.min(chunk - (at % chunk), frames - at);
    core.render(at, n, out);
    all.set(out[0]!.subarray(0, n), at);
    at += n;
  }
  return all;
}
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / Math.max(1, to - from));
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const db = (x: number) => 20 * Math.log10(x);
/** First-difference energy over energy: rises with the spectral centroid. */
const bright = (x: Float32Array, from: number, to: number) => { let d = 0, e = 1e-20; for (let k = from + 1; k < to; k++) { d += (x[k]! - x[k - 1]!) ** 2; e += x[k]! ** 2; } return Math.sqrt(d / e); };
/** Magnitude of the component at `hz` (Goertzel-style, over a whole number of periods of `hz` when `periods` is given). */
/** The same with a Hann window: the amplitude decays over the window, and a plain window leaks the strong low harmonics into the weak high ones. */
function magHann(x: Float32Array, hz: number, from: number, len: number) {
  let re = 0, im = 0, w = 0;
  for (let k = 0; k < len; k++) { const ph = (2 * Math.PI * hz * k) / SR, h = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / len), v = x[from + k]! * h; re += v * Math.cos(ph); im -= v * Math.sin(ph); w += h; }
  return (2 * Math.hypot(re, im)) / w;
}
function mag(x: Float32Array, hz: number, from: number, len: number) {
  let re = 0, im = 0;
  for (let k = 0; k < len; k++) { const ph = (2 * Math.PI * hz * k) / SR, v = x[from + k]!; re += v * Math.cos(ph); im -= v * Math.sin(ph); }
  return (2 * Math.hypot(re, im)) / len;
}
const hash = (x: Float32Array) => createHash("sha256").update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)).digest("hex").slice(0, 16);
const CLEAN = { env_mod: 0, reso: 0, accent: 0, drive: 0, cutoff: 1000, wave: 0, level: 0 };

describe("the filter", () => {
  it("falls at 15 to 21 dB/oct between cutoff x2 and x4 at low resonance", () => {
    // A saw at 55 Hz has harmonics of 1/m; compare harmonic 36 (1980 Hz = 2 x cutoff 990... cutoff 1000 Hz) with harmonic 72, after the saw's own 1/m.
    const note = 33, f0 = midiHz(note), c = 400;
    const m1 = Math.round((2 * c) / f0), m2 = 2 * m1;
    const x = render([on(0, note)], SR * 5, { ...CLEAN, cutoff: c });
    const len = Math.round((SR * 150) / f0); // 150 periods: the harmonics 2 and 4 x cutoff are far down and need a sharp window
    const a1 = magHann(x, m1 * f0, SR, len) * m1, a2 = magHann(x, m2 * f0, SR, len) * m2;
    const slope = db(a2 / a1) / Math.log2((m2 * f0) / (m1 * f0));
    expect(slope).toBeLessThan(-15);
    expect(slope).toBeGreaterThan(-21);
    fs.appendFileSync(process.env.ACID_REPORT ?? "/dev/null", `slope between cutoff x2 and x4 (reso 0): ${slope.toFixed(2)} dB/oct\n`);
  });
  it("the resonance peak grows with reso, step by step, and the output stays bounded at reso 1 with drive 1", () => {
    const note = 33, f0 = midiHz(note), c = 440;
    const peakNear = (reso: number) => {
      const x = render([on(0, note)], SR, { ...CLEAN, cutoff: c, reso });
      const len = Math.round((SR * 20) / f0);
      let best = 0;
      for (let m = Math.round((0.7 * c) / f0); m <= Math.round((1.5 * c) / f0); m++) best = Math.max(best, mag(x, m * f0, SR / 2, len) * m);
      return best;
    };
    const peaks = [0, 0.3, 0.6, 0.85, 1].map(peakNear);
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]!).toBeGreaterThan(peaks[i - 1]!);
    expect(db(peaks[4]! / peaks[0]!)).toBeGreaterThan(8); // squelches
    fs.appendFileSync(process.env.ACID_REPORT ?? "/dev/null", `resonance peak vs reso 0 at reso 0.3, 0.6, 0.85, 1: ${[1, 2, 3, 4].map((i) => db(peaks[i]! / peaks[0]!).toFixed(1)).join(", ")} dB\n`);
    const worst = render([on(0, 33), on(24000, 45, 127, true)], SR * 2, { env_mod: 1, reso: 1, drive: 1, accent: 1, cutoff: 600, level: 0 });
    expect(Number.isFinite(peak(worst))).toBe(true);
    expect(peak(worst)).toBeLessThan(16); // the filter soft limit (3) times the accent boost (1 + 2 x the knob)
    fs.appendFileSync(process.env.ACID_REPORT ?? "/dev/null", `peak at reso 1, drive 1, accent 1, env_mod 1 (level 0 dB): ${peak(worst).toFixed(2)}\n`);
    const loud = render([on(0, 57), on(9000, 60, 127, true), on(18000, 64, 127, true)], SR, { env_mod: 1, reso: 1, drive: 0, cutoff: 8000, accent: 1, level: 0 });
    expect(peak(loud)).toBeLessThan(16); // the soft limit (3) times the accent boost (1 + 2 x the knob)
  });
  it("no key tracking: the same cutoff gives the same filter on two octaves (the response at 2 x cutoff relative to the passband)", () => {
    const att = (note: number) => {
      const f0 = midiHz(note), x = render([on(0, note)], SR, { ...CLEAN, cutoff: 800 });
      const len = Math.round((SR * 20) / f0), m = Math.round(1600 / f0), mp = Math.max(1, Math.round(100 / f0));
      return db((mag(x, m * f0, SR / 2, len) * m) / (mag(x, mp * f0, SR / 2, len) * mp));
    };
    expect(Math.abs(att(33) - att(45))).toBeLessThan(1.5);
  });
});

describe("the oscillator", () => {
  it("the square is shaped from the saw: its duty cycle narrows with pitch, and it is not a perfect square", () => {
    const duty = (note: number) => {
      const x = render([on(0, note)], SR, { ...CLEAN, wave: 1, cutoff: 8000 }); // the filter open: the shape shows
      const seg = x.subarray(SR / 2, SR / 2 + 24000);
      const mean = seg.reduce((s, v) => s + v, 0) / seg.length;
      const hi = Math.max(...seg), lo = Math.min(...seg), mid = (hi + lo) / 2;
      void mean;
      return seg.filter((v) => v > mid).length / seg.length;
    };
    const d = [33, 45, 57, 81].map(duty); // 55, 110, 220, 880 Hz
    expect(d[0]!).toBeGreaterThan(0.6); // low notes: a wide pulse (about 71 %)
    expect(d[0]!).toBeLessThan(0.85);
    expect(d[1]!).toBeLessThan(d[0]!);
    expect(d[2]!).toBeLessThan(d[1]!);
    expect(d[3]!).toBeLessThan(d[2]!);
    expect(d[3]!).toBeLessThan(0.6); // high notes: close to a square (about 45 %)
    fs.appendFileSync(process.env.ACID_REPORT ?? "/dev/null", `duty cycle at 55, 110, 220, 880 Hz: ${d.map((v) => v.toFixed(3)).join(", ")}\n`);
  });
  it("the saw and the square differ, and both have no DC after the filter (mean near zero)", () => {
    const saw = render([on(0, 33)], SR, { ...CLEAN, wave: 0 }), sq = render([on(0, 33)], SR, { ...CLEAN, wave: 1 });
    expect(rms(saw, 20000, 40000)).toBeGreaterThan(0.01);
    expect(rms(sq, 20000, 40000)).toBeGreaterThan(0.01);
    expect(hash(saw)).not.toBe(hash(sq));
    for (const x of [saw, sq]) expect(Math.abs(x.subarray(20000, 40000).reduce((s, v) => s + v, 0) / 20000)).toBeLessThan(0.05);
  });
});

describe("slide", () => {
  it("reaches the target pitch within 60 ms (95 % of an octave glide), whatever the interval", () => {
    const time = (a: number, b: number) => {
      const x = render([on(0, a), on(24000, b, 100, true)], 24000 + 6000, { ...CLEAN, cutoff: 8000, env_mod: 0 });
      const fa = midiHz(a), fb = midiHz(b), target = fa + 0.95 * (fb - fa);
      // instantaneous frequency from rising zero crossings, with the saw's reset edge as the cycle mark
      const ups: number[] = [];
      for (let k = 24001; k < x.length; k++) if (x[k - 1]! < 0 && x[k]! >= 0) ups.push(k);
      let t95 = -1;
      for (let i = 1; i < ups.length; i++) { const f = SR / (ups[i]! - ups[i - 1]!); if (fb > fa ? f >= target : f <= target) { t95 = (ups[i]! - 24000) / SR; break; } }
      return t95;
    };
    for (const [a, b] of [[57, 69], [57, 64], [69, 57]] as const) { // high notes: the zero crossings then time it to a few samples
      const t = time(a, b);
      expect(t).toBeGreaterThan(0.048);
      expect(t).toBeLessThan(0.072);
    }
  });
  it("a slid note does not retrigger the filter envelope or the amplitude; a plain legato-less note does", () => {
    // Same pitch, so the filter envelope is the only thing that can change the brightness at the slide point.
    const params = { ...CLEAN, cutoff: 300, env_mod: 1, decay: 0.4, reso: 0.3 };
    const at = 30000;
    const slid = render([on(0, 33, 100), on(at, 33, 100, true)], at + 6000, params);
    const fresh = render([on(0, 33, 100), off(at - 1, 33), on(at, 33, 100)], at + 6000, params);
    const before = bright(slid, at - 2400, at), afterSlid = bright(slid, at + 600, at + 3000), afterFresh = bright(fresh, at + 600, at + 3000);
    expect(afterSlid).toBeLessThan(before * 1.05); // the filter keeps closing
    expect(afterFresh).toBeGreaterThan(1.25 * afterSlid); // a new note opens it again
    expect(rms(slid, at + 600, at + 3000)).toBeGreaterThan(0.6 * rms(slid, at - 2400, at)); // and the sound does not stop
  });
});

describe("slide time (A14 step 5)", () => {
  it("the knob is the time constant: a longer slide takes longer to arrive, the default 20 ms settles (95 %) in about 60 ms", () => {
    const t95 = (tau: number) => {
      const x = render([on(0, 57, 100), on(24000, 69, 100, true)], 24000 + 12000, { ...CLEAN, cutoff: 2400, slide_time: tau });
      const fa = midiHz(57), fb = midiHz(69), target = fa + 0.95 * (fb - fa), ups: number[] = [];
      for (let k = 24001; k < x.length; k++) if (x[k - 1]! < 0 && x[k]! >= 0) ups.push(k);
      for (let i = 1; i < ups.length; i++) if (SR / (ups[i]! - ups[i - 1]!) >= target) return (ups[i]! - 24000) / SR;
      return -1;
    };
    const fast = t95(0.012), normal = t95(0.02), slow = t95(0.05);
    expect(fast).toBeLessThan(normal);
    expect(normal).toBeLessThan(slow);
    expect(normal).toBeGreaterThan(0.048);
    expect(normal).toBeLessThan(0.072);
  });
});

describe("accent", () => {
  const params = { env_mod: 0.6, reso: 0.5, accent: 1, drive: 0, cutoff: 250, decay: 1.5, wave: 0, level: 0 };
  it("an accented note (velocity 127) is louder, brighter and has a shorter filter decay than an unaccented one", () => {
    const acc = render([on(0, 36, 127)], SR, params), plain = render([on(0, 36, 100)], SR, params);
    expect(db(rms(acc, 1000, 6000) / rms(plain, 1000, 6000))).toBeGreaterThan(2);
    expect(bright(acc, 1000, 4000)).toBeGreaterThan(0.9 * bright(plain, 1000, 4000)); // not darker (the shorter decay and the louder amp pull the metric both ways)
    // the filter decay: how much of its early brightness is left 400 ms later
    const left = (x: Float32Array) => bright(x, 19000, 22000) / bright(x, 1000, 4000);
    expect(left(acc)).toBeLessThan(0.8 * left(plain));
  });
  it("with the accent knob at 0 an accented note is not louder or wider at the start (only its decay is forced short)", () => {
    const a = render([on(0, 36, 127)], 20000, { ...params, accent: 0 }), p = render([on(0, 36, 100)], 20000, { ...params, accent: 0 });
    expect(Math.abs(db(rms(a, 100, 1500) / rms(p, 100, 1500)))).toBeLessThan(2);
    expect(rms(a, 12000, 16000)).toBeLessThan(0.9 * rms(p, 12000, 16000)); // but the decay is short: later it has closed more
  });
  it("velocity below the accent threshold does not change loudness", () => {
    const loud = render([on(0, 36, 100)], 24000, { ...params, accent: 0.5 }), soft = render([on(0, 36, 20)], 24000, { ...params, accent: 0.5 });
    expect(Math.abs(db(rms(loud, 1000, 12000) / rms(soft, 1000, 12000)))).toBeLessThan(0.1);
    expect(hash(loud)).toBe(hash(soft)); // not even a bit
  });
  it("three consecutive accents lift the cutoff each time (the build-up), and it relaxes after a rest", () => {
    const sixteenth = Math.round((60 / 130 / 4) * SR);
    const p = { ...params, env_mod: 0, reso: 0.2, cutoff: 300, accent: 1 }; // only the build-up moves the filter
    const ev: EngineEvent[] = [];
    [0, 1, 2].forEach((i) => { ev.push(on(i * sixteenth, 48, 127), off(i * sixteenth + Math.round(0.7 * sixteenth), 48)); });
    ev.push(on(4 * SR, 48, 127), off(4 * SR + Math.round(0.7 * sixteenth), 48));
    const x = render(ev, 4 * SR + 2 * sixteenth, p);
    const b = (start: number) => rms(x, start + 200, start + Math.round(0.6 * sixteenth)); // the level through the low-pass follows the cutoff
    const [b0, b1, b2] = [0, 1, 2].map((i) => b(i * sixteenth)), b3 = b(4 * SR);
    expect(b1).toBeGreaterThan(1.03 * b0);
    expect(b2).toBeGreaterThan(b1);
    expect(Math.abs(b3 / b0 - 1)).toBeLessThan(0.2); // after a long rest the first accent is a first accent again
  });
});

describe("the knob ranges and the biased Env Mod (A14 step 2)", () => {
  const p = { reso: 0, accent: 0, drive: 0, wave: 0, level: 0, decay: 0.2, cutoff: 800 };
  const bAt = (x: Float32Array, from: number) => rms(x, from, from + 4000); // the level through a low-pass saw follows how far it is open
  it("Env Mod never reaches zero travel: even at 0 the filter opens on the note and closes again", () => {
    const x = render([on(0, 45, 100)], SR * 3, { ...p, env_mod: 0 });
    expect(bAt(x, 480)).toBeGreaterThan(1.2 * bAt(x, SR * 2));
  });
  it("raising Env Mod lowers the resting cutoff (the envelope is biased below the knob) and raises the peak", () => {
    const lo = render([on(0, 45, 100)], SR * 3, { ...p, env_mod: 0 }), hi = render([on(0, 45, 100)], SR * 3, { ...p, env_mod: 1 });
    expect(bAt(hi, SR * 2)).toBeLessThan(0.95 * bAt(lo, SR * 2)); // rested: darker with more Env Mod
    expect(bAt(hi, 480)).toBeGreaterThan(1.3 * bAt(lo, 480)); // the first moments: much brighter
  });
  it("the cutoff knob is a narrow range (300 Hz to 2.4 kHz): a step across it changes the rested brightness, and the knob does not go below 300", () => {
    const at = (c: number) => bAt(render([on(0, 45, 100)], SR * 2, { ...p, env_mod: 0, cutoff: c }), SR);
    expect(at(2400)).toBeGreaterThan(1.5 * at(300));
    expect(at(30)).toBeCloseTo(at(300), 6); // clamped to the slider range by the engine
  });
  it("tune reaches two octaves each way: +24 semitones doubles the pitch twice", () => {
    const f = (tune: number) => { const x = render([on(0, 45, 100)], 24000, { ...CLEAN, cutoff: 2400, tune }); const z: number[] = []; for (let k = 12001; k < x.length; k++) if (x[k - 1]! < 0 && x[k]! >= 0) z.push(k); return ((z.length - 1) * SR) / (z[z.length - 1]! - z[0]!); };
    expect(f(24) / f(0)).toBeCloseTo(4, 1);
    expect(f(-24) / f(0)).toBeCloseTo(0.25, 2);
  });
});

describe("the amplifier (A14 step 4)", () => {
  const p = { ...CLEAN, cutoff: 1200, accent: 0.5, decay: 0.2 };
  it("a held note decays slowly (about 1.2 s time constant) once the filter has rested: the level at 3 s is about 0.44 of the level at 2 s", () => {
    const x = render([on(0, 45, 100)], SR * 4, p);
    const r = rms(x, 3 * SR - 4000, 3 * SR) / rms(x, 2 * SR - 4000, 2 * SR);
    expect(r).toBeGreaterThan(0.3);
    expect(r).toBeLessThan(0.6);
  });
  it("a note-off cuts the sound in a few ms without a step (the de-click), and an accented note rings out longer (50 ms against 1 ms)", () => {
    const tail = (vel: number) => { const x = render([on(0, 45, vel), off(12000, 45)], 20000, p); return x; };
    const normal = tail(100), accented = tail(127);
    for (const x of [normal, accented]) {
      let step = 0;
      for (let k = 12000; k < 14000; k++) step = Math.max(step, Math.abs(x[k]! - x[k - 1]!));
      expect(step).toBeLessThan(0.5 * peak(x, 10000, 12000)); // no hard edge
    }
    expect(rms(normal, 12000 + 1500, 12000 + 3000)).toBeLessThan(0.05 * rms(normal, 11000, 12000));
    expect(rms(accented, 12000 + 1500, 12000 + 3000)).toBeGreaterThan(3 * rms(normal, 12000 + 1500, 12000 + 3000));
  });
  it("the filter envelope leaks into the loudness on every note: a note whose filter envelope lasts longer is louder at 300 ms", () => {
    const at = (decay: number) => rms(render([on(0, 45, 100)], SR, { ...p, decay }), 14000, 16000);
    expect(at(2)).toBeGreaterThan(1.3 * at(0.2));
  });
  it("a slid note restarts neither the amplitude decay nor the leak", () => {
    const slid = render([on(0, 45, 100), on(SR, 45, 100, true)], SR * 2, p), fresh = render([on(0, 45, 100), off(SR - 1, 45), on(SR, 45, 100)], SR * 2, p);
    expect(rms(slid, SR + 2000, SR + 6000)).toBeLessThan(0.7 * rms(fresh, SR + 2000, SR + 6000));
  });
});

describe("drive", () => {
  it("0 is the clean path (the drive stage is exactly x), and more drive adds level and edge without exceeding the clean peak by much", () => {
    const base = { ...CLEAN, cutoff: 300, level: 0, dist_type: 1 };
    const clean = render([on(0, 33)], 30000, base), zero = render([on(0, 33)], 30000, { ...base, drive: 0 });
    expect(hash(zero)).toBe(hash(clean));
    const light = render([on(0, 33)], 30000, { ...base, drive: 0.001 });
    let d = 0;
    for (let k = 10000; k < 20000; k++) d = Math.max(d, Math.abs(light[k]! - clean[k]!));
    expect(d).toBeLessThan(0.05 * peak(clean, 10000, 20000));
    const hard = render([on(0, 33)], 30000, { ...base, drive: 1 });
    expect(rms(hard, 10000, 20000)).toBeGreaterThan(rms(clean, 10000, 20000));
    expect(peak(hard)).toBeLessThan(2.5 * peak(clean));
  });
});

describe("distortion with types (A14 step 6)", () => {
  const phrase = (p: Record<string, number>) => render([on(0, 45, 100), off(7000, 45), on(12000, 52, 100), off(19000, 52), on(24000, 57, 127), off(31000, 57)], 36000, { cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.4, accent: 0.7, wave: 0, level: 0, ...p });
  it("drive 0 is an exact bypass for every type, and dist_type 0 is off whatever the drive", () => {
    const off0 = phrase({ dist_type: 0, drive: 1 }), clean = phrase({ dist_type: 0, drive: 0 });
    expect(hash(off0)).toBe(hash(clean));
    for (const t of [1, 2, 3]) expect(hash(phrase({ dist_type: t, drive: 0 }))).toBe(hash(clean));
  });
  it("each type is its own sound, and more drive flattens the wave (a lower crest factor than clean)", () => {
    const clean = phrase({ dist_type: 0 });
    const crest = (x: Float32Array) => peak(x, 1000, 30000) / rms(x, 1000, 30000);
    const hashes = new Set([1, 2, 3].map((t) => hash(phrase({ dist_type: t, drive: 0.7 }))));
    expect(hashes.size).toBe(3);
    for (const t of [1, 2, 3]) expect(crest(phrase({ dist_type: t, drive: 1 }))).toBeLessThan(crest(clean));
  });
  it("the level stays within about 3 dB from drive 0 to 1 for every type (the level compensation)", () => {
    const base = rms(phrase({ dist_type: 0 }), 0, 36000);
    for (const t of [1, 2, 3]) for (const d of [0.25, 0.5, 1]) expect(Math.abs(db(rms(phrase({ dist_type: t, drive: d }), 0, 36000) / base))).toBeLessThan(3.5);
  });
  it("tone moves the brightness (dark to bright) in every type", () => {
    for (const t of [1, 2, 3]) expect(bright(phrase({ dist_type: t, drive: 0.7, dist_tone: 1 }), 1000, 30000)).toBeGreaterThan(1.15 * bright(phrase({ dist_type: t, drive: 0.7, dist_tone: 0 }), 1000, 30000));
  });
  it("the hard clips are oversampled: the energy off the harmonics of a high note stays low even at full drive and high resonance", () => {
    const N = 65536, f0 = midiHz(81);
    const share = (t: number) => {
      const x = render([on(0, 81, 127)], SR * 3, { cutoff: 2400, reso: 0.9, env_mod: 0.5, accent: 0.7, wave: 0, level: 0, dist_type: t, drive: 1 });
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = x[SR + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      fft(re, im);
      let harm = 0, other = 0;
      for (let k = Math.round((200 * N) / SR); k < N / 2; k++) {
        const f = (k * SR) / N, m = Math.round(f / f0), e = re[k]! ** 2 + im[k]! ** 2;
        if (m >= 1 && Math.abs(f - m * f0) < Math.max(25, 0.01 * f0)) harm += e; else other += e;
      }
      return 10 * Math.log10(other / harm);
    };
    expect(share(2)).toBeLessThan(-30); // measured about -49 dB (about -37 dB without the oversampling)
    expect(share(3)).toBeLessThan(-20); // the fuzz is a rough sound: about -30 dB measured (-20 without)
  });
});

describe("the extra envelope shapes (A14 step 7)", () => {
  const p = { ...CLEAN, cutoff: 1200, decay: 0.3, reso: 0.3, accent: 0.5 };
  const one = (extra: Record<string, number>, frames = SR * 3, events: EngineEvent[] = [on(0, 45, 100)]) => render(events, frames, { ...p, ...extra });
  it("at their defaults (0) the path is the classic one: explicit zeros change nothing, and the golden of the line (acid-2bars) did not move when they were added", () => {
    const zeros = { fenv_attack: 0, fenv_sustain: 0, fenv_release: 0, amp_attack: 0, amp_sustain: 0, amp_release: 0, decay_sync: 0 };
    expect(hash(one(zeros))).toBe(hash(one({})));
  });
  it("filter attack opens the filter slowly; filter sustain keeps it open; filter release closes it after the gate falls", () => {
    expect(rms(one({ fenv_attack: 0.15 }), 100, 1500)).toBeLessThan(0.8 * rms(one({}), 100, 1500));
    expect(rms(one({ fenv_sustain: 1 }), SR, SR + 4000)).toBeGreaterThan(1.3 * rms(one({}), SR, SR + 4000));
    const ev = [on(0, 45, 100), off(6000, 45)];
    expect(rms(one({ fenv_release: 0.6 }, SR, ev), 6000 + 3000, 6000 + 7000)).toBeLessThan(rms(one({}, SR, ev), 6000 + 3000, 6000 + 7000) + 1e-9);
  });
  it("amp attack fades the note in; amp sustain holds the level; amp release lengthens the tail", () => {
    expect(rms(one({ amp_attack: 0.2 }), 100, 1500)).toBeLessThan(0.5 * rms(one({}), 100, 1500));
    expect(rms(one({ amp_sustain: 1 }), 2 * SR, 2 * SR + 4000)).toBeGreaterThan(1.8 * rms(one({}), 2 * SR, 2 * SR + 4000));
    const ev = [on(0, 45, 100), off(12000, 45)];
    expect(rms(one({ amp_release: 0.3 }, 30000, ev), 12000 + 1500, 12000 + 4000)).toBeGreaterThan(5 * rms(one({}, 30000, ev), 12000 + 1500, 12000 + 4000));
  });
  it("decay_sync sets the decay to a number of 1/16 notes of the song's tempo: 4 sixteenths at 145 BPM sounds as a decay of 0.4138 s", () => {
    const synced = one({ decay_sync: 4, bpm: 145 }), free = one({ decay: 4 * 15 / 145 });
    expect(Math.abs(db(rms(synced, 8000, 16000) / rms(free, 8000, 16000)))).toBeLessThan(0.2);
    const slower = one({ decay_sync: 4, bpm: 100 });
    expect(rms(slower, 12000, 20000)).toBeGreaterThan(rms(synced, 12000, 20000)); // a slower tempo: a longer decay
  });
  it("the song sends the tempo to an acid unit (it is a tempo-synced module)", () => {
    const sg = Song.parse({ schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }], channels: [{ id: "a", name: "A", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "acid", version: "0.2.0" } }] } }], patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { a: [{ id: "n", pitch: 45, start: 0, duration: 1 }] } }], lanes: [{ id: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }] });
    const ev = songEvents(sg, compileSong(sg, installedModules()), 0, 1, SR).filter((e) => e.param === "bpm");
    expect(ev.map((e) => [e.key, e.value])).toEqual([["a/inst", 120]]);
  });
});

describe("moving a control during a note does not step", () => {
  const WINDOW = 64, LIMIT = 2.5, AT = 20480; // a block start
  const base = { env_mod: 0, reso: 0.4, accent: 0.3, drive: 0, cutoff: 150, wave: 0, level: -6, decay: 1 };
  const steps: [string, number][] = [["cutoff", 600], ["reso", 0.9], ["env_mod", 0.8], ["decay", 0.3], ["accent", 1], ["drive", 1], ["tune", 7], ["level", -20], ["dist_tone", 1], ["slide_time", 0.08], ["fenv_sustain", 0.8], ["amp_sustain", 0.8]];
  for (const [param, to] of steps) {
    it(`${param}`, () => {
      const ev = [on(0, 33, 100)];
      const ref = render(ev, 30000, base), stepped = render([...ev, set(AT, param, to)], 30000, base);
      let slope = 0;
      for (let k = AT - 1200; k < AT + 1200; k++) slope = Math.max(slope, Math.abs(ref[k]! - ref[k - 1]!));
      let jump = 0;
      for (let k = AT; k < AT + WINDOW; k++) jump = Math.max(jump, Math.abs(stepped[k]! - stepped[k - 1]!));
      expect(slope).toBeGreaterThan(0);
      expect(jump / slope).toBeLessThan(LIMIT);
    });
  }
});

describe("a line, a golden, determinism and a song", () => {
  // 16 sixteenths at 130 BPM: two slides, three accents, an octave jump.
  const line = () => {
    const steps = [[36, 1], [36, 0], [48, 0], [36, 0], [39, 0, 1], [36, 0], [46, 1], [36, 0], [36, 0], [43, 0, 1], [36, 0], [48, 0], [36, 1], [36, 0], [41, 0], [36, 0]] as [number, number, number?][];
    const notes = steps.map(([pitch, accent, slide], i) => ({ id: `n${i}`, pitch, start: i * 0.25, duration: 0.2, velocity: 0.8, slide: !!slide, accent: !!accent }));
    return Song.parse({
      schemaVersion: 1, id: "ac", title: "Acid", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 130 }],
      channels: [{ id: "acid", name: "Acid", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "acid", version: "0.1.0" }, state: { params: { cutoff: 300, reso: 0.7, env_mod: 0.6, decay: 0.4, accent: 0.7, drive: 0.2, dist_type: 1 } } }] } }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { acid: notes } }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 8 }] }],
    });
  };
  const play = (song: Song, chunk: number) => {
    const c = compileSong(song, loadInfos());
    const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
    const frames = Math.round((8 * 60 / 130 + 0.5) * SR);
    for (let w = 0; w < 9; w++) core.push(songEvents(song, c, w, w + 1, SR));
    const out = [new Float32Array(chunk), new Float32Array(chunk)], all = new Float32Array(frames);
    for (let at = 0; at < frames; ) { const n = Math.min(chunk, frames - at); core.render(at, n, out); all.set(out[0]!.subarray(0, n), at); at += n; }
    return all;
  };
  const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
  it("golden acid-2bars: the 16-step line, two bars", () => {
    const x = play(line(), 512);
    expect(peak(x)).toBeGreaterThan(0.05);
    const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
    const h = hash(x);
    if (process.env.UPDATE_GOLDENS || !g["acid-2bars"]) { g["acid-2bars"] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
    expect(h).toBe(g["acid-2bars"]);
  });
  it("is the same at any chunk size", () => {
    const base = hash(play(line(), 4096));
    for (const chunk of [100, 127, 128, 333]) expect(hash(play(line(), chunk))).toBe(base);
  });
  it("the psy template with an acid channel renders: kick, an acid line, finite and sounding", () => {
    const p = psyPattern({ idPrefix: "p", bars: 2 });
    const s = line();
    const song = Song.parse({
      ...s,
      channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" } }] } }, ...s.channels],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { acid: s.patterns[0]!.kind === "midi" ? (s.patterns[0] as { notes: Record<string, unknown[]> }).notes.acid! : [], kick: p.kick } }],
    });
    const x = play(song as Song, 512);
    expect(x.every(Number.isFinite)).toBe(true);
    expect(peak(x)).toBeGreaterThan(0.1);
  });
});

const loadInfos = () => installedModules();
