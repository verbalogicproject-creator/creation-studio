import { describe, expect, it } from "vitest";
import {
  applyCommands, applyEnvelope, beatAt, eventsBetween, executionOrder, InvalidCommandError, migrateModuleState, MigrationError, migrateSong,
  psyPattern, secondsAt, Song, songPosition, StaleRevisionError, unroll, validatePatch, validateSong, type ApplyResult, type Patch, type SongInput,
} from "../src/index.ts";

// A one-bar psy loop: kick channel + rolling bass, one block each on two lanes.
function psySong(extra: Partial<SongInput> = {}): Song {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "song-1", title: "Test", created: "2026-09-29T00:00:00Z", updated: "2026-09-29T00:00:00Z",
    channels: [{ id: "kick", name: "Kick", kind: "instrument" }, { id: "bass", name: "Bass", kind: "instrument", duckFrom: { channel: "kick" } }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    ...extra,
  });
}

describe("schema", () => {
  it("round-trips and snaps beats to the 1/960 grid", () => {
    const s = psySong();
    expect(Song.parse(JSON.parse(JSON.stringify(s)))).toEqual(s);
    const n = Song.parse({ ...s, patterns: [{ id: "x", kind: "midi", name: "x", lengthBeats: 4, notes: { bass: [{ id: "n", pitch: 40, start: 1.00001, duration: 0.25 }] } }] });
    expect((n.patterns[0] as { notes: Record<string, { start: number }[]> }).notes.bass![0]!.start).toBe(1);
  });
  it("finds broken references", () => {
    const bad = { ...psySong(), lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "missing", start: 0, length: 4 }] }] };
    const r = validateSong(bad);
    expect(r.song).toBeNull();
    expect(r.problems.map((p) => p.message).join(" ")).toMatch(/pattern missing/);
    expect(validateSong({ ...psySong(), buses: [{ id: "g1", name: "G1", kind: "group", output: "g2" }, { id: "g2", name: "G2", kind: "group", output: "g1" }] }).problems.some((p) => /loops/.test(p.message))).toBe(true);
  });
});

describe("patch graph", () => {
  const node = (id: string) => ({ id, module: { id: "m", version: "1.0.0" }, state: { params: {}, data: {} }, bypass: false });
  const edge = (id: string, a: string, b: string, kind: "audio" | "event" = "audio", delaySamples = 0) => ({ id, kind, from: { node: a, port: "out" }, to: { node: b, port: "in" }, delaySamples });
  it("rejects audio loops without a delay and any event loop", () => {
    const loop: Patch = { nodes: [node("a"), node("b")], edges: [edge("e1", "a", "b"), edge("e2", "b", "a")], macros: [] };
    expect(validatePatch(loop).map((p) => p.code)).toContain("audio-cycle");
    const delayed: Patch = { ...loop, edges: [edge("e1", "a", "b"), edge("e2", "b", "a", "audio", 128)] };
    expect(validatePatch(delayed)).toEqual([]);
    expect(executionOrder(delayed)).toEqual(["a", "b"]);
    const events: Patch = { ...loop, edges: [edge("e1", "a", "b", "event"), edge("e2", "b", "a", "event", 128)] };
    expect(validatePatch(events).map((p) => p.code)).toContain("event-cycle");
  });
  it("checks ports and kinds against module descriptors", () => {
    const desc = { id: "m", version: "1.0.0", name: "M", category: "effect" as const, runtime: "faust" as const, voices: 0, latencySamples: { eco: 0, hq: 0 }, tailSeconds: 0, sampleRates: [48000], quality: ["eco" as const],
      ports: [{ name: "in", kind: "audio" as const, direction: "in" as const, channels: 2, optional: false }, { name: "out", kind: "audio" as const, direction: "out" as const, channels: 2, optional: false }],
      params: [{ name: "wet", min: 0, max: 1, default: 0.2, curve: "linear" as const, integer: false, smoothingMs: 20, automatable: true }] };
    const p: Patch = { nodes: [node("a"), node("b")], edges: [edge("e1", "a", "b", "event"), { id: "e2", kind: "mod", from: { node: "a", port: "out" }, to: { node: "b", param: "nope" }, delaySamples: 0 }], macros: [] };
    const codes = validatePatch(p, new Map([["m", desc]])).map((x) => x.code);
    expect(codes).toContain("kind-mismatch");
    expect(codes).toContain("unknown-param");
  });
});

describe("migrations", () => {
  it("reads v1, refuses newer or unversioned songs, keeps unknown module state", () => {
    const s = psySong();
    expect(migrateSong(JSON.parse(JSON.stringify(s))).song).toEqual(s);
    expect(() => migrateSong({ ...s, schemaVersion: 99 })).toThrow(MigrationError);
    expect(() => migrateSong({ title: "x" })).toThrow(/schemaVersion/);
    const r = migrateModuleState("kick", "1.2.0", "2.0.0", { tune: 48, future: true });
    expect(r).toMatchObject({ migrated: false, state: { tune: 48, future: true } });
    expect(r.note).toMatch(/No migration/);
  });
});

describe("commands", () => {
  it("undoes any batch exactly with its inverse", () => {
    const s = psySong();
    const r = applyCommands(s, [
      { op: "set", field: "title", value: "Renamed" },
      { op: "add", coll: "channels", item: { id: "pad", name: "Pad", kind: "instrument" } },
      { op: "update", coll: "lanes/L1/blocks", id: "b1", patch: { start: 4 } },
      { op: "transpose_pattern", pattern: "roll", channel: "bass", semitones: -12 },
      { op: "remove", coll: "patterns/roll/notes/kick", id: "p-k-1" },
    ]);
    expect(r.song.title).toBe("Renamed");
    expect(r.song.lanes[0]!.blocks[0]!.start).toBe(4);
    const undone = applyCommands(r.song, r.inverse);
    expect(undone.song).toEqual(s);
  });
  it("splits, merges and quantises notes", () => {
    const s = psySong();
    const split = applyCommands(s, [{ op: "split_note", pattern: "roll", channel: "bass", id: "p-b-0-2", at: 0.55, newId: "tail" }]).song;
    const bass = (sg: Song) => (sg.patterns[0] as { notes: Record<string, { id: string; start: number; duration: number }[]> }).notes.bass!;
    expect(bass(split).find((n) => n.id === "tail")).toMatchObject({ start: 0.55, duration: 0.1 });
    const merged = applyCommands(split, [{ op: "merge_notes", pattern: "roll", channel: "bass", ids: ["p-b-0-2", "tail"] }]).song;
    expect(bass(merged).find((n) => n.id === "p-b-0-2")!.duration).toBeCloseTo(0.15);
    expect(bass(merged).some((n) => n.id === "tail")).toBe(false);
    const nudged = applyCommands(s, [{ op: "update_notes", pattern: "roll", channel: "bass", notes: [{ id: "p-b-0-1", start: 0.3 }] }]).song;
    const half = applyCommands(nudged, [{ op: "quantize_notes", pattern: "roll", channel: "bass", grid: 0.25, strength: 0.5, ids: ["p-b-0-1"] }]).song;
    expect(bass(half).find((n) => n.id === "p-b-0-1")!.start).toBeCloseTo(0.275, 3);
  });
  it("commits a take as a pattern and makes a block unique", () => {
    const s = psySong();
    const r = applyCommands(s, [{ op: "commit_take_as_pattern", pattern: { id: "sung", name: "Sung", lengthBeats: 8 }, channel: "bass", take: "t1",
      notes: [{ id: "n1", pitch: 60, start: 0, duration: 1, velocity: 0.8 }], placement: { lane: "L2", block: "b2", start: 8 } }]);
    expect(r.song.patterns.find((p) => p.id === "sung")?.derivedFrom?.transform).toBe("take-to-notes");
    expect(r.song.lanes.find((l) => l.id === "L2")!.blocks[0]).toMatchObject({ pattern: "sung", start: 8, length: 8 });
    const u = applyCommands(r.song, [{ op: "make_unique", lane: "L1", block: "b1", newPattern: "roll-2" }]).song;
    expect(u.lanes[0]!.blocks[0]!.pattern).toBe("roll-2");
    expect(u.patterns.find((p) => p.id === "roll-2")?.derivedFrom?.source).toEqual({ pattern: "roll" });
  });
  it("refuses changes that would break the song", () => {
    expect(() => applyCommands(psySong(), [{ op: "remove", coll: "channels", id: "kick" }])).toThrow(InvalidCommandError);
    expect(() => applyCommands(psySong(), [{ op: "update", coll: "channels", id: "kick", patch: { id: "other" } }])).toThrow(/id/);
    expect(() => applyCommands(psySong(), [{ op: "transpose_pattern", pattern: "roll", channel: "bass", semitones: -48 }])).toThrow(/MIDI range/);
  });
  it("applies an envelope once per revision and replays retries", () => {
    const s = psySong();
    const recent = new Map<string, ApplyResult>();
    const env = { baseRevision: 0, idempotencyKey: "key-00000001", commands: [{ op: "set" as const, field: "swing" as const, value: 0.3 }] };
    const r1 = applyEnvelope(s, env, recent);
    expect(r1.revision).toBe(1);
    expect(applyEnvelope(s, env, recent).replayed).toBe(true);
    expect(() => applyEnvelope(r1.song, { ...env, idempotencyKey: "key-00000002" })).toThrow(StaleRevisionError);
  });
});

describe("unroll", () => {
  it("repeats patterns in long blocks, honours offsets and cuts notes at the block end", () => {
    const s = psySong({ lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }, { id: "b2", pattern: "roll", start: 8, length: 1.3, offset: 2 }] }] });
    const u = unroll(s);
    const kick = u.timeline.tracks.find((t) => t.id === "kick")!.notes;
    expect(kick.filter((n) => n.id.startsWith("b1:")).map((n) => n.time)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // b2 starts two beats into the pattern, so its first kick is the pattern's beat 2.
    expect(kick.filter((n) => n.id.startsWith("b2:")).map((n) => n.id)).toEqual(["b2:0:p-k-2", "b2:0:p-k-3"]);
    const lastBass = u.timeline.tracks.find((t) => t.id === "bass")!.notes.filter((n) => n.id.startsWith("b2:")).at(-1)!;
    expect(lastBass.time + lastBass.duration).toBeLessThanOrEqual(9.3 + 1e-9);
    expect(u.endBeat).toBeCloseTo(9.3);
  });
  it("gives the scheduler what plays, mutes included", () => {
    const s = psySong({ channels: [{ id: "kick", name: "Kick", kind: "instrument", mute: true }, { id: "bass", name: "Bass", kind: "instrument" }] });
    const ev = eventsBetween(s, 0, 1).filter((e) => e.kind === "on");
    expect(ev.filter((e) => e.trackId === "kick").every((e) => !e.audible)).toBe(true);
    expect(ev.filter((e) => e.trackId === "bass")).toHaveLength(3);
  });
});

describe("loop position", () => {
  it("maps playback time into the loop the way the scheduler wraps notes", () => {
    const loop = { enabled: true, start: 4, end: 12 };
    expect(songPosition(3, loop)).toBe(3); // before the loop: as it is
    expect(songPosition(11.5, loop)).toBe(11.5);
    expect(songPosition(12, loop)).toBe(4); // the wrap
    expect(songPosition(12 + 8 * 5 + 2.25, loop)).toBe(6.25); // five cycles later
    expect(songPosition(100, { ...loop, enabled: false })).toBe(100);
    // A note at beat 5 sounds at playback beats 5, 13, 21…: the same positions map back to 5.
    const s = psySong({ loop: { enabled: true, start: 0, end: 4 } });
    const kicks = eventsBetween(s, 0, 12).filter((e) => e.kind === "on" && e.trackId === "kick").map((e) => songPosition(e.offset, s.loop));
    expect(kicks).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]);
  });
});

describe("tempo map", () => {
  it("converts beats and seconds through tempo changes", () => {
    const tempo = [{ beat: 0, bpm: 120 }, { beat: 8, bpm: 60 }];
    expect(secondsAt(tempo, 8)).toBe(4);
    expect(secondsAt(tempo, 10)).toBe(6);
    expect(beatAt(tempo, 6)).toBe(10);
    expect(beatAt(tempo, secondsAt(tempo, 13.37))).toBeCloseTo(13.37);
  });
});

describe("unroll carries the slide flag", () => {
  it("a slid note keeps `slide` on its timeline note; others have none", async () => {
    const { Song, unroll } = await import("../src/index.ts");
    const song = Song.parse({
      schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
      channels: [{ id: "bass", name: "Bass", kind: "instrument" }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [{ id: "a", pitch: 43, start: 0, duration: 0.25 }, { id: "b", pitch: 46, start: 0.25, duration: 0.25, slide: true }] } }],
      lanes: [{ id: "L", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }],
    });
    const notes = unroll(song).timeline.tracks.find((t) => t.id === "bass")!.notes;
    expect(notes.find((n) => n.id.endsWith(":a"))!.slide).toBeUndefined();
    expect(notes.find((n) => n.id.endsWith(":b"))!.slide).toBe(true);
  });
});
