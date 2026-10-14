import { linkLastTouched, cancelMidiLearn, useMidiLearn } from "../pages/Synth/midilearn.ts";
import { synthStore } from "../pages/Synth/store.ts";
import { configure, performanceKey, tap, toggleRecord, usePerformance } from "./performance/controller.ts";
import { session, type Session } from "../pages/Synth/session.ts";
import { COMMANDS, WINDOWS } from "./registry.ts";
import { workspaceStore, type createWorkspaceStore } from "./workspace.ts";
import { setWiring, useWire } from "../pages/Synth/wire.ts";
import { fileHandlers } from "./menu/files.ts";

export type CommandContext = {
  session: Pick<Session, "undo" | "redo" | "togglePlay" | "panic" | "newSong">;
  workspace: ReturnType<typeof createWorkspaceStore>;
  palette(): void;
  saveLayout(): void;
};
export type CommandHandler = (context: CommandContext) => void | Promise<void>;
export const handlers: Readonly<Record<string, CommandHandler>> = {
  ...Object.fromEntries(WINDOWS.filter((w) => w.status !== "hidden").map((w) => [w.command, ((c) => { c.workspace.getState().open(w.type); }) satisfies CommandHandler])),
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
};
export const commandContext = (palette: () => void, saveLayout: () => void): CommandContext => ({ session, workspace: workspaceStore, palette, saveLayout });
export function runCommand(id: string, context: CommandContext): void | Promise<void> {
  const handler = handlers[id];
  if (!handler) throw new Error(`Command ${id} has no handler.`);
  return handler(context);
}

type Key = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
export function matchesKey(keys: string, event: Key): boolean {
  const parts = keys.toLowerCase().split("+");
  const key = parts.at(-1)!;
  return (event.key === " " ? "space" : event.key.toLowerCase()) === key &&
    (event.ctrlKey || event.metaKey) === parts.includes("ctrl") && event.shiftKey === parts.includes("shift") && event.altKey === parts.includes("alt");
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
  const command = COMMANDS.find((c) => c.keys && matchesKey(c.keys, event));
  if (!command) return false;
  event.preventDefault();
  const result = runCommand(command.id, context);
  // The caller can show an async failure without an unhandled rejection.
  if (result instanceof Promise) result.catch((error: unknown) => root.dispatchEvent(new CustomEvent("desk-command-error", { detail: error })));
  return true;
}
