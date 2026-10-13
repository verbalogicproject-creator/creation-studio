// Oracle C1: `place_stems` puts a separator's stems of an audio block on their own tracks, in one undo step.
import { describe, expect, it } from "vitest";
import { Song, applyCommands } from "../src/index.ts";

const song = () => Song.parse({
  schemaVersion: 2, id: "st", title: "Stems", created: "x", updated: "x",
  channels: [{ id: "take", name: "Lyria take", kind: "audio", output: undefined, colour: "amber" }],
  patterns: [{ id: "p", kind: "audio", name: "Psy loop", channel: "take", lengthBeats: 16, asset: { id: "a1", provider: "lyria", licence: "x" }, srcIn: 0.5, loop: true, stretch: { sourceBpm: 140, semitones: 0, mode: "stretch" } }],
  lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 8, length: 32, offset: 2 }] }, { id: "L2", blocks: [] }],
});
const stems = { drums: { id: "s-d", provider: "demucs" }, bass: { id: "s-b", provider: "demucs" }, other: { id: "s-o", provider: "demucs" }, vocals: { id: "s-v", provider: "demucs" } };

describe("place_stems", () => {
  it("adds a channel, a pattern copy and a lane per stem under the source lane, same placement, and mutes the original", () => {
    const { song: out, inverse } = applyCommands(song(), [{ op: "place_stems", lane: "L1", block: "b1", stems, idPrefix: "x" }]);
    expect(out.lanes.map((l) => l.id)).toEqual(["L1", "x-drums-l", "x-bass-l", "x-other-l", "x-vocals-l", "L2"]);
    expect(out.lanes[0]!.blocks[0]!.muted).toBe(true);
    const drums = out.patterns.find((p) => p.id === "x-drums-p");
    expect(drums).toMatchObject({ kind: "audio", channel: "x-drums", lengthBeats: 16, srcIn: 0.5, loop: true, asset: { id: "s-d" }, stretch: { sourceBpm: 140, mode: "stretch" }, derivedFrom: { source: { asset: "a1" }, transform: "stems", settings: { stem: "drums" } } });
    expect(out.lanes[1]!.blocks).toEqual([expect.objectContaining({ id: "x-drums-b", pattern: "x-drums-p", start: 8, length: 32, offset: 2, muted: false })]);
    expect(out.channels.find((c) => c.id === "x-bass")).toMatchObject({ kind: "audio", colour: "amber" });
    // One batch, one inverse: undo restores the song exactly.
    expect(applyCommands(out, inverse).song).toEqual(song());
  });

  it("places only the stems given, and can keep the original playing", () => {
    const { song: out } = applyCommands(song(), [{ op: "place_stems", lane: "L1", block: "b1", stems: { vocals: stems.vocals, no_vocals: { id: "s-n", provider: "demucs" } }, idPrefix: "q", muteOriginal: false }]);
    expect(out.lanes.map((l) => l.id)).toEqual(["L1", "q-vocals-l", "q-no_vocals-l", "L2"]);
    expect(out.lanes[0]!.blocks[0]!.muted).toBe(false);
  });

  it("refuses a MIDI block and a missing block", () => {
    const s = Song.parse({ ...song(), patterns: [{ id: "p", kind: "midi", name: "M", lengthBeats: 4 }], channels: [{ id: "take", name: "T", kind: "audio" }] });
    expect(() => applyCommands(s, [{ op: "place_stems", lane: "L1", block: "b1", stems, idPrefix: "x" }])).toThrow(/Only an audio block/);
    expect(() => applyCommands(song(), [{ op: "place_stems", lane: "L1", block: "nope", stems, idPrefix: "x" }])).toThrow(/No block nope/);
  });
});
