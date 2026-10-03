// Host contracts for the generated Pro EQ. Never pin CPU or measured levels.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EngineCore, Song, compileSong, decodeWav, songEvents, type EngineEvent } from "../src/index.ts";
import { installedModules, loadModules, renderSongToFile } from "../src/node/index.ts";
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
function coreFor(s: Song) {
  const c = compileSong(s, installedModules(), { quality: "hq" });
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  core.setBayClock(0);
  core.push(songEvents(s, c, 0, 4, SR));
  return core;
}
function play(s: Song, chunk: number, events: EngineEvent[] = []) {
  const core = coreFor(s); core.push(events);
  const out = [new Float32Array(FRAMES), new Float32Array(FRAMES)];
  for (let at = 0; at < FRAMES; at += chunk) core.render(at, Math.min(chunk, FRAMES - at), out, at);
  return out;
}
const pcm = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

describe("Pro EQ DAW registration", () => {
  it("is generated from the same equation source, with 58 ports and band labels", () => {
    expect(fs.readFileSync(new URL("../../synth-dsp/dsp/proeq.dsp", import.meta.url), "utf8")).toBe(source({ host: true }));
    const facts = installedModules().get("proeq")!;
    expect(facts.inputs).toBe(2);
    expect(facts.params).toHaveLength(58);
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
    const offline = decodeWav(new Uint8Array(fs.readFileSync(file)));
    for (let c = 0; c < 2; c++) expect(pcm(offline.channels[c]!)).toEqual(pcm(ref[c]!));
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
