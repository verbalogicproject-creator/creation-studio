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

describe("carry tails (Grok, pre-G06 review)", () => {
  it("carries every crossing note of one pitch whose end differs, and one tail per end", () => {
    const s = Song.parse({
      schemaVersion: 2, id: "ct", title: "CT", created: "x", updated: "x",
      channels: [{ id: "pad", name: "Pad", kind: "instrument" }],
      patterns: [{ id: "pp", kind: "midi", name: "Pad", lengthBeats: 8, notes: { pad: [
        { id: "long", start: 0, duration: 8, pitch: 60, velocity: 0.8 },
        { id: "short", start: 2, duration: 4, pitch: 60, velocity: 0.8 },
        { id: "same", start: 1, duration: 5, pitch: 60, velocity: 0.8 },
      ] } }],
      lanes: [{ id: "L", channel: "pad", blocks: [{ id: "b", pattern: "pp", start: 0, length: 8 }] }],
    });
    const out = applyCommands(s, [{ op: "slice_range", start: 4, end: 8, lanes: ["L"], carryTails: true, idPrefix: "x" }]).song;
    const tail = out.patterns.find((p) => p.derivedFrom?.transform === "carry-tail")!;
    const added = (tail.kind === "midi" ? tail.notes.pad! : []).filter((n) => n.start === 4).map((n) => [n.id, n.duration]);
    // "long" ends at 8; "short" and "same" both end at 6, so the later-starting one carries for that end.
    expect(added.sort()).toEqual([["long-t1", 4], ["short-t1", 2]]);
  });
});

describe("split_into_repeats on a looping audio clip (Grok, Wave 3 review)", () => {
  it("shortens an outer fade to its piece, as Slice does, and undo restores it over JSON", () => {
    const s = Song.parse({
      schemaVersion: 2, id: "sa", title: "SA", created: "x", updated: "x",
      channels: [{ id: "a", name: "Audio", kind: "audio" }],
      patterns: [{ id: "loop", kind: "audio", name: "Loop", lengthBeats: 4, asset: { id: "asset-loop" }, channel: "a", loop: true }],
      lanes: [{ id: "L", channel: "a", blocks: [{ id: "b", pattern: "loop", start: 0, length: 12, fadeIn: { beats: 6 }, fadeOut: { beats: 5, curve: "eq" }, gainDb: -2 }] }],
    });
    const { song: out, inverse } = applyCommands(s, overJson([{ op: "split_into_repeats", lane: "L", block: "b", idPrefix: "r" }]) as never);
    const blocks = out.lanes[0]!.blocks.map((b) => [b.id, b.length, b.fadeIn?.beats ?? null, b.fadeOut?.beats ?? null, b.fadeOut?.curve ?? null, b.gainDb]);
    expect(blocks).toEqual([["b", 4, 4, null, null, -2], ["r-r1", 4, null, null, null, -2], ["r-r2", 4, null, 4, "eq", -2]]);
    expect(applyCommands(out, overJson(inverse) as never).song.lanes).toEqual(s.lanes);
  });
});

describe("split_all_into_repeats (the user, Wave 3: Edit, Split all into repeats)", () => {
  it("splits every long clip on every lane in one undo step, leaves short clips, and plays the same", () => {
    const base = song();
    const s = Song.parse({ ...base, lanes: [...base.lanes, { id: "L2", name: "short", blocks: [{ id: "s1", pattern: "roll", start: 0, length: 4 }] }] });
    const { song: out, inverse } = applyCommands(s, overJson([{ op: "split_all_into_repeats", idPrefix: "all" }]) as never);
    expect(out.lanes.find((l) => l.id === "L1")!.blocks.map((b) => b.id)).toEqual(["b1", "all-b1-r1", "all-b1-r2", "all-b1-r3", "all-b1-r4"]);
    expect(out.lanes.find((l) => l.id === "L2")!.blocks.map((b) => b.id)).toEqual(["s1"]);
    expect(played(out)).toEqual(played(s));
    expect(applyCommands(out, overJson(inverse) as never).song.lanes).toEqual(s.lanes);
    expect(() => applyCommands(out, [{ op: "split_all_into_repeats", idPrefix: "again" }])).toThrow(/nothing to split/);
  });
});
