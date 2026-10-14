import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { applyCommands, Workspace } from "@creation-studio/synth";
vi.mock("../../pages/Synth/store.ts", async (actual) => {
  const module = await actual<typeof import("../../pages/Synth/store.ts")>();
  return { ...module, useSynth: (select: Parameters<typeof module.useSynth>[0]) => select(module.synthStore.getState()) };
});
import { elements } from "../../pages/page-test-support.ts";
import { DrumRoll } from "../../pages/Synth/parts/DrumRoll.tsx";
import { RollView } from "../../pages/Synth/parts/RollView.tsx";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { addTrackCommands } from "../../pages/Synth/addtrack.ts";
import { openTarget } from "../../pages/Synth/playlist.ts";
import { getSelection, selectClip } from "../selection.ts";
import { workspaceStore } from "../workspace.ts";
import { memoryFor } from "./memory.ts";
import { newClip, openEditorTarget, openPatternEditor } from "./actions.ts";

beforeEach(() => {
  let song = psyTemplate();
  for (let i = 0; i < 3; i++) song = applyCommands(song, addTrackCommands(song, "fm")!).song;
  synthStore.getState().loadSong(song, { sync: "memory" });
  workspaceStore.getState().load(Workspace.parse({}));
});
it("three selected clips leave one roll at the last clip, and its real pattern dropdown switches in place", () => {
  const song = synthStore.getState().song, clips = song.lanes.slice(-3);
  const target = openTarget(song, clips[0]!.id, clips[0]!.blocks[0]!.id);
  if (target?.kind !== "roll") throw new Error("Expected melodic editor");
  const id = openEditorTarget(target);
  for (const lane of clips.slice(1)) selectClip(lane.id, lane.blocks[0]!.id);
  const win = workspaceStore.getState().windows.find((w) => w.id === id)!;
  expect(workspaceStore.getState().windows.filter((w) => w.type === "roll")).toHaveLength(1);
  expect(win.ref).toEqual({ kind: "pattern", id: clips[2]!.blocks[0]!.pattern });
  const memory = memoryFor(song, win);
  expect(memory.roll.getState()).toMatchObject({ pattern: clips[2]!.blocks[0]!.pattern, channel: clips[2]!.channel });
  // SSR uses the initial snapshot; point this test's snapshot at the current editor memory.
  memory.roll.getInitialState = memory.roll.getState;
  let tree: ReactElement | undefined;
  function Probe() { tree = RollView({ tools: true, memory: memory.roll, onSubject: (pattern, channel) => openPatternEditor("roll", pattern, channel) }); return tree; }
  renderToStaticMarkup(<Probe />);
  const dropdown = elements(tree).find((el) => el.props["data-ctl"] === "roll.pattern")!;
  expect(dropdown).toBeDefined();
  dropdown.props.onChange({ target: { value: clips[0]!.blocks[0]!.pattern } });
  expect(workspaceStore.getState().windows.filter((w) => w.type === "roll").map((w) => w.id)).toEqual([id]);
  expect(memory.roll.getState().pattern).toBe(clips[0]!.blocks[0]!.pattern);
  expect(getSelection().pattern).toBe(clips[0]!.blocks[0]!.pattern);
  expect(workspaceStore.getState().focused).toBe(id);
  // A second Kick must edit that Kick, rather than drumRows' first Kick in the song.
  expect(synthStore.getState().edit("Add Kick", addTrackCommands(synthStore.getState().song, "kick")!)).toBe(true);
  const next = synthStore.getState().song, kick = next.channels.at(-1)!, home = next.lanes.find((l) => l.channel === kick.id)!;
  const drumTarget = openTarget(next, home.id, home.blocks[0]!.id);
  if (drumTarget?.kind !== "drums") throw new Error("Expected steps editor");
  const stepsId = openEditorTarget(drumTarget);
  selectClip(clips[0]!.id, clips[0]!.blocks[0]!.id);
  selectClip(home.id, home.blocks[0]!.id);
  openEditorTarget(drumTarget);
  expect(workspaceStore.getState().windows.filter((w) => w.type === "steps")).toHaveLength(1);
  const stepsWin = workspaceStore.getState().windows.find((w) => w.id === stepsId)!;
  const steps = memoryFor(next, stepsWin);
  steps.roll.getInitialState = steps.roll.getState;
  expect(steps.roll.getState().channel).toBe(kick.id);
  const markup = renderToStaticMarkup(<DrumRoll tools memory={steps.steps} rollMemory={steps.roll} />);
  expect(markup).toContain(`${kick.name}: tap to hear`);
});
it("new clip uses the home channel before the selected channel, snaps to the bar, and selects and opens it", () => {
  const song = synthStore.getState().song, home = song.lanes.at(-1)!;
  workspaceStore.getState().setSelection({ channel: "kick", lane: home.id });
  expect(newClip({ lane: home.id, start: 11.9 })).toBe(true);
  const next = synthStore.getState().song, block = next.lanes.find((l) => l.id === home.id)!.blocks.at(-1)!;
  expect(block.start).toBe(8);
  const pattern = next.patterns.find((p) => p.id === block.pattern)!;
  expect(pattern.kind === "midi" && Object.keys(pattern.notes)).toEqual([home.channel]);
  expect(getSelection()).toEqual({ channel: home.channel, lane: home.id, pattern: pattern.id });
  expect(workspaceStore.getState().windows.at(-1)).toMatchObject({ type: "roll", ref: { kind: "pattern", id: pattern.id } });
  expect(synthStore.getState().undoStack).toHaveLength(1);
});
