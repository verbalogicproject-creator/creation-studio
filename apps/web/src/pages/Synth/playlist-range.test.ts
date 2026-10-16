import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "@creation-studio/synth";
import { EDITOR_VERBS } from "../../desk/editors/verbs.ts";
import { routeOf } from "../../desk/contextmenu.ts";
import { resolveKey } from "../../desk/keymap.ts";
import { clearRange, getSelection, selectChannel, selectClip, selectLane, selectRange, setSelection } from "../../desk/selection.ts";
import { createWorkspaceStore, workspaceStore } from "../../desk/workspace.ts";
import { rangeFromDrag, rangeCommand, sliceClipCommand, type RangeAction } from "./playlist.ts";
import { sectionRange } from "./playlistsections.ts";
import { setPlaylist } from "./playlistui.ts";
import { synthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

beforeEach(() => {
  synthStore.getState().loadSong(psyTemplate(), { sync: "memory" });
  workspaceStore.getState().load(Workspace.parse({}));
  setPlaylist({ selected: [] });
});
// A spied `edit` must not outlive its test: a quiet commit (the growing range after Ctrl+B) copies the store's state, and with
// it the spy, beyond `restoreAllMocks`' reach. Put the real one back explicitly.
const realEdit = synthStore.getState().edit;
afterEach(() => { vi.restoreAllMocks(); synthStore.setState({ edit: realEdit }); });

it("snaps ruler endpoints in either direction and selects a section's span the same way", () => {
  expect(rangeFromDrag(0.3, 31.7, 4)).toEqual({ start: 0, end: 32 });
  expect(rangeFromDrag(9.13, 2.86, 0.25)).toEqual({ start: 2.75, end: 9.25 });
  expect(rangeFromDrag(-3, 2, 1)).toEqual({ start: 0, end: 2 });
  expect(rangeFromDrag(2.1, 2.2, 1)).toBeUndefined();
  expect(sectionRange({ start: 8, length: 16 }, 4)).toEqual({ start: 8, end: 24 });
});
it("range selection preserves undo and redo, enables the loop, and Escape's clear disables it quietly", () => {
  synthStore.getState().edit("Title", [{ op: "set", field: "title", value: "Range test" }]);
  synthStore.getState().undo();
  const before = synthStore.getState();
  selectRange(rangeFromDrag(0.3, 7.7, 4)!);
  expect(getSelection().range).toEqual({ start: 0, end: 8 });
  expect(synthStore.getState().song.loop).toEqual({ enabled: true, start: 0, end: 8 });
  expect(synthStore.getState().undoStack).toBe(before.undoStack);
  expect(synthStore.getState().redoStack).toBe(before.redoStack);
  selectChannel("bass"); selectLane("L1"); selectClip("L1", "b1");
  expect(getSelection().range).toEqual({ start: 0, end: 8 });
  clearRange();
  expect(getSelection().range).toBeUndefined();
  expect(synthStore.getState().song.loop.enabled).toBe(false);
  expect(synthStore.getState().undoStack).toBe(before.undoStack);
  expect(synthStore.getState().redoStack).toBe(before.redoStack);
});
it("saves and reloads a time selection with its other selection fields (R5)", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  const store = createWorkspaceStore(storage); store.getState().switchSong("range-song");
  store.getState().setSelection({ channel: "bass", range: { start: 4, end: 12 } });
  const reload = createWorkspaceStore(storage); reload.getState().switchSong("range-song");
  expect(reload.getState().selection).toEqual({ channel: "bass", range: { start: 4, end: 12 } });
});
it("routes the translucent range band to the shared range menu", () => {
  const attrs: Record<string, string> = { "data-ctl": "playlist.range", "data-range-start": "4", "data-range-end": "12" };
  expect(routeOf({ parentElement: null, getAttribute: (k) => attrs[k] ?? null }, synthStore.getState().song)).toEqual({ kind: "range", target: { kind: "range", range: { start: 4, end: 12 } }, select: {} });
});
const cases: [RangeAction, string, Record<string, unknown>][] = [
  ["duplicate", "duplicate_range", { start: 4, end: 12 }],
  ["clear", "clear_range", { start: 4, end: 12 }],
  ["clear-track", "clear_range", { start: 4, end: 12, channel: "bass" }],
  ["slice", "slice_range", { start: 4, end: 12 }],
  ["insert-time", "insert_time", { at: 4, beats: 8 }],
  ["delete-time", "delete_time", { start: 4, end: 12 }],
];
describe.each(cases)("range.%s", (action, op, args) => {
  it("sends one command in one envelope with a replay prefix", () => {
    setSelection({ channel: "bass", range: { start: 4, end: 12 } });
    const edit = vi.spyOn(synthStore.getState(), "edit").mockReturnValue(true);
    EDITOR_VERBS[`range.${action}`]!();
    expect(edit).toHaveBeenCalledExactlyOnceWith(expect.any(String), [{ op, ...args, idPrefix: expect.stringMatching(/^range-[0-9a-f-]+$/) }]);
    expect(rangeCommand(action, { start: 4, end: 12 }, "replay", "bass")).toEqual({ op, ...args, idPrefix: "replay" });
  });
  it("applies as one undoable song edit", () => {
    setSelection({ channel: "bass", range: { start: 4, end: 12 } });
    const before = synthStore.getState().song;
    EDITOR_VERBS[`range.${action}`]!();
    expect(synthStore.getState().error).toBeUndefined();
    expect(synthStore.getState().undoStack).toHaveLength(1);
    synthStore.getState().undo();
    expect(synthStore.getState().song.lanes).toEqual(before.lanes);
    expect(synthStore.getState().song.patterns).toEqual(before.patterns);
  });
});
it("refuses clear-track in words when no track is selected", () => {
  setSelection({ range: { start: 0, end: 8 } });
  EDITOR_VERBS["range.clear-track"]!();
  expect(synthStore.getState().notice).toContain("Select a track");
  expect(synthStore.getState().undoStack).toHaveLength(0);
});
it("Ctrl+B duplicates the range when present, and the selected clips otherwise, only in the playlist", () => {
  const key = { key: "b", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
  const command = resolveKey(key, { keymap: {}, focused: "playlist", pianoArmed: false })!;
  expect(command.id).toBe("clip.duplicate");
  expect(resolveKey(key, { keymap: {}, focused: "roll", pianoArmed: false })).toBeUndefined();
  selectRange({ start: 0, end: 8 });
  const edit = vi.spyOn(synthStore.getState(), "edit").mockReturnValue(true);
  EDITOR_VERBS[command.id]!();
  expect(edit).toHaveBeenLastCalledWith("Duplicate range", [expect.objectContaining({ op: "duplicate_range", start: 0, end: 8 })]);
  clearRange(); selectClip("L1", "b1"); edit.mockClear();
  EDITOR_VERBS[command.id]!();
  expect(edit).toHaveBeenCalledTimes(1);
  expect(edit.mock.calls[0]![0]).toBe("Duplicate clip");
  expect(edit.mock.calls[0]![1].some((c) => c.op === "add")).toBe(true);
});
it("the slice tool produces a replayable lane-scoped range command", () => {
  const block = synthStore.getState().song.lanes[0]!.blocks[0]!;
  expect(sliceClipCommand("L1", block, 4, "range-replay")).toEqual({ op: "slice_range", start: 4, end: block.start + block.length, lanes: ["L1"], blocks: [block.id], carryTails: true, idPrefix: "range-replay" });
  expect(sliceClipCommand("L1", block, block.start, "range-replay")).toBeUndefined();
});
