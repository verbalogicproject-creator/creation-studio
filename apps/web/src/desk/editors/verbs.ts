// The editing verbs of DAW Wave 1 (contract in ../verbs.ts). Lane D1 (selection and editing) implements every entry;
// lane D2 (menus and keys) wires them into the command registry, right-click and hotkeys. Until D1 lands, each verb says
// so plainly instead of pretending to work.
import type { VerbTarget } from "../verbs.ts";

export type EditorVerb = (target?: VerbTarget) => void | Promise<void>;

const notYet = (id: string): EditorVerb => () => { throw new Error(`${id} is not built yet (DAW Wave 1, lane D1).`); };

/** Clip, lane, note, track and selection verbs, by verb id. */
export const EDITOR_VERBS: Record<string, EditorVerb> = Object.fromEntries([
  "select.prev-channel", "select.next-channel",
  "clip.open", "clip.unique", "clip.duplicate", "clip.split-by-channel", "clip.rename", "clip.colour", "clip.mute", "clip.delete",
  "lane.open-instrument", "lane.new-clip", "lane.home", "lane.mute", "lane.rename", "lane.add-below", "lane.delete",
  "note.quantize", "note.delete",
  "channel.open-instrument", "channel.notes", "channel.new-clip", "channel.rename", "channel.colour", "channel.mute", "channel.solo", "channel.duplicate", "channel.delete",
].map((id) => [id, notYet(id)]));

/** FL's tool letters, applied to the focused editor window (playlist, roll or steps). */
export type EditorTool = "paint" | "select" | "delete" | "slice" | "mute";
export let setEditorTool: (windowId: string, tool: EditorTool) => boolean = () => false;
/** D1 installs the real setter; returns the previous one. */
export function installEditorTool(fn: typeof setEditorTool): typeof setEditorTool { const prev = setEditorTool; setEditorTool = fn; return prev; }
