import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioPlayer, EngineCore, Song, RenderAhead, createShared, views, encodeWav, type AudioPlay, type Program } from "../src/index.ts";
import { Stretcher, giveStretcher, takeStretcher, warmStretchers } from "../src/engine/stretch.ts";
import { installedModules, loadModules } from "../src/node/faust.ts";
import { renderSongToFile } from "../src/node/render.ts";

const sr = 48000;
const samples = { take: { rate: sr, channels: [new Float32Array(sr)] } };
const play = (i: number): AudioPlay => ({ id: `block${i}@0:0`, asset: "take", startFrame: 0, endFrame: sr,
  src0: 0, rate: 1.25, srcIn: 0, loop: false, fadeIn: true, fadeOut: true, stretch: { semitones: 3 } });
const program: Program = { modules: {}, samples, buffers: 20, output: 0,
  units: Array.from({ length: 20 }, (_, i) => ({ kind: "audio", key: `audio${i}`, out: i, stretch: "rate" })) };
const start = (core: EngineCore) => {
  core.push(Array.from({ length: 20 }, (_, i) => ({ frame: 0, key: `audio${i}`, audio: play(i) })));
  core.render(0, 128, [new Float32Array(128), new Float32Array(128)]);
};
afterEach(() => vi.restoreAllMocks());

describe("stretch guard", () => {
  it("offline stretches all 20 overlapping blocks with the requested tempo ratio and pitch, even beside a full live pool", () => {
    const held = Array.from({ length: 16 }, () => takeStretcher(sr)!);
    const core = new EngineCore(program, sr, { offline: true });
    const starts = vi.spyOn(Stretcher.prototype, "start");
    const blocks = vi.spyOn(Stretcher.prototype, "block");
    try {
      start(core);
      expect(starts).toHaveBeenCalledTimes(20);
      expect(new Set(blocks.mock.instances).size).toBe(20); // every voice reads stretched output, never tape
      for (const args of starts.mock.calls) { expect(args[4]).toBe(1.25); expect(args[5]).toBe(3); }
      expect(core.stretchFallbacks).toEqual([]);
      expect(takeStretcher(sr)).toBeUndefined(); // export did not enlarge the live allowance
    } finally { core.releaseAudio(); held.forEach(giveStretcher); }
  });

  it("live stretches 16 and reports exactly four capacity fallbacks across audio channels, then clears", () => {
    warmStretchers(sr, 4);
    const core = new EngineCore(program, sr);
    const starts = vi.spyOn(Stretcher.prototype, "start");
    try {
      start(core);
      expect(starts).toHaveBeenCalledTimes(16);
      expect(core.stretchFallbacks).toEqual([16, 17, 18, 19].map((i) => ({ id: play(i).id, blockId: `block${i}`, reason: "capacity" })));
      core.render(sr, 128, [new Float32Array(128), new Float32Array(128)]);
      expect(core.stretchFallbacks).toEqual([]);
    } finally { core.releaseAudio(); }
  });

  it("unavailable stretching fails offline with the block named and reports unavailable live", () => {
    vi.spyOn(Stretcher, "create").mockReturnValue(undefined);
    const off = new AudioPlayer(samples, 44101, { offline: true });
    const live = new AudioPlayer(samples, 44101);
    expect(() => off.play(play(7), 0)).toThrow(/block "block7".*unavailable/);
    expect(off.activeVoices).toBe(0);
    live.play(play(7), 0);
    expect(live.stretchFallbacks).toEqual([{ id: play(7).id, blockId: "block7", reason: "unavailable" }]);
    live.reconcile([play(7)], 128);
    expect(live.activeVoices).toBe(1); // substitution preserves the requested placement's identity
    live.panic();
    expect(live.stretchFallbacks).toEqual([]);
  });

  it("render-ahead publishes block and pattern ids and returns its live capacity on a seek", () => {
    const song = Song.parse({ schemaVersion: 1, id: "live-guard", title: "Guard", created: "x", updated: "x",
      tempo: [{ beat: 0, bpm: 120 }], channels: [{ id: "audio", name: "Audio", kind: "audio" }],
      patterns: [{ id: "pattern", kind: "audio", name: "Take", channel: "audio", lengthBeats: 2,
        asset: { id: "take", provider: "test" }, stretch: { sourceBpm: 96, mode: "stretch", semitones: 0 } }],
      lanes: [{ id: "lane", blocks: Array.from({ length: 20 }, (_, i) => ({ id: `block${i}`, pattern: "pattern", start: 0, length: 2 })) }] });
    const infos = installedModules();
    const host = new RenderAhead(views(createShared(32768)), { song, samples, sampleRate: sr, infos, modules: loadModules(infos.keys()) });
    try {
      host.step();
      expect(host.stretchFallbacks.count).toBe(4);
      expect(host.stretchFallbacks.latest.map((f) => [f.blockId, f.patternId, f.reason])).toEqual(
        [16, 17, 18, 19].map((i) => [`block${i}`, "pattern", "capacity"]));
      host.seek(0); // discards the old engine and its pool leases
      host.step();
      expect(host.stretchFallbacks.count).toBe(4);
      host.seek(4);
      expect(host.stretchFallbacks).toEqual({ count: 0, latest: [] });
    } finally { host.seek(4); }
  });

  it("the actual file renderer rejects an unavailable library rather than successfully exporting tape", () => {
    vi.spyOn(Stretcher, "create").mockReturnValue(undefined);
    const song = Song.parse({ schemaVersion: 1, id: "guard", title: "Guard", created: "x", updated: "x",
      tempo: [{ beat: 0, bpm: 120 }], channels: [{ id: "audio", name: "Audio", kind: "audio" }],
      patterns: [{ id: "pattern", kind: "audio", name: "Take", channel: "audio", lengthBeats: 2,
        asset: { id: "take", provider: "test" }, stretch: { sourceBpm: 96, mode: "stretch", semitones: 0 } }],
      lanes: [{ id: "lane", blocks: [{ id: "named-block", pattern: "pattern", start: 0, length: 2 }] }] });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stretch-guard-"));
    try {
      expect(() => renderSongToFile(song, path.join(dir, "out.wav"), {
        tailSeconds: 0, resolveSample: () => Buffer.from(encodeWav(samples.take.channels, sr)),
      })).toThrow(/named-block.*unavailable/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
