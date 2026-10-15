import { beforeEach, expect, it } from "vitest";
import { Workspace } from "@creation-studio/synth";
import { synthStore } from "../pages/Synth/store.ts";
import { releaseArm, useLive, wantArm } from "../pages/Synth/audio.ts";
import { psyTemplate } from "../pages/Synth/template.ts";
import { createWorkspaceStore, snapshotOf, workspaceStore } from "./workspace.ts";
import { ensureSelected, getSelection, selectChannel, selectClip, selectLane, setSelection, stepChannel } from "./selection.ts";

beforeEach(() => { synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }); workspaceStore.getState().load(Workspace.parse({})); });
it("sets clip, lane and track focus in the workspace, walks tracks and prunes a removed track", () => {
  const song = synthStore.getState().song;
  const lane = song.lanes[0]!, block = lane.blocks[0]!;
  selectClip(lane.id, block.id);
  expect(getSelection()).toMatchObject({ pattern: block.pattern, lane: lane.id });
  selectChannel(song.channels[0]!.id);
  stepChannel(1); expect(getSelection().channel).toBe(song.channels[1]!.id);
  stepChannel(-1); expect(getSelection().channel).toBe(song.channels[0]!.id);
  stepChannel(-1); expect(getSelection().channel).toBe(song.channels[0]!.id);
  selectLane(lane.id); expect(getSelection().lane).toBe(lane.id);
  setSelection({ channel: "bass", pattern: block.pattern, lane: lane.id });
  expect(synthStore.getState().undoStack).toHaveLength(0);
  expect(synthStore.getState().edit("Remove bass", [{ op: "remove_track", channel: "bass" }])).toBe(true);
  expect(getSelection().channel).toBeUndefined();
  expect(getSelection().pattern).toBe(block.pattern);
  ensureSelected(); // what the next microtask does: FL always has a selected channel
  expect(synthStore.getState().song.channels.some((c) => c.id === getSelection().channel)).toBe(true);
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
  const store = createWorkspaceStore(storage); store.getState().switchSong(song.id);
  store.getState().load(Workspace.parse({ selection: { channel: "kick", pattern: block.pattern, lane: lane.id }, keymap: { "tool.paint": "B" } }));
  const reload = createWorkspaceStore(storage); reload.getState().switchSong(song.id);
  expect(snapshotOf(reload.getState())).toEqual(snapshotOf(store.getState()));
  expect(reload.getState().selection.channel).toBe("kick");
  expect(reload.getState().keymap["tool.paint"]).toBe("B");
});
it("arms the selected track before any key (task L), and keeps the arm when the selection clears", () => {
  useLive.setState({ wanted: null });
  selectChannel("bass");
  expect(useLive.getState().wanted).toBe("bass");
  selectChannel("kick");
  expect(useLive.getState().wanted).toBe("kick");
  setSelection({});
  expect(useLive.getState().wanted).toBe("kick");
  // A view that played its own track lets go: the selected track stays armed, never nothing.
  wantArm("bass"); releaseArm("bass");
  expect(useLive.getState().wanted).toBe("kick");
});

