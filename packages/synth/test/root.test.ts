// The root note of a chunk (sing/root.ts).
import { describe, expect, it } from "vitest";
import { rootOf } from "../src/index.ts";
import { loadSamples } from "../src/node/index.ts";

const tone = (hz: number[], seconds: number, rate = 48000, decay = 0) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, k) => hz.reduce((s, f) => s + Math.sin((2 * Math.PI * f * k) / rate), 0) * 0.4 / hz.length * Math.exp(-decay * k / rate));
const hzOfMidi = (m: number, cents = 0) => 440 * 2 ** ((m - 69 + cents / 100) / 12);
let seed = 7;
const noise = (n: number) => Float32Array.from({ length: n }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 0.8 - 0.4; });

describe("rootOf", () => {
  it("finds the exact MIDI note and the cents of sines from A1 to C7", () => {
    for (const m of [33, 40, 45, 52, 57, 60, 64, 69, 72, 81, 84, 96]) {
      const r = rootOf(tone([hzOfMidi(m)], 0.6), 48000);
      expect(r.midi, `midi ${m}`).toBe(m);
      expect(Math.abs(r.cents), `cents ${m}`).toBeLessThan(10);
      expect(r.pitched, `pitched ${m}`).toBe(true);
      expect(r.confidence).toBeGreaterThan(0.8);
    }
  });
  it("reads the cents: a note 30 cents sharp, at 44.1 kHz, with a decaying tail", () => {
    const r = rootOf(tone([hzOfMidi(62, 30)], 1, 44100, 3), 44100);
    expect(r.midi).toBe(62);
    expect(Math.abs(r.cents - 30)).toBeLessThan(10);
    expect(r.pitched).toBe(true);
  });
  it("a harmonic-rich tone (a saw) has its fundamental as the root", () => {
    const saw = Float32Array.from({ length: 24000 }, (_, k) => { const ph = (k * 220) / 48000; return 0.4 * (2 * (ph - Math.floor(ph + 0.5))); });
    const r = rootOf(saw, 48000);
    expect(r.midi).toBe(57);
    expect(r.pitched).toBe(true);
  });
  it("a two-note chord is not pitched (low confidence)", () => {
    const r = rootOf(tone([hzOfMidi(60), hzOfMidi(66)], 0.6), 48000);
    expect(r.confidence).toBeLessThan(0.6);
    expect(r.pitched).toBe(false);
    const major = rootOf(tone([hzOfMidi(60), hzOfMidi(64), hzOfMidi(67)], 0.6), 48000);
    expect(major.pitched).toBe(false);
  });
  it("white noise is unpitched", () => {
    const r = rootOf(noise(48000), 48000);
    expect(r.pitched).toBe(false);
    expect(r.confidence).toBeLessThan(0.3);
  });
  it("silence is unpitched and does not throw", () => {
    expect(rootOf(new Float32Array(48000), 48000)).toMatchObject({ pitched: false, confidence: 0 });
    expect(rootOf(new Float32Array(10), 48000).pitched).toBe(false);
  });
  it("works on a 100 ms chunk", () => {
    const r = rootOf(tone([hzOfMidi(69)], 0.1), 48000);
    expect(r.midi).toBe(69);
    expect(Math.abs(r.cents)).toBeLessThan(10);
    expect(r.pitched).toBe(true);
  });
  it("a chunk from the starter kit: the zap, a pitch sweep, is not a clear root; the rest are noise or clicks", () => {
    const names = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"];
    const kit = loadSamples(names.map((n) => `kit:psy-starter/${n}`));
    const results = Object.fromEntries(names.map((n) => { const s = kit[`kit:psy-starter/${n}`]!; return [n, rootOf(s.channels[0]!, s.rate)]; }));
    console.log("starter kit roots:", JSON.stringify(results));
    expect(results.zap!.pitched).toBe(false);
    expect(results["hat-closed"]!.pitched).toBe(false);
    expect(results.crash!.pitched).toBe(false);
  });
  it("is deterministic", () => {
    const x = tone([hzOfMidi(55, 12)], 0.5);
    expect(rootOf(x, 48000)).toEqual(rootOf(x, 48000));
  });
});
