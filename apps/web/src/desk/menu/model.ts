// The menu bar's model (pure): which commands sit in which menu and in what order, and why an item is disabled.
// Every entry is a registry command, so the palette, the keys and SAG see the same list. Enablement is computed from a
// plain snapshot (`MenuState`) so it is tested without a DOM.
import { COMMANDS, type DeskCommand } from "../registry.ts";
import { keysFor } from "../verbs.ts";

export const MENU_ORDER = ["File", "Edit", "View", "Transport", "Windows", "Help"] as const;
/** The File and Help menus read top to bottom in this order; a command not listed keeps its registry order after them. */
const ORDER: Readonly<Record<string, readonly string[]>> = {
  File: ["file.new", "file.new-template", "file.open", "file.recent", "file.save", "file.saveas", "file.savecollected", "file.import.audio", "file.import.midi", "file.import.project", "file.import.wavetable", "file.import.pack", "file.export", "file.export.mix", "file.export.stems", "file.export.midi", "file.export.project", "file.export.collected", "file.project"],
  Help: ["help.shortcuts", "help.journeys", "help.whatsnew", "help.about"],
};
/** Menu wording where the window's own title is not the menu item. */
const LABELS: Readonly<Record<string, string>> = { "file.export": "All formats…", "file.project": "Project info" };
/** A separator is drawn before these. */
const SEPARATE: ReadonlySet<string> = new Set(["file.save", "file.import.audio", "file.export", "file.project", "edit.cut", "help.journeys"]);
/** The submenu a File command belongs to; the window command of Export sits first in its own submenu. */
const SUBS: Readonly<Record<string, string>> = { "file.export": "Export" };

export type MenuState = {
  /** The open song's id when it is saved on the server, else undefined. */
  songId: string | undefined;
  /** True when every edit has reached the server. */
  saved: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** What the focused editor can do (menu/edit.ts). */
  edit: { cut: string | true; copy: string | true; paste: string | true; selectall: string | true };
  recent: readonly RecentEntry[];
  /** The workspace's key overrides: each item shows the key it really answers to (the FL default or the user's own). */
  keymap?: Readonly<Record<string, string>>;
};
export type RecentEntry = { id: string; title: string };
export type MenuItem = { kind: "item"; id: string; label: string; keys?: string; native?: string; disabled?: string; separator: boolean };
export type MenuSub = { kind: "sub"; id: string; label: string; items: MenuEntry[]; separator: boolean };
export type MenuEntry = MenuItem | MenuSub;

const WAIT_SAVE = "Wait for the song to finish saving.";
const NEEDS_SAVED = (what: string) => `${what} needs a saved song. Wait for the save badge to say saved.`;
/** Why a command cannot run now, or undefined. */
export function disabledReason(id: string, s: MenuState): string | undefined {
  switch (id) {
    case "file.save": return s.songId === undefined ? NEEDS_SAVED("Save") : s.saved ? undefined : WAIT_SAVE;
    case "file.saveas": return s.songId === undefined || !s.saved ? NEEDS_SAVED("Save as") : undefined;
    case "file.savecollected": return s.songId === undefined || !s.saved ? NEEDS_SAVED("Save collected") : undefined;
    case "file.export.project": return s.songId === undefined || !s.saved ? NEEDS_SAVED("Exporting the project") : undefined;
    case "file.export.collected": return s.songId === undefined || !s.saved ? NEEDS_SAVED("Exporting the project with samples") : undefined;
    case "file.export": case "file.export.mix": case "file.export.stems": case "file.export.midi": return s.songId === undefined || !s.saved ? NEEDS_SAVED("Export") : undefined;
    case "file.open": case "file.import.project": return s.songId === undefined || !s.saved ? "Wait for the song to finish saving before opening another project." : undefined;
    case "file.recent": return s.recent.length === 0 ? "Nothing opened yet. Songs you open appear here." : undefined;
    case "file.import.midi": return s.songId === undefined ? "Open a saved song first: a MIDI file becomes a pattern in it." : undefined;
    case "file.project": return s.songId === undefined ? "Open a saved song to see its project." : undefined;
    case "edit.undo": return s.canUndo ? undefined : "Nothing to undo.";
    case "edit.redo": return s.canRedo ? undefined : "Nothing to redo.";
    case "edit.cut": case "edit.copy": case "edit.paste": case "edit.selectall": { const v = s.edit[id.slice(5) as keyof MenuState["edit"]]; return v === true ? undefined : v; }
    default: return undefined;
  }
}

const rank = (group: string, id: string) => { const i = ORDER[group]?.indexOf(id) ?? -1; return i < 0 ? 1e6 : i; };
/** The entries of one menu bar group, with its submenus (Open recent's rows come from `state.recent`). */
export function menuEntries(group: string, state: MenuState, commands: readonly DeskCommand[] = COMMANDS): MenuEntry[] {
  const own = commands.filter((c) => c.menu === group).map((c, i) => ({ c, i })).sort((a, b) => rank(group, a.c.id) - rank(group, b.c.id) || a.i - b.i).map((x) => x.c);
  const out: MenuEntry[] = [];
  for (const c of own) {
    const item = (command: DeskCommand): MenuItem => ({ kind: "item", id: command.id, label: LABELS[command.id] ?? command.label, keys: keysFor(command.id, command.keys, state.keymap ?? {}), native: command.native, disabled: disabledReason(command.id, state), separator: SEPARATE.has(command.id) });
    if (c.id === "file.recent") {
      out.push({ kind: "sub", id: "recent", label: "Open recent", separator: false, items: state.recent.length === 0
        ? [{ ...item(c), label: "No recent projects", disabled: "Nothing opened yet. Songs you open appear here." }]
        : state.recent.map((r) => ({ kind: "item", id: `file.recent:${r.id}`, label: r.title || "Untitled song", disabled: undefined, separator: false })) });
      continue;
    }
    const sub = c.sub ?? SUBS[c.id];
    if (sub === undefined) { out.push(item(c)); continue; }
    let parent = out.find((e): e is MenuSub => e.kind === "sub" && e.label === sub);
    if (parent === undefined) { parent = { kind: "sub", id: sub.toLowerCase(), label: sub, items: [], separator: SEPARATE.has(c.id) }; out.push(parent); }
    parent.items.push({ ...item(c), separator: false });
  }
  return out;
}
/** Every command id a menu entry list can run (submenus flattened). */
export const flatItems = (entries: readonly MenuEntry[]): MenuItem[] => entries.flatMap((e) => e.kind === "sub" ? flatItems(e.items) : [e]);

// ---------- the recent list (localStorage; the song list names the songs) ----------

export const RECENT_KEY = "creation-studio.desk.recent";
export const RECENT_LIMIT = 10;
export function readRecent(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): RecentEntry[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((r): r is RecentEntry => typeof r === "object" && r !== null && typeof (r as RecentEntry).id === "string" && typeof (r as RecentEntry).title === "string").slice(0, RECENT_LIMIT) : [];
  } catch { return []; }
}
/** Put a song first (moving it if it was there), keep ten. Returns the new list. */
export function rememberRecent(entry: RecentEntry, storage: Pick<Storage, "getItem" | "setItem"> | undefined = safeStorage()): RecentEntry[] {
  const next = [entry, ...readRecent(storage).filter((r) => r.id !== entry.id)].slice(0, RECENT_LIMIT);
  try { storage?.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage full or blocked: the list lives for this session only */ }
  return next;
}
/** The remembered songs, newest first, topped up from the library's song list when fewer than ten are remembered. */
export function mergeRecent(remembered: readonly RecentEntry[], library: readonly { id: string; title: string }[], current?: string): RecentEntry[] {
  const known = new Map(library.map((s) => [s.id, s.title]));
  const fromMemory = remembered.filter((r) => known.has(r.id)).map((r) => ({ id: r.id, title: known.get(r.id)! }));
  const seen = new Set(fromMemory.map((r) => r.id));
  const rest = library.filter((s) => !seen.has(s.id)).map((s) => ({ id: s.id, title: s.title }));
  return [...fromMemory, ...rest].filter((r) => r.id !== current).slice(0, RECENT_LIMIT);
}
function safeStorage(): Storage | undefined { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } }
