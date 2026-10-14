// The workspace owns focus; changing it is never a song edit or an undo step.
import type { Song, Workspace } from "@creation-studio/synth";
import { synthStore } from "../pages/Synth/store.ts";
import { setPlaylist, usePlaylist } from "../pages/Synth/playlistui.ts";
import { clipChannel } from "../pages/Synth/playlist.ts";
import { workspaceStore, useWorkspace } from "./workspace.ts";

export type Selection = Workspace["selection"];
export const getSelection = (): Selection => workspaceStore.getState().selection;
/** Selectors should return an id/primitive, or an existing memoised value. */
export const useSelection = <T,>(selector: (selection: Selection) => T): T => useWorkspace((s) => selector(s.selection));
export function setSelection(selection: Selection): void { workspaceStore.getState().setSelection(selection); }
export function selectClip(lane: string, block: string, song = synthStore.getState().song): void {
  const clip = song.lanes.find((l) => l.id === lane)?.blocks.find((b) => b.id === block);
  const pattern = song.patterns.find((p) => p.id === clip?.pattern);
  if (pattern) {
    if (!usePlaylist.getState().selected.includes(block)) setPlaylist({ selected: [block] });
    setSelection({ lane, pattern: pattern.id, channel: clipChannel(song, pattern, lane) });
  }
}
export function selectChannel(channel: string, song = synthStore.getState().song): void {
  if (!song.channels.some((c) => c.id === channel)) return;
  const current = getSelection();
  const pattern = song.patterns.find((p) => p.id === current.pattern && p.kind === "midi" && p.notes[channel] !== undefined)
    ?? song.patterns.find((p) => p.kind === "midi" && p.notes[channel] !== undefined);
  const lane = song.lanes.find((l) => l.id === current.lane && l.channel === channel) ?? song.lanes.find((l) => l.channel === channel)
    ?? song.lanes.find((l) => l.blocks.some((b) => b.pattern === pattern?.id));
  setSelection({ channel, pattern: pattern?.id, lane: lane?.id });
}
export function selectLane(lane: string, song = synthStore.getState().song): void {
  const home = song.lanes.find((l) => l.id === lane);
  if (!home) return;
  const pattern = home.blocks.find((b) => b.pattern === getSelection().pattern)?.pattern ?? home.blocks[0]?.pattern;
  const p = song.patterns.find((p) => p.id === pattern);
  setSelection({ lane, channel: home.channel ?? (p ? clipChannel(song, p, lane) : getSelection().channel), pattern });
}
export function stepChannel(direction: -1 | 1, song: Song = synthStore.getState().song): void {
  const index = song.channels.findIndex((c) => c.id === getSelection().channel);
  const next = index < 0 ? (direction === 1 ? 0 : song.channels.length - 1) : Math.max(0, Math.min(song.channels.length - 1, index + direction));
  const channel = song.channels[next];
  if (channel) selectChannel(channel.id, song);
}
// Keep references valid even without a mounted editor (deletes, undo and project loading).
synthStore.subscribe((s, previous) => {
  // Only a structural change can orphan a reference; a parameter edit leaves the workspace alone.
  const a = s.song, b = previous.song;
  if (a.id !== b.id || a.channels !== b.channels || a.patterns !== b.patterns || a.lanes !== b.lanes || a.oracle !== b.oracle) workspaceStore.getState().reconcile(a);
});
