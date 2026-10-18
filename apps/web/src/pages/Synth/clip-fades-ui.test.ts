import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Song, Workspace, applyCommands, type Command } from "@creation-studio/synth";
import { EDITOR_VERBS, installAudioClipOpen } from "../../desk/editors/verbs.ts";
import { workspaceStore } from "../../desk/workspace.ts";
import { createGesture, hitBlock, type GestureContext } from "./playlistgesture.ts";
import { audioOverlaps, clipFade, clipGainY, clipLevelCommand, crossfadeCommands, crossfadePoints, diffBlocks, duplicateBlocks, fadeValue, moveBlocks, peaksMini, placedOf, resizeBlocks, seams, type Placed } from "./playlist.ts";
import { clipPropertyCommands } from "./parts/ClipPopover.tsx";
import { setPlaylist } from "./playlistui.ts";
import { synthStore } from "./store.ts";

const fixture = () => Song.parse({
  schemaVersion: 2, id: "fades-ui", title: "Fades", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
  channels: [{ id: "audio", name: "Texture", kind: "audio" }],
  patterns: [{ id: "a", kind: "audio", name: "Texture", lengthBeats: 8, asset: { id: "texture" }, channel: "audio", loop: true }],
  lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "a", start: 0, length: 8, offset: 0 }] }, { id: "L2", blocks: [] }],
});
const realEdit = synthStore.getState().edit;
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v));
beforeEach(() => {
  synthStore.getState().loadSong(fixture(), { sync: "memory" });
  workspaceStore.getState().load(Workspace.parse({}));
  setPlaylist({ selected: [] });
});
afterEach(() => { vi.restoreAllMocks(); synthStore.setState({ edit: realEdit }); });
const block = () => synthStore.getState().song.lanes[0]!.blocks[0]!;
function rig(song = synthStore.getState().song) {
  const context: GestureContext = { tool: "select", song, blocks: placedOf(song), lanes: ["L1", "L2"], selection: [], view: { x: 0, ppb: 40 }, step: 0.5, paint: undefined };
  let draft: Placed[] | undefined;
  const edit = vi.spyOn(synthStore.getState(), "edit");
  const gesture = createGesture(() => context, {
    draft: (d) => { draft = d; }, select: (ids) => { context.selection = ids; }, box: () => {},
    commit: (label, before, after) => { const commands = diffBlocks(before, after); if (commands.length) synthStore.getState().edit(label, json(commands)); },
  });
  return { context, gesture, edit, draft: () => draft };
}
const undoRestores = (before: Song) => {
  expect(synthStore.getState().error).toBeUndefined();
  expect(synthStore.getState().undoStack).toHaveLength(1);
  synthStore.getState().undo();
  expect(synthStore.getState().song.lanes).toEqual(before.lanes);
  expect(synthStore.getState().song.patterns).toEqual(before.patterns);
};

describe("clip handles: one envelope on release", () => {
  it.each([
    ["fadeIn", { x: 7, y: 10 }, { x: 86, y: 10 }, { beats: 2, curve: "lin" }],
    ["fadeOut", { x: 313, y: 10 }, { x: 234, y: 10 }, { beats: 2, curve: "lin" }],
  ] as const)("%s snaps inward and keeps the preview out of undo", (side, from, to, expected) => {
    const before = fixture(), r = rig();
    expect(hitBlock(r.context, from)?.part).toBe(side);
    r.gesture.down(from); r.gesture.move(to);
    expect(r.draft()![0]!.block[side]).toEqual(expected);
    expect(r.edit).not.toHaveBeenCalled();
    r.gesture.up(to);
    expect(r.edit).toHaveBeenCalledExactlyOnceWith("Clip fade", [{ op: "set_clip_fades", lane: "L1", block: "b1", [side]: expected }]);
    expect(r.draft()).toBeUndefined();
    expect(block()[side]).toEqual(expected);
    undoRestores(before);
  });
  it("Alt frees the fade grid, and a handle can remove its optional field over JSON", () => {
    const r = rig();
    r.gesture.down({ x: 7, y: 10 }); r.context.step = 1 / 960;
    r.gesture.move({ x: 57, y: 10 }); r.gesture.up({ x: 57, y: 10 });
    expect(block().fadeIn?.beats).toBe(1.25);
    r.edit.mockClear();
    r.context.blocks = placedOf(synthStore.getState().song);
    r.gesture.down({ x: 50, y: 10 }); r.gesture.move({ x: 0, y: 10 }); r.gesture.up({ x: 0, y: 10 });
    expect(r.edit).toHaveBeenCalledExactlyOnceWith("Clip fade", [{ op: "set_clip_fades", lane: "L1", block: "b1", fadeIn: null }]);
    expect(block()).not.toHaveProperty("fadeIn");
  });
  it("the gain line previews dB and commits one command", () => {
    const before = fixture(), r = rig(), from = { x: 120, y: clipGainY() };
    expect(hitBlock(r.context, from)?.part).toBe("gain");
    const to = { x: 120, y: from.y - 12 };
    r.gesture.down(from); r.gesture.move(to);
    expect(r.draft()![0]!.block.gainDb).toBe(6);
    expect(r.edit).not.toHaveBeenCalled();
    r.gesture.up(to);
    expect(r.edit).toHaveBeenCalledExactlyOnceWith("Clip gain", [{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: 6 }]);
    undoRestores(before);
  });
  it("cancelled drags and taps send nothing, and controls never double-tap-delete", () => {
    const r = rig();
    r.gesture.down({ x: 7, y: 10 }); r.gesture.move({ x: 87, y: 10 }); r.gesture.cancel();
    expect(r.draft()).toBeUndefined();
    for (let i = 0; i < 2; i++) { r.gesture.down({ x: 7, y: 10 }); r.gesture.up({ x: 7, y: 10 }); }
    expect(r.edit).not.toHaveBeenCalled();
  });
  it("double-clicking an audio title never deletes it before Properties can open", () => {
    const r = rig();
    for (let i = 0; i < 2; i++) { r.gesture.down({ x: 120, y: 10 }); r.gesture.up({ x: 120, y: 10 }); }
    expect(r.edit).not.toHaveBeenCalled();
  });
  it("selected overlapping clips win hit tests just as they win the drawing order", () => {
    const s = fixture(); s.lanes[0]!.blocks.push({ ...s.lanes[0]!.blocks[0]!, id: "b2", start: 6 });
    const r = rig(s);
    expect(hitBlock(r.context, { x: 313, y: 10 })).toMatchObject({ id: "b2", part: "body" });
    r.context.selection = ["b1"];
    expect(hitBlock(r.context, { x: 313, y: 10 })).toMatchObject({ id: "b1", part: "fadeOut" });
  });
  it("a fade leaves room for its opposite; gain clamps to the model limits", () => {
    const b = { ...block(), fadeOut: { beats: 6 } };
    expect(clipFade(b, "fadeIn", 5)).toEqual({ beats: 2, curve: "lin" });
    const r = rig(), from = { x: 120, y: clipGainY() };
    r.gesture.down(from); r.gesture.move({ x: 120, y: -500 }); r.gesture.up({ x: 120, y: -500 });
    expect(block().gainDb).toBe(12);
  });
});

it("crossfades overlapping audio in one envelope, with equal-power fades exactly the overlap", () => {
  const before = fixture();
  before.lanes[0]!.blocks.push({ ...before.lanes[0]!.blocks[0]!, id: "b2", start: 6 });
  synthStore.getState().loadSong(before, { sync: "memory" });
  const edit = vi.spyOn(synthStore.getState(), "edit");
  const commands = crossfadeCommands(audioOverlaps(before)[0]!);
  synthStore.getState().edit("Crossfade clips", json(commands));
  expect(edit).toHaveBeenCalledExactlyOnceWith("Crossfade clips", [
    { op: "set_clip_fades", lane: "L1", block: "b1", fadeIn: null, fadeOut: { beats: 2, curve: "eq" } },
    { op: "set_clip_fades", lane: "L1", block: "b2", fadeIn: { beats: 2, curve: "eq" }, fadeOut: null },
  ]);
  expect(block().fadeOut).toEqual({ beats: 2, curve: "eq" });
  expect(synthStore.getState().song.lanes[0]!.blocks[1]!.fadeIn).toEqual({ beats: 2, curve: "eq" });
  for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(fadeValue(t, "eq") ** 2 + fadeValue(1 - t, "eq") ** 2).toBeCloseTo(1);
  undoRestores(before);
});
it("ignores disjoint, different-lane and contained audio for crossfade pairing", () => {
  const s = fixture(), b = s.lanes[0]!.blocks[0]!;
  s.lanes[0]!.blocks.push({ ...b, id: "inside", start: 2, length: 2 }, { ...b, id: "next", start: 8 });
  s.lanes[1]!.blocks.push({ ...b, id: "other", start: 6 });
  expect(audioOverlaps(s)).toEqual([]);
});
it("the overlap drawing uses the actual fade lengths, including a longer incoming fade", () => {
  const s = fixture(), left = s.lanes[0]!.blocks[0]!;
  left.fadeOut = { beats: 2 };
  s.lanes[0]!.blocks.push({ ...left, id: "b2", start: 6, fadeIn: { beats: 4 } });
  const overlap = audioOverlaps(s)[0]!;
  expect(crossfadePoints(overlap, "left", 100).split(" ").at(-1)).toBe("100,40");
  expect(crossfadePoints(overlap, "right", 100).split(" ").at(-1)).toBe("100,20");
});
it("properties gain/fade/curve changes each send one undoable envelope", () => {
  for (const change of [{ gainDb: -4.2 }, { fadeIn: { beats: 1.25, curve: "exp" as const } }, { fadeOut: { beats: 2, curve: "eq" as const } }]) {
    const before = fixture(); synthStore.getState().loadSong(before, { sync: "memory" });
    const edit = vi.spyOn(synthStore.getState(), "edit");
    synthStore.getState().edit("Clip properties", json(clipPropertyCommands(before, "L1", "b1", change)));
    expect(edit).toHaveBeenCalledExactlyOnceWith("Clip properties", [{ op: "set_clip_fades", lane: "L1", block: "b1", ...change }]);
    expect(block()).toMatchObject(change);
    undoRestores(before); edit.mockRestore();
  }
});
it("properties source changes copy-on-write in the same envelope and undo restores sharing", () => {
  const before = fixture(), first = before.lanes[0]!.blocks[0]!;
  before.lanes[0]!.blocks.push({ ...first, id: "b2", start: 8 });
  synthStore.getState().loadSong(before, { sync: "memory" });
  const commands = clipPropertyCommands(before, "L1", "b1", { srcIn: 1, srcOut: 3, loop: false, mode: "stretch" });
  expect(commands.map((c) => c.op)).toEqual(["make_unique", "update"]);
  synthStore.getState().edit("Clip properties", json(commands));
  const now = synthStore.getState().song;
  expect(block().pattern).not.toBe("a");
  expect(now.patterns.find((p) => p.id === block().pattern)).toMatchObject({ srcIn: 1, srcOut: 3, loop: false, stretch: { mode: "stretch" } });
  expect(now.patterns.find((p) => p.id === "a")).toEqual(before.patterns[0]);
  undoRestores(before);
});
it("clearing Source out uses null and survives JSON undo", () => {
  const before = fixture(), p = before.patterns[0]!;
  if (p.kind !== "audio") throw new Error("fixture");
  p.srcOut = 3;
  const commands = clipPropertyCommands(before, "L1", "b1", { srcOut: null });
  expect(commands).toEqual([{ op: "update", coll: "patterns", id: "a", patch: { srcOut: null } }]);
  const done = applyCommands(before, json(commands));
  expect(done.song.patterns[0]).not.toHaveProperty("srcOut");
  expect(applyCommands(done.song, json(done.inverse)).song.patterns).toEqual(before.patterns);
});
it("properties opens through the installed audio editor, and reset is one JSON-safe command", () => {
  const opened = vi.fn(), remove = installAudioClipOpen(opened);
  try { EDITOR_VERBS["clip.properties"]!({ kind: "clip", lane: "L1", block: "b1" }); }
  finally { remove(); }
  expect(opened).toHaveBeenCalledExactlyOnceWith("L1", "b1");
  const before = applyCommands(fixture(), [clipLevelCommand("L1", "b1", { gainDb: -3, fadeIn: { beats: 2 }, fadeOut: { beats: 1 } })]).song;
  synthStore.getState().loadSong(before, { sync: "memory" });
  const edit = vi.spyOn(synthStore.getState(), "edit");
  EDITOR_VERBS["clip.fades-reset"]!({ kind: "clip", lane: "L1", block: "b1" });
  expect(edit).toHaveBeenCalledExactlyOnceWith("Reset clip gain and fades", [{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: null, fadeIn: null, fadeOut: null }]);
  for (const key of ["gainDb", "fadeIn", "fadeOut"]) expect(block()).not.toHaveProperty(key);
  undoRestores(before);
});
it("gain reset alone removes gain while preserving fades", () => {
  const before = applyCommands(fixture(), [clipLevelCommand("L1", "b1", { gainDb: 6, fadeIn: { beats: 2 } })]).song;
  synthStore.getState().loadSong(before, { sync: "memory" });
  const edit = vi.spyOn(synthStore.getState(), "edit");
  synthStore.getState().edit("Reset clip gain", [clipLevelCommand("L1", "b1", { gainDb: 0 })]);
  expect(edit).toHaveBeenCalledExactlyOnceWith("Reset clip gain", [{ op: "set_clip_fades", lane: "L1", block: "b1", gainDb: null }]);
  expect(block()).not.toHaveProperty("gainDb"); expect(block().fadeIn).toEqual({ beats: 2 });
  undoRestores(before);
});
it("move, lane change, duplicate and JSON reload retain gain and fades", () => {
  const before = applyCommands(fixture(), [clipLevelCommand("L1", "b1", { gainDb: -5, fadeIn: { beats: 2, curve: "eq" }, fadeOut: { beats: 1, curve: "exp" } })]).song;
  const placed = placedOf(before), moved = moveBlocks(placed, ["b1"], 4, 1, ["L1", "L2"]);
  const copied = duplicateBlocks(before, moved, ["b1"]);
  const commands = diffBlocks(placed, copied.blocks);
  const done = applyCommands(before, json(commands));
  const reloaded = Song.parse(json(done.song));
  expect(reloaded.lanes[0]!.blocks).toEqual([]);
  expect(reloaded.lanes[1]!.blocks).toHaveLength(2);
  for (const b of reloaded.lanes[1]!.blocks) expect(b).toMatchObject({ gainDb: -5, fadeIn: { beats: 2, curve: "eq" }, fadeOut: { beats: 1, curve: "exp" } });
  expect(applyCommands(reloaded, json(done.inverse)).song.lanes).toEqual(before.lanes);
});
it("shortening a clip fits its existing fades and serializes removals", () => {
  const before = applyCommands(fixture(), [clipLevelCommand("L1", "b1", { fadeIn: { beats: 3 }, fadeOut: { beats: 2 } })]).song;
  const placed = placedOf(before), resized = resizeBlocks(placed, ["b1"], -6, 0.25);
  const done = applyCommands(before, json(diffBlocks(placed, resized)));
  expect(done.song.lanes[0]!.blocks[0]).toMatchObject({ length: 2, fadeIn: { beats: 2 } });
  expect(done.song.lanes[0]!.blocks[0]).not.toHaveProperty("fadeOut");
});

describe("clip waveform source clock", () => {
  const peaks = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1];
  const pattern = () => { const p = fixture().patterns[0]!; if (p.kind !== "audio") throw new Error("fixture"); return p; };
  it("shows the source window, a slice's offset and repeats", () => {
    const p = { ...pattern(), srcIn: 2, srcOut: 6 }, b = { ...block(), offset: 2, length: 8 };
    expect(peaksMini(peaks, 8, { block: b, pattern: p, duration: 8, bpm: 60 })).toEqual([0.5, 0.6, 0.3, 0.4, 0.5, 0.6, 0.3, 0.4]);
    expect(peaksMini(peaks, 8, { block: { ...b, offset: 18 }, pattern: p, duration: 8, bpm: 60 })).toEqual(peaksMini(peaks, 8, { block: b, pattern: p, duration: 8, bpm: 60 }));
    expect(seams({ ...b, offset: 18 }, p.lengthBeats)).toEqual([6]);
  });
  it("draws a one-shot's silent tail and source exhaustion as silence", () => {
    const p = { ...pattern(), loop: false, srcIn: 2, srcOut: 4 };
    expect(peaksMini(peaks, 8, { block: { ...block(), length: 8 }, pattern: p, duration: 8, bpm: 60 })).toEqual([0.3, 0.4, 0, 0, 0, 0, 0, 0]);
    expect(peaksMini(peaks, 4, { block: { ...block(), length: 4, offset: 6 }, pattern: { ...p, srcIn: 0, srcOut: 8 }, duration: 8, bpm: 60 })).toEqual([0.7, 1, 0, 0]);
  });
  it("uses measured source tempo, tape pitch and clip gain", () => {
    const p = { ...pattern(), stretch: { sourceBpm: 120, semitones: 12, mode: "stretch" as const } };
    expect(peaksMini(peaks, 4, { block: { ...block(), length: 8 }, pattern: p, duration: 8, bpm: 60 })).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(peaksMini(peaks, 4, { block: { ...block(), length: 8 }, pattern: { ...p, stretch: { ...p.stretch, mode: "tape" } }, duration: 8, bpm: 60 })).toEqual([0.1, 0.3, 0.5, 0.7]);
    expect(peaksMini([0.5, 1], 2, { block: { ...block(), length: 2, gainDb: -6.020599913279624 }, pattern: pattern(), duration: 2, bpm: 60 })).toEqual([0.25, 0.5]);
  });
});
