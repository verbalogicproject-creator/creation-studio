import { describe, expect, it } from "vitest";
import { analogTable, buildMips, formantTable, morphTable, tableFromHarmonics, WT_SIZE, WT_WARPS, WtVoice, type WtMips, type WtVoiceOptions } from "../src/engine/wt.ts";

const SR = 48000;
const saw = tableFromHarmonics((h) => 1 / h);
const sine = tableFromHarmonics((h) => h === 1 ? 1 : 0);
const sawMips = buildMips([saw], SR);
const sineMips = buildMips([sine], SR);
const render = (table: WtMips, options: WtVoiceOptions, n = 4800) => {
  const voice = new WtVoice(table, options), l = new Float32Array(n), r = new Float32Array(n);
  voice.render(n, l, r);
  return { voice, l, r };
};
const amplitude = (x: Float32Array, hz: number, sr = SR) => {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const phase = 2 * Math.PI * hz * i / sr;
    re += x[i] * Math.cos(phase); im -= x[i] * Math.sin(phase);
  }
  return 2 * Math.hypot(re, im) / x.length;
};
const maxStep = (x: Float32Array) => {
  let peak = 0;
  for (let i = 1; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i] - x[i - 1]));
  return peak;
};

describe("WT0 mip builder and table generators", () => {
  it("stacks frames compactly, cuts only unsafe harmonics and leaves the source untouched", () => {
    const source = [saw.slice(), sine.slice()], before = source.map((x) => x.slice());
    const table = buildMips(source, SR);
    expect(source).toEqual(before);
    expect(table.levels.length).toBeGreaterThanOrEqual(10);
    for (let mip = 0; mip < table.levels.length; mip++) {
      expect(table.levels[mip].length).toBe(2 * WT_SIZE);
      expect(table.harmonics[mip] * table.ceilings[mip]).toBeLessThan(SR / 2);
      const frame = table.levels[mip].subarray(0, WT_SIZE);
      // This independent DFT checks both the retained harmonic and the first rejected bin.
      expect(amplitude(frame, 1, WT_SIZE)).toBeCloseTo(amplitude(saw, 1, WT_SIZE), 6);
      const rejected = table.harmonics[mip] + 1;
      expect(amplitude(frame, rejected, WT_SIZE)).toBeLessThan(1e-7);
      const second = table.levels[mip].subarray(WT_SIZE);
      expect(amplitude(second, 1, WT_SIZE)).toBeCloseTo(1, 6);
    }
  });

  it("validates size, frame count, sample rate and non-finite source data", () => {
    expect(() => buildMips([], SR)).toThrow();
    expect(() => buildMips([new Float32Array(1024)], SR)).toThrow();
    expect(() => buildMips(Array(257).fill(sine), SR)).toThrow();
    expect(() => buildMips([sine], NaN)).toThrow();
    expect(() => buildMips([Float32Array.from(sine, () => Infinity)], SR)).toThrow();
    expect(buildMips(Array(256).fill(sine), SR).frameCount).toBe(256);
  });

  it("generates real sine/phase harmonics, endpoint-preserving morphs, analog and Vowel sweeps", () => {
    const cosine = tableFromHarmonics((h) => ({ amplitude: h === 1 ? 0.5 : 0, phase: Math.PI / 2 }), false);
    expect(cosine[0]).toBeCloseTo(0.5, 7);
    expect(cosine[WT_SIZE / 4]).toBeCloseTo(0, 7);
    const morph = morphTable(saw, sine, 3);
    expect(morph[0]).toEqual(saw); expect(morph[2]).toEqual(sine);
    expect(morph[1][111]).toBeCloseTo((saw[111] + sine[111]) / 2, 7);
    const analog = analogTable(4);
    expect(analog[0]).toEqual(saw); expect(analog[3]).toEqual(sine);
    expect(amplitude(analog[1], 2, WT_SIZE)).toBeLessThan(1e-7);
    expect(amplitude(analog[2], 3, WT_SIZE) / amplitude(analog[2], 1, WT_SIZE)).toBeCloseTo(1 / 9, 6);
    const vowels = formantTable(5);
    expect(vowels).toHaveLength(5);
    expect(vowels[0]).not.toEqual(vowels[4]);
    for (const frame of vowels) {
      expect(frame.length).toBe(WT_SIZE);
      expect([...frame].every((x) => Number.isFinite(x) && Math.abs(x) <= 1)).toBe(true);
    }
    expect(formantTable(5, 100, "bass")[0]).not.toEqual(vowels[0]);
  });
});

describe("WT0 rendering", () => {
  it.each([10000, 10240])("keeps the 1 kHz saw rich, and has no folded partial above -80 dBc at %i Hz", (hz) => {
    // 4800 samples is coherent at both pitches: no FFT window leakage can hide aliasing.
    const low = render(sawMips, { frequency: 1000 }).l;
    const high = render(sawMips, { frequency: hz }).l;
    const fundamental = amplitude(high, hz);
    expect(fundamental).toBeGreaterThan(0.1);
    expect(amplitude(low, 3000) / amplitude(low, 1000)).toBeGreaterThan(0.2);
    // Check every possible spur bin, retaining legitimate fundamental/second harmonic only.
    let folded = 0;
    // 10240 Hz is the actual mip boundary, period 75; 10 kHz fits a 480-sample section.
    const period = high.subarray(0, hz === 10240 ? 75 : 480);
    for (let bin = 0; bin <= Math.floor(period.length / 2); bin++) {
      const frequency = bin * SR / period.length;
      if (frequency !== hz && frequency !== 2 * hz) folded = Math.max(folded, amplitude(period, frequency));
    }
    expect(20 * Math.log10(folded / fundamental)).toBeLessThan(-80);
    // A deliberately unfiltered lookup must fail the same spectral contract (test sensitivity).
    const unsafe: WtMips = { ...sawMips, levels: [saw], ceilings: new Float64Array([SR / 2]) };
    const raw = render(unsafe, { frequency: 10000 }).l;
    expect(amplitude(raw, 18000) / amplitude(raw, 10000)).toBeGreaterThan(1e-3);
  });

  it.each([
    { warp: "none" as const, phase: 0.31 },
    { warp: "bend" as const, phase: 0.31 ** 4 },
    { warp: "pwm" as const, phase: 0.5 * 0.31 / 0.95 },
    { warp: "mirror" as const, phase: 0.62 },
    { warp: "sync" as const, phase: 0.31 * 3.25 % 1 },
  ])("$warp implements its specified phase mapping", ({ warp, phase }) => {
    const output = render(sineMips, { frequency: 100, phase: 0.31, warp, warpAmount: 1, syncRatio: 3.25 }, 1).l[0];
    expect(output).toBeCloseTo(Math.sin(2 * Math.PI * phase), 6);
  });

  it("quantise settles onto frame steps rather than remaining a continuous morph", () => {
    const table = buildMips(morphTable(new Float32Array(WT_SIZE), new Float32Array(WT_SIZE).fill(1), 3), SR);
    const quantised = render(table, { position: 0.3, warp: "quantise", warpAmount: 1, quantiseSteps: 3 }).l;
    expect(quantised.at(-1)).toBeCloseTo(0.5, 4);
    expect(render(table, { position: 0.3 }).l.at(-1)).toBeCloseTo(0.3, 6);
  });

  it.each(["none", "quantise"] as const)("a %s frame sweep has no block step", (warp) => {
    // Opposite DC frames isolate position smoothing from the oscillator's normal sample slope.
    const table = buildMips([new Float32Array(WT_SIZE).fill(-1), new Float32Array(WT_SIZE).fill(1)], SR);
    const voice = new WtVoice(table, { frequency: 20, warp, warpAmount: 1, quantiseSteps: 4 });
    const l = new Float32Array(128 * 40), r = new Float32Array(l.length);
    for (let block = 0; block < 40; block++) {
      voice.setPosition(block % 2);
      voice.render(128, l, r, block * 128);
    }
    expect(maxStep(l)).toBeLessThan(0.0042); // 2 / (10 ms * 48 kHz), with float32 rounding margin.
    expect(l[128]).toBeLessThan(-0.99); // A new target cannot instantly select the other frame.
  });

  it.each(WT_WARPS)("%s is finite and bounded at extreme parameters, including FM reversal", (warp) => {
    const table = buildMips(analogTable(7), SR);
    for (const amount of [-1, 0, 1]) {
      const voice = new WtVoice(table, { frequency: 10000, position: 0.5, warp, warpAmount: amount, unison: 8, detune: 100, spread: 1, syncRatio: 32, fmDepth: SR * 4 });
      const l = new Float32Array(8192), r = new Float32Array(l.length);
      const fm = Float32Array.from(l, (_, i) => i === 1 ? NaN : i === 2 ? Infinity : Math.sin(i * 0.73));
      voice.setPitch(20); voice.setPosition(1); voice.setWarp(warp, -amount);
      for (let at = 0; at < l.length; at += 128) voice.render(128, l, r, at, fm);
      // Hermite weights have L1 norm <= 1.25; equal-power sums are <= sqrt(2*N).
      const bound = table.peak * 1.25 * Math.sqrt(16) + 1e-6;
      for (const channel of [l, r]) for (const x of channel) {
        expect(Number.isFinite(x) && Math.abs(x) <= bound && (x === 0 || Math.abs(x) >= 1e-38)).toBe(true);
      }
    }
  });

  it("one unison copy equals the plain voice bit for bit; seeded stereo unison is repeatable", () => {
    const plain = render(sawMips, { frequency: 321.5, phase: 0.2 });
    const one = render(sawMips, { frequency: 321.5, phase: 0.2, unison: 1, detune: 100, spread: 1, seed: 99 });
    expect(one.l).toEqual(plain.l); expect(one.r).toEqual(plain.r);
    const opts = { frequency: 321.5, unison: 8, detune: 25, spread: 1, seed: 42 };
    const a = render(sawMips, opts), b = render(sawMips, opts);
    expect(a.l).toEqual(b.l); expect(a.r).toEqual(b.r); expect(a.l).not.toEqual(a.r);
    expect(render(sawMips, { ...opts, seed: 43 }).l).not.toEqual(a.l);
  });

  it("crossfades continuously across every mip boundary and quarter-octave fade start", () => {
    for (const ceiling of sawMips.ceilings.slice(0, -1)) {
      for (const hz of [ceiling / 2 ** 0.25, ceiling]) {
        for (const phase of [0.0001, 0.03, 0.2, 0.51, 0.97]) {
          const a = render(sawMips, { frequency: hz * (1 - 1e-8), phase }, 1).l[0];
          const b = render(sawMips, { frequency: hz * (1 + 1e-8), phase }, 1).l[0];
          expect(Math.abs(a - b)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it("glides pitch without resetting phase and renders the same bits for arbitrary spans", () => {
    const run = (chunk: number) => {
      const voice = new WtVoice(sawMips, { frequency: 100, unison: 4, warp: "bend", seed: 123 });
      const l = new Float32Array(8192), r = new Float32Array(l.length);
      voice.setPitch(10000); voice.setPosition(1); voice.setWarp("bend", 1);
      for (let at = 0; at < l.length; at += chunk) voice.render(Math.min(chunk, l.length - at), l, r, at);
      return { voice, l, r };
    };
    const ref = run(128);
    for (const chunk of [1, 63, 1000]) {
      const next = run(chunk);
      expect(next.l).toEqual(ref.l); expect(next.r).toEqual(ref.r);
    }
    const voice = new WtVoice(sineMips, { frequency: 100 });
    const l = new Float32Array(4800), r = new Float32Array(l.length);
    voice.render(128, l, r); const phase = voice.phase;
    voice.setPitch(1000); expect(voice.phase).toBe(phase); expect(voice.frequency).toBeCloseTo(100, 8);
    voice.render(128, l, r);
    expect(voice.frequency).toBeGreaterThan(100); expect(voice.frequency).toBeLessThan(1000);
    voice.setPitch(500, false); expect(voice.frequency).toBeCloseTo(500, 8);
    voice.setPitch(NaN); voice.setPosition(Infinity);
    expect(voice.frequency).toBeCloseTo(500, 8);
  });

  it("FM input can reverse phase through zero, and writes additively into engine spans", () => {
    const voice = new WtVoice(sineMips, { frequency: 1000, phase: 0.5, warp: "fm", fmDepth: 2000 });
    const l = new Float32Array(10).fill(0.25), r = new Float32Array(10).fill(0.25), fm = new Float32Array(10).fill(-1);
    voice.render(1, l, r, 4, fm);
    expect(voice.phase).toBeCloseTo(0.5 - 1000 / SR, 10);
    expect(l[3]).toBe(0.25); expect(l[5]).toBe(0.25); expect(l[4]).toBeCloseTo(0.25, 6);
    const silent = buildMips([new Float32Array(WT_SIZE).fill(1e-40)], SR);
    expect([...render(silent, { unison: 8 }).l].every((x) => x === 0)).toBe(true);
  });
});
