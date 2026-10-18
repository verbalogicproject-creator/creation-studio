// Shared editor actions; menus and keys consume this same table (lane D2).
import type { Command } from "@creation-studio/synth";
import type { VerbTarget } from "../verbs.ts";
import { getSelection, selectClip, selectRange, stepChannel } from "../selection.ts";
import { workspaceStore } from "../workspace.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { usePlaylist, setPlaylist } from "../../pages/Synth/playlistui.ts";
import { rangeCommand, type RangeAction, clipChannel, addLaneCommands, deleteLaneCommand, diffBlocks, duplicateBlocks, makeUniqueBlock, muteBlocks, muteLaneCommand, openTarget, placedOf, renameLaneCommand } from "../../pages/Synth/playlist.ts";
import { headNode } from "../../pages/Synth/params.ts";
import { freshIds, gridBeats, quantizeCommand } from "../../pages/Synth/roll.ts";
import { PALETTE, deleteTrackCommands, deleteTrackProblem, duplicateTrackCommand, renameTrackCommand, setColourCommand } from "../../pages/Synth/tracks.ts";
import { newClip, openChannelNotes, openEditorTarget, openInstrument } from "./actions.ts";
import { bakeTempo } from "./bake.ts";
import { uniqueShapeTileCommands } from "../../pages/Synth/shapes.ts";
import { memoryFor } from "./memory.ts";

export type EditorVerb = (target?: VerbTarget) => void | Promise<void>;
const edit = (label: string, commands: Command[]) => { if (commands.length) synthStore.getState().edit(label, commands); };
const selectedClips = (target: VerbTarget | undefined, block: string): string[] => target?.block ? [target.block] : usePlaylist.getState().selected.length ? usePlaylist.getState().selected : [block];
const one = (label: string, command: Command | undefined) => { if (command) edit(label, [command]); };
function subject(target?: VerbTarget) {
  const song = synthStore.getState().song, selection = getSelection();
  const selectedBlock = usePlaylist.getState().selected[0];
  const explicit = target?.block ?? (!target?.pattern ? selectedBlock : undefined);
  const clip = song.lanes.flatMap((l) => l.blocks.map((block) => ({ lane: l.id, block }))).find((p) => explicit ? p.block.id === explicit : p.block.pattern === (target?.pattern ?? selection.pattern) && (!selection.lane || p.lane === selection.lane));
  const lane = song.lanes.find((l) => l.id === (target?.lane ?? clip?.lane ?? selection.lane));
  const pattern = song.patterns.find((p) => p.id === (target?.pattern ?? clip?.block.pattern ?? selection.pattern));
  const channel = song.channels.find((c) => c.id === (target?.channel ?? (clip && pattern && (!target || target.kind === "clip") ? clipChannel(song, pattern, clip.lane) : undefined) ?? selection.channel ?? lane?.channel));
  return { song, clip, lane, pattern, channel };
}
let pendingAudioClip: { lane: string; block: string } | undefined;
let audioClipRequest: ((lane: string, block: string) => void) | undefined;
export function installAudioClipOpen(fn: (lane: string, block: string) => void): () => void { audioClipRequest = fn; if (pendingAudioClip) { fn(pendingAudioClip.lane, pendingAudioClip.block); pendingAudioClip = undefined; } return () => { if (audioClipRequest === fn) audioClipRequest = undefined; }; }
const clipOpen: EditorVerb = (target) => {
  const { song, clip } = subject(target);
  if (!clip) return;
  selectClip(clip.lane, clip.block.id);
  const open = openTarget(song, clip.lane, clip.block.id);
  if (open?.kind === "roll" || open?.kind === "drums") openEditorTarget(open);
  else if (open?.kind === "shape") workspaceStore.getState().open("shape", { kind: "shape", id: open.shape });
  else if (open?.kind === "audio") { workspaceStore.getState().open("playlist"); if (audioClipRequest) audioClipRequest(clip.lane, clip.block.id); else pendingAudioClip = { lane: clip.lane, block: clip.block.id }; }
};
function colour(channel: string | undefined): void {
  if (!channel) return;
  const chosen = window.prompt(`Track colour: ${PALETTE.map((p) => p.id).join(", ")}`);
  const cap = PALETTE.find((p) => p.id === chosen?.trim().toLowerCase());
  if (cap) one("Track colour", setColourCommand(synthStore.getState().song, channel, cap.id));
  else if (chosen !== null) synthStore.getState().setNotice("Choose a colour from the track palette.");
}
function notes(target: VerbTarget | undefined, action: "quantize" | "delete"): void {
  const { song, pattern, channel } = subject(target);
  if (!pattern || pattern.kind !== "midi" || !channel) return;
  const ws = workspaceStore.getState(), win = ws.windows.find((w) => w.id === (target?.window ?? ws.focused) && (w.type === "roll" || w.type === "steps"));
  const memory = win && memoryFor(song, win).roll.getState();
  const ids = target?.note ? [target.note] : memory?.selected ?? [];
  if (action === "quantize") one("Quantise notes", quantizeCommand({ pattern: pattern.id, channel: channel.id }, gridBeats(memory?.grid ?? "1/16"), memory?.strength ?? 1, ids));
  else edit("Delete notes", (pattern.notes[channel.id] ?? []).filter((n) => ids.includes(n.id)).map((n) => ({ op: "remove", coll: `patterns/${pattern.id}/notes/${channel.id}`, id: n.id })));
}
function editRange(action: RangeAction, target?: VerbTarget): void {
  const selection = getSelection(), range = target?.range ?? selection.range;
  if (!range) { synthStore.getState().setNotice("Select a time range on the playlist ruler first."); return; }
  if (action === "clear-track" && !selection.channel) { synthStore.getState().setNotice("Select a track before clearing it in the range."); return; }
  const labels: Record<RangeAction, string> = { duplicate: "Duplicate range", clear: "Clear range", "clear-track": "Clear track in range", slice: "Slice range", "insert-time": "Insert time", "delete-time": "Delete time" };
  const command = rangeCommand(action, range, `range-${crypto.randomUUID()}`, selection.channel);
  const done = synthStore.getState().edit(labels[action], [command]);
  // Ctrl+B on the selected range grows the range over its copy: 4, 8, 16, 32 beats in one press each.
  if (done && action === "duplicate" && !target?.range && selection.range) selectRange({ start: range.start, end: 2 * range.end - range.start });
}
export const EDITOR_VERBS: Record<string, EditorVerb> = {
  "select.prev-channel": () => stepChannel(-1),
  "select.next-channel": () => stepChannel(1),
  "clip.open": clipOpen,
  // An automation clip's Macros shape tile follows its copy (uniqueShapeTileCommands), as in the playlist's own menu.
  "clip.unique": (t) => { const { song, clip } = subject(t); if (!clip) return; const made = makeUniqueBlock(song, clip.lane, clip.block.id); if (!made) return; const { commands, notice } = uniqueShapeTileCommands(song, made.command); edit("Make clip unique", commands); if (notice) synthStore.getState().setNotice(notice); selectClip(clip.lane, clip.block.id); },
  "clip.duplicate": (t) => { if (t?.range || getSelection().range) return editRange("duplicate", t); const { song, clip } = subject(t); if (!clip) return; const before = placedOf(song), copied = duplicateBlocks(song, before, selectedClips(t, clip.block.id)); edit("Duplicate clip", diffBlocks(before, copied.blocks)); const made = copied.blocks.find((p) => copied.ids.includes(p.block.id)); if (made) { setPlaylist({ selected: copied.ids }); selectClip(made.lane, made.block.id); } },
  "clip.split-by-channel": (t) => { const { clip } = subject(t); if (clip) one("Split by track", { op: "split_pattern_by_channel", lane: clip.lane, block: clip.block.id, idPrefix: `split-${crypto.randomUUID()}` }); },
  "clip.rename": (t) => { const { pattern } = subject(t); if (!pattern) return; const name = window.prompt("Rename pattern", pattern.name)?.trim().slice(0, 80); if (name) one("Rename pattern", { op: "update", coll: "patterns", id: pattern.id, patch: { name } }); },
  "clip.colour": (t) => colour(subject(t).channel?.id),
  "clip.mute": (t) => { const { song, clip } = subject(t); if (clip) { const before = placedOf(song); edit("Mute clip", diffBlocks(before, muteBlocks(before, selectedClips(t, clip.block.id), !clip.block.muted))); } },
  "clip.delete": (t) => { const { song, clip } = subject(t); if (clip) { const ids = selectedClips(t, clip.block.id); edit("Delete clips", placedOf(song).filter((p) => ids.includes(p.block.id)).map((p) => ({ op: "remove", coll: `lanes/${p.lane}/blocks`, id: p.block.id }))); } },
  "lane.open-instrument": (t) => { const { lane } = subject(t); if (lane?.channel) openInstrument(lane.channel); },
  "lane.new-clip": (t) => { newClip({ lane: t?.lane ?? getSelection().lane, start: t?.beat }); },
  "lane.home": (t) => { const { song, lane } = subject(t); if (!lane) return; const channel = window.prompt(`Home track id (empty clears): ${song.channels.map((c) => `${c.id}: ${c.name}`).join(", ")}`, lane.channel ?? getSelection().channel ?? ""); if (channel !== null) one("Set lane home track", { op: "set_lane_channel", lane: lane.id, channel: channel.trim() || null }); },
  "lane.mute": (t) => { const { song, lane } = subject(t); if (lane) one("Mute lane", muteLaneCommand(song, lane.id)); },
  "lane.rename": (t) => { const { song, lane } = subject(t); if (!lane) return; const name = window.prompt("Rename lane", lane.name); if (name !== null) one("Rename lane", renameLaneCommand(song, lane.id, name)); },
  "lane.add-below": (t) => { const { song, lane } = subject(t); edit("Add lane", addLaneCommands(song, lane ? song.lanes.indexOf(lane) + 1 : song.lanes.length).commands); },
  "lane.delete": (t) => { const { song, lane } = subject(t); if (lane) one("Delete lane", deleteLaneCommand(song, lane.id)); },
  "note.quantize": (t) => notes(t, "quantize"),
  "note.delete": (t) => notes(t, "delete"),
  "channel.open-instrument": (t) => { const channel = t?.channel ?? getSelection().channel; if (channel) openInstrument(channel); },
  "channel.notes": (t) => { const channel = t?.channel ?? getSelection().channel; if (channel) openChannelNotes(channel); },
  "channel.new-clip": (t) => { const channel = t?.channel ?? getSelection().channel; newClip({ channel, lane: t?.lane, start: t?.beat }); },
  "channel.rename": (t) => { const { song, channel } = subject(t); if (!channel) return; const name = window.prompt("Rename track", channel.name); if (name !== null) one("Rename track", renameTrackCommand(song, channel.id, name)); },
  "channel.colour": (t) => colour(subject(t).channel?.id),
  "channel.mute": (t) => { const { channel } = subject(t); if (channel) synthStore.getState().setChannelMute(channel.id, !channel.mute); },
  "channel.solo": (t) => { const { channel } = subject(t); if (channel) synthStore.getState().setChannelSolo(channel.id, !channel.solo); },
  "channel.duplicate": (t) => {
    const { song, channel } = subject(t);
    if (!channel) return;
    const copy = duplicateTrackCommand(song, channel.id);
    if (!copy || copy.op !== "add") return;
    const id = copy.item.id, module = headNode(channel)?.module.id;
    const commands: Command[] = [copy];
    if (module === "oracle") {
      const grid = song.oracle.find((o) => o.id === channel.id);
      if (grid) commands.push({ op: "add", coll: "oracle", item: { ...structuredClone(grid), id } });
    } else {
      const lane = freshIds(song.lanes.map((l) => l.id), 1, "L")[0]!;
      if (module === "samplesynth" || channel.kind !== "instrument") commands.push({ op: "add", coll: "lanes", item: { id: lane, channel: id, name: copy.item.name, blocks: [] } });
      else commands.push({ op: "new_clip", channel: id, lane, start: 0, pattern: freshIds(song.patterns.map((p) => p.id), 1, "p")[0]!, block: freshIds(placedOf(song).map((p) => p.block.id), 1, "b")[0]! });
    }
    edit("Duplicate track", commands);
  },
  "channel.delete": (t) => { const { song, channel } = subject(t); if (!channel) return; const reason = deleteTrackProblem(song, channel.id); if (reason) synthStore.getState().setNotice(reason); else edit("Delete track", deleteTrackCommands(song, channel.id) ?? []); },
  "range.duplicate": (t) => editRange("duplicate", t),
  "range.clear": (t) => editRange("clear", t),
  "range.clear-track": (t) => editRange("clear-track", t),
  "range.slice": (t) => editRange("slice", t),
  "range.insert-time": (t) => editRange("insert-time", t),
  "range.delete-time": (t) => editRange("delete-time", t),
  "clip.bake-tempo": bakeTempo,
  "clip.split-repeats": (t) => { const { clip, pattern } = subject(t); if (clip && pattern && Math.min(clip.block.length, pattern.lengthBeats - (clip.block.offset % pattern.lengthBeats)) < clip.block.length - 1e-9) one("Split into repeats", { op: "split_into_repeats", lane: clip.lane, block: clip.block.id, idPrefix: `repeats-${crypto.randomUUID()}` }); },
  "song.split-repeats": () => { one("Split all into repeats", { op: "split_all_into_repeats", idPrefix: `repeats-${crypto.randomUUID()}` }); },
  "clip.properties": (t) => { if (subject(t).pattern?.kind !== "audio") { synthStore.getState().setNotice("Properties are available for an audio clip."); return; } return clipOpen(t); },
  "clip.fades-reset": (t) => { const { clip, pattern } = subject(t); if (clip && pattern?.kind === "audio") one("Reset clip gain and fades", { op: "set_clip_fades", lane: clip.lane, block: clip.block.id, gainDb: null, fadeIn: null, fadeOut: null }); else synthStore.getState().setNotice("Select an audio clip to reset its gain and fades."); },
  "note.mute": (t) => { const state = synthStore.getState(), ws = workspaceStore.getState(), win = ws.windows.find((w) => w.id === (t?.window ?? ws.focused) && !w.minimised && (w.type === "roll" || w.type === "steps")); if (!win) { state.setNotice("Focus the piano roll or steps and select the notes to mute."); return; } const memory = memoryFor(state.song, win).roll.getState(), pattern = state.song.patterns.find((p) => p.id === (t?.pattern ?? memory.pattern)), channel = t?.channel ?? memory.channel; const ids = t?.note && !memory.selected.includes(t.note) ? [t.note] : memory.selected; const notes = pattern?.kind === "midi" && channel ? pattern.notes[channel] ?? [] : [], selected = ids.map((id) => notes.find((n) => n.id === id)).filter((n) => n !== undefined); if (!pattern || !channel || !selected.length) { state.setNotice("Select notes in the piano roll, or Shift-click filled steps, then choose Mute or unmute notes."); return; } one("Mute selected notes", { op: "set_notes_muted", pattern: pattern.id, channel, ids: selected.map((n) => n.id), muted: !selected[0]!.muted }); },
};

export type EditorTool = "paint" | "select" | "delete" | "slice" | "mute";
export let setEditorTool: (windowId: string, tool: EditorTool) => boolean = () => false;
export function installEditorTool(fn: typeof setEditorTool): typeof setEditorTool { const prev = setEditorTool; setEditorTool = fn; return prev; }
