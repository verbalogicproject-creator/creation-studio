// What the Playlist remembers while the tab is open: the tool, the snap, the kind filter of the pattern strip, the pattern Paint puts down, the selection, and where it is
// scrolled and zoomed. Page-side only: none of it is in the song, so none of it is undoable (the BLOCKS are).
import { create } from "zustand";
import { setDroll } from "./drollui.ts";
import type { Kind, OpenTarget, PView, SnapId } from "./playlist.ts";
import { setRoll } from "./rollui.ts";
import type { Tool } from "./playlistgesture.ts";

export type PlaylistMemory = {
  tool: Tool;
  snap: SnapId;
  kind: Kind | "all";
  /** The pattern strip's search words (with the kind filter). */
  query: string;
  /** The pattern Paint puts down (a pattern id); undefined until one is chosen. */
  paint: string | undefined;
  selected: string[];
  /** Scroll and zoom; undefined until the lanes have a width to start from. */
  view: PView | undefined;
  /** The tool row is open (it folds away to give the lanes the room, as in the rolls). */
  tools: boolean;
};

export const PLAYLIST_DEFAULTS: PlaylistMemory = { tool: "select", snap: "auto", kind: "all", query: "", paint: undefined, selected: [], view: undefined, tools: true };

export const usePlaylist = create<PlaylistMemory>()(() => ({ ...PLAYLIST_DEFAULTS }));
export const setPlaylist = (patch: Partial<PlaylistMemory>) => usePlaylist.setState(patch);
export const resetPlaylist = () => usePlaylist.setState({ ...PLAYLIST_DEFAULTS });

/**
 * Open a notes block in its editor: the roll (or the drum roll) takes the block's pattern, track AND the block itself, so its playhead follows that block. Returns the view to go to.
 * A modulation or audio block is opened inside the Playlist (the shape editor, the take's settings), not here.
 */
export function openBlockInRoll(t: Extract<OpenTarget, { kind: "roll" | "drums" }>): "roll" | "drums" {
  setRoll({ pattern: t.pattern, block: t.block, channel: t.channel, selected: [], view: undefined });
  if (t.kind === "drums") setDroll({ view: "roll" });
  return t.kind === "drums" ? "drums" : "roll";
}
