import { describe, expect, it } from "vitest";
import { LiveEars, LoudnessMeter, yin } from "../src/live/index.ts";

const SR = 48000;
const sine = (hz: number, seconds: number, level = 0.2) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / SR));
function feed(x: Float32Array, right?: Float32Array, block = 128, sr = SR) {
  const ears = new LiveEars(sr);
  for (let i = 0; i < x.length; i += block) ears.push(x.subarray(i, i + block), right?.subarray(i, i + block));
  return ears;
}
function clicks(bpm: number, seconds: number, swing = 0) {
  const x = new Float32Array(seconds * SR), beat = 60 / bpm;
  for (let b = 0; b * beat < seconds; b++) {
    for (const [offset, amplitude] of [[0, 1], ...(swing ? [[(0.5 + swing) * beat, 0.35]] : [])]) {
      const start = Math.round((b * beat + offset) * SR);
      for (let i = 0; i < 160 && start + i < x.length; i++) x[start + i] = amplitude * Math.exp(-i / 30) * (i % 2 ? 1 : -1);
    }
  }
  return x;
}
// Independent offline reference using the published BS.1770 48 kHz coefficients.
function referenceLufs(x: Float32Array) {
  let out: Float64Array = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], [1, -2, 1, -1.99004745483398, 0.99007225036621]]) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    out = out.map((v) => { const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; return y; });
  }
  let sum = 0;
  for (const v of out.subarray(out.length - Math.round(0.4 * SR))) sum += v * v;
  return -0.691 + 10 * Math.log10(sum / (0.4 * SR));
}
function pink(seconds: number) {
  // Voss pink noise: random rows at octave-spaced rates plus a white top octave.
  let seed = 17, step = 0;
  const random = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const rows = Float64Array.from({ length: 12 }, random);
  return Float32Array.from({ length: seconds * SR }, () => {
    step = (step + 1) & 4095;
    if (step) { let row = 0; while (!(step & (1 << row))) row++; rows[row] = random(); }
    return (rows.reduce((sum, v) => sum + v, 0) + random()) / 13;
  });
}

describe("live ears generated signals", () => {
  it.each([[-31, 110], [17, 440], [42, 880], [-9, 65.406]])("tunes %s cents at %s Hz within 3 cents", (cents, base) => {
    const reading = feed(sine(base * 2 ** (cents / 1200), 0.5)).read().pitch!;
    expect(reading).not.toBeNull(); expect(Math.abs(reading.cents - cents)).toBeLessThanOrEqual(3);
    expect(reading.confidence).toBeGreaterThan(0.9); expect(reading.note).toMatch(/^[A-G]#?\d$/);
  });
  it("gates silence, DC and non-periodic noise", () => {
    expect(feed(new Float32Array(SR)).read().pitch).toBeNull();
    expect(yin(new Float32Array(1024).fill(0.1), 12000)).toBeNull();
    let seed = 1;
    const noise = Float32Array.from({ length: 1024 }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; });
    expect(yin(noise, 12000)).toBeNull();
  });
  it.each([45, 65.4, 110, 220, 440, 880])("does not mistake the carrier of a held %s Hz note for a beat", (hz) => {
    expect(feed(sine(hz, 8)).read().tempo).toEqual({ bpm: null, confidence: 0, locked: false });
  });
  it.each([120, 137, 145, 173])("follows and locks %s BPM within 0.5 BPM", (bpm) => {
    const r = feed(clicks(bpm, 12)).read().tempo;
    expect(r.bpm).not.toBeNull(); expect(Math.abs(r.bpm! - bpm)).toBeLessThanOrEqual(0.5); expect(r.locked).toBe(true);
  });
  it("follows swung eighths without calling their alternating gap a new tempo", () => {
    const r = feed(clicks(145, 12, 0.12)).read().tempo;
    expect(Math.abs(r.bpm! - 145)).toBeLessThanOrEqual(0.5); expect(r.locked).toBe(true);
  });
  it("unlocks on silence and follows a new tempo in the sliding window", () => {
    const ears = feed(clicks(145, 10));
    const quiet = new Float32Array(SR * 9);
    for (let i = 0; i < quiet.length; i += 128) ears.push(quiet.subarray(i, i + 128));
    expect(ears.read().tempo).toEqual({ bpm: null, confidence: 0, locked: false });
    const next = clicks(128, 12);
    for (let i = 0; i < next.length; i += 128) ears.push(next.subarray(i, i + 128));
    expect(Math.abs(ears.read().tempo.bpm! - 128)).toBeLessThanOrEqual(0.5); expect(ears.read().tempo.locked).toBe(true);
  });
  it("measures a calibrated 1 kHz tone and pink noise within 0.5 LU of an independent K-weighted reference", () => {
    const noise = pink(4), ref = referenceLufs(noise), scale = 10 ** ((-23 - ref) / 20);
    const calibrated = noise.map((v) => v * scale);
    for (const x of [sine(1000, 4, 0.1), calibrated]) {
      const r = feed(x).read().loudness;
      expect(Math.abs(r.momentaryLufs! - referenceLufs(x))).toBeLessThan(0.5);
      expect(Math.abs(r.integratedLufs! - r.shortTermLufs!)).toBeLessThan(0.5);
    }
    expect(Math.abs(feed(calibrated).read().loudness.momentaryLufs! + 23)).toBeLessThan(0.5);
  });
  it("counts stereo power without phase cancellation and uses mono channel weighting", () => {
    const x = sine(1000, 4, 0.1), mono = feed(x).read().loudness.momentaryLufs!;
    const stereo = feed(x, x.map((v) => -v)).read().loudness.momentaryLufs!;
    expect(stereo - mono).toBeCloseTo(10 * Math.log10(2), 3);
  });
  it("gates integrated silence and resets every loudness window", () => {
    const ears = feed(sine(1000, 4, 0.1)), initial = ears.read().loudness.integratedLufs!;
    const silence = new Float32Array(SR * 4);
    for (let i = 0; i < silence.length; i += 128) ears.push(silence.subarray(i, i + 128));
    expect(Math.abs(ears.read().loudness.integratedLufs! - initial)).toBeLessThan(0.5);
    ears.resetLoudness(); expect(ears.read().loudness).toEqual({ momentaryLufs: null, shortTermLufs: null, integratedLufs: null });
    expect(new LoudnessMeter(SR).read().momentaryLufs).toBeNull();
  });
  it("is block invariant, keeps only eight seconds, and works at 44.1 kHz", () => {
    const x = sine(440, 0.5);
    expect(feed(x, undefined, 128).read()).toEqual(feed(x, undefined, 257).read());
    const sr = 44100, tone = Float32Array.from({ length: sr }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 440 * i / sr));
    expect(Math.abs(feed(tone, undefined, 128, sr).read().pitch!.cents)).toBeLessThan(3);
    const ears = feed(new Float32Array(SR * 9).fill(0.25));
    expect(ears.excerpt().length).toBe(SR * 8); expect(ears.excerpt()[0]).toBe(0.25);
  });
});
