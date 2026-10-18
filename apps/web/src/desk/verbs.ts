// The desk's verbs (DAW Wave 1, 2026-10-14; design rules R1 "shared verbs" and R2 "one registry, five surfaces" in
// docs/co-planner/design-rules.md). This file is the contract the two Wave 1 lanes build against:
// - every desk object kind lists its verbs once (`OBJECT_VERBS`); right-click, the menu bar, the palette, hotkeys and the
//   Copilot all read it;
// - `FL_KEYMAP` holds the default keys, which the workspace's `keymap` overrides (`keysFor`);
// - lane D1 (selection and editing) implements the clip, lane, note and channel verbs in `editors/verbs.ts`;
//   lane D2 (menus and keys) implements the rest, moves each verb into `COMMANDS` (registry.ts) once it has a handler
//   (the handler gate in commands.test.ts needs both), and routes right-click to `OBJECT_VERBS[kind]`.
import type { DeskCommand } from "./registry.ts";

/** What a right-click can land on, found from the SAG id under the cursor. */
export const OBJECT_KINDS = ["lane", "clip", "note", "knob", "strip", "rackrow", "cable", "window", "bench", "range"] as const;
export type DeskObjectKind = (typeof OBJECT_KINDS)[number];

/**
 * Where a key works. "desk": anywhere on the desk (as today). "editor": only while the playlist, roll or steps window has
 * focus, so FL's tool letters (P, E, D, C, T) don't steal C (cables) or T (tap tempo) elsewhere. A computer-keys piano
 * that is armed takes letter keys first in either scope.
 */
export type VerbScope = "desk" | "editor";
export type DeskVerb = DeskCommand & { scope?: VerbScope };

/** What a verb acts on: the right-clicked object (when there is one) and the selection bus. Ids only. */
export type VerbTarget = {
  kind: DeskObjectKind;
  lane?: string; block?: string; pattern?: string; channel?: string; note?: string;
  /** A knob: the parameter's owner node address key and name. */
  node?: string; param?: string;
  cable?: string; window?: string;
  /** Where on the playlist the click was, in beats (new clip here). */
  beat?: number;
  /** DAW Wave 2: a time selection in beats (the ruler drag or a section; the loop mirrors it). */
  range?: { start: number; end: number };
};

export const DESK_VERBS: readonly DeskVerb[] = [
  // the selection bus (D1)
  { id: "select.prev-channel", label: "Previous track", menu: "Edit", keys: "Alt+ArrowUp" },
  { id: "select.next-channel", label: "Next track", menu: "Edit", keys: "Alt+ArrowDown" },
  // clips (D1)
  { id: "clip.open", label: "Open in editor", menu: "Edit", sub: "Clip", keys: "Enter", scope: "editor" },
  { id: "clip.unique", label: "Make unique", menu: "Edit", sub: "Clip" },
  { id: "clip.duplicate", label: "Duplicate", menu: "Edit", sub: "Clip", keys: "Ctrl+B", scope: "editor" },
  { id: "clip.split-by-channel", label: "Split by track", menu: "Edit", sub: "Clip" },
  { id: "clip.split-repeats", label: "Split into repeats", menu: "Edit", sub: "Clip" },
  { id: "song.split-repeats", label: "Split all into repeats", menu: "Edit" },
  { id: "clip.rename", label: "Rename…", menu: "Edit", sub: "Clip", keys: "F2", scope: "editor" },
  { id: "clip.colour", label: "Colour", menu: "Edit", sub: "Clip" },
  { id: "clip.mute", label: "Mute clip", menu: "Edit", sub: "Clip" },
  { id: "clip.delete", label: "Delete", menu: "Edit", sub: "Clip", keys: "Delete", scope: "editor" },
  // lanes (D1)
  { id: "lane.open-instrument", label: "Open instrument", menu: "Edit", sub: "Lane" },
  { id: "lane.new-clip", label: "New clip here", menu: "Edit", sub: "Lane", keys: "Ctrl+Insert" },
  { id: "lane.home", label: "Set home track…", menu: "Edit", sub: "Lane" },
  { id: "lane.mute", label: "Mute lane", menu: "Edit", sub: "Lane" },
  { id: "lane.rename", label: "Rename lane…", menu: "Edit", sub: "Lane" },
  { id: "lane.add-below", label: "Add lane below", menu: "Edit", sub: "Lane" },
  { id: "lane.delete", label: "Delete lane", menu: "Edit", sub: "Lane" },
  // notes (D1)
  { id: "note.quantize", label: "Quantise", menu: "Edit", sub: "Notes", keys: "Ctrl+Q", scope: "editor" },
  { id: "note.delete", label: "Delete notes", menu: "Edit", sub: "Notes" },
  { id: "note.mute", label: "Mute or unmute notes", menu: "Edit", sub: "Notes" },
  // tracks: rack rows and mixer strips (D1 for the rack, D2 for the mixer)
  { id: "channel.open-instrument", label: "Open instrument", menu: "Edit", sub: "Track" },
  { id: "channel.notes", label: "Edit notes", menu: "Edit", sub: "Track" },
  { id: "channel.new-clip", label: "New clip", menu: "Edit", sub: "Track" },
  { id: "channel.rename", label: "Rename track…", menu: "Edit", sub: "Track" },
  { id: "channel.colour", label: "Track colour", menu: "Edit", sub: "Track" },
  { id: "channel.mute", label: "Mute track", menu: "Edit", sub: "Track" },
  { id: "channel.solo", label: "Solo track", menu: "Edit", sub: "Track" },
  { id: "channel.duplicate", label: "Duplicate track", menu: "Edit", sub: "Track" },
  { id: "channel.delete", label: "Delete track", menu: "Edit", sub: "Track" },
  // knobs (D2: the parameter menu's actions)
  { id: "param.link", label: "Link to controller…", menu: "Edit", sub: "Knob" },
  { id: "param.modulate", label: "Modulate with…", menu: "Edit", sub: "Knob" },
  { id: "param.automate", label: "Automate in a lane", menu: "Edit", sub: "Knob" },
  { id: "param.reset", label: "Reset to default", menu: "Edit", sub: "Knob" },
  { id: "param.type", label: "Type a value…", menu: "Edit", sub: "Knob" },
  { id: "param.ask", label: "Ask the Copilot…", menu: "Edit", sub: "Knob" },
  // cables and windows (D2)
  { id: "cable.remove", label: "Remove cable", menu: "Edit", sub: "Cable" },
  { id: "window.detach", label: "Detach window", menu: "Windows" },
  { id: "window.close", label: "Close window", menu: "Windows" },
  // FL's tools in the focused editor (D2 routes them; D1's editors expose the tool setters)
  { id: "tool.paint", label: "Paint tool", menu: "Edit", sub: "Tools", keys: "P", scope: "editor" },
  { id: "tool.select", label: "Select tool", menu: "Edit", sub: "Tools", keys: "E", scope: "editor" },
  { id: "tool.delete", label: "Delete tool", menu: "Edit", sub: "Tools", keys: "D", scope: "editor" },
  { id: "tool.slice", label: "Slice tool", menu: "Edit", sub: "Tools", keys: "C", scope: "editor" },
  { id: "tool.mute", label: "Mute tool", menu: "Edit", sub: "Tools", keys: "T", scope: "editor" },
  // DAW Wave 2: time ranges (lane A). Ctrl+B stays clip.duplicate: with a time selection it duplicates the range (FL), so
  // range.duplicate has no key of its own and the scoped key-clash check stays clean.
  { id: "range.duplicate", label: "Duplicate range", menu: "Edit", sub: "Range" },
  { id: "range.clear", label: "Clear range", menu: "Edit", sub: "Range" },
  { id: "range.clear-track", label: "Clear this track in the range", menu: "Edit", sub: "Range" },
  { id: "range.slice", label: "Slice at range edges", menu: "Edit", sub: "Range" },
  { id: "range.insert-time", label: "Insert time", menu: "Edit", sub: "Range" },
  { id: "range.delete-time", label: "Delete time", menu: "Edit", sub: "Range" },
  // DAW Wave 2: audio clips (lane B) and templates (lane D).
  { id: "clip.bake-tempo", label: "Bake to tempo", menu: "Edit", sub: "Clip" },
  { id: "clip.properties", label: "Properties…", menu: "Edit", sub: "Clip" },
  { id: "clip.fades-reset", label: "Reset gain and fades", menu: "Edit", sub: "Clip" },
  { id: "file.new-template", label: "New from template…", menu: "File" },
];

/** The verbs each object kind offers, in menu order. Window commands (registry `COMMANDS`) may appear too. */
export const OBJECT_VERBS: Record<DeskObjectKind, readonly string[]> = {
  clip: ["clip.open", "clip.unique", "clip.duplicate", "clip.split-by-channel", "clip.split-repeats", "clip.bake-tempo", "clip.properties", "clip.fades-reset", "clip.rename", "clip.colour", "clip.mute", "clip.delete"],
  lane: ["lane.open-instrument", "lane.new-clip", "lane.home", "lane.mute", "lane.rename", "lane.add-below", "lane.delete"],
  note: ["note.quantize", "note.mute", "note.delete", "edit.cut", "edit.copy", "edit.paste"],
  knob: ["param.link", "param.modulate", "param.automate", "param.reset", "param.type", "param.ask"],
  strip: ["channel.open-instrument", "channel.notes", "channel.rename", "channel.colour", "channel.mute", "channel.solo", "channel.delete"],
  rackrow: ["channel.open-instrument", "channel.notes", "channel.new-clip", "channel.rename", "channel.colour", "channel.duplicate", "channel.delete"],
  cable: ["cable.remove"],
  window: ["window.detach", "window.close", "view.tile"],
  bench: ["view.tile", "view.palette", "view.layout.arrange", "view.layout.mix", "view.layout.sound"],
  range: ["range.duplicate", "range.clear", "range.clear-track", "range.slice", "range.insert-time", "range.delete-time"],
};

/**
 * FL Studio's default keys for existing desk commands (window toggles), on top of each verb's own `keys`. F8 is the
 * browser here (FL's plugin picker is the browser's Instruments list).
 */
export const FL_KEYMAP: Readonly<Record<string, string>> = {
  "window.playlist": "F5",
  "window.rack": "F6",
  "window.roll": "F7",
  "view.browser": "F8",
  "window.mixer": "F9",
};

/** The key for a command: the workspace override ("" unbinds), else the FL default, else the command's own key. */
export function keysFor(id: string, own: string | undefined, overrides: Readonly<Record<string, string>>): string | undefined {
  if (id in overrides) return overrides[id] || undefined;
  return FL_KEYMAP[id] ?? own;
}
