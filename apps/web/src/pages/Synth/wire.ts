// Wiring mode (task B18): mark parameters "for connection" anywhere in the app, then cable them in two taps from the Macros tab.
//
// THE RULE for "can this be marked": a parameter can be marked exactly when the cable picker lists it (bay.ts `targetCatalog`): one function, `isLegalTarget`, over
// that same catalog, so the two cannot disagree. A control that is not a target has no socket.
//
// A MARK is the cable target itself (instrument, insert or strip, with its ids and parameter), so it survives a rename and is dropped silently when its target
// is gone (a deleted track, a removed effect): every read goes through `validMarks`. Marks live PER SONG in this page (zustand, and guarded localStorage keyed by
// the song's id; the page works without storage). They are not in the song: no schema change. Wiring itself (`on`) lasts for the session only.
//
// While wiring is on, a document-level capture handler (WireHost) turns a tap on a wired control into a mark and swallows every other gesture on it (a drag, a long
// press, a double tap, the arrow keys), so marking is never an accidental edit. Controls are made wirable by wrapping them in <Wire target=...> (parts/Wire.tsx).
import { applyCommands, type Command, type ConnectionSource, type ConnectionTarget, type Song } from "@creation-studio/synth";
import { create } from "zustand";
import { addCable, entryFor, targetCatalog, targetKey, type TargetEntry } from "./bay.ts";
import { useModules } from "./modules.ts";
import { addControl, type ControlType } from "./surface.ts";

/** What can be marked: the three kinds of target that are a knob or a fader somewhere in the app. */
export type Mark = Extract<ConnectionTarget, { kind: "instrument" | "insert" | "strip" }>;
export const isMarkable = (t: ConnectionTarget): t is Mark => t.kind === "instrument" || t.kind === "insert" || t.kind === "strip";

// ---------- the one rule ----------

const legalCache = new WeakMap<Song, { facts: unknown; keys: Set<string> }>();

/** The keys of every parameter the cable picker can drive (the catalog's instrument, insert and strip entries), for this song and the descriptors loaded now. */
export function legalTargets(song: Song): Set<string> {
  const facts = useModules.getState().facts;
  const hit = legalCache.get(song);
  if (hit !== undefined && hit.facts === facts) return hit.keys;
  const keys = new Set(targetCatalog(song).filter((e) => isMarkable(e.target)).map((e) => e.id));
  legalCache.set(song, { facts, keys });
  return keys;
}

/** Can this target be marked (is it in the picker's lists)? */
export const isLegalTarget = (song: Song, t: ConnectionTarget): t is Mark => isMarkable(t) && legalTargets(song).has(targetKey(t));

/** The marks that still have a target in the song, without repeats, in the order they were made. */
export function validMarks(song: Song, marks: readonly Mark[]): Mark[] {
  const legal = legalTargets(song);
  const seen = new Set<string>();
  return marks.filter((m) => {
    const k = targetKey(m);
    if (!legal.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---------- persistence ----------

export const WIRE_STORAGE_PREFIX = "cs.synth.wire.";

/** What was kept, read defensively: anything that is not a list of instrument, insert or strip targets is ignored. */
export function parseMarks(raw: string | null | undefined): Mark[] {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is Mark => typeof x === "object" && x !== null && typeof (x as { kind?: unknown }).kind === "string" && isMarkable(x as ConnectionTarget) && JSON.stringify(x).length < 400);
  } catch {
    return [];
  }
}

function read(songId: string): Mark[] {
  try {
    return parseMarks(globalThis.localStorage?.getItem(WIRE_STORAGE_PREFIX + songId));
  } catch {
    return [];
  }
}
function write(songId: string, marks: readonly Mark[]) {
  try {
    if (marks.length === 0) globalThis.localStorage?.removeItem(WIRE_STORAGE_PREFIX + songId);
    else globalThis.localStorage?.setItem(WIRE_STORAGE_PREFIX + songId, JSON.stringify(marks));
  } catch {
    /* private window, blocked site data: the marks last for this visit only */
  }
}

// ---------- the store ----------

export type WireState = {
  /** Wiring mode is on. */
  on: boolean;
  /** Marks by song id; a song not in here has what localStorage kept (`storedMarks`). */
  marks: Record<string, Mark[]>;
  /** Tap-tap connect: the source a tap on a wired parameter cables from (a Macros tile chosen in wiring mode). */
  source: ConnectionSource | undefined;
  /** The last cable a tap made, for the toast ("Slider 1 → Acid · Resonance") and its Undo. */
  toast: { id: number; text: string; undoable: boolean } | undefined;
};

export const useWire = create<WireState>()(() => ({ on: false, marks: {}, source: undefined, toast: undefined }));

const stored = new Map<string, Mark[]>();
/** The marks of a song as stored (not yet pruned): the store's, else what localStorage kept (read once). Always the same array for the same state. */
export function storedMarks(songId: string): Mark[] {
  const own = useWire.getState().marks[songId];
  if (own !== undefined) return own;
  let hit = stored.get(songId);
  if (hit === undefined) {
    hit = read(songId);
    stored.set(songId, hit);
  }
  return hit;
}

/** The song's valid marks now (pruned and in order). */
export const marksOf = (song: Song): Mark[] => validMarks(song, storedMarks(song.id));

export const setMarks = (songId: string, marks: Mark[]) => {
  useWire.setState((s) => ({ marks: { ...s.marks, [songId]: marks } }));
  write(songId, marks);
};

export const setWiring = (on: boolean) => useWire.setState(on ? { on } : { on, source: undefined });

/** PURE: the marks after tapping `t` (marked becomes unmarked and the other way round), pruned; undefined for a target the picker does not list. */
export function toggledMarks(song: Song, marks: readonly Mark[], t: ConnectionTarget): Mark[] | undefined {
  if (!isLegalTarget(song, t)) return undefined;
  const k = targetKey(t);
  const now = validMarks(song, marks);
  return now.some((m) => targetKey(m) === k) ? now.filter((m) => targetKey(m) !== k) : [...now, t];
}

/** Mark a parameter, or unmark it if it is marked. A target the picker does not list is refused (false). Dead marks are pruned in the same step. */
export function toggleMark(song: Song, t: ConnectionTarget): boolean {
  const next = toggledMarks(song, storedMarks(song.id), t);
  if (next === undefined) return false;
  setMarks(song.id, next);
  return true;
}

/** What one tap on a parameter does: PURE, so the Patch view can reuse it. With a source it cables (one envelope); without, it marks or unmarks. */
export type TapResult = { kind: "marks"; marks: Mark[] } | { kind: "cable"; commands: Command[]; text: string } | { kind: "problem"; text: string } | { kind: "ignored" };
export function tapResult(song: Song, marks: readonly Mark[], source: ConnectionSource | undefined, target: ConnectionTarget, sourceLabel: string): TapResult {
  if (source === undefined) {
    const next = toggledMarks(song, marks, target);
    return next === undefined ? { kind: "ignored" } : { kind: "marks", marks: next };
  }
  const r = connectCommands(song, source, target, sourceLabel);
  return "problem" in r ? { kind: "problem", text: r.problem } : { kind: "cable", commands: r.commands, text: r.text };
}

export const clearMarks = (songId: string) => setMarks(songId, []);

export const isMarked = (song: Song, t: ConnectionTarget): boolean => marksOf(song).some((m) => targetKey(m) === targetKey(t));

/** For tests: forget everything (the store and the read cache), without touching storage. */
export function resetWire() {
  stored.clear();
  useWire.setState({ on: false, marks: {}, source: undefined, toast: undefined });
}

// ---------- the picker's group ----------

/** The picker entries of the marks, in the order they were made (a mark whose entry is not in the catalog is dropped). */
export function markedEntries(song: Song, entries: readonly TargetEntry[]): TargetEntry[] {
  return marksOf(song).flatMap((m) => {
    const e = entryFor(entries, m);
    return e === undefined ? [] : [e];
  });
}

// ---------- connecting ----------

let toastId = 0;
/** Say what just happened in the wiring bar; `undoable` adds the Undo key (a cable was made). */
export const announce = (text: string, undoable = false) => useWire.setState({ toast: { id: ++toastId, text, undoable } });

/**
 * Tap-tap: one cable from the chosen source to this parameter, with the cable sheet's default converter (addCable), as ONE envelope. Returns the commands and the
 * words for the toast, or the problem ("… already drives that").
 */
export function connectCommands(song: Song, source: ConnectionSource, target: ConnectionTarget, sourceLabel: string): { commands: Command[]; text: string } | { problem: string } {
  const entry = entryFor(targetCatalog(song), target);
  if (entry === undefined) return { problem: "That parameter is not in the song any more." };
  const r = addCable(song, source, entry);
  if (r.commands === undefined) return { problem: r.problem };
  return { commands: r.commands, text: `${sourceLabel} → ${entry.group} · ${entry.label}` };
}

/** Which new control "Connect to…" may add: a slider, a knob, or an XY pad's x or y axis. */
export type NewControl = { type: "slider" | "knob" | "xy"; axis?: "x" | "y" };

/**
 * A NEW control and the cable from it to the marked parameter, in ONE envelope (so one undo removes both). The control is added where the Macros tab puts a new
 * one; the cable is made against the song that already has it, so the validator sees a control that exists. undefined with a sentence when either half is refused.
 */
export function newControlAndCable(song: Song, target: ConnectionTarget, nc: NewControl, cols: number, page = 0): { commands: Command[]; control: string; text: string } | { problem: string } {
  const entry = entryFor(targetCatalog(song), target);
  if (entry === undefined) return { problem: "That parameter is not in the song any more." };
  const made = addControl(song, nc.type as ControlType, cols, page);
  if (made.commands === undefined) return { problem: made.problem };
  let withControl: Song;
  try {
    withControl = applyCommands(song, made.commands).song;
  } catch (e) {
    return { problem: e instanceof Error ? e.message : String(e) };
  }
  const source: ConnectionSource = { kind: "control", ref: made.id, ...(nc.axis === "y" ? { axis: "y" as const } : {}) };
  const cable = addCable(withControl, source, entry);
  if (cable.commands === undefined) return { problem: cable.problem };
  return { commands: [...made.commands, ...cable.commands], control: made.id, text: `${entry.group} · ${entry.label}` };
}
