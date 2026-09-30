// A Sound is a preset applied in one command: the instrument, and what the Sound carries of the track.
import { describe, expect, it } from "vitest";
import { applyCommands, Song, Sound, psyPattern } from "../src/index.ts";

const inst = (type: string, params: Record<string, number> = {}) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params, data: {} } }] });
const song = (): Song => {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", { cutoff: 300 }), sends: [{ bus: "verb", levelDb: -12, on: false }], duckFrom: { channel: "kick", depthDb: 3 } },
    ],
    buses: [{ id: "verb", name: "Reverb", kind: "return" }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 }] }],
  });
};
const rolling = (): Sound => Sound.parse({ id: "rolling", name: "Rolling", module: { id: "psybass", version: "0.3.0" }, params: { cutoff: 260, sync: 1, hold: 0.025, sync_decay: 0.5, sync_release: 0.2, env_link: 1 }, tags: ["psy", "bass"], origin: "factory", created: "2026-09-30" });

describe("apply_sound", () => {
  it("sets the instrument and keeps the track's own sends, duck and notes when the Sound carries none", () => {
    const s = song();
    const r = applyCommands(s, [{ op: "apply_sound", channel: "bass", sound: rolling() }]);
    const bass = r.song.channels.find((c) => c.id === "bass")!;
    expect(bass.instrument!.nodes[0]!.module).toEqual({ id: "psybass", version: "0.3.0" });
    expect(bass.instrument!.nodes[0]!.state.params).toEqual({ cutoff: 260, sync: 1, hold: 0.025, sync_decay: 0.5, sync_release: 0.2, env_link: 1 });
    expect(bass.sends).toEqual(s.channels[1]!.sends);
    expect(bass.duckFrom).toEqual(s.channels[1]!.duckFrom);
    expect(r.song.patterns).toEqual(s.patterns);
    expect(r.changes.length).toBe(1);
  });
  it("carries sends, duck and data when the Sound has them, and the inverse restores the channel exactly", () => {
    const s = song();
    const sound = Sound.parse({ ...rolling(), id: "full", data: { sample: { id: "kit:psy-starter/zap" }, root: 60 }, sends: [{ bus: "verb", levelDb: -6, on: true }], duckFrom: { channel: "kick", depthDb: 6, attackMs: 1, releaseMs: 80 } });
    const r = applyCommands(s, [{ op: "apply_sound", channel: "bass", sound }]);
    const bass = r.song.channels.find((c) => c.id === "bass")!;
    expect(bass.sends[0]).toMatchObject({ bus: "verb", levelDb: -6, on: true });
    expect(bass.duckFrom).toMatchObject({ depthDb: 6, on: true });
    expect(bass.instrument!.nodes[0]!.state.data).toEqual({ sample: { id: "kit:psy-starter/zap" }, root: 60 });
    const back = applyCommands(r.song, r.inverse);
    expect(back.song.channels.find((c) => c.id === "bass")).toEqual(s.channels[1]);
  });
  it("keeps the channel's modulators and never takes one as the head", () => {
    const s = song();
    const withLfo = Song.parse({ ...s, channels: s.channels.map((c) => (c.id === "bass" ? { ...c, instrument: { nodes: [{ id: "lfo1", module: { id: "lfo", version: "0.1.0" }, state: { params: { rate_hz: 2 }, data: {} } }, ...c.instrument!.nodes] } } : c)) });
    const r = applyCommands(withLfo, [{ op: "apply_sound", channel: "bass", sound: rolling() }]);
    const nodes = r.song.channels.find((c) => c.id === "bass")!.instrument!.nodes;
    expect(nodes[0]!.id).toBe("inst");
    expect(nodes[0]!.module.id).toBe("psybass");
    expect(nodes.find((n) => n.id === "lfo1")!.state.params).toEqual({ rate_hz: 2 });
  });
  it("refuses an unknown channel and an audio channel", () => {
    const s = song();
    expect(() => applyCommands(s, [{ op: "apply_sound", channel: "nope", sound: rolling() }])).toThrow(/No channel/);
    const withAudio = Song.parse({ ...s, channels: [...s.channels, { id: "take", name: "Take", kind: "audio" }] });
    expect(() => applyCommands(withAudio, [{ op: "apply_sound", channel: "take", sound: rolling() }])).toThrow(/not an instrument/);
  });
  it("a Sound parses with defaults, and SampleSynthData validates a chunk", async () => {
    const { SampleSynthData } = await import("../src/index.ts");
    expect(rolling().origin).toBe("factory");
    expect(Sound.parse({ id: "u", name: "Mine", module: { id: "kick", version: "0.2.0" }, created: "x" }).origin).toBe("user");
    const d = SampleSynthData.parse({ sample: { id: "asset-1" }, root: 64, pitched: true });
    expect(d.loop).toBe("off");
  });
});
