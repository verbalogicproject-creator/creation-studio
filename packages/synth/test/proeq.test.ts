// Host contracts for the generated Pro EQ. Never pin CPU or measured levels.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EngineCore, Song, compileSong, decodeWav, encodeWav, songEvents, type EngineEvent } from "../src/index.ts";
import { exportSong, installedModules, loadModules, renderSongToFile } from "../src/node/index.ts";
// @ts-expect-error shared standalone generator is JavaScript
import { source } from "../../../tools/proeq/scripts/faust-source.mjs";

const SR = 48000, FRAMES = SR * 2;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "proeq-contract-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
function song(active = true, bypass = false) {
  return Song.parse({
    schemaVersion: 1, id: "eq", title: "EQ contract", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "melody", name: "Test", kind: "instrument", volDb: -12,
      instrument: { nodes: [node("inst", "psybass", { sustain: 1, env_amount: 0, cutoff: 6000 })] },
      inserts: { nodes: [{ ...node("eq", "proeq", active ? { b1_on: 1, b1_gain: 6, b1_freq: 1000 } : {}), bypass }] } }],
    patterns: [{ id: "notes", kind: "midi", name: "Notes", lengthBeats: 4, notes: { melody: [{ id: "n", pitch: 48, start: 0, duration: 3.5, velocity: .7 }] } }],
    lanes: [{ id: "lane", blocks: [{ id: "block", pattern: "notes", start: 0, length: 4 }] }],
    master: { volDb: 0 },
  });
}
function coreFor(s: Song, outputGuard = false) {
  const c = compileSong(s, installedModules(), { quality: "hq", outputGuard });
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  core.setBayClock(0);
  core.push(songEvents(s, c, 0, 4, SR));
  return Object.assign(core, { latency: c.latency });
}
/** Playback through the always-on output guard, trimmed by its latency: what an export writes (pre-G06 wave: export = what you hear). */
function playGuarded(s: Song) {
  const core = coreFor(s, true), lat = core.latency;
  const out = [new Float32Array(FRAMES + lat), new Float32Array(FRAMES + lat)];
  for (let at = 0; at < FRAMES + lat; at += 128) core.render(at, Math.min(128, FRAMES + lat - at), out, at);
  return out.map((ch) => ch.subarray(lat, lat + FRAMES));
}
function play(s: Song, chunk: number, events: EngineEvent[] = []) {
  const core = coreFor(s); core.push(events);
  const out = [new Float32Array(FRAMES), new Float32Array(FRAMES)];
  for (let at = 0; at < FRAMES; at += chunk) core.render(at, Math.min(chunk, FRAMES - at), out, at);
  return out;
}
const pcm = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

describe("Pro EQ DAW registration", () => {
  it("is generated from the same equation source, with 59 ports and band labels", () => {
    expect(fs.readFileSync(new URL("../../synth-dsp/dsp/proeq.dsp", import.meta.url), "utf8")).toBe(source({ host: true }));
    const facts = installedModules().get("proeq")!;
    expect(facts.inputs).toBe(2);
    expect(facts.params).toHaveLength(59);
    const descriptor = JSON.parse(fs.readFileSync(new URL("../../../apps/web/public/wam/proeq/descriptor.json", import.meta.url), "utf8"));
    const p = (name: string) => descriptor.parameters.find((p: { name: string }) => p.name === name);
    expect(p("b3_freq")).toMatchObject({ unit: "Hz", curve: "log", label: "Band 3 · Freq" });
    expect(p("b3_gain").unit).toBe("dB");
    expect(p("b3_q").curve).toBe("log");
    expect(p("b3_on")).toMatchObject({ min: 0, max: 1, step: 1 });
    expect(p("b3_slope").max).toBe(1);
    expect(p("b8_slope").max).toBe(5);
    expect(descriptor.cpu.per).toBe("instance");
    expect(descriptor.cpu.method).toContain("EngineCore");
    expect(fs.readFileSync(new URL("../../../apps/web/public/wam/proeq/THIRD_PARTY.md", import.meta.url), "utf8")).toContain("Copyright (c) 2021 Geraint Luff");
  });
  it("renders bit-identically in playback chunks and the offline float WAV", () => {
    const s = song(), ref = play(s, 128);
    expect(ref[0]!.some(x => x !== 0)).toBe(true);
    for (const chunk of [64, 100, 512, 1000]) {
      const out = play(s, chunk);
      for (let c = 0; c < 2; c++) expect(pcm(out[c]!)).toEqual(pcm(ref[c]!));
    }
    const file = path.join(tmp, "offline.wav");
    renderSongToFile(s, file, { format: "f32", to: 4, tailSeconds: 0 });
    const offline = decodeWav(new Uint8Array(fs.readFileSync(file))), guarded = playGuarded(s);
    for (let c = 0; c < 2; c++) expect(pcm(offline.channels[c]!)).toEqual(pcm(guarded[c]!));
  });
  it("neutral preserves the input bit for bit through the song graph", () => {
    const neutral = play(song(false), 128), dry = play(song(false, true), 128);
    for (let c = 0; c < 2; c++) expect(pcm(neutral[c]!)).toEqual(pcm(dry[c]!));
  });
  it("a parameter event applies on its exact frame and is chunk independent", () => {
    const events: EngineEvent[] = [{ frame: 317, key: "melody/eq", param: "b1_gain", value: -12 }];
    const core = coreFor(song()); core.push(events);
    const out = [new Float32Array(318), new Float32Array(318)];
    core.render(0, 317, out);
    expect(core.readParam("melody/eq", "b1_gain")).toBe(6);
    core.render(317, 1, out, 317);
    expect(core.readParam("melody/eq", "b1_gain")).toBe(-12);
    const baseline = play(song(), 128), ref = play(song(), 64, events);
    expect(pcm(ref[0]!.subarray(0, 317))).toEqual(pcm(baseline[0]!.subarray(0, 317)));
    expect(pcm(ref[0]!.subarray(317))).not.toEqual(pcm(baseline[0]!.subarray(317)));
    for (const chunk of [100, 128, 512, 1000]) expect(pcm(play(song(), chunk, events)[0]!)).toEqual(pcm(ref[0]!));
  });
});

// A stable two-tone source isolates the EQ from an instrument's moving envelope/filter.
// Both frequencies complete whole cycles in the sample; the note holds throughout.
const sweepTones = Float32Array.from({ length: SR * 4 }, (_, i) =>
  0.05 * (Math.sin(2 * Math.PI * 300 * i / SR) + Math.sin(2 * Math.PI * 6000 * i / SR)));
const sweepWav = encodeWav([sweepTones, sweepTones], SR, { format: "f32" });
function sweepSong() {
  return Song.parse({
    schemaVersion: 1, id: "eq-sweep", title: "Pro EQ block sweep", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "melody", name: "Test tones", kind: "instrument", volDb: -12,
      instrument: { nodes: [{ ...node("inst", "samplesynth", { sync: 0, sustain: 1, cutoff: 20000, env_amount: 0 }), state: {
        params: { sync: 0, sustain: 1, cutoff: 20000, env_amount: 0 }, data: { sample: { id: "test-tones" }, root: 60 },
      } }] },
      inserts: { nodes: [node("eq", "proeq", { b1_on: 1, b1_type: 3, b1_slope: 1, b1_freq: 400, b1_q: Math.SQRT1_2 })] } }],
    patterns: [
      { id: "notes", kind: "midi", name: "Test tones", lengthBeats: 6, notes: { melody: [{ id: "n", pitch: 60, start: 0, duration: 6, velocity: 1 }] } },
      { id: "automation", kind: "automation", name: "Filter sweep", lengthBeats: 4, shape: "sweep" },
    ],
    lanes: [ { id: "notes-lane", blocks: [{ id: "notes-block", pattern: "notes", start: 0, length: 6 }] },
      { id: "automation-lane", blocks: [{ id: "sweep-block", pattern: "automation", start: 0.5, length: 4 }] } ],
    shapes: [{ id: "sweep", lengthBeats: 4, clock: { kind: "blocks" }, layers: [{ id: "freq", points: [{ beat: 0, value: 0 }, { beat: 4, value: 1 }] }] }],
    connections: [{ id: "freq-cable", source: { kind: "shape", ref: "sweep", layer: "freq", axis: "y" },
      target: { kind: "insert", owner: "melody", node: "eq", param: "b1_freq" }, min: 400, max: 16000, curve: "exponential", mode: "set" }],
  });
}
function sweepCore(s: Song) {
  const c = compileSong(s, installedModules(), { quality: "hq" });
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples: { "test-tones": decodeWav(sweepWav) } }, SR);
  core.setBayClock(0);
  core.push(songEvents(s, c, 0, 6, SR));
  return core;
}
/** Independent Hann-windowed Fourier energy at each known source frequency. */
function toneEnergy(x: Float32Array, frequency: number, from: number, seconds = 0.15) {
  const start = Math.round(from * SR), count = Math.round(seconds * SR);
  let re = 0, im = 0;
  for (let i = 0; i < count; i++) {
    const value = x[start + i]! * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (count - 1)));
    const phase = 2 * Math.PI * frequency * i / SR;
    re += value * Math.cos(phase); im += value * Math.sin(phase);
  }
  return re * re + im * im;
}
const spectralRatio = (x: Float32Array, from: number) => toneEnergy(x, 6000, from) / toneEnergy(x, 300, from);

describe("Pro EQ cabled automation in the real export", () => {
  it("exports an audible low-pass sweep from a painted modulation block and releases to base outside it", async () => {
    const s = sweepSong();
    const exported = await exportSong(s, { outDir: path.join(tmp, "block-sweep"), name: "sweep", wav: true, to: 6, tailSeconds: 0,
      resolveSample: (id) => id === "test-tones" ? sweepWav : undefined });
    const file = exported.files.find((f) => f.kind === "wav")!;
    const output = decodeWav(new Uint8Array(fs.readFileSync(file.file))).channels[0]!;
    // Early/late windows within the block use identical source tones. Only the cabled EQ changes.
    const early = spectralRatio(output, 0.45), late = spectralRatio(output, 1.9), released = spectralRatio(output, 2.55);
    expect(late).toBeGreaterThan(early * 10);
    expect(late).toBeGreaterThan(released * 10);
    const core = sweepCore(s), out = [new Float32Array(SR * 3), new Float32Array(SR * 3)];
    core.render(0, SR * 3, out);
    expect(core.appliedValue("melody/eq", "b1_freq")).toBeCloseTo(400, 4);
  });
  it("switches type under the frequency cable without a sample step and independently of chunk size", () => {
    const s = sweepSong();
    const changes: EngineEvent[] = [3, 4, 5, 0, 1, 2].map((value, i) => ({ frame: 30001 + i * 10003, key: "melody/eq", param: "b1_type", value }));
    const render = (chunk: number, events: EngineEvent[]) => {
      const core = sweepCore(s); core.push(events);
      const out = [new Float32Array(FRAMES), new Float32Array(FRAMES)];
      for (let at = 0; at < FRAMES; at += chunk) core.render(at, Math.min(chunk, FRAMES - at), out, at);
      return out;
    };
    const ref = render(128, changes), unchanged = render(128, []);
    expect(pcm(ref[0]!.subarray(0, changes[0]!.frame))).toEqual(pcm(unchanged[0]!.subarray(0, changes[0]!.frame)));
    expect(pcm(ref[0]!)).not.toEqual(pcm(unchanged[0]!));
    for (const chunk of [64, 100, 512, 1000]) {
      const out = render(chunk, changes);
      for (let c = 0; c < 2; c++) expect(pcm(out[c]!)).toEqual(pcm(ref[c]!));
    }
    const dry = Song.parse({ ...s, channels: s.channels.map((c) => ({ ...c, inserts: { ...c.inserts, nodes: c.inserts.nodes.map((n) => ({ ...n, bypass: true })) } })) });
    const dryCore = sweepCore(dry), dryOut = [new Float32Array(FRAMES), new Float32Array(FRAMES)];
    dryCore.render(0, FRAMES, dryOut);
    const maxStep = (x: Float32Array, a: number, b: number) => {
      let max = 0;
      for (let i = a + 1; i < b; i++) max = Math.max(max, Math.abs(x[i]! - x[i - 1]!));
      return max;
    };
    const naturalStep = maxStep(dryOut[0]!, 20000, 90000);
    expect(naturalStep).toBeGreaterThan(0);
    for (const e of changes) {
      // A discontinuous coefficient swap would produce an extra edge beyond the source's slope.
      expect(maxStep(ref[0]!, e.frame - 1, e.frame + 2)).toBeLessThan(naturalStep * 1.2);
      expect(maxStep(ref[0]!, e.frame - 32, e.frame + 1200)).toBeLessThan(naturalStep * 2);
    }
    expect(ref.every((x) => x.every(Number.isFinite))).toBe(true);
  });
});
