// The Pro Filter (profilter): host contracts, safety and the equations it is drawn from.
// Never pin CPU or measured levels: every check is relative (the dry run, the model, a window against a window).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EngineCore, Song, compileSong, decodeWav, songEvents, type EngineEvent } from "../src/index.ts";
import { installedModules, loadModules, renderSongToFile } from "../src/node/index.ts";
import { run, SR } from "./profilter-lab.ts";
// @ts-expect-error shared generator and equations are JavaScript
import { source } from "../../synth-dsp/scripts/profilter-source.mjs";
// @ts-expect-error JavaScript equations
import { response, transfer } from "../../synth-dsp/src/profilter-equations.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "profilter-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
let seed = 987654321;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
const noise = (sec: number, a = 0.3) => Float32Array.from({ length: Math.round(sec * SR) }, () => a * rnd());
const tones = (hz: number[], sec: number, a = 0.1) => Float32Array.from({ length: Math.round(sec * SR) }, (_, k) => hz.reduce((s, f) => s + a * Math.sin((2 * Math.PI * f * k) / SR), 0));
const peak = (x: Float32Array, a = 0, b = x.length) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i]!)); return m; };
const rms = (x: Float32Array, a: number, b: number) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / Math.max(1, b - a));
const pcm = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const STEP = Math.round((15 / 145) * SR);

describe("Pro Filter registration", () => {
  it("is generated from the shared equations; ports are honest", () => {
    expect(fs.readFileSync(new URL("../../synth-dsp/dsp/profilter.dsp", import.meta.url), "utf8")).toBe(source());
    const facts = installedModules().get("profilter")!;
    expect(facts.inputs).toBe(2);
    expect(facts.latencySamples).toBe(0);
    const d = JSON.parse(fs.readFileSync(new URL("../../../apps/web/public/wam/profilter/descriptor.json", import.meta.url), "utf8"));
    const p = (n: string) => d.parameters.find((x: { name: string }) => x.name === n);
    expect(d.parameters.map((x: { name: string }) => x.name).sort()).toEqual(["character", "comb_polarity", "cutoff", "drive", "level", "mix", "morph", "reso", "slope", "spread", "stereo_mode", "type", "vowel", "vowel_a", "vowel_b"]);
    expect(p("cutoff")).toMatchObject({ unit: "Hz", curve: "log", min: 20, max: 20000 });
    expect(p("drive")).toMatchObject({ unit: "dB", min: 0, max: 24 });
    expect(p("level").unit).toBe("dB");
    expect(p("character")).toMatchObject({ min: 0, max: 1, step: 1 });
    expect(p("type")).toMatchObject({ min: 0, max: 7, step: 1 });
    expect(p("slope")).toMatchObject({ min: 0, max: 2, step: 1 });
    expect(p("spread")).toMatchObject({ min: -1, max: 1 });
  });
});

describe("Pro Filter pass-through", () => {
  it("mix 0 returns the input bit for bit, in both characters", () => {
    const x = noise(1);
    const dry = run(x, {}, { filter: false });
    for (const character of [0, 1]) {
      const wet = run(x, { character, mix: 0, reso: 0.9, drive: 12 });
      for (let c = 0; c < 2; c++) expect(pcm(wet[c]!)).toEqual(pcm(dry[c]!));
    }
  });
  it("a mix of 1 is audibly different, and drive 0 dB with the filter open does not change a quiet signal's level", () => {
    const x = tones([300, 900], 1, 0.1), dry = run(x, {}, { filter: false })[0]!;
    const open = run(x, { character: 0, type: 0, cutoff: 20000, reso: 0, slope: 0 })[0]!;
    expect(Math.abs(20 * Math.log10(rms(open, 12000, 40000) / rms(dry, 12000, 40000)))).toBeLessThan(0.5);
    const closed = run(x, { cutoff: 100 })[0]!;
    expect(rms(closed, 12000, 40000)).toBeLessThan(rms(dry, 12000, 40000) * 0.5);
  });
});

describe("Pro Filter safety", () => {
  for (const character of [0, 1]) for (const type of [0, 1, 2]) for (const slope of [0, 1]) {
    it(`reso 1, drive 24 dB, 10 s, cutoff cable at 1/16: finite and bounded (character ${character}, type ${type}, slope ${slope})`, () => {
      const frames = 10 * SR;
      const x = Float32Array.from({ length: frames }, (_, k) => (k % 24000 < 100 ? 0.5 : 0) + 0.2 * Math.sin((2 * Math.PI * 110 * k) / SR));
      const events: { frame: number; param: string; value: number }[] = [];
      for (let k = 0, f = 0; f < frames; k++, f = Math.round((k * 15 * SR) / 145)) events.push({ frame: f, param: "cutoff", value: [60, 18000, 400, 5000][k % 4]! * (1 + (k % 7) / 10) });
      const [l, r] = run(x, { character, type, slope, reso: 1, drive: 24, cutoff: 800 }, { frames, events });
      for (const ch of [l!, r!]) {
        for (let i = 0; i < ch.length; i += 997) if (!Number.isFinite(ch[i]!)) throw new Error("NaN or Infinity");
        expect(ch.every(Number.isFinite)).toBe(true);
        expect(peak(ch)).toBeLessThan(2.5);
        // No runaway: the last two seconds are no louder than the first stretch.
        expect(peak(ch, 8 * SR, 10 * SR)).toBeLessThan(peak(ch, SR, 4 * SR) * 1.5 + 0.05);
      }
    });
  }
  it("a loud input (full-scale) stays bounded and finite with full drive", () => {
    const x = noise(2, 1);
    for (const character of [0, 1]) {
      const [l] = run(x, { character, type: 1, reso: 0.8, drive: 24, level: 12 });
      expect(l!.every(Number.isFinite)).toBe(true);
      expect(peak(l!)).toBeLessThan(2 * 4.1);
    }
  });
});

describe("Pro Filter level", () => {
  for (const character of [0, 1]) for (const slope of [0, 1]) {
    it(`a high-pass swept 20 Hz to 2 kHz keeps the passband level (character ${character}, slope ${slope})`, () => {
      // Two tones far above the sweep's end are the "passband part".
      const sec = 4, x = tones([5000, 9000], sec, 0.1), frames = x.length;
      const events: { frame: number; param: string; value: number }[] = [];
      for (let f = 0; f < frames; f += 480) events.push({ frame: f, param: "cutoff", value: 20 * 100 ** (f / frames) });
      const dry = run(x, {}, { filter: false })[0]!;
      const wet = run(x, { character, type: 1, slope, reso: 0.4, cutoff: 20 }, { events })[0]!;
      let worst = 0;
      for (let w = 0; w < sec * 4; w++) {
        const a = Math.round(w * SR / 4), b = a + Math.round(SR / 4);
        worst = Math.max(worst, Math.abs(20 * Math.log10(rms(wet, a, b) / rms(dry, a, b))));
      }
      expect(worst).toBeLessThan(3);
    });
  }
  it("resonance compensation: a low-pass keeps its bass as reso rises (Ladder)", () => {
    const x = tones([80], 1, 0.1), dry = run(x, {}, { filter: false })[0]!;
    const lo = rms(run(x, { character: 1, type: 0, cutoff: 1500, reso: 0 })[0]!, 20000, 44000);
    const hi = rms(run(x, { character: 1, type: 0, cutoff: 1500, reso: 0.8 })[0]!, 20000, 44000);
    expect(20 * Math.log10(hi / lo)).toBeGreaterThan(-3);
    expect(20 * Math.log10(hi / rms(dry, 20000, 44000))).toBeGreaterThan(-4);
  });
});

/** The filter's response measured from an impulse, at `hz`, in dB relative to the dry impulse. */
function measured(character: number, state: Record<string, number>, freqs: number[]) {
  const N = 32768, imp = new Float32Array(N); imp[2000] = 0.01;
  const wet = run(imp, { character, ...state }, { frames: N })[0]!, dry = run(imp, {}, { filter: false })[0]!;
  const dft = (x: Float32Array, f: number) => { let re = 0, im = 0; for (let n = 0; n < N; n++) { const a = (2 * Math.PI * f * n) / SR; re += x[n]! * Math.cos(a); im -= x[n]! * Math.sin(a); } return Math.hypot(re, im); };
  return freqs.map((f) => 20 * Math.log10(dft(wet, f) / dft(dry, f)));
}
describe("Pro Filter curve equals the impulse response", () => {
  const freqs = Array.from({ length: 28 }, (_, i) => 40 * 1.25 ** i).filter((f) => f < 19000);
  for (const type of [0, 1, 2, 3, 4]) for (const slope of [0, 1]) {
    it(`Clean type ${type} slope ${slope}: within 0.5 dB`, () => {
      const state = { type, slope, cutoff: 1500, reso: 0.35 };
      const m = measured(0, state, freqs);
      freqs.forEach((f, i) => { const model = response({ character: 0, ...state }, f, SR); if (model < -90) return; expect(Math.abs(m[i]! - model), `${f.toFixed(0)} Hz: ${m[i]!.toFixed(2)} vs ${model.toFixed(2)}`).toBeLessThan(0.5); });
    });
  }
  for (const type of [0, 1, 2]) for (const slope of [0, 1]) {
    it(`Ladder type ${type} slope ${slope}: within 1 dB at low drive`, () => {
      const state = { type, slope, cutoff: 1500, reso: 0.35 };
      const m = measured(1, state, freqs);
      freqs.forEach((f, i) => { const model = response({ character: 1, ...state }, f, SR); if (model < -90) return; expect(Math.abs(m[i]! - model), `${f.toFixed(0)} Hz: ${m[i]!.toFixed(2)} vs ${model.toFixed(2)}`).toBeLessThan(1); });
    });
  }
  it("spread pulls the two channels' cutoffs apart; the model follows each channel", () => {
    const state = { cutoff: 1000, spread: 1, reso: 0.2, slope: 0, type: 0 };
    const N = 32768, imp = new Float32Array(N); imp[2000] = 0.01;
    const [l, r] = run(imp, { character: 0, ...state }, { frames: N });
    const dft = (x: Float32Array, f: number) => { let re = 0, im = 0; for (let n = 0; n < N; n++) { const a = (2 * Math.PI * f * n) / SR; re += x[n]! * Math.cos(a); im -= x[n]! * Math.sin(a); } return Math.hypot(re, im); };
    const dry = run(imp, {}, { filter: false })[0]!;
    for (const [ch, out] of [[0, l!], [1, r!]] as const) {
      const db = 20 * Math.log10(dft(out, 1000) / dft(dry, 1000)), model = response({ character: 0, ...state }, 1000, SR, ch);
      expect(Math.abs(db - model)).toBeLessThan(0.5);
    }
    expect(response({ character: 0, ...state }, 1000, SR, 1)).toBeGreaterThan(response({ character: 0, ...state }, 1000, SR, 0) + 3);
    const eq = run(tones([3000], 0.5), { cutoff: 1000, spread: 0 });
    expect(pcm(eq[0]!)).toEqual(pcm(eq[1]!));
  });
  it("transfer is mix-aware: mix 0 is exactly 1", () => {
    const h = transfer({ mix: 0, cutoff: 500 }, 700, SR);
    expect(h[0]).toBe(1); expect(h[1]).toBe(0);
  });
});

describe("Pro Filter determinism and click-free switching", () => {
  it("renders identically in any chunk size, with parameter events, in both characters", () => {
    const x = noise(2, 0.2);
    const events = [{ frame: 317, param: "cutoff", value: 300 }, { frame: 20000, param: "reso", value: 0.9 }, { frame: 30001, param: "type", value: 2 }, { frame: 50000, param: "character", value: 1 }];
    const ref = run(x, { reso: 0.5, drive: 6, spread: 0.3 }, { events, chunk: 128 });
    for (const chunk of [64, 100, 512, 1000]) {
      const o = run(x, { reso: 0.5, drive: 6, spread: 0.3 }, { events, chunk });
      for (let c = 0; c < 2; c++) expect(pcm(o[c]!)).toEqual(pcm(ref[c]!));
    }
  }, 60000);
  it("a switch of character, type or slope has no step beyond the signal's own steepness", () => {
    const x = tones([200, 700], 2, 0.15);
    const base = run(x, { cutoff: 2000, reso: 0.3 })[0]!;
    const maxStep = (y: Float32Array, a: number, b: number) => { let m = 0; for (let i = a + 1; i < b; i++) m = Math.max(m, Math.abs(y[i]! - y[i - 1]!)); return m; };
    const quiet = maxStep(base, 20000, 90000);
    for (const [param, value] of [["character", 1], ["type", 1], ["type", 2], ["slope", 0]] as const) {
      const y = run(x, { cutoff: 2000, reso: 0.3 }, { events: [{ frame: 48000, param, value }] })[0]!;
      expect(maxStep(y, 46000, 52000), `${param} -> ${value}`).toBeLessThan(quiet * 2.5 + 0.01);
      expect(y.every(Number.isFinite)).toBe(true);
    }
  });
});

// ---- the song graph: live chunks and the offline file are bit-identical ----
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
function song(params: Record<string, number>, bypass = false) {
  return Song.parse({
    schemaVersion: 1, id: "pf", title: "Pro Filter contract", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "melody", name: "Test", kind: "instrument", volDb: -12,
      instrument: { nodes: [node("inst", "psybass", { sustain: 1, env_amount: 0, cutoff: 6000 })] },
      inserts: { nodes: [{ ...node("pf", "profilter", params), bypass }] } }],
    patterns: [{ id: "notes", kind: "midi", name: "Notes", lengthBeats: 4, notes: { melody: [{ id: "n", pitch: 48, start: 0, duration: 3.5, velocity: 0.7 }] } }],
    lanes: [{ id: "lane", blocks: [{ id: "block", pattern: "notes", start: 0, length: 4 }] }],
    master: { volDb: 0 },
  });
}
function play(s: Song, chunk: number, events: EngineEvent[] = []) {
  const c = compileSong(s, installedModules(), { quality: "hq" });
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  core.setBayClock(0); core.push(songEvents(s, c, 0, 4, SR)); core.push(events);
  const out = [new Float32Array(SR * 2), new Float32Array(SR * 2)];
  for (let at = 0; at < SR * 2; at += chunk) core.render(at, Math.min(chunk, SR * 2 - at), out, at);
  return out;
}
describe("Pro Filter in the song graph", () => {
  it("renders bit-identically in playback chunks and the offline float WAV", () => {
    const s = song({ character: 1, type: 0, cutoff: 700, reso: 0.7, drive: 6 }), ref = play(s, 128);
    expect(ref[0]!.some((v) => v !== 0)).toBe(true);
    for (const chunk of [64, 100, 512, 1000]) { const o = play(s, chunk); for (let c = 0; c < 2; c++) expect(pcm(o[c]!)).toEqual(pcm(ref[c]!)); }
    const file = path.join(tmp, "offline.wav");
    renderSongToFile(s, file, { format: "f32", to: 4, tailSeconds: 0 });
    const off = decodeWav(new Uint8Array(fs.readFileSync(file)));
    for (let c = 0; c < 2; c++) expect(pcm(off.channels[c]!)).toEqual(pcm(ref[c]!));
  }, 60000);
  it("mix 0 and a bypassed insert both equal the dry song bit for bit", () => {
    const dry = play(song({ mix: 0 }, false), 128), byp = play(song({ cutoff: 300, reso: 0.9 }, true), 128);
    for (let c = 0; c < 2; c++) expect(pcm(dry[c]!)).toEqual(pcm(byp[c]!));
  });
  it("a cutoff event applies on its exact frame", () => {
    const events: EngineEvent[] = [{ frame: 317, key: "melody/pf", param: "cutoff", value: 200 }];
    const base = play(song({ cutoff: 8000 }), 128), ev = play(song({ cutoff: 8000 }), 64, events);
    expect(pcm(ev[0]!.subarray(0, 317))).toEqual(pcm(base[0]!.subarray(0, 317)));
    expect(pcm(ev[0]!.subarray(317))).not.toEqual(pcm(base[0]!.subarray(317)));
    expect(pcm(play(song({ cutoff: 8000 }), 1000, events)[0]!)).toEqual(pcm(ev[0]!));
  });
  void STEP;
});
