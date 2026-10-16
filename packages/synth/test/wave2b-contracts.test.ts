// DAW Wave 2b contracts (coordinator, 2026-10-16): note mute, slice_range's block filter and carried tails, the loop moving
// with insert/delete time, and make_unique on an automation clip copying its curve and cables. Each is one envelope.
import { describe, expect, it } from "vitest";
import { Song, applyCommands, channelFreezeHash, unroll } from "../src/index.ts";

const note = (id: string, start: number, duration = 0.25, pitch = 40) => ({ id, start, duration, pitch, velocity: 0.8 });
const base = (over: Record<string, unknown> = {}) => Song.parse({
  schemaVersion: 2, id: "w", title: "W", created: "x", updated: "x",
  channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.4.0" }, state: { params: {} } }] } }, { id: "pad", name: "Pad", kind: "instrument" }],
  patterns: [
    { id: "bp", kind: "midi", name: "Bass", lengthBeats: 4, notes: { bass: [0, 1, 2, 3].map((b) => note(`b${b}`, b + 0.5)) } },
    { id: "pp", kind: "midi", name: "Pad", lengthBeats: 8, notes: { pad: [note("long", 0, 8, 60)] } },
    { id: "mp", kind: "automation", name: "Sweep", lengthBeats: 4, shape: "sh" },
  ],
  lanes: [
    { id: "L1", blocks: [{ id: "b1", pattern: "bp", start: 0, length: 4 }, { id: "b2", pattern: "bp", start: 2, length: 4 }] },
    { id: "L2", blocks: [{ id: "p1", pattern: "pp", start: 0, length: 8 }] },
    { id: "M", blocks: [{ id: "m1", pattern: "mp", start: 0, length: 4 }, { id: "m2", pattern: "mp", start: 4, length: 4 }] },
  ],
  shapes: [{ id: "sh", lengthBeats: 4, layers: [{ id: "l1", points: [{ beat: 0, value: 0 }, { beat: 4, value: 1 }] }], clock: { kind: "blocks" } }],
  connections: [{ id: "c1", source: { kind: "shape", ref: "sh", layer: "l1", axis: "y" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 6000 }],
  ...over,
});
const back = (s: Song, inverse: unknown) => applyCommands(s, JSON.parse(JSON.stringify(inverse))).song;
const padNotes = (s: Song) => unroll(s).timeline.tracks.flatMap((t) => t.notes).filter((n) => n.pitch === 60).map((n) => [n.time, n.duration]);

describe("note mute", () => {
  it("a muted note never plays; unmute restores it exactly; each is one undo step", () => {
    const s = base(), played = (x: Song) => unroll(x).timeline.tracks.flatMap((t) => t.notes).length;
    const m = applyCommands(s, [{ op: "set_notes_muted", pattern: "bp", channel: "bass", ids: ["b1", "b2"], muted: true }]);
    expect(played(m.song)).toBe(played(s) - 4); // two notes × two blocks of the shared pattern
    const u = applyCommands(m.song, JSON.parse(JSON.stringify([{ op: "set_notes_muted", pattern: "bp", channel: "bass", ids: ["b1", "b2"], muted: false }])));
    expect(u.song.patterns).toEqual(s.patterns); // the field is gone again, in place
    expect(back(m.song, m.inverse).patterns).toEqual(s.patterns);
  });
  it("a song without the field keeps its freeze identity (the field is optional, never defaulted)", () => {
    const s = base();
    expect("muted" in s.patterns.find((p) => p.id === "bp")!.notes!.bass![0]!).toBe(false);
    const roundTrip = applyCommands(applyCommands(s, [{ op: "set_notes_muted", pattern: "bp", channel: "bass", ids: ["b0"], muted: true }]).song, [{ op: "set_notes_muted", pattern: "bp", channel: "bass", ids: ["b0"], muted: false }]).song;
    expect(channelFreezeHash(roundTrip, "bass")).toBe(channelFreezeHash(s, "bass"));
  });
});

describe("slice_range: blocks and carried tails", () => {
  it("with `blocks`, only those clips are cut; an overlapping neighbour on the lane is not", () => {
    const { song: out } = applyCommands(base(), [{ op: "slice_range", start: 3, end: 4, lanes: ["L1"], blocks: ["b1"], idPrefix: "x" }]);
    const L1 = out.lanes.find((l) => l.id === "L1")!.blocks;
    expect(L1.find((b) => b.id === "b2")).toMatchObject({ start: 2, length: 4 });
    expect(L1.filter((b) => b.pattern === "bp").length).toBe(3);
  });
  it("with `carryTails`, a sliced pad keeps sounding to its end; the original pattern is never edited", () => {
    const s = base();
    const plain = applyCommands(s, [{ op: "slice_range", start: 3, end: 8, lanes: ["L2"], idPrefix: "x" }]).song;
    expect(padNotes(plain)).toEqual([[0, 3]]); // FL behaviour: the note ends at the cut
    const { song: out, inverse } = applyCommands(s, [{ op: "slice_range", start: 3, end: 8, lanes: ["L2"], carryTails: true, idPrefix: "x" }]);
    expect(padNotes(out)).toEqual([[0, 3], [3, 5]]);
    expect(out.patterns.find((p) => p.id === "pp")).toEqual(s.patterns.find((p) => p.id === "pp"));
    expect(out.patterns.filter((p) => p.derivedFrom?.transform === "carry-tail")).toHaveLength(1);
    expect(back(out, inverse).patterns).toEqual(s.patterns);
  });
});

describe("a carried pattern sliced again (Grok, Wave 2b review)", () => {
  it("gives the second tail a fresh id, so the slice applies and the pad still sounds to its end", () => {
    const first = applyCommands(base(), [{ op: "slice_range", start: 4, end: 8, lanes: ["L2"], blocks: ["p1"], carryTails: true, idPrefix: "x" }]).song;
    const right = first.lanes.find((l) => l.id === "L2")!.blocks.find((b) => b.start === 4)!;
    const second = applyCommands(first, [{ op: "slice_range", start: 6, end: 8, lanes: ["L2"], blocks: [right.id], carryTails: true, idPrefix: "y" }]).song;
    expect(padNotes(second)).toEqual([[0, 4], [4, 2], [6, 2]]);
    for (const p of second.patterns) if (p.kind === "midi") for (const list of Object.values(p.notes)) expect(new Set(list.map((n) => n.id)).size).toBe(list.length);
  });
});

describe("the loop follows insert and delete time", () => {
  it("insert before the loop moves it; insert inside grows it; delete shrinks it", () => {
    const s = base({ loop: { enabled: true, start: 8, end: 16 } });
    expect(applyCommands(s, [{ op: "insert_time", at: 4, beats: 4, idPrefix: "x" }]).song.loop).toMatchObject({ start: 12, end: 20 });
    expect(applyCommands(s, [{ op: "insert_time", at: 12, beats: 4, idPrefix: "x" }]).song.loop).toMatchObject({ start: 8, end: 20 });
    expect(applyCommands(s, [{ op: "delete_time", start: 10, end: 12, idPrefix: "x" }]).song.loop).toMatchObject({ start: 8, end: 14 });
    expect(applyCommands(s, [{ op: "delete_time", start: 0, end: 4, idPrefix: "x" }]).song.loop).toMatchObject({ start: 4, end: 12 });
  });
});

describe("make_unique on an automation clip", () => {
  it("copies the curve and its cables; editing the copy leaves the other clip alone; one undo", () => {
    const s = base();
    const { song: out, inverse } = applyCommands(s, [{ op: "make_unique", lane: "M", block: "m2", newPattern: "mp2" }]);
    const copy = out.patterns.find((p) => p.id === "mp2")!;
    expect(copy.kind === "automation" && copy.shape).toBe("mp2-shape");
    expect(out.shapes.map((x) => x.id)).toEqual(["sh", "mp2-shape"]);
    expect(out.connections.find((c) => c.id === "mp2-c1")).toMatchObject({ source: { kind: "shape", ref: "mp2-shape" }, target: { param: "cutoff" } });
    const edited = applyCommands(out, [{ op: "update", coll: "shapes", id: "mp2-shape", patch: { layers: [{ id: "l1", points: [{ beat: 0, value: 1 }] }] } }]).song;
    expect(edited.shapes.find((x) => x.id === "sh")).toEqual(s.shapes[0]);
    const undone = back(out, inverse);
    expect([undone.shapes, undone.connections, undone.patterns]).toEqual([s.shapes, s.connections, s.patterns]);
  });
});
