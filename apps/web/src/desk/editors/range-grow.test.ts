import { beforeEach, describe, expect, it } from "vitest";
import { Workspace } from "@creation-studio/synth";
import { synthStore } from "../../pages/Synth/store.ts";
import { usePlaylist } from "../../pages/Synth/playlistui.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { workspaceStore } from "../workspace.ts";
import { getSelection, selectRange } from "../selection.ts";
import { EDITOR_VERBS } from "./verbs.ts";

const duplicates = () => synthStore.getState().undoStack.filter((entry) => entry.label === "Duplicate range").length;
beforeEach(() => { synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }); workspaceStore.getState().load(Workspace.parse({})); usePlaylist.setState({ selected: [] }); });
describe("Ctrl+B grows the range over its copy", () => {
  it("sends one duplicate_range and the range doubles from its start, every press", () => {
    selectRange({ start: 0, end: 4 });
    const before = duplicates();
    EDITOR_VERBS["clip.duplicate"]!();
    expect(duplicates()).toBe(before + 1);
    expect(getSelection().range).toEqual({ start: 0, end: 8 });
    expect(synthStore.getState().song.loop).toMatchObject({ enabled: true, start: 0, end: 8 });
    EDITOR_VERBS["clip.duplicate"]!();
    expect(getSelection().range).toEqual({ start: 0, end: 16 });
    selectRange({ start: 4, end: 8 });
    EDITOR_VERBS["range.duplicate"]!();
    expect(getSelection().range).toEqual({ start: 4, end: 12 });
  });
  it("leaves an explicit range target alone", () => {
    selectRange({ start: 0, end: 4 });
    EDITOR_VERBS["range.duplicate"]!({ kind: "clip", range: { start: 8, end: 12 } });
    expect(getSelection().range).toEqual({ start: 0, end: 4 });
  });
  it("without a range the clip path is unchanged", () => {
    const song = synthStore.getState().song, lane = song.lanes[0]!, block = lane.blocks[0]!;
    const before = duplicates(), clips = song.lanes.flatMap((l) => l.blocks).length;
    EDITOR_VERBS["clip.duplicate"]!({ kind: "clip", lane: lane.id, block: block.id });
    expect(duplicates()).toBe(before);
    expect(synthStore.getState().song.lanes.flatMap((l) => l.blocks).length).toBeGreaterThan(clips);
    expect(getSelection().range).toBeUndefined();
  });
});
