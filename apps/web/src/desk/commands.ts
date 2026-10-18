import { linkLastTouched, cancelMidiLearn, useMidiLearn } from "../pages/Synth/midilearn.ts";
import { synthStore } from "../pages/Synth/store.ts";
import { configure, performanceKey, tap, toggleRecord, usePerformance } from "./performance/controller.ts";
import { session, type Session } from "../pages/Synth/session.ts";
import { WINDOWS } from "./registry.ts";
import { workspaceStore, type createWorkspaceStore } from "./workspace.ts";
import { setWiring, useWire } from "../pages/Synth/wire.ts";
import { fileHandlers } from "./menu/files.ts";
import { EDITOR_WINDOWS, matchesKey, resolveKey } from "./keymap.ts";
import { EDITOR_VERBS, setEditorTool, type EditorTool } from "./editors/verbs.ts";
import { paramVerbs } from "./paramVerbs.ts";
import { toggleBrowser } from "./browserState.ts";
import { editCable } from "./cables/model.ts";
import { chooseEarsSource } from "./ears/controller.ts";
import type { VerbTarget } from "./verbs.ts";

export { matchesKey };

export type CommandContext = {
  session: Pick<Session, "undo" | "redo" | "togglePlay" | "panic" | "newSong">;
  workspace: ReturnType<typeof createWorkspaceStore>;
  palette(): void;
  saveLayout(): void;
  /** What a right-click landed on (ids only); verbs fall back to the selection bus when it is absent. */
  target?: VerbTarget;
  /** Shows a window in its own browser window; the desk provides it (the popup must open from the click). */
  detach?(windowId: string): boolean;
};
export type CommandHandler = (context: CommandContext) => void | Promise<void>;
/** A clip, lane, note, track or selection verb: lane D1's editors do the work (editors/verbs.ts), read at call time. */
const editorVerb = (id: string): CommandHandler => (c) => {
  const verb = EDITOR_VERBS[id];
  if (!verb) throw new Error(`${id} has no editor action.`);
  return verb(c.target);
};
const EDITOR_VERB_IDS = [
  "select.prev-channel", "select.next-channel",
  "clip.open", "clip.unique", "clip.duplicate", "clip.split-by-channel", "clip.split-repeats", "song.split-repeats", "clip.rename", "clip.colour", "clip.mute", "clip.delete",
  "lane.open-instrument", "lane.new-clip", "lane.home", "lane.mute", "lane.rename", "lane.add-below", "lane.delete",
  "note.quantize", "note.mute", "note.delete",
  "channel.open-instrument", "channel.notes", "channel.new-clip", "channel.rename", "channel.colour", "channel.mute", "channel.solo", "channel.duplicate", "channel.delete",
  "range.duplicate", "range.clear", "range.clear-track", "range.slice", "range.insert-time", "range.delete-time", "clip.bake-tempo", "clip.properties", "clip.fades-reset",
];
/** FL's tool letters act on the focused playlist, roll or steps window. */
const toolVerb = (tool: EditorTool): CommandHandler => (c) => {
  const s = c.workspace.getState(), win = s.windows.find((w) => w.id === s.focused);
  if (!win || !EDITOR_WINDOWS.has(win.type)) throw new Error("Click the playlist, the piano roll or the step sequencer first, then choose the tool.");
  if (!setEditorTool(win.id, tool)) throw new Error("That window has no tools.");
};
/** The window a window verb acts on: the right-clicked one, else the focused one. */
const windowOf = (c: CommandContext): string => {
  const id = c.target?.window ?? c.workspace.getState().focused;
  if (id === undefined) throw new Error("Click a window first.");
  return id;
};
export const handlers: Readonly<Record<string, CommandHandler>> = {
  ...Object.fromEntries(WINDOWS.filter((w) => w.status !== "hidden").map((w) => [w.command, ((c) => { c.workspace.getState().open(w.type); }) satisfies CommandHandler])),
  "ears.source.track": (c) => { c.workspace.getState().open("ears"); chooseEarsSource("track"); },
  "ears.source.master": (c) => { c.workspace.getState().open("ears"); chooseEarsSource("master"); },
  // The File, Edit and Help menus' own actions (menu/files.ts): New, Open, Save, Save as, Import and Export, Cut, Copy, Paste, Select all.
  ...fileHandlers,
  "midi.link": () => { if (!linkLastTouched()) synthStore.getState().setNotice("Touch a control first, then choose Link to controller."); },
  "edit.undo": (c) => { c.session.undo(); },
  "edit.redo": (c) => { c.session.redo(); },
  "transport.play": (c) => c.session.togglePlay(),
  "transport.record": () => toggleRecord(),
  "transport.tap": () => tap(),
  "view.keys": () => configure({ keys: !usePerformance.getState().keys }),
  "transport.panic": (c) => c.session.panic(),
  "view.cables": (c) => c.workspace.getState().cycleCables(),
  "cables.wire": () => setWiring(!useWire.getState().on),
  "view.tile": (c) => c.workspace.getState().tile(),
  "view.palette": (c) => c.palette(),
  "view.snap": (c) => c.workspace.getState().toggleSnap(),
  "view.layout.arrange": (c) => c.workspace.getState().layout("arrange"),
  "view.layout.mix": (c) => c.workspace.getState().layout("mix"),
  "view.layout.sound": (c) => c.workspace.getState().layout("sound"),
  "view.layout.save": (c) => c.saveLayout(),
  "view.browser": () => toggleBrowser(),
  ...Object.fromEntries(EDITOR_VERB_IDS.map((id) => [id, editorVerb(id)])),
  ...Object.fromEntries((Object.entries(paramVerbs)).map(([id, run]) => [id, ((c) => run(c.target)) satisfies CommandHandler])),
  "tool.paint": toolVerb("paint"), "tool.select": toolVerb("select"), "tool.delete": toolVerb("delete"), "tool.slice": toolVerb("slice"), "tool.mute": toolVerb("mute"),
  "cable.remove": (c) => {
    const id = c.target?.cable;
    if (id === undefined) throw new Error("Right-click a cable to remove it.");
    if (!editCable(synthStore, id, "delete")) throw new Error(synthStore.getState().error ?? "The cable could not be removed.");
  },
  "window.close": (c) => { c.workspace.getState().close(windowOf(c)); },
  "window.detach": (c) => {
    if (!c.detach) throw new Error("Detach needs the desk.");
    c.detach(windowOf(c));
  },
};
export const commandContext = (palette: () => void, saveLayout: () => void, extra: Pick<CommandContext, "target" | "detach"> = {}): CommandContext => ({ session, workspace: workspaceStore, palette, saveLayout, ...extra });
export function runCommand(id: string, context: CommandContext): void | Promise<void> {
  const handler = handlers[id];
  if (!handler) throw new Error(`Command ${id} has no handler.`);
  return handler(context);
}

/** An element of any window: `instanceof HTMLElement` is false for an element drawn in a detached window's popup (another realm). */
const elementOf = (target: EventTarget | null): Element | undefined => typeof (target as Element | null)?.closest === "function" ? target as Element : undefined;
export const isTyping = (target: EventTarget | null): boolean => {
  const el = elementOf(target);
  return el !== undefined && ((el as HTMLElement).isContentEditable === true || el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]') !== null);
};
/**
 * One listener, attached to the desk root. Events from editable fields and outside focus never run commands. The same handler
 * is attached to a detached window's document with `inside` true: a key typed there is by definition in that window.
 */
export function handleDeskKey(event: KeyboardEvent, root: HTMLElement, context: CommandContext, inside = false): boolean {
  if (event.key === "Escape" && useMidiLearn.getState().learning && !event.defaultPrevented && (inside || root.contains(root.ownerDocument?.activeElement ?? document.activeElement))) {
    event.preventDefault(); cancelMidiLearn(); return true;
  }
  if (event.key === "Escape" && useWire.getState().on && !event.defaultPrevented && (inside || root.contains(root.ownerDocument?.activeElement ?? document.activeElement))) {
    event.preventDefault(); setWiring(false); return true;
  }
  if (event.defaultPrevented || event.isComposing || !(inside || root.contains(document.activeElement)) || isTyping(event.target)) return false;
  if (performanceKey(event, true)) return true;
  if (event.repeat) return false;
  if (elementOf(event.target)?.closest('[role="menu"], [role="dialog"]')) return false;
  // Controls that answer these keys themselves: a focused button's Enter is its click; the playlist's section chips and
  // song-end handle delete or rename on Delete and Enter.
  if (event.key === "Enter" && elementOf(event.target)?.closest('button, a[href], select, [role="button"]')) return false;
  if (["Delete", "Backspace", "Enter"].includes(event.key) && elementOf(event.target)?.closest('[data-ctl^="playlist.section."], [data-ctl="playlist.end"]')) return false;
  const workspace = context.workspace.getState();
  const command = resolveKey(event, { keymap: workspace.keymap, focused: workspace.windows.find((w) => w.id === workspace.focused)?.type, pianoArmed: usePerformance.getState().keys });
  if (!command) return false;
  event.preventDefault();
  const result = runCommand(command.id, context);
  // The caller can show an async failure without an unhandled rejection.
  if (result instanceof Promise) result.catch((error: unknown) => root.dispatchEvent(new CustomEvent("desk-command-error", { detail: error })));
  return true;
}
