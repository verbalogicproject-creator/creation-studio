import { channelCap } from "./tracks.ts";
import { clipAppearance } from "./playlist.ts";
// The playlist's model: bars and beats, snap, seams, miniatures, the block operations and their envelopes, lanes, the loop, which editor a block opens, and
// "Place on the playlist". No measured numbers.
import { applyEnvelope, validateSong, type Command, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import {
  addLaneCommands, barOf, beatOfBar, clampPView, deleteBlocks, deleteLaneCommand, diffBlocks, dominantChannel, duplicateBlocks, initialPView, kindOf, laneName, loopRegionCommand, makeUniqueBlock, modMini, moveBlocks, moveLaneCommands, muteLaneCommand,
  muteBlocks, notesMini, openTarget, paintBlocks, panPView, peaksMini, pinchPView, placeShapeCommands, placedOf, positionText, renameLaneCommand, resizeBlocks, seams, snapStep, snapTo, songLength, stripPatterns, zoomPView, xOfBeat, beatAtX,
} from "./playlist.ts";
import { addShapeTile, newShape } from "./shapes.ts";
import { psyTemplate } from "./template.ts";
import { createSynthStore } from "./store.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `plm-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const errors = (s: Song) => validateSong(s).problems.filter((p) => p.severity === "error");

describe("bars, beats and snap", () => {
  it("bars and beats convert both ways in the song's meter", () => {
    expect(barOf(t, 0)).toBe(1);
    expect(barOf(t, 3.99)).toBe(1);
    expect(barOf(t, 4)).toBe(2);
    expect(beatOfBar(t, 5)).toBe(16);
    expect(positionText(t, 16)).toBe("Bar 5");
    expect(positionText(t, 18.5)).toBe("Bar 5, beat 3");
    const waltz = { ...t, meter: [{ beat: 0, numerator: 3, denominator: 4 }] } as Song;
    expect(beatOfBar(waltz, 3)).toBe(6);
    expect(snapStep(waltz, "bar")).toBe(3);
  });
  it("snap steps are a bar, a beat and a sixteenth; snapping never goes below 0", () => {
    expect(snapStep(t, "bar")).toBe(4);
    expect(snapStep(t, "beat")).toBe(1);
    expect(snapStep(t, "1/16")).toBe(0.25);
    expect(snapTo(5.4, 4)).toBe(4);
    expect(snapTo(6.1, 4)).toBe(8);
    expect(snapTo(-3, 1)).toBe(0);
  });
  it("the view maps beats to pixels and back, zooms about a point, pinches, and stays inside the song", () => {
    const v = { x: 4, ppb: 20 };
    expect(xOfBeat(v, 6)).toBe(40);
    expect(beatAtX(v, 40)).toBe(6);
    const z = zoomPView(v, 2, 100);
    expect(beatAtX(z, 100)).toBeCloseTo(beatAtX(v, 100), 6);
    const p = pinchPView(v, 50, 150, 40, 200);
    expect(p.ppb).toBeCloseTo(v.ppb * 1.6, 6);
    expect(clampPView({ x: -5, ppb: 20 }, { width: 300, lengthBeats: 64 }).x).toBe(0);
    expect(clampPView({ x: 500, ppb: 20 }, { width: 300, lengthBeats: 64 }).x).toBeCloseTo(64 - 15, 6);
    expect(panPView(v, 40).x).toBe(6);
    expect(initialPView(t, 320).ppb).toBe(20);
  });
});

describe("what the blocks say", () => {
  it("the template's one block repeats its pattern, so a seam marks each pass; an offset moves the first seam", () => {
    const b = placedOf(t)[0]!.block;
    expect(b.length).toBeGreaterThan(8);
    expect(seams({ ...b, start: 0, length: 12, offset: 0 }, 4)).toEqual([4, 8]);
    expect(seams({ ...b, start: 0, length: 12, offset: 1 }, 4)).toEqual([3, 7, 11]);
    expect(seams({ ...b, start: 0, length: 4, offset: 0 }, 4)).toEqual([]);
    expect(seams({ ...b, start: 8, length: 8, offset: 0 }, 4)).toEqual([12]);
  });
  it("the arrangement is at least four bars and as long as its last block or the loop", () => {
    expect(songLength(t)).toBeGreaterThanOrEqual(16);
    const short = { ...t, lanes: [], loop: { enabled: false, start: 0, end: 4 } } as Song;
    expect(songLength(short)).toBe(16);
  });
  it("miniatures: notes as dashes in a unit box, a shape as heights, peaks as a strip", () => {
    const d = notesMini(t, "roll");
    expect(d.length).toBeGreaterThan(10);
    for (const x of d) {
      expect(x.x).toBeGreaterThanOrEqual(0);
      expect(x.x + x.w).toBeLessThanOrEqual(1.0001);
      expect(x.y).toBeGreaterThanOrEqual(0);
      expect(x.y).toBeLessThanOrEqual(1);
    }
    expect(notesMini(t, "nope")).toEqual([]);
    const shape = newShape(t);
    const m = modMini(shape, 16);
    expect(m).toHaveLength(16);
    expect(m[0]).toBeCloseTo(0, 6);
    expect(m[15]).toBeCloseTo(1, 6);
    expect(modMini(undefined)).toEqual([]);
    const pk = peaksMini([0.1, 0.5, 0.25, 0.5], 4);
    expect(Math.max(...pk)).toBe(1);
    expect(peaksMini(undefined)).toEqual([]);
  });
  it("the strip filters patterns by kind", () => {
    expect(stripPatterns(t, "all").length).toBe(t.patterns.length);
    expect(stripPatterns(t, "notes").every((p) => kindOf(p) === "notes")).toBe(true);
    expect(stripPatterns(t, "audio")).toEqual([]);
  });
});

describe("block operations", () => {
  const base = placedOf(t);
  it("paint puts copies end to end and skips occupied spans of the lane, with fresh ids", () => {
    const occupied = paintBlocks(t, "L1", { id: "roll", length: 4 }, 0, 4, 1);
    expect(occupied).toEqual([]); // the template's block covers the first bars of L1
    const free = paintBlocks({ ...t, lanes: [{ id: "L1", name: "", blocks: [], muted: false, channel: null }] } as Song, "L1", { id: "roll", length: 4 }, 2, 14, 4);
    expect(free.map((p) => p.block.start)).toEqual([0, 4, 8, 12]);
    expect(new Set(free.map((p) => p.block.id)).size).toBe(4);
  });
  it("move never goes before beat 0 and never off the lanes; lanes follow the index", () => {
    const lanes = ["L1", "L2"];
    const two = [{ lane: "L1", block: { id: "a", pattern: "roll", start: 2, length: 4, offset: 0, muted: false } }, { lane: "L2", block: { id: "c", pattern: "roll", start: 8, length: 4, offset: 0, muted: false } }];
    const m = moveBlocks(two, ["a", "c"], -10, 5, lanes);
    expect(m.find((p) => p.block.id === "a")!.block.start).toBe(0);
    expect(m.find((p) => p.block.id === "c")!.block.start).toBe(6);
    expect(m.find((p) => p.block.id === "a")!.lane).toBe("L1"); // already at the bottom lane for the group's lowest member? the group stops together
    expect(m.find((p) => p.block.id === "c")!.lane).toBe("L2");
  });
  it("resize never shortens below the minimum; mute and delete act on the ids", () => {
    const r = resizeBlocks(base, [base[0]!.block.id], -1000, 0.25);
    expect(r[0]!.block.length).toBe(0.25);
    expect(muteBlocks(base, [base[0]!.block.id], true)[0]!.block.muted).toBe(true);
    expect(deleteBlocks(base, [base[0]!.block.id])).toEqual([]);
  });
  it("duplicate puts a copy to the right of the group, with a fresh id", () => {
    const d = duplicateBlocks(t, base, [base[0]!.block.id]);
    expect(d.blocks).toHaveLength(2);
    const copy = d.blocks.find((p) => p.block.id === d.ids[0])!;
    expect(copy.block.start).toBe(base[0]!.block.start + base[0]!.block.length);
    expect(copy.block.id).not.toBe(base[0]!.block.id);
  });
  it("every operation is ONE envelope that validates and undoes", () => {
    const after = duplicateBlocks(t, base, [base[0]!.block.id]).blocks;
    const done = apply(t, ...diffBlocks(base, after));
    expect(done.song.lanes[0]!.blocks).toHaveLength(2);
    expect(errors(done.song)).toEqual([]);
    expect(apply(done.song, ...done.inverse).song.lanes[0]!.blocks).toHaveLength(1);
    expect(diffBlocks(base, base)).toEqual([]);
  });
  it("make unique gives the block its own pattern (the make_unique command)", () => {
    const b = base[0]!;
    const r = makeUniqueBlock(t, b.lane, b.block.id)!;
    const done = apply(t, r.command);
    expect(done.song.patterns.some((p) => p.id === r.pattern)).toBe(true);
    expect(done.song.lanes[0]!.blocks[0]!.pattern).toBe(r.pattern);
    expect(makeUniqueBlock(t, "nope", "x")).toBeUndefined();
  });
});

describe("lanes and the loop", () => {
  it("a lane added above keeps every lane's blocks and the order, in one envelope", () => {
    const withTwo = apply(t, { op: "add", coll: "lanes", item: { id: "L2", name: "Two", blocks: [{ id: "bz", pattern: "roll", start: 0, length: 4, offset: 0, muted: false }] } }).song;
    const { commands, id } = addLaneCommands(withTwo, 1, "Middle");
    const done = apply(withTwo, ...commands);
    expect(done.song.lanes.map((l) => l.id)).toEqual(["L1", id, "L2"]);
    expect(done.song.lanes[2]!.blocks.map((b) => b.id)).toEqual(["bz"]);
    expect(errors(done.song)).toEqual([]);
    const above = apply(withTwo, ...addLaneCommands(withTwo, 0).commands).song;
    expect(above.lanes[0]!.name).toBe("");
    expect(above.lanes).toHaveLength(3);
  });
  it("rename and delete; a nameless lane is called by its place", () => {
    expect(apply(t, renameLaneCommand(t, "L1", "  Drums  ")!).song.lanes[0]!.name).toBe("Drums");
    expect(laneName(t, "L1")).toBe("Lane 1");
    expect(apply(t, deleteLaneCommand(t, "L1")!).song.lanes).toEqual([]);
    expect(renameLaneCommand(t, "nope", "x")).toBeUndefined();
  });
  describe("mute and reorder (P3.1)", () => {
    const block = (id: string) => ({ id, pattern: "roll", start: 0, length: 4, offset: 0, muted: false });
    const three = () => apply(t, ...["L2", "L3"].map((id): Command => ({ op: "add", coll: "lanes", item: { id, name: id, blocks: [block(`b${id}`)] } }))).song;
    it("mute is one update of the lane's own flag and toggles back", () => {
      const cmd = muteLaneCommand(t, "L1")!;
      expect(cmd).toEqual({ op: "update", coll: "lanes", id: "L1", patch: { muted: true } });
      const muted = apply(t, cmd).song;
      expect(muted.lanes[0]!.muted).toBe(true);
      expect(muted.lanes[0]!.blocks[0]!.muted).toBe(false);
      expect((muteLaneCommand(muted, "L1")! as unknown as { patch: { muted: boolean } }).patch.muted).toBe(false);
      expect(muteLaneCommand(t, "nope")).toBeUndefined();
    });
    it("a move keeps every lane's blocks and flags, clamps, and says nothing for no move", () => {
      const s = three();
      const muted = apply(s, muteLaneCommand(s, "L2")!).song;
      const moved = apply(muted, ...moveLaneCommands(muted, "L2", 0)!).song;
      expect(moved.lanes.map((l) => l.id)).toEqual(["L2", "L1", "L3"]);
      expect(moved.lanes[0]!.muted).toBe(true);
      expect(moved.lanes[0]!.blocks.map((b) => b.id)).toEqual(["bL2"]);
      expect(apply(s, ...moveLaneCommands(s, "L1", 99)!).song.lanes.map((l) => l.id)).toEqual(["L2", "L3", "L1"]);
      expect(errors(moved)).toEqual([]);
      expect(moveLaneCommands(s, "L2", 1)).toBeUndefined();
      expect(moveLaneCommands(s, "nope", 0)).toBeUndefined();
    });
    it("each action is one undo step in the store", () => {
      const store = createSynthStore(three());
      const ids = () => store.getState().song.lanes.map((l) => l.id);
      store.getState().edit("Move lane", moveLaneCommands(store.getState().song, "L3", 0)!);
      expect(ids()).toEqual(["L3", "L1", "L2"]);
      store.getState().edit("Mute lane", [muteLaneCommand(store.getState().song, "L1")!]);
      expect(store.getState().song.lanes[1]!.muted).toBe(true);
      store.getState().undo();
      expect(store.getState().song.lanes[1]!.muted).toBe(false);
      expect(ids()).toEqual(["L3", "L1", "L2"]);
      store.getState().undo();
      expect(ids()).toEqual(["L1", "L2", "L3"]);
    });
  });
  it("the loop region is one command, snapped, with its end after its start", () => {
    const s = apply(t, loopRegionCommand(t, 4.2, 20.1, 4)).song;
    expect(s.loop).toMatchObject({ start: 4, end: 20 });
    expect((loopRegionCommand(t, 8, 8, 4) as { value: { start: number; end: number } }).value.end).toBe(12);
  });
});

describe("Open goes to the right editor on that block", () => {
  it("notes: the piano roll for a melodic track, the drum roll for the kick and the drums; audio: the take; modulation: the shape", () => {
    const bass = openTarget(t, "L1", placedOf(t)[0]!.block.id)!;
    expect(["roll", "drums"]).toContain(bass.kind);
    expect(bass.block).toBe(placedOf(t)[0]!.block.id);
    expect(dominantChannel(t, t.patterns[0]!)).toBeDefined();
    const kickOnly = apply(t, { op: "add", coll: "patterns", item: { id: "kp", kind: "midi", name: "K", lengthBeats: 4, notes: { kick: [{ id: "k1", pitch: 36, start: 0, duration: 0.25, velocity: 1, slide: false, accent: false }] } } }, { op: "add", coll: "lanes/L1/blocks", item: { id: "kb", pattern: "kp", start: 100, length: 4, offset: 0, muted: false } }).song;
    expect(openTarget(kickOnly, "L1", "kb")).toMatchObject({ kind: "drums", channel: "kick", pattern: "kp" });
    const melodic = apply(t, { op: "add", coll: "patterns", item: { id: "bp", kind: "midi", name: "B", lengthBeats: 4, notes: { bass: [{ id: "n1", pitch: 36, start: 0, duration: 0.25, velocity: 1, slide: false, accent: false }] } } }, { op: "add", coll: "lanes/L1/blocks", item: { id: "bb", pattern: "bp", start: 100, length: 4, offset: 0, muted: false } }).song;
    expect(openTarget(melodic, "L1", "bb")).toMatchObject({ kind: "roll", channel: "bass", pattern: "bp", block: "bb" });
    const audio = apply(t, { op: "add", coll: "channels", item: { id: "a1", name: "Take", kind: "audio" } }, { op: "add", coll: "patterns", item: { id: "ap", kind: "audio", name: "Take", lengthBeats: 8, asset: { id: "take1" }, channel: "a1" } }, { op: "add", coll: "lanes/L1/blocks", item: { id: "ab", pattern: "ap", start: 100, length: 8, offset: 0, muted: false } }).song;
    expect(openTarget(audio, "L1", "ab")).toMatchObject({ kind: "audio", pattern: "ap" });
    const placed = placeShapeCommands(addShape(t), "shape1")!;
    const withMod = apply(addShape(t), ...placed.commands).song;
    expect(openTarget(withMod, placed.lane, placed.block)).toMatchObject({ kind: "shape", shape: "shape1" });
    expect(openTarget(t, "L1", "nope")).toBeUndefined();
  });
});

function addShape(song: Song): Song {
  const made = addShapeTile(song, 4);
  return apply(song, ...made.commands!).song;
}

describe("Place on the playlist", () => {
  it("makes a valid song: the clock becomes blocks, a pattern names the shape, a block goes on a Modulation lane, in ONE envelope", () => {
    const s = addShape(t);
    const p = placeShapeCommands(s, "shape1")!;
    expect(p.changesClock).toBe(true);
    const done = apply(s, ...p.commands);
    expect(errors(done.song)).toEqual([]);
    expect(done.song.shapes.find((x) => x.id === "shape1")!.clock).toEqual({ kind: "blocks" });
    expect(done.song.patterns.find((x) => x.id === p.pattern)).toMatchObject({ kind: "automation", shape: "shape1" });
    const lane = done.song.lanes.find((l) => l.id === p.lane)!;
    expect(lane.name).toBe("Modulation");
    expect(lane.blocks[0]).toMatchObject({ pattern: p.pattern, start: 0 });
    expect(apply(done.song, ...done.inverse).song.shapes.find((x) => x.id === "shape1")!.clock.kind).toBe("song");
  });
  it("a second one goes on the same lane after the first, on a bar; a shape that is already placed by blocks keeps its clock", () => {
    const s = addShape(t);
    const first = apply(s, ...placeShapeCommands(s, "shape1")!.commands).song;
    const again = placeShapeCommands(first, "shape1")!;
    expect(again.changesClock).toBe(false);
    expect(again.lane).toBe(first.lanes.find((l) => l.name === "Modulation")!.id);
    const done = apply(first, ...again.commands).song;
    expect(errors(done)).toEqual([]);
    const blocks = done.lanes.find((l) => l.name === "Modulation")!.blocks;
    expect(blocks).toHaveLength(2);
    expect(blocks[1]!.start % 4).toBe(0);
    expect(blocks[1]!.start).toBeGreaterThanOrEqual(blocks[0]!.start + blocks[0]!.length);
    expect(placeShapeCommands(t, "ghost")).toBeUndefined();
  });
});


describe("channel clip appearance", () => {
  it("derives the name and colour from one track and gives multi-track clips a stripe per track", () => {
    const song = psyTemplate();
    const kick = song.channels.find((c) => c.id === "kick")!;
    kick.name = "Kick 2"; kick.colour = "red";
    const single = { id: "single", name: "Old name", kind: "midi" as const, lengthBeats: 4, notes: { kick: [] } };
    expect(clipAppearance(song, single)).toEqual({ name: "Kick 2", colour: "red", stripes: [] });
    const multi = song.patterns.find((p) => p.kind === "midi")!;
    const appearance = clipAppearance(song, multi);
    expect(appearance.name).toBe(multi.name);
    expect(appearance.stripes).toEqual(song.channels.map((c, i) => channelCap(c, i)));
  });
});
