// DAW Wave 3 contracts (coordinator, 2026-10-18): Split by track removes the lane it empties; split_into_repeats turns one
// long clip into one clip per repeat. What plays is unchanged; ids are deterministic; undo is exact over JSON.
import { describe, expect, it } from "vitest";
import { Song, applyCommands, unroll } from "../src/index.ts";

const note = (id: string, start: number, pitch: number) => ({ id, start, duration: 0.25, pitch, velocity: 0.8 });
const song = () => Song.parse({
  schemaVersion: 2, id: "w3", title: "W3", created: "x", updated: "x",
  channels: [{ id: "kick", name: "Kick", kind: "instrument" }, { id: "bass", name: "Bass", kind: "instrument" }],
  patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: [0, 1, 2, 3].map((b) => note(`k${b}`, b, 36)), bass: [0, 1, 2, 3].map((b) => note(`b${b}`, b + 0.5, 40)) } }],
  lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16, offset: 2, gainDb: -3 }] }],
});
const played = (s: Song) => unroll(s).timeline.tracks.flatMap((t) => t.notes.map((n) => `${t.id}|${n.pitch}|${n.time.toFixed(4)}`)).sort();
const overJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe("Split by track", () => {
  it("removes the source lane it leaves empty, and undo brings it back", () => {
    const s = song(), done = applyCommands(s, overJson([{ op: "split_pattern_by_channel", lane: "L1", block: "b1", idPrefix: "x" }]) as never);
    expect(done.song.lanes.map((l) => l.id)).not.toContain("L1");
    expect(done.song.lanes.map((l) => l.channel)).toEqual(["kick", "bass"]);
    expect(played(done.song)).toEqual(played(s));
    expect(applyCommands(done.song, overJson(done.inverse)).song.lanes).toEqual(s.lanes);
  });
});

describe("split_into_repeats", () => {
  it("makes one clip per repeat, plays the same, keeps the gain, and undoes exactly", () => {
    const s = song(), cmd = [{ op: "split_into_repeats", lane: "L1", block: "b1", idPrefix: "r" }];
    const done = applyCommands(s, overJson(cmd) as never);
    const blocks = done.song.lanes[0]!.blocks.map((b) => [b.id, b.start, b.length, b.offset]);
    expect(blocks).toEqual([["b1", 0, 2, 2], ["r-r1", 2, 4, 0], ["r-r2", 6, 4, 0], ["r-r3", 10, 4, 0], ["r-r4", 14, 2, 0]]);
    expect(done.song.lanes[0]!.blocks.every((b) => b.gainDb === -3)).toBe(true);
    expect(played(done.song)).toEqual(played(s));
    expect(applyCommands(s, overJson(cmd) as never).song.lanes).toEqual(done.song.lanes);
    expect(applyCommands(done.song, overJson(done.inverse)).song.lanes).toEqual(s.lanes);
  });
  it("refuses a clip no longer than its pattern", () => {
    const s = Song.parse({ ...song(), lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 4 }] }] });
    expect(() => applyCommands(s, [{ op: "split_into_repeats", lane: "L1", block: "b1", idPrefix: "r" }])).toThrow(/nothing to split/);
  });
});
