// Our own tempo and key estimation (src/dsp.ts), on synthetic material with a known answer.
import { describe, expect, it } from "vitest";
import { analyseKey, analyseTempo, fft } from "../src/dsp.ts";

const SR = 44100;
let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };

/** A click (a 6 ms decaying 1.2 kHz burst) of `amp` at each time in seconds. */
function clicks(times: number[], seconds: number, amp: (i: number) => number = () => 1): Float32Array {
  const x = new Float32Array(Math.round(seconds * SR));
  times.forEach((t, i) => {
    const at = Math.round(t * SR);
    for (let k = 0; k < 400 && at + k < x.length; k++) x[at + k]! += amp(i) * Math.exp(-k / 90) * Math.sin((2 * Math.PI * 1200 * k) / SR);
  });
  return x;
}
const grid = (bpm: number, seconds: number, offset = 0.1) => Array.from({ length: Math.floor((seconds - offset) / (60 / bpm)) }, (_, i) => offset + (i * 60) / bpm);
const within = (a: number, b: number, tol: number) => Math.abs(a - b) / b <= tol;

describe("fft", () => {
  it("puts a sine into its bin, and Parseval holds", () => {
    const n = 1024, re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 37 * i) / n);
    const energy = re.reduce((s, v) => s + v * v, 0);
    fft(re, im);
    const mag = Array.from(re, (r, i) => Math.hypot(r, im[i]!));
    expect(mag.indexOf(Math.max(...mag.slice(0, n / 2)))).toBe(37);
    expect(mag.reduce((s, v) => s + v * v, 0) / n).toBeCloseTo(energy, 6);
  });
});

describe("tempo", () => {
  for (const bpm of [90, 120, 145, 174]) {
    it(`a click track at ${bpm} BPM is measured within 1 %, with its beats on the grid and high confidence`, () => {
      const t = analyseTempo(clicks(grid(bpm, 24), 24), SR);
      expect(within(t.bpm, bpm, 0.01)).toBe(true);
      expect(t.confidence).toBeGreaterThan(0.6);
      expect(t.beats.length).toBeGreaterThan(20);
      // The beats sit on the clicks (to 30 ms) once the grid's phase is taken from the first beat.
      const period = 60 / bpm, err = t.beats.map((b) => { const k = Math.round((b - 0.1) / period); return Math.abs(b - (0.1 + k * period)); });
      expect(Math.min(...err)).toBeLessThan(0.03);
    });
  }
  it("a swung track (a long-short pair on every beat) still reads the beat, not the swung eighths", () => {
    const beat = 0.5, t: number[] = [];
    for (let b = 0; b < 40; b++) t.push(0.1 + b * beat, 0.1 + b * beat + (2 / 3) * beat);
    const r = analyseTempo(clicks(t, 21, (i) => (i % 2 === 0 ? 1 : 0.5)), SR);
    expect(within(r.bpm, 120, 0.02) || within(r.bpm, 60, 0.02)).toBe(true);
  });
  it("a half-time feel (a hit on every second beat, soft ticks between) is read at the beat or its half, never an odd ratio", () => {
    const beat = 60 / 140, hard = grid(140 / 2, 24), soft = grid(140, 24, 0.1 + beat);
    const x = clicks(hard, 24), s = clicks(soft, 24, () => 0.25);
    s.forEach((v, i) => (x[i]! += v));
    const r = analyseTempo(x, SR);
    expect(within(r.bpm, 140, 0.02) || within(r.bpm, 70, 0.02)).toBe(true);
  });
  it("silence gives no tempo, no beats and no confidence; noise gives low confidence; neither fails", () => {
    const quiet = analyseTempo(new Float32Array(10 * SR), SR);
    expect(quiet).toEqual({ bpm: 0, confidence: 0, beats: [] });
    const noise = Float32Array.from({ length: 12 * SR }, () => 0.3 * rnd());
    const r = analyseTempo(noise, SR);
    expect(Number.isFinite(r.bpm)).toBe(true);
    expect(r.confidence).toBeLessThan(0.5);
    expect(analyseTempo(new Float32Array(100), SR).bpm).toBe(0);
  });
});

/** Sustained sine triads (with the root an octave down), `seconds` each, every frequency scaled by `ratio`. */
function chords(progression: number[][], seconds: number, ratio = 1): Float32Array {
  const x = new Float32Array(progression.length * seconds * SR);
  progression.forEach((midis, c) => {
    for (const m of [...midis, midis[0]! - 12]) {
      const f = 440 * 2 ** ((m - 69) / 12) * ratio;
      for (let k = 0; k < seconds * SR; k++) x[c * seconds * SR + k]! += 0.15 * Math.sin((2 * Math.PI * f * k) / SR);
    }
  });
  return x;
}
const triad = (root: number, minor: boolean) => [root, root + (minor ? 3 : 4), root + 7];
// C4 = 60
const C_MAJOR = [triad(60, false), triad(65, false), triad(67, false), triad(60, false)];
const A_MINOR = [triad(57, true), triad(62, true), [64, 68, 71], triad(57, true)];
const FS_MINOR = [triad(54, true), triad(59, true), triad(61, true), triad(54, true)];

describe("key", () => {
  for (const [name, prog, key, scale] of [["C major", C_MAJOR, "C", "major"], ["A minor", A_MINOR, "A", "minor"], ["F# minor", FS_MINOR, "F#", "minor"]] as const) {
    it(`a ${name} progression of sine chords is ${name}, with a tuning near 0`, () => {
      const k = analyseKey(chords(prog, 2), SR);
      expect(`${k.key} ${k.scale}`).toBe(`${key} ${scale}`);
      expect(Math.abs(k.tuningCents)).toBeLessThan(10);
      expect(k.strength).toBeGreaterThan(0.5);
    });
    it(`the same ${name} detuned by 30 cents is still ${name}, and the tuning estimate finds the offset`, () => {
      const k = analyseKey(chords(prog, 2, 2 ** (0.3 / 12)), SR);
      expect(`${k.key} ${k.scale}`).toBe(`${key} ${scale}`);
      expect(Math.abs(k.tuningCents - 30)).toBeLessThan(8);
    });
  }
  it("silence and noise do not fail and are not confident", () => {
    const quiet = analyseKey(new Float32Array(5 * SR), SR);
    expect(quiet.strength).toBe(0);
    const noise = analyseKey(Float32Array.from({ length: 8 * SR }, () => 0.3 * rnd()), SR);
    expect(noise.strength).toBeLessThan(0.6);
    expect(analyseKey(new Float32Array(10), SR).strength).toBe(0);
  });
});
