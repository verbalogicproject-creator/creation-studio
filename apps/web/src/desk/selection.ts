// The workspace owns focus; changing it is never a song edit or an undo step.
import type { Song, Workspace } from "@creation-studio/synth";
import { synthStore } from "../pages/Synth/store.ts";
import { setPlaylist, usePlaylist } from "../pages/Synth/playlistui.ts";
import { clipChannel, type TimeRange } from "../pages/Synth/playlist.ts";
import { workspaceStore, useWorkspace } from "./workspace.ts";
import { session } from "../pages/Synth/session.ts";

export type Selection = Workspace["selection"];
export const getSelection = (): Selection => workspaceStore.getState().selection;
/** Selectors should return an id/primitive, or an existing memoised value. */
export const useSelection = <T,>(selector: (selection: Selection) => T): T => useWorkspace((s) => selector(s.selection));
export function setSelection(selection: Selection): void { workspaceStore.getState().setSelection(selection); }
/** Time selection and playback loop are one; neither selecting nor clearing enters undo. */
export function selectRange(range: TimeRange): void {
  if (!Number.isFinite(range.start) || !Number.isFinite(range.end) || range.start < 0 || range.end <= range.start) return;
  const state = synthStore.getState();
  if (!state.commitQuiet("Select time range", [{ op: "set", field: "loop", value: { enabled: true, ...range } }])) return;
  setSelection({ ...getSelection(), range });
}
export function clearRange(): void {
  const state = synthStore.getState();
  if (!state.commitQuiet("Clear time range", [{ op: "set", field: "loop", value: { ...state.song.loop, enabled: false } }])) return;
  const { range, ...selection } = getSelection();
  void range;
  setSelection(selection);
}
export function selectClip(lane: string, block: string, song = synthStore.getState().song): void {
  const clip = song.lanes.find((l) => l.id === lane)?.blocks.find((b) => b.id === block);
  const pattern = song.patterns.find((p) => p.id === clip?.pattern);
  if (pattern) {
    if (!usePlaylist.getState().selected.includes(block)) setPlaylist({ selected: [block] });
    setSelection({ ...getSelection(), lane, pattern: pattern.id, channel: clipChannel(song, pattern, lane) });
  }
}
export function selectChannel(channel: string, song = synthStore.getState().song): void {
  if (!song.channels.some((c) => c.id === channel)) return;
  const current = getSelection();
  const pattern = song.patterns.find((p) => p.id === current.pattern && p.kind === "midi" && p.notes[channel] !== undefined)
    ?? song.patterns.find((p) => p.kind === "midi" && p.notes[channel] !== undefined);
  const lane = song.lanes.find((l) => l.id === current.lane && l.channel === channel) ?? song.lanes.find((l) => l.channel === channel)
    ?? song.lanes.find((l) => l.blocks.some((b) => b.pattern === pattern?.id));
  setSelection({ ...current, channel, pattern: pattern?.id, lane: lane?.id });
}
export function selectLane(lane: string, song = synthStore.getState().song): void {
  const home = song.lanes.find((l) => l.id === lane);
  if (!home) return;
  const pattern = home.blocks.find((b) => b.pattern === getSelection().pattern)?.pattern ?? home.blocks[0]?.pattern;
  const p = song.patterns.find((p) => p.id === pattern);
  setSelection({ ...getSelection(), lane, channel: home.channel ?? (p ? clipChannel(song, p, lane) : getSelection().channel), pattern });
}
/** FL keeps one channel selected at all times: when none is (a new song, the selected track deleted), the first instrument is. */
export function ensureSelected(song: Song = synthStore.getState().song): void {
  const current = getSelection().channel;
  if (current !== undefined && song.channels.some((c) => c.id === current)) return;
  const first = song.channels.find((c) => c.kind === "instrument" && c.instrument !== undefined);
  if (first) selectChannel(first.id, song);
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
  if (a.id !== b.id || a.channels !== b.channels || a.patterns !== b.patterns || a.lanes !== b.lanes || a.oracle !== b.oracle) {
    workspaceStore.getState().reconcile(a);
    // After the workspace has switched to this song's saved layout (its own subscription), not before.
    queueMicrotask(ensureSelected);
  }
});
// The selected track is the armed one (T27, task L): it is monitored before the first key, so a key never takes the
// render-ahead path (about 0.4 s while playing). Picking another track moves the arm; clearing the selection keeps it.
workspaceStore.subscribe((s, previous) => {
  const channel = s.selection.channel;
  if (!channel || channel === previous.selection.channel) return;
  if (synthStore.getState().song.channels.some((c) => c.id === channel && c.instrument !== undefined)) session.armSelected(channel);
});
