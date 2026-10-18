// Clip gain and fades (pre-G06 wave, G07): optional fields on a block, set by one command, kept by slices at the clip's outer
// edges, and undoable over JSON. A song without them keeps its freeze identity.
import { expect, it } from "vitest";
import { Song, applyCommands, channelFreezeHash } from "../src/index.ts";

const song = () => Song.parse({
  schemaVersion: 2, id: "f", title: "F", created: "x", updated: "x",
  channels: [{ id: "pad", name: "Pad", kind: "audio" }],
  patterns: [{ id: "a", kind: "audio", name: "Pad", lengthBeats: 16, asset: { id: "asset-pad" }, channel: "pad", loop: true }],
  lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "a", start: 0, length: 16 }] }],
});
const overJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const blocks = (s: Song) => s.lanes[0]!.blocks;

it("sets gain and fades in one step, fits the fades into the clip, and undoes over JSON", () => {
  const s = song();
  const done = applyCommands(s, overJson([{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: -3, fadeIn: { beats: 12, curve: "eq" }, fadeOut: { beats: 8 } }]) as never);
  expect(blocks(done.song)[0]).toMatchObject({ gainDb: -3, fadeIn: { beats: 12, curve: "eq" }, fadeOut: { beats: 4 } });
  expect(applyCommands(done.song, overJson(done.inverse)).song.lanes).toEqual(s.lanes);
  const cleared = applyCommands(done.song, overJson([{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: null, fadeIn: null, fadeOut: null }]) as never).song;
  expect(blocks(cleared)[0]).toEqual(blocks(s)[0]);
});
it("a slice keeps the gain, the outer fades and drops the fades at the cut; undo over JSON restores them", () => {
  const faded = applyCommands(song(), [{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: -6, fadeIn: { beats: 2 }, fadeOut: { beats: 3 } }]).song;
  const cut = applyCommands(faded, overJson([{ op: "slice_range", start: 8, end: 16, lanes: ["L1"], idPrefix: "x" }]) as never);
  const [left, right] = blocks(cut.song);
  expect(left).toMatchObject({ length: 8, gainDb: -6, fadeIn: { beats: 2 } });
  expect(left).not.toHaveProperty("fadeOut");
  expect(right).toMatchObject({ start: 8, gainDb: -6, fadeOut: { beats: 3 } });
  expect(right).not.toHaveProperty("fadeIn");
  expect(applyCommands(cut.song, overJson(cut.inverse)).song.lanes).toEqual(faded.lanes);
});
it("a song without gain or fades keeps its freeze identity", () => {
  const s = song();
  expect(blocks(s)[0]).not.toHaveProperty("gainDb");
  const touched = applyCommands(applyCommands(s, [{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: -2 }]).song, [{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: null }]).song;
  expect(channelFreezeHash(touched, "pad")).toBe(channelFreezeHash(s, "pad"));
});
