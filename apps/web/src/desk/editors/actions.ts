import type { OpenTarget } from "../../pages/Synth/playlist.ts";
import { clipChannel, openTarget } from "../../pages/Synth/playlist.ts";
import { newPatternCommands } from "../../pages/Synth/roll.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { headNode } from "../../pages/Synth/params.ts";
import { setPlaylist, usePlaylist } from "../../pages/Synth/playlistui.ts";
import { workspaceStore } from "../workspace.ts";
import { getSelection, selectChannel, selectClip, setSelection } from "../selection.ts";
import { memoryFor } from "./memory.ts";
import type { DropPlan } from "./drops.ts";

/** Retarget the roll and steps windows without opening, focusing or moving any window. Instrument windows stay on their own track (FL: each channel's plugin window is its own). */
export function followSelection(): void {
  const song = synthStore.getState().song, { channel, pattern, lane } = getSelection();
  const clips = song.lanes.find((l) => l.id === lane)?.blocks.filter((b) => b.pattern === pattern);
  const block = clips?.find((b) => usePlaylist.getState().selected.includes(b.id))?.id ?? clips?.[0]?.id;
  const ws = workspaceStore.getState();
  for (const win of ws.windows) {
    if (win.type !== "roll" && win.type !== "steps") continue;
    const memory = memoryFor(song, win), old = memory.roll.getState();
    if (old.pattern !== pattern || old.channel !== channel || old.block !== block) {
      memory.roll.setState({ pattern, channel, block, selected: [], view: undefined });
      const track = song.channels.find((c) => c.id === channel);
      const module = track && headNode(track)?.module.id;
      memory.steps.setState({ page: 0, row: module === "kick" ? "kick" : "pad1" });
    }
  }
  const windows = ws.windows.map((win) => {
    if ((win.type === "roll" || win.type === "steps") && pattern && (win.ref.kind !== "pattern" || win.ref.id !== pattern)) return { ...win, ref: { kind: "pattern" as const, id: pattern } };
    return win;
  });
  if (windows.some((win, i) => win !== ws.windows[i])) workspaceStore.setState({ windows });
}
workspaceStore.subscribe((s, previous) => { if (s.selection !== previous.selection) followSelection(); });

export function openEditorTarget(target: Extract<OpenTarget, { kind: "roll" | "drums" }>): string {
  setSelection({ channel: target.channel, pattern: target.pattern, lane: target.lane });
  const type = target.kind === "drums" ? "steps" : "roll";
  const id = workspaceStore.getState().open(type, { kind: "pattern", id: target.pattern });
  const memory = memoryFor(synthStore.getState().song, { id, ref: { kind: "pattern", id: target.pattern } });
  memory.roll.setState({ pattern: target.pattern, channel: target.channel, block: target.block, selected: [] });
  return id;
}
export function openPatternEditor(type: "roll" | "steps", pattern: string, channel?: string): void {
  const song = synthStore.getState().song;
  const lane = song.lanes.find((l) => l.id === getSelection().lane && l.blocks.some((b) => b.pattern === pattern)) ?? song.lanes.find((l) => l.blocks.some((b) => b.pattern === pattern));
  const source = song.patterns.find((p) => p.id === pattern);
  setSelection({ pattern, channel: channel ?? (source ? clipChannel(song, source, lane?.id) : undefined), lane: lane?.id });
  workspaceStore.getState().open(type, { kind: "pattern", id: pattern });
  followSelection();
}
export function openInstrument(channel: string): void {
  selectChannel(channel);
  workspaceStore.getState().open("instrument", { kind: "channel", id: channel });
}
export function openChannelNotes(channel: string): void {
  selectChannel(channel);
  const song = synthStore.getState().song, selection = getSelection();
  const lane = song.lanes.find((l) => l.id === selection.lane);
  const block = lane?.blocks.find((b) => b.pattern === selection.pattern);
  const target = lane && block && openTarget(song, lane.id, block.id);
  if (target?.kind === "roll" || target?.kind === "drums") openEditorTarget({ ...target, channel });
  else newClip({ channel, lane: lane?.id });
}
export function newClip(at: { channel?: string; lane?: string; start?: number } = {}): boolean {
  const selection = getSelection(), song = synthStore.getState().song;
  const lane = at.lane ?? (at.channel ? song.lanes.find((l) => l.channel === at.channel)?.id : selection.lane);
  const channel = song.lanes.find((l) => l.id === lane)?.channel ?? at.channel ?? selection.channel;
  if (!channel || !song.channels.some((c) => c.id === channel && c.kind === "instrument")) { synthStore.getState().setNotice("Select an instrument track before making a clip."); return false; }
  const start = at.start ?? song.lanes.find((l) => l.id === lane)?.blocks.find((b) => b.pattern === selection.pattern)?.start ?? 0;
  const made = newPatternCommands(song, 1, { channel, lane, start });
  if (!synthStore.getState().edit("New clip", made.commands)) return false;
  selectClip(made.lane, made.block);
  setPlaylist({ selected: [made.block], paint: made.id });
  const target = openTarget(synthStore.getState().song, made.lane, made.block);
  if (target?.kind === "roll" || target?.kind === "drums") openEditorTarget(target);
  return true;
}
export function finishAddedTrack(channel: string): void {
  selectChannel(channel);
  const song = synthStore.getState().song;
  const selection = getSelection(), lane = song.lanes.find((l) => l.id === selection.lane);
  const block = lane?.blocks.find((b) => b.pattern === selection.pattern);
  const target = lane && block && openTarget(song, lane.id, block.id);
  if (target?.kind === "roll" || target?.kind === "drums") openEditorTarget(target);
  // An audio track has no instrument to show: a dropped loop stays on the playlist, as in FL (found by ~/pw/desk-preg06.mjs:
  // an empty instrument window opened over the clip you were about to fade).
  if (song.channels.find((c) => c.id === channel)?.kind !== "audio") openInstrument(channel);
  revealLane(song.lanes.find((l) => l.channel === channel)?.id);
}
/** Scroll the playlist so a lane that was just made is in view (after the next frame, when its row exists). */
function revealLane(lane: string | undefined): void {
  if (!lane || typeof document === "undefined") return;
  requestAnimationFrame(() => {
    const row = [...document.querySelectorAll<HTMLElement>("[data-lane]")].find((el) => el.dataset.lane === lane && el.closest("[data-window=\"playlist\"]"));
    row?.scrollIntoView({ block: "nearest" });
  });
}
/** The phone's AddTrackSheet uses the same song envelopes; a mounted desk follows its completed add too. */
let trackUsers = 0;
let stopTrackFollow: (() => void) | undefined;
export function installTrackFollow(): () => void {
  trackUsers++;
  if (!stopTrackFollow) stopTrackFollow = synthStore.subscribe((s, previous) => {
    if (s.song.id !== previous.song.id || s.song === previous.song || s.log.at(-1)?.source !== "ui" || s.log === previous.log) return;
    const added = s.song.channels.find((c) => c.kind === "instrument" && !previous.song.channels.some((old) => old.id === c.id));
    if (added) finishAddedTrack(added.id);
  });
  return () => { if (--trackUsers === 0) { stopTrackFollow?.(); stopTrackFollow = undefined; } };
}
export function commitDrop(plan: DropPlan): boolean {
  const store = synthStore.getState();
  if ("problem" in plan) { store.setNotice(plan.problem); return false; }
  const before = store.song;
  const ok = store.edit(plan.label, plan.commands);
  if (ok) {
    const song = synthStore.getState().song;
    const added = song.channels.find((c) => !before.channels.some((old) => old.id === c.id));
    if (added) finishAddedTrack(added.id);
    else {
      const placed = song.lanes.flatMap((l) => l.blocks.filter((b) => !before.lanes.some((old) => old.blocks.some((o) => o.id === b.id))).map((b) => ({ lane: l.id, block: b.id })))[0];
      if (placed) { selectClip(placed.lane, placed.block); if (!before.lanes.some((l) => l.id === placed.lane)) revealLane(placed.lane); }
    }
  }
  synthStore.getState().setNotice(ok ? undefined : synthStore.getState().error ?? "This drop was refused.");
  return ok;
}
