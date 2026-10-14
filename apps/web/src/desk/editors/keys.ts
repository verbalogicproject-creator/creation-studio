import { resolveKey } from "../keymap.ts";
import { workspaceStore } from "../workspace.ts";

/** Editors let the desk's own shortcuts bubble (with the user's key changes), including future additions; their editing keys stay theirs. */
export const isDeskCommandKey = (event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): boolean =>
  resolveKey(event, { keymap: workspaceStore.getState().keymap, focused: undefined, pianoArmed: false }) !== undefined;
