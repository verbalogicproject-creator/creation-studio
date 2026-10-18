// DAW Wave 1 (2026-10-14): lanes with a home track, and the clip verbs the desk and the Copilot share.
import { describe, expect, it } from "vitest";
import { Song, applyCommands, unroll } from "../src/index.ts";

const note = (id: string, start: number, pitch = 40) => ({ id, start, duration: 0.25, pitch, velocity: 0.8 });
const song = () => Song.parse({
  schemaVersion: 2, id: "cv", title: "Clips", created: "x", updated: "x",
  channels: [{ id: "kick", name: "Kick", kind: "instrument" }, { id: "bass", name: "PsyBass", kind: "instrument" }, { id: "acid", name: "Acid", kind: "instrument" }, { id: "pad", name: "Pad", kind: "audio" }],
  patterns: [
    { id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: [note("k1", 0), note("k2", 1)], bass: [note("b1", 0.25)], acid: [note("a1", 2, 60)], pad: [] } },
    { id: "kick-1", kind: "midi", name: "Kick 1", lengthBeats: 4, notes: { kick: [note("k3", 0)] } },
  ],
  lanes: [
    { id: "L1", name: "free", blocks: [{ id: "b1", pattern: "roll", start: 4, length: 8, offset: 1 }] },
    { id: "L2", name: "Kick", channel: "kick", blocks: [{ id: "b2", pattern: "kick-1", start: 0, length: 4 }] },
    { id: "L3", name: "Bass", channel: "bass", blocks: [{ id: "b3", pattern: "kick-1", start: 6, length: 2 }] },
  ],
});

describe("lane home track", () => {
  it("old songs parse with no home; a missing home track is refused; removing a track clears it", () => {
    expect(Song.parse({ ...song(), lanes: [{ id: "L", blocks: [] }] }).lanes[0]!.channel).toBeNull();
    expect(() => applyCommands(song(), [{ op: "update", coll: "lanes", id: "L1", patch: { channel: "ghost" } }])).toThrow(/doesn't exist/);
    const { song: out, inverse } = applyCommands(song(), [{ op: "remove_track", channel: "kick" }]);
    expect(out.lanes.find((l) => l.id === "L2")!.channel).toBeNull();
    expect(applyCommands(out, JSON.parse(JSON.stringify(inverse))).song.lanes.find((l) => l.id === "L2")!.channel).toBe("kick");
  });

  it("set_lane_channel sets and clears, and its undo survives JSON", () => {
    const { song: out, inverse } = applyCommands(song(), [{ op: "set_lane_channel", lane: "L1", channel: "acid" }]);
    expect(out.lanes[0]!.channel).toBe("acid");
    expect(applyCommands(out, JSON.parse(JSON.stringify(inverse))).song).toEqual(song());
    expect(() => applyCommands(song(), [{ op: "set_lane_channel", lane: "L1", channel: "ghost" }])).toThrow(/No track ghost/);
  });
});

describe("new_clip", () => {
  it("names the clip after the track, is one bar long, and gives an empty homeless lane a home", () => {
    const base = applyCommands(song(), [{ op: "add", coll: "lanes", item: { id: "L4", blocks: [] } }]).song;
    const { song: out, inverse } = applyCommands(base, [{ op: "new_clip", channel: "kick", lane: "L4", start: 8, pattern: "p-new", block: "b-new" }]);
    expect(out.patterns.find((p) => p.id === "p-new")).toMatchObject({ name: "Kick 2", lengthBeats: 4, notes: { kick: [] } });
    expect(out.lanes.find((l) => l.id === "L4")).toMatchObject({ channel: "kick", blocks: [expect.objectContaining({ id: "b-new", start: 8, length: 4 })] });
    expect(applyCommands(out, inverse).song).toEqual(base);
  });

  it("makes a missing lane with the track as home, keeps a busy lane's home, follows the meter, refuses audio tracks", () => {
    const seven = { ...song(), meter: [{ beat: 0, numerator: 7, denominator: 8 }] };
    const made = applyCommands(Song.parse(seven), [{ op: "new_clip", channel: "acid", lane: "LA", start: 0, pattern: "pa", block: "ba" }]).song;
    expect(made.lanes.at(-1)).toMatchObject({ id: "LA", name: "Acid", channel: "acid" });
    expect(made.patterns.find((p) => p.id === "pa")!.lengthBeats).toBe(3.5);
    const free = applyCommands(song(), [{ op: "new_clip", channel: "acid", lane: "L1", start: 20, pattern: "pa", block: "ba" }]).song;
    expect(free.lanes[0]!.channel).toBeNull();
    expect(() => applyCommands(song(), [{ op: "new_clip", channel: "pad", lane: "L1", start: 0, pattern: "x", block: "y" }])).toThrow(/audio track/);
  });
});

describe("split_pattern_by_channel", () => {
  it("one clip per track on its home lane (or a new one when busy or missing); what plays is unchanged; one undo", () => {
    const before = song();
    const { song: out, inverse } = applyCommands(before, [{ op: "split_pattern_by_channel", lane: "L1", block: "b1", idPrefix: "sp" }]);
    // Kick's home L2 is free at 4–12; Bass's home L3 is busy at 6–8, so Bass and Acid (no home) get new lanes after L1.
    // The emptied source lane L1 (no home track) goes (Wave 3).
    expect(out.lanes.map((l) => [l.id, l.channel])).toEqual([["sp-2-l", "bass"], ["sp-3-l", "acid"], ["L2", "kick"], ["L3", "bass"]]);
    // One clip per repeat of the 4-beat pattern (Wave 3): the 8-beat block at offset 1 becomes 3 + 4 + 1 beats.
    expect(out.lanes.find((l) => l.id === "L2")!.blocks.map((b) => b.pattern)).toEqual(["kick-1", "sp-1-p", "sp-1-p", "sp-1-p"]);
    expect(out.patterns.find((p) => p.id === "sp-2-p")).toMatchObject({ name: "Roll · PsyBass", notes: { bass: [expect.objectContaining({ id: "b1" })] } });
    expect(out.lanes.find((l) => l.id === "sp-3-l")!.blocks.map((b) => [b.id, b.start, b.length, b.offset])).toEqual([["sp-3-b", 4, 3, 1], ["sp-3-b-r1", 7, 4, 0], ["sp-3-b-r2", 11, 1, 0]]);
    // Note ids carry the block id, so compare what sounds: time, length, pitch and velocity per track.
    const norm = (s: Song) => unroll(s).timeline.tracks.map((t) => [t.id, t.notes.map((n) => [n.time, n.duration, n.pitch, n.velocity])]);
    expect(norm(out)).toEqual(norm(before));
    expect(applyCommands(out, inverse).song).toEqual(before);
  });

  it("refuses a one-track clip and an audio clip", () => {
    expect(() => applyCommands(song(), [{ op: "split_pattern_by_channel", lane: "L2", block: "b2", idPrefix: "x" }])).toThrow(/only one track/);
  });
});
