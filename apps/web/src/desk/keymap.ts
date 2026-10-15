// The desk's key map (DAW Wave 1, design rule R2). A key event resolves to a command through `keysFor` (the workspace's
// override, else the FL default, else the command's own key) and the focus scope. Pure: the listener in commands.ts
// feeds it the workspace's keymap, the focused window's type and whether the computer-keys piano is armed.
import { COMMANDS, type DeskCommand } from "./registry.ts";
import { keysFor } from "./verbs.ts";

type Key = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** Whether a key event is the key combination `keys` names ("Ctrl+Shift+P", "F5", "Space"). */
export function matchesKey(keys: string, event: Key): boolean {
  const parts = keys.toLowerCase().split("+");
  const key = parts.at(-1)!;
  return (event.key === " " ? "space" : event.key.toLowerCase()) === key &&
    (event.ctrlKey || event.metaKey) === parts.includes("ctrl") && event.shiftKey === parts.includes("shift") && event.altKey === parts.includes("alt");
}

/** The windows whose focus enables the "editor" scope. */
export const EDITOR_WINDOWS: ReadonlySet<string> = new Set(["playlist", "roll", "steps"]);

export type KeyState = {
  /** The workspace's overrides by command id ("" unbinds). */
  keymap: Readonly<Record<string, string>>;
  /** The type of the focused window, or undefined when the bench has focus. */
  focused: string | undefined;
  /** The computer-keys piano is armed: it takes letter keys first. */
  pianoArmed: boolean;
};

/** Which editor windows an editor-scope verb answers in: clip verbs in the playlist, note verbs in the roll and steps, tools in all three. */
const editorsOf = (id: string): ReadonlySet<string> => id.startsWith("clip.") ? new Set(["playlist"]) : id.startsWith("note.") ? new Set(["roll", "steps"]) : EDITOR_WINDOWS;
/** Keys the roll and steps answer themselves (delete the selected notes): the desk never takes them there. The playlist has no
 * clip handler of its own, so there Delete and Enter run the clip verbs (its section chips and song-end handle keep theirs: commands.ts). */
const EDITOR_OWNS: ReadonlySet<string> = new Set(["delete", "backspace", "enter"]);
const OWNS_KEYS: ReadonlySet<string> = new Set(["roll", "steps"]);

const isLetter = (event: Key) => /^[a-z]$/i.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey;

/**
 * The command a key event runs, or undefined. An editor-scope command wins over a desk one on the same key while an
 * editor has focus (T mutes in the playlist and taps tempo elsewhere); out of an editor its key falls through to the
 * desk command. An armed piano takes bare letters before any command.
 */
export function resolveKey(event: Key, state: KeyState, commands: readonly DeskCommand[] = COMMANDS): DeskCommand | undefined {
  if (state.pianoArmed && isLetter(event)) return undefined;
  const inEditor = state.focused !== undefined && EDITOR_WINDOWS.has(state.focused);
  let desk: DeskCommand | undefined;
  for (const command of commands) {
    const keys = keysFor(command.id, command.keys, state.keymap);
    if (!keys || !matchesKey(keys, event)) continue;
    if ((command.scope ?? "desk") === "editor") {
      if (inEditor && editorsOf(command.id).has(state.focused!) && !(OWNS_KEYS.has(state.focused!) && EDITOR_OWNS.has(event.key.toLowerCase()))) return command;
      continue;
    }
    desk ??= command;
  }
  return desk;
}

/** One row of the shortcuts table. */
export type Binding = { id: string; label: string; menu: string; keys: string | undefined; scope: "desk" | "editor"; changed: boolean };

/** Every command that takes a key, with its effective key: the rows the shortcuts window shows and edits. */
export function bindings(keymap: Readonly<Record<string, string>>, commands: readonly DeskCommand[] = COMMANDS): Binding[] {
  return commands.filter((c) => c.native === undefined).map((c) => ({
    id: c.id, label: c.label, menu: c.menu, keys: keysFor(c.id, c.keys, keymap), scope: c.scope ?? "desk", changed: c.id in keymap,
  }));
}

const MODIFIERS = new Set(["ctrl", "shift", "alt"]);
const NAMED = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Enter", "Escape", "Delete", "Backspace", "Insert", "Home", "End", "Tab", "Space"];
/** "ctrl+shift+p" or " F5 " as "Ctrl+Shift+P" / "F5"; undefined when it is not a key combination. */
export function normalizeKeys(raw: string): string | undefined {
  const parts = raw.trim().split("+").map((p) => p.trim());
  if (parts.some((p) => p === "")) return undefined;
  const key = parts.at(-1)!;
  if (MODIFIERS.has(key.toLowerCase())) return undefined;
  const mods = parts.slice(0, -1).map((p) => p.toLowerCase());
  if (mods.some((m) => !MODIFIERS.has(m)) || new Set(mods).size !== mods.length) return undefined;
  const label = key.length === 1 ? key.toUpperCase() : NAMED.find((n) => n.toLowerCase() === key.toLowerCase()) ?? key[0]!.toUpperCase() + key.slice(1).toLowerCase();
  return [...["ctrl", "shift", "alt"].filter((m) => mods.includes(m)).map((m) => m[0]!.toUpperCase() + m.slice(1)), label].join("+");
}

/** The key combination a key event is, in the same spelling `normalizeKeys` makes. Modifier keys alone are nothing. */
export function keysOfEvent(event: Key): string | undefined {
  const name = event.key === " " ? "Space" : event.key;
  if (["Control", "Shift", "Alt", "Meta"].includes(name)) return undefined;
  return normalizeKeys([...(event.ctrlKey || event.metaKey ? ["Ctrl"] : []), ...(event.shiftKey ? ["Shift"] : []), ...(event.altKey ? ["Alt"] : []), name].join("+"));
}

export type Rebind = { keymap: Record<string, string> } | { problem: string };

/**
 * The keymap after binding `id` to `keys` ("" unbinds). A key already used in the same scope by another command is refused
 * with a message naming it; editor and desk scopes may share a key by design. Keys a text field or the editor itself
 * answers (Ctrl+C, V, X, A) are refused.
 */
export function rebind(keymap: Readonly<Record<string, string>>, id: string, raw: string, commands: readonly DeskCommand[] = COMMANDS): Rebind {
  const command = commands.find((c) => c.id === id);
  if (!command) return { problem: `${id} is not a command.` };
  const next = { ...keymap };
  const own = (c: DeskCommand) => keysFor(c.id, c.keys, {});
  if (raw.trim() === "") { if (own(command) === undefined) return { keymap: omit(next, id) }; next[id] = ""; return { keymap: next }; }
  const keys = normalizeKeys(raw);
  if (keys === undefined) return { problem: `"${raw.trim()}" is not a key. Press the keys you want, for example Ctrl+B or F8.` };
  const scope = command.scope ?? "desk";
  const reserved = commands.find((c) => c.native !== undefined && c.native.toLowerCase() === keys.toLowerCase());
  if (reserved) return { problem: `${keys} is kept for ${reserved.label} in text fields and the piano roll.` };
  const clash = commands.find((c) => c.id !== id && (c.scope ?? "desk") === scope && keysFor(c.id, c.keys, next)?.toLowerCase() === keys.toLowerCase());
  if (clash) return { problem: `${keys} already runs ${clash.label}. Unbind or change that one first.` };
  if (own(command)?.toLowerCase() === keys.toLowerCase()) return { keymap: omit(next, id) };
  next[id] = keys;
  return { keymap: next };
}

function omit(map: Record<string, string>, id: string): Record<string, string> {
  const { [id]: _removed, ...rest } = map;
  return rest;
}
