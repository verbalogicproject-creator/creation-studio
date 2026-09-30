// The sample recipe: the mapping from steps to ffmpeg filters (pure), and real runs with a generated
// sound: no-ops are exact, the same input and recipe give the same bytes, normalize hits its peak.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { Recipe, cutToWav, lengthAfter, processSample, recipeChain, toWav } from "../src/process.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "process-test-"));
const file = (name: string) => path.join(dir, name);

/** A mono 16-bit PCM WAV: a decaying sine, `seconds` long. */
export function sineWav(seconds: number, hz = 440, rate = 48000): Buffer {
  const n = Math.round(seconds * rate), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 20000 * Math.exp(-3 * (i / n))), i * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const src = file("src.wav");
fs.writeFileSync(src, sineWav(0.5));
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const decode = (f: string) => decodeWav(new Uint8Array(fs.readFileSync(f)));

describe("the recipe as a filter chain", () => {
  it("every step at its default adds nothing but the resample", () => {
    const defaults = Recipe.parse([{ step: "trim" }, { step: "pitch" }, { step: "stretch" }, { step: "fade" }, { step: "filter" }]);
    expect(recipeChain(defaults, 1)).toEqual(["aresample=48000"]);
    expect(recipeChain([], 1)).toEqual(["aresample=48000"]);
  });
  it("maps each step to the filters that do it", () => {
    expect(recipeChain(Recipe.parse([{ step: "trim", start: 0.1, end: 0.6 }]), 2)).toEqual(["aresample=48000", "atrim=start=0.2:end=1.2", "asetpts=PTS-STARTPTS"]);
    expect(recipeChain(Recipe.parse([{ step: "reverse" }]), 1)).toContain("areverse");
    expect(recipeChain(Recipe.parse([{ step: "pitch", semitones: 12 }]), 1)).toEqual(["aresample=48000", "asetrate=96000", "aresample=48000"]);
    expect(recipeChain(Recipe.parse([{ step: "pitch", semitones: -12, keepLength: true }]), 1)).toEqual(["aresample=48000", "rubberband=pitch=0.5:transients=mixed"]);
    expect(recipeChain(Recipe.parse([{ step: "stretch", ratio: 2 }]), 1)).toEqual(["aresample=48000", "rubberband=tempo=0.5:transients=mixed"]);
    expect(recipeChain(Recipe.parse([{ step: "fade", inMs: 10, outMs: 50 }]), 1)).toEqual(["aresample=48000", "afade=t=in:d=0.01", "areverse", "afade=t=in:d=0.05", "areverse"]);
    expect(recipeChain(Recipe.parse([{ step: "filter", lowpassHz: 8000, highpassHz: 100 }]), 1)).toEqual(["aresample=48000", "highpass=f=100", "lowpass=f=8000"]);
    expect(recipeChain(Recipe.parse([{ step: "normalize", peakDb: -3 }]), 1, { gainDb: 4.5 })).toEqual(["aresample=48000", "volume=4.5dB"]);
    expect(recipeChain(Recipe.parse([{ step: "normalize", peakDb: -3 }]), 1)).toEqual(["aresample=48000"]);
  });
  it("builds an Edit effect through effectFilter with that effect's own parameters", () => {
    const gate = recipeChain(Recipe.parse([{ step: "fx", name: "trancegate", params: { division: 16, duty: 0.5, depth: 1 }, bpm: 120 }]), 1);
    expect(gate[1]).toContain("volume='if(lt(mod(t+0,0.125)");
    expect(recipeChain(Recipe.parse([{ step: "fx", name: "bitcrush", params: { bits: 6 } }]), 1)[1]).toContain("acrusher=bits=6");
    expect(recipeChain(Recipe.parse([{ step: "fx", name: "delay", params: {}, bpm: 120 }]), 1)[1]).toContain("aecho=");
    expect(() => Recipe.parse([{ step: "fx", name: "nope" }])).toThrow();
  });
  it("tracks the length so a later step knows it (sweep over the trimmed, pitched sound)", () => {
    const r = Recipe.parse([{ step: "trim", start: 0, end: 0.5 }, { step: "pitch", semitones: 12 }, { step: "stretch", ratio: 3 }]);
    expect(r.reduce((len, s) => lengthAfter(s, len), 2)).toBeCloseTo(2 * 0.5 * 0.5 * 3, 9);
    expect(lengthAfter(Recipe.parse([{ step: "pitch", semitones: 12, keepLength: true }])[0]!, 2)).toBe(2);
  });
  it("refuses values outside the contract", () => {
    for (const bad of [{ step: "pitch", semitones: 25 }, { step: "stretch", ratio: 5 }, { step: "normalize", peakDb: 3 }, { step: "trim", start: -1 }, { step: "spin" }]) expect(() => Recipe.parse([bad])).toThrow();
  });
});

describe("running a recipe", () => {
  it("an empty recipe keeps the samples exactly (48 kHz, 16 to 24 bit is lossless)", async () => {
    const out = file("noop.wav");
    await processSample(src, [], out);
    const a = decode(src).channels[0]!, b = decode(out).channels[0]!;
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i += 97) expect(b[i]).toBe(a[i]);
    // A recipe of steps at their defaults is the same.
    const out2 = file("noop2.wav");
    await processSample(src, [{ step: "trim" }, { step: "pitch", semitones: 0 }, { step: "stretch", ratio: 1 }, { step: "fade" }, { step: "filter" }], out2);
    expect(fs.readFileSync(out2).equals(fs.readFileSync(out))).toBe(true);
  });
  it("is deterministic: the same input and recipe give the same bytes", async () => {
    const recipe = [{ step: "reverse" }, { step: "pitch", semitones: 5 }, { step: "fade", inMs: 5, outMs: 30 }, { step: "filter", lowpassHz: 6000 }, { step: "fx", name: "bitcrush", params: { bits: 8 } }, { step: "normalize", peakDb: -3 }];
    await processSample(src, recipe, file("a.wav"));
    await processSample(src, recipe, file("b.wav"));
    expect(fs.readFileSync(file("a.wav")).equals(fs.readFileSync(file("b.wav")))).toBe(true);
  });
  it("reverse reverses, pitch by rate changes the length, keepLength does not", async () => {
    await processSample(src, [{ step: "reverse" }], file("rev.wav"));
    const a = decode(src).channels[0]!, r = decode(file("rev.wav")).channels[0]!;
    expect(r[0]).toBeCloseTo(a[a.length - 1]!, 3);
    expect(r[1000]).toBeCloseTo(a[a.length - 1001]!, 3);
    const up = await processSample(src, [{ step: "pitch", semitones: 12 }], file("up.wav"));
    expect(up.seconds).toBeCloseTo(0.25, 2);
    const kept = await processSample(src, [{ step: "pitch", semitones: 12, keepLength: true }], file("kept.wav"));
    expect(kept.seconds).toBeGreaterThan(0.45);
    expect(kept.seconds).toBeLessThan(0.56);
    const longer = await processSample(src, [{ step: "stretch", ratio: 2 }], file("long.wav"));
    expect(longer.seconds).toBeGreaterThan(0.9);
    expect(longer.seconds).toBeLessThan(1.1);
  });
  it("trim keeps the fraction asked for; fades reach silence at the ends", async () => {
    const t = await processSample(src, [{ step: "trim", start: 0.25, end: 0.75 }], file("trim.wav"));
    expect(t.seconds).toBeCloseTo(0.25, 2);
    await processSample(src, [{ step: "fade", inMs: 20, outMs: 20 }], file("fade.wav"));
    const f = decode(file("fade.wav")).channels[0]!;
    expect(Math.abs(f[0]!)).toBeLessThan(0.01);
    expect(Math.abs(f[f.length - 1]!)).toBeLessThan(0.01);
  });
  it("normalize brings the peak to the level asked for", async () => {
    await processSample(src, [{ step: "normalize", peakDb: -6 }], file("norm.wav"));
    const p = peak(decode(file("norm.wav")).channels[0]!);
    expect(20 * Math.log10(p)).toBeCloseTo(-6, 1);
  });
  it("cuts a region and converts to WAV", async () => {
    await cutToWav(src, 0.1, 0.2, file("cut.wav"));
    expect(decode(file("cut.wav")).channels[0]!.length).toBeGreaterThan(4700);
    expect(decode(file("cut.wav")).channels[0]!.length).toBeLessThan(4900);
    await expect(cutToWav(src, 0.2, 0.1, file("bad.wav"))).rejects.toThrow();
    fs.writeFileSync(file("s44.wav"), sineWav(0.2, 440, 44100));
    await toWav(file("s44.wav"), file("s48.wav"));
    expect(decode(file("s48.wav")).rate).toBe(48000);
  });
});
