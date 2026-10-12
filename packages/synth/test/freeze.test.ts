import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { channelFreezeHash, freezeStatus, frozenState, type FreezeChannel } from "../src/freeze.ts";
import { sha256 } from "../src/hash.ts";
import { compileSong, sampleAssets, structureKey } from "../src/engine/compile.ts";
import { EngineCore } from "../src/engine/core.ts";
import { frozenEvents, songEvents } from "../src/engine/events.ts";
import { liveSong } from "../src/engine/live.ts";
import { decodeWav } from "../src/engine/sampler.ts";
import { RenderAhead } from "../src/host/render-ahead.ts";
import { createShared, views } from "../src/host/ring.ts";
import { installedModules, loadModules } from "../src/node/faust.ts";
import { freezeChannelToAsset, freezeRenderSong } from "../src/node/freeze.ts";
import { renderSongToFile } from "../src/node/render.ts";
import { mediaOf, remapAssets } from "../src/project.ts";
import { Song } from "../src/schema/song.ts";
import type { Asset, NewAsset } from "@creation-studio/core";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "freeze-contract-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const patch = (module: string) => ({ nodes: [{ id: ["eq3", "room", "limiter"].includes(module) ? module : "i", module: { id: module, version: "0.1.0" } }] });
function fixture() {
  return Song.parse({ schemaVersion: 1, id: "freeze-test", title: "Freeze", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "lead", name: "Lead", kind: "instrument", instrument: patch("litesynth"), inserts: patch("eq3"), volDb: -9, pan: 0.4,
      sends: [{ bus: "verb", levelDb: 0 }], duckFrom: { channel: "other" } },
    { id: "other", name: "Loud", kind: "instrument", instrument: patch("kick"), volDb: 12 }],
    buses: [{ id: "verb", name: "Return", kind: "return", inserts: patch("room") }],
    master: { inserts: patch("limiter"), volDb: -12 },
    patterns: [{ id: "p", name: "Notes", kind: "midi", lengthBeats: 4, notes: {
      lead: [{ id: "n", start: 0, duration: 2, pitch: 60, velocity: 0.8 }], other: [{ id: "k", start: 0, duration: 1, pitch: 36, velocity: 1 }],
    } }], lanes: [{ id: "lane", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }],
  });
}
function frozenFixture() {
  const s = fixture();
  (s.channels[0] as FreezeChannel).frozen = { asset: { id: "frozen-audio", provider: "local-synth", sensitive: false, retention: "keep" },
    hash: channelFreezeHash(s, "lead"), endBeat: 4, seconds: 4 };
  return s;
}

describe("track freeze adapter (local channel.frozen fixtures)", () => {
  it("uses the same SHA-256 as Node, including unicode and padding boundaries", () => {
    for (const s of ["", "abc", "🎵".repeat(45), "a".repeat(55), "b".repeat(56), "c".repeat(64), "d".repeat(130)]) expect(sha256(s)).toBe(createHash("sha256").update(s).digest("hex"));
  });
  it("captures only the target's instrument/inserts, without the other loud channel, return wet, strip or master", () => {
    const s = fixture(), isolated = structuredClone(s);
    isolated.channels[1]!.mute = true;
    const a = renderSongToFile(freezeRenderSong(s, "lead"), path.join(dir, "a.wav"), { channel: "lead", tailSeconds: 0 });
    const b = renderSongToFile(freezeRenderSong(isolated, "lead"), path.join(dir, "b.wav"), { channel: "lead", tailSeconds: 0 });
    expect(fs.readFileSync(a.file)).toEqual(fs.readFileSync(b.file));
    const dry = structuredClone(s); dry.channels[0]!.volDb = 12; dry.channels[0]!.pan = -1; dry.channels[0]!.sends = []; dry.channels[0]!.duckFrom = undefined;
    dry.master.volDb = 12; dry.master.inserts.nodes[0]!.bypass = true;
    const c = renderSongToFile(freezeRenderSong(dry, "lead"), path.join(dir, "c.wav"), { channel: "lead", tailSeconds: 0 });
    expect(fs.readFileSync(a.file)).toEqual(fs.readFileSync(c.file));
    expect(a.peakDb).toBeGreaterThan(-Infinity);
    const bytes = fs.readFileSync(a.file), audio = decodeWav(bytes);
    expect(audio.rate).toBe(48000); expect(audio.channels).toHaveLength(2);
    expect(bytes.readUInt16LE(20)).toBe(3); // IEEE float WAV
    expect(a.seconds).toBe(2);
  });
  it("ingests an asset with revision, patch/notes hash and render provenance; job progress follows chunks", async () => {
    const s = fixture(), progress: number[] = [];
    const ingest = vi.fn(async (input: NewAsset) => ({ id: "freeze-asset", meta: { ...input.meta, contentHash: "a".repeat(64), licence: input.licence } }) as Asset);
    const f = await freezeChannelToAsset(s, path.join(dir, "asset"), { channel: "lead", onProgress: (p) => progress.push(p) }, ingest);
    expect(ingest).toHaveBeenCalledOnce();
    expect(ingest.mock.calls[0]![0]).toMatchObject({ source: "render", kind: "derived", cost: 0, ext: "wav", mime: "audio/wav",
      meta: { kind: "freeze", song: s.id, channel: "lead", songRevision: s.revision, hash: channelFreezeHash(s, "lead") } });
    expect(f.asset).toMatchObject({ id: "freeze-asset", provider: "local-synth" });
    expect(progress.length).toBeGreaterThan(3); expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });
  it("a note or patch edit makes the hash stale; fader, pan, sends and duck stay live", () => {
    const s = frozenFixture(), mix = structuredClone(s); mix.channels[0]!.volDb = 2; mix.channels[0]!.pan = -0.3; mix.channels[0]!.sends = [];
    expect(freezeStatus(mix, "lead")).toBe("frozen");
    const notes = structuredClone(s), p = notes.patterns[0]!;
    if (p.kind === "midi") p.notes.lead![0]!.pitch++;
    expect(freezeStatus(notes, "lead")).toBe("stale");
    const patchEdit = structuredClone(s); patchEdit.channels[0]!.instrument!.nodes[0]!.state.params.cutoff = 200;
    expect(freezeStatus(patchEdit, "lead")).toBe("stale");
    const time = structuredClone(s); time.tempo[0]!.bpm = 140;
    expect(freezeStatus(time, "lead")).toBe("stale");
  });
  it("compiles an audio replacement without the instrument or inserts and restores live units when stale", () => {
    const s = frozenFixture(), infos = installedModules(), c = compileSong(s, infos);
    expect(c.channels.lead).toMatchObject({ audio: "lead/freeze", strip: "lead/strip" });
    expect(c.channels.lead!.instrument).toBeUndefined();
    expect(c.program.units.filter((u) => "key" in u && u.key.startsWith("lead/")).map((u) => u.kind)).toEqual(["audio", "strip", "strip"]);
    expect(songEvents(s, c, 0, 4, 48000).some((e) => e.midi && e.key.startsWith("lead/"))).toBe(false);
    expect(liveSong(s, "lead")).toBeUndefined();
    const stale = structuredClone(s); stale.channels[0]!.instrument!.nodes[0]!.state.params.cutoff = 200;
    expect(compileSong(stale, infos).channels.lead!.instrument).toBe("lead/i");
  });
  it("invalidates a freeze when an automation block moves", () => {
    const input = fixture();
    const s = Song.parse({ ...input, shapes: [{ id: "motion", clock: { kind: "blocks" } }],
      patterns: [...input.patterns, { id: "auto", kind: "automation", name: "Motion", lengthBeats: 4, shape: "motion" }],
      lanes: [...input.lanes, { id: "auto-lane", blocks: [{ id: "auto-block", pattern: "auto", start: 0, length: 2 }] }],
    });
    const changed = structuredClone(s); changed.lanes[1]!.blocks[0]!.start = 1;
    expect(channelFreezeHash(changed, "lead")).not.toBe(channelFreezeHash(s, "lead"));
  });
  it("includes the frozen asset in playback and project media, and remaps it on import", () => {
    const s = frozenFixture(); expect(sampleAssets(s)).toContain("frozen-audio");
    expect(mediaOf(s).map((m) => m.id)).toContain("frozen-audio");
    expect(frozenState(remapAssets(s, new Map([["frozen-audio", "imported"]])).channels[0])?.asset.id).toBe("imported");
  });
  it("seeks into the recording, reuses window identities, and wraps in sync with the transport", () => {
    const s = frozenFixture(), c = compileSong(s, installedModules());
    const a = frozenEvents(s, c, 0, 1, 48000)[0]!, b = frozenEvents(s, c, 1, 2, 48000)[0]!;
    expect(a.audio!.id).toBe(b.audio!.id); expect(b.audio!.startFrame).toBe(0); expect(b.frame).toBe(24000);
    const loop = { ...s, loop: { enabled: true, start: 1, end: 3 } }, lc = compileSong(loop, installedModules());
    const wrap = frozenEvents(loop, lc, 3, 4, 48000)[0]!;
    expect(wrap.audio).toMatchObject({ src0: 0.5, rate: 1, startFrame: 72000 });
  });
  it("mix edits reconcile the frozen voice and the host reports a missing freeze asset", () => {
    const s = frozenFixture(), infos = installedModules(), c = compileSong(s, infos);
    const samples = { "frozen-audio": { rate: 48000, channels: [new Float32Array(192000).fill(0.1)] } };
    const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples }, 48000);
    core.push(songEvents(s, c, 0, 4, 48000));
    const out = [new Float32Array(128), new Float32Array(128)]; core.render(0, 128, out);
    const mix = structuredClone(s); mix.channels[0]!.volDb = -3;
    expect(structureKey(compileSong(mix, infos))).toBe(structureKey(c));
    const spy = vi.spyOn(EngineCore.prototype, "replaceAudio");
    const host = new RenderAhead(views(createShared(8192)), { song: s, infos, modules: loadModules(c.types), samples, sampleRate: 48000 });
    host.step(); host.setSong(mix);
    expect(spy.mock.calls.at(-1)?.[0].some((e) => e.audio?.asset === "frozen-audio")).toBe(true);
    spy.mockRestore();
    const missing = new RenderAhead(views(createShared(8192)), { song: s, infos, modules: loadModules(c.types), sampleRate: 48000 });
    expect(missing.keys.missingSamples).toContain("frozen-audio");
  });
});
