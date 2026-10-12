// DK2 C, the analysis feed (T22): spectra computed in the render Worker for any unit, read by the page in step with what is heard.
import { describe, expect, it } from "vitest";
import { bandHz, createShared, FLAG, playerQuantum, readSpectrum, RenderAhead, RING, Song, SPEC_ROWS, SPECTRUM, SpectrumTap, views, load } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, Q = 128;
const sine = (hz: number, from: number, n: number) => Float32Array.from({ length: n }, (_, k) => Math.sin((2 * Math.PI * hz * (from + k)) / SR));

describe("the spectrum tap", () => {
  it("puts a full-scale tone in its band at about 0 dB, and silence on the floor", () => {
    for (const hz of [100, 1000, 6000]) {
      const t = new SpectrumTap(SR), out = new Float32Array(SPECTRUM.BANDS);
      for (let b = 0; b < 32; b++) t.push(sine(hz, b * Q, Q), undefined, Q, out);
      const top = out.indexOf(Math.max(...out));
      // Within one FFT bin (23 Hz is a third of an octave at 100 Hz).
      expect(Math.abs(bandHz(top) - hz)).toBeLessThan(Math.max(SR / SPECTRUM.SIZE, hz * 0.1));
      expect(out[top]).toBeGreaterThan(-1);
      expect(out[top]).toBeLessThan(0.5);
    }
    const quiet = new SpectrumTap(SR), out = new Float32Array(SPECTRUM.BANDS);
    let got: Float32Array | undefined;
    for (let b = 0; b < 32; b++) got = quiet.push(new Float32Array(Q), undefined, Q, out) ?? got;
    expect(Math.max(...got!)).toBe(SPECTRUM.FLOOR_DB);
  });
  it("answers once per hop, after the first full window", () => {
    const t = new SpectrumTap(SR), out = new Float32Array(SPECTRUM.BANDS);
    const answers = Array.from({ length: 32 }, (_, b) => !!t.push(sine(440, b * Q, Q), undefined, Q, out));
    expect(answers.filter(Boolean).length).toBe(32 * Q / SPECTRUM.HOP - 1);
    expect(answers.indexOf(true)).toBe(SPECTRUM.SIZE / Q - 1);
  });
});

describe("the feed in the render Worker", () => {
  const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
  const infos = installedModules(), modules = loadModules(infos.keys());
  const song = Song.parse({
    schemaVersion: 1, id: "feed", title: "Feed", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 8000, sustain: 1, env_amount: 0 })] },
      inserts: { nodes: [node("eq", "eq3", { high_gain: -24, high_freq: 1000, mid_gain: -24 })] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [{ id: "n", pitch: 45, start: 0, duration: 4, velocity: 1 }] } }],
    lanes: [{ id: "L", name: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }],
  });
  it("taps an instrument and the insert after it, and the reader gives the spectrum the listener hears", () => {
    const v = views(createShared(65536));
    const ra = new RenderAhead(v, { song, modules, infos, sampleRate: SR, chunk: 512, now: () => 0 });
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, Math.round(0.2 * SR));
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    ra.spectrum(0, "bass/inst");
    ra.spectrum(1, "bass/eq");
    const st = { fade: 0, lastPanic: 0 }, read = [new Float32Array(SPEC_ROWS.BANDS), new Float32Array(SPEC_ROWS.BANDS)];
    expect(readSpectrum(v, 0, load(v, RING.READ), read[0]!)).toBe(false);
    for (let i = 0; i < 200; i++) { ra.step(); playerQuantum(v, [new Float32Array(Q), new Float32Array(Q)], Q, st); }
    const heard = load(v, RING.READ);
    expect(readSpectrum(v, 0, heard, read[0]!)).toBe(true);
    expect(readSpectrum(v, 1, heard, read[1]!)).toBe(true);
    // The EQ cuts its highs: above 3 kHz the insert's output is well under the instrument's.
    const above = (x: Float32Array) => Math.max(...x.filter((_, i) => bandHz(i) > 3000));
    expect(above(read[1]!)).toBeLessThan(above(read[0]!) - 12);
    // Nothing the listener has not heard yet: the newest readable row is stamped at or before the audible frame.
    expect(readSpectrum(v, 0, -1, read[0]!)).toBe(false);
    ra.spectrum(0, null);
    expect(readSpectrum(v, 0, heard, read[0]!)).toBe(false);
  });
});
