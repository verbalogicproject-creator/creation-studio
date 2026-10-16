// DAW Wave 2 (2026-10-15): time-range verbs and audio on the playlist, each one undo step with deterministic ids.
import { describe, expect, it } from "vitest";
import { Song, applyCommands, unroll } from "../src/index.ts";

const note = (id: string, start: number, pitch = 40) => ({ id, start, duration: 0.25, pitch, velocity: 0.8 });
const song = () => Song.parse({
  schemaVersion: 2, id: "rv", title: "Ranges", created: "x", updated: "x",
  channels: [{ id: "kick", name: "Kick", kind: "instrument" }, { id: "bass", name: "PsyBass", kind: "instrument" }, { id: "pad", name: "Pad", kind: "audio" }],
  patterns: [
    // A two-track bar: kick on every beat, bass on the offbeats.
    { id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: [0, 1, 2, 3].map((b) => note(`k${b}`, b, 36)), bass: [0, 1, 2, 3].map((b) => note(`b${b}`, b + 0.5)) } },
    { id: "lead", kind: "midi", name: "Lead", lengthBeats: 8, notes: { bass: [note("l1", 0, 60), note("l2", 3, 62), note("l3", 6, 64)] } },
    { id: "pad-a", kind: "audio", name: "Pad", lengthBeats: 16, asset: { id: "asset-pad" }, channel: "pad", loop: true },
  ],
  lanes: [
    { id: "L1", name: "Drums", blocks: [{ id: "r1", pattern: "roll", start: 0, length: 16 }] },
    { id: "L2", name: "Lead", channel: "bass", blocks: [{ id: "l1", pattern: "lead", start: 2, length: 8, offset: 1 }] },
    { id: "L3", name: "Pad", blocks: [{ id: "p1", pattern: "pad-a", start: 0, length: 16 }] },
    { id: "L4", name: "Empty", blocks: [] },
  ],
  sections: [{ id: "s1", name: "Intro", start: 0, length: 8 }, { id: "s2", name: "Drop", start: 8, length: 8 }],
});
/** What plays: every note, by track, time and pitch (ids of copies differ, sound does not). */
const played = (s: Song, from = 0, to = Infinity) => unroll(s).timeline.tracks
  .flatMap((t) => t.notes.filter((n) => n.time >= from - 1e-9 && n.time < to - 1e-9).map((n) => `${t.id}|${n.pitch}|${n.time.toFixed(4)}|${n.duration.toFixed(4)}`)).sort();
const roundTrip = (s: Song, inverse: unknown) => applyCommands(s, JSON.parse(JSON.stringify(inverse))).song;

describe("slice_range", () => {
  it("cuts clips at both edges; short notes play as before; ids are deterministic; undo restores", () => {
    const before = song();
    const a = applyCommands(before, [{ op: "slice_range", start: 6, end: 10, idPrefix: "x" }]);
    const b = applyCommands(before, [{ op: "slice_range", start: 6, end: 10, idPrefix: "x" }]);
    expect(a.song.lanes).toEqual(b.song.lanes);
    expect(a.song.lanes.find((l) => l.id === "L1")!.blocks.map((x) => [x.start, x.length])).toEqual([[0, 6], [6, 4], [10, 6]]);
    // The lead clip starts 1 beat into its pattern: the right piece continues where the left stopped.
    expect(a.song.lanes.find((l) => l.id === "L2")!.blocks.map((x) => [x.start, x.length, x.offset])).toEqual([[2, 4, 1], [6, 4, 5]]);
    expect(played(a.song)).toEqual(played(before));
    expect(roundTrip(a.song, a.inverse).lanes).toEqual(before.lanes);
  });
  it("refuses an empty range and an unknown lane", () => {
    expect(() => applyCommands(song(), [{ op: "slice_range", start: 4, end: 4, idPrefix: "x" }])).toThrow(/end after its start/);
    expect(() => applyCommands(song(), [{ op: "slice_range", start: 0, end: 4, lanes: ["ghost"], idPrefix: "x" }])).toThrow(/No lane ghost/);
  });
});

describe("a note across a cut", () => {
  it("ends at the cut, as in FL (the user's choice, 2026-10-16; carrying the tail is a Wave 2b item)", () => {
    const s = song();
    (s.patterns.find((p) => p.id === "lead") as { notes: Record<string, unknown[]> }).notes.bass = [{ id: "pad", start: 1, duration: 6, pitch: 60, velocity: 0.8 }];
    const pad = (x: Song) => unroll(x).timeline.tracks.flatMap((t) => t.notes).filter((n) => n.pitch === 60).map((n) => [n.time, n.duration]);
    expect(pad(Song.parse(s))).toEqual([[2, 6]]); // before: beats 2 to 8
    const { song: out } = applyCommands(Song.parse(s), [{ op: "slice_range", start: 4, end: 6, lanes: ["L2"], idPrefix: "x" }]);
    expect(pad(out)).toEqual([[2, 2]]); // after: it ends at the cut at beat 4
  });
});

describe("clear_range", () => {
  it("removes everything in the range, nothing outside it", () => {
    const before = song();
    const { song: out, inverse } = applyCommands(before, [{ op: "clear_range", start: 4, end: 8, idPrefix: "x" }]);
    expect(played(out, 4, 8)).toEqual([]);
    expect(played(out, 0, 4)).toEqual(played(before, 0, 4));
    expect(played(out, 8)).toEqual(played(before, 8));
    expect(out.lanes.find((l) => l.id === "L3")!.blocks.every((b) => b.start >= 8 || b.start + b.length <= 4)).toBe(true);
    expect(roundTrip(out, inverse).lanes).toEqual(before.lanes);
  });
  it("with a track, removes only that track: a shared pattern gets a copy, the original is never edited", () => {
    const before = song();
    const { song: out } = applyCommands(before, [{ op: "clear_range", start: 4, end: 12, channel: "kick", idPrefix: "x" }]);
    const kickIn = played(out, 4, 12).filter((n) => n.startsWith("kick|"));
    expect(kickIn).toEqual([]);
    expect(played(out, 4, 12).filter((n) => n.startsWith("bass|"))).toEqual(played(before, 4, 12).filter((n) => n.startsWith("bass|")));
    expect(played(out, 0, 4)).toEqual(played(before, 0, 4));
    expect(out.patterns.find((p) => p.id === "roll")).toEqual(before.patterns.find((p) => p.id === "roll"));
    expect(out.patterns.filter((p) => p.derivedFrom?.transform === "clear-track")).toHaveLength(1);
  });
  it("with an audio track, removes its clips in the range", () => {
    const { song: out } = applyCommands(song(), [{ op: "clear_range", start: 4, end: 8, channel: "pad", idPrefix: "x" }]);
    expect(out.lanes.find((l) => l.id === "L3")!.blocks.map((b) => [b.start, b.length])).toEqual([[0, 4], [8, 8]]);
  });
});

describe("duplicate_range", () => {
  it("copies the range to just after it, over what was there", () => {
    const before = song();
    const { song: out, inverse } = applyCommands(before, [{ op: "duplicate_range", start: 0, end: 4, lanes: ["L2"], idPrefix: "x" }]);
    // Lead bars 2..4 (offset 1) copied to 6..8, replacing what played there.
    const lead = (n: string) => Number(n.split("|")[1]) >= 60; // the lead's notes; the drum lane's bass notes are not in L2
    const shift = (n: string) => { const f = n.split("|"); f[2] = (Number(f[2]) + 4).toFixed(4); return f.join("|"); };
    expect(played(out, 4, 8).filter(lead)).toEqual(played(before, 0, 4).filter(lead).map(shift).sort());
    expect(played(out, 4, 8).filter((n) => !lead(n))).toEqual(played(before, 4, 8).filter((n) => !lead(n)));
    expect(played(out, 0, 4)).toEqual(played(before, 0, 4));
    expect(roundTrip(out, inverse).lanes).toEqual(before.lanes);
  });
  it("refuses a copy that would overlap its own source", () => {
    expect(() => applyCommands(song(), [{ op: "duplicate_range", start: 0, end: 8, to: 4, idPrefix: "x" }])).toThrow(/overlap/);
  });
});

describe("insert_time and delete_time", () => {
  it("insert_time moves later clips and sections, and cuts a clip across the point", () => {
    const before = song();
    const { song: out, inverse } = applyCommands(before, [{ op: "insert_time", at: 8, beats: 4, idPrefix: "x" }]);
    expect(played(out, 0, 8)).toEqual(played(before, 0, 8));
    expect(played(out, 8, 12)).toEqual([]);
    expect(out.sections.find((s) => s.id === "s2")!.start).toBe(12);
    expect(roundTrip(out, inverse).lanes).toEqual(before.lanes);
  });
  it("delete_time removes the range and pulls the rest earlier; sections inside go", () => {
    const before = song();
    const { song: out } = applyCommands(before, [{ op: "delete_time", start: 8, end: 16, idPrefix: "x" }]);
    expect(out.sections.map((s) => s.id)).toEqual(["s1"]);
    expect(played(out, 0, 8)).toEqual(played(before, 0, 8));
    expect(played(out, 8)).toEqual([]);
  });
});

describe("place_audio", () => {
  const drop = (lane: string, start: number, asset = "asset-loop") => ({ op: "place_audio" as const, asset: { id: asset }, lane, start, lengthBeats: 8, loop: true, stretch: { sourceBpm: 140, semitones: 0, mode: "stretch" as const }, name: "Loop", idPrefix: "drop" });
  it("an empty lane becomes the new track's home; a busy span gets a new lane below", () => {
    const { song: out } = applyCommands(song(), [drop("L4", 0)]);
    const track = out.channels.find((c) => c.name === "Loop")!;
    expect(track.kind).toBe("audio");
    expect(out.lanes.find((l) => l.id === "L4")!).toMatchObject({ channel: track.id, blocks: [{ start: 0, length: 8 }] });
    const busy = applyCommands(song(), [drop("L1", 4)]).song;
    const i = busy.lanes.findIndex((l) => l.id === "L1");
    expect(busy.lanes[i + 1]!.blocks).toMatchObject([{ start: 4, length: 8 }]);
    expect(busy.lanes[i]!.blocks).toHaveLength(1);
  });
  it("the same file dropped again reuses its track and pattern", () => {
    const once = applyCommands(song(), [drop("L4", 0)]).song;
    const twice = applyCommands(once, [{ ...drop("L4", 8), idPrefix: "drop2" }]).song;
    expect(twice.channels.filter((c) => c.name === "Loop")).toHaveLength(1);
    expect(twice.patterns.filter((p) => p.kind === "audio" && p.asset.id === "asset-loop")).toHaveLength(1);
    expect(twice.lanes.find((l) => l.id === "L4")!.blocks).toHaveLength(2);
  });
  it("refuses a lane that does not exist and a channel that is not audio", () => {
    expect(() => applyCommands(song(), [drop("ghost", 0)])).toThrow(/No lane ghost/);
    expect(() => applyCommands(song(), [{ ...drop("L4", 0), channel: "kick" }])).toThrow(/not an audio track/);
  });
});

// The Grok review of Wave 2 (docs/reviews/grok-wave2-2026-10-16.md): one-shots and the song end.
describe("range edits keep one-shots and the song end right", () => {
  const audioAt = (s: Song) => unroll(s).audio.map((a) => `${a.start}+${a.length}@${a.patternOffset}`).sort();
  it("a slice in a one-shot's silent tail plays nothing on the right (no second hit)", () => {
    // A 4-beat one-shot stretched out to 8 beats: beats 4..8 are silence.
    const s = song();
    s.patterns.push({ id: "hit", kind: "audio", name: "Hit", lengthBeats: 4, asset: { id: "asset-hit" }, channel: "pad", loop: false, srcIn: 0 } as never);
    s.lanes.find((l) => l.id === "L4")!.blocks.push({ id: "h1", pattern: "hit", start: 0, length: 8, offset: 0 } as never);
    const before = audioAt(Song.parse(s));
    const { song: out } = applyCommands(Song.parse(s), [{ op: "slice_range", start: 6, end: 7, lanes: ["L4"], idPrefix: "x" }]);
    expect(audioAt(out)).toEqual(before);
  });
  it("insert time exactly at the song end, and a copy past it, extend the song", () => {
    const s = Song.parse({ ...song(), lengthBeats: 16 });
    expect(applyCommands(s, [{ op: "insert_time", at: 16, beats: 4, idPrefix: "x" }]).song.lengthBeats).toBe(20);
    expect(applyCommands(s, [{ op: "duplicate_range", start: 8, end: 16, idPrefix: "x" }]).song.lengthBeats).toBe(24);
    expect(applyCommands(s, [{ op: "duplicate_range", start: 0, end: 4, idPrefix: "x" }]).song.lengthBeats).toBe(16);
  });
});
