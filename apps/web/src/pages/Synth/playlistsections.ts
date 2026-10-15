// The Playlist's sections row (INV-047): named ranges of the song (Intro, Build, Drop, Break, Outro, or any name), as plain functions over a Song and the commands that
// edit them. The song already has `sections` (id, name, role, start, length, locked); the generic add, update and remove commands reach them, so no schema change.
// Every function returns ONE envelope's commands (one undo step). No DOM, no React.
import { lastBlockEnd, snapBeat, type Command, type Song } from "@creation-studio/synth";
import { rangeFromDrag } from "./playlist.ts";
import { beatsPerBar, freshIds } from "./roll.ts";

export type Section = Song["sections"][number];
export type SectionRole = Section["role"];

/** The names the "+ Section" key offers in turn. */
export const SECTION_NAMES = ["Intro", "Build", "Drop", "Break", "Outro"] as const;
const ROLES: readonly SectionRole[] = ["intro", "verse", "build", "drop", "break", "chorus", "bridge", "outro"];
/** The role a name means ("Drop 2" is a drop); any other name is "other". */
export const roleOfName = (name: string): SectionRole => ROLES.find((r) => name.trim().toLowerCase().startsWith(r)) ?? "other";
export const cleanSectionName = (name: string): string => name.trim().replace(/\s+/g, " ").slice(0, 40);

/** The sections in time order. */
export const sectionsInOrder = (song: Song): Section[] => [...song.sections].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
export const sectionEnd = (s: Pick<Section, "start" | "length">): number => snapBeat(s.start + s.length);

/** The name the next added section gets: the first of Intro, Build, Drop, Break, Outro not yet used, else "Section N". */
export function nextSectionName(song: Song): string {
  const used = new Set(song.sections.map((s) => s.name.toLowerCase()));
  return SECTION_NAMES.find((n) => !used.has(n.toLowerCase())) ?? `Section ${song.sections.length + 1}`;
}

/** Where a new section goes by default: at the bar after the last section ends (bar 1 when there are none), four bars long. */
export function defaultSectionSpan(song: Song): { start: number; length: number } {
  const bar = beatsPerBar(song);
  const end = Math.max(0, ...song.sections.map(sectionEnd));
  return { start: Math.ceil(end / bar - 1e-9) * bar, length: 4 * bar };
}

/** Add a section (a name, a range in beats, snapped to `step`, at least one step long). ONE command. */
export function addSectionCommands(song: Song, o: { name?: string; start?: number; length?: number; step: number }): { commands: Command[]; id: string } {
  const def = defaultSectionSpan(song);
  const start = Math.max(0, snapBeat(Math.round((o.start ?? def.start) / o.step) * o.step));
  const length = Math.max(o.step, snapBeat(Math.round((o.length ?? def.length) / o.step) * o.step));
  const name = cleanSectionName(o.name ?? "") || nextSectionName(song);
  const id = freshIds(song.sections.map((s) => s.id), 1, "s")[0]!;
  return { id, commands: [{ op: "add", coll: "sections", item: { id, name, role: roleOfName(name), start, length, locked: false } }] };
}

/** Rename a section (its role follows the name only when it was "other" or matched the old name). undefined for an unknown section or an empty name. */
export function renameSectionCommand(song: Song, id: string, name: string): Command | undefined {
  const s = song.sections.find((x) => x.id === id), clean = cleanSectionName(name);
  if (s === undefined || clean === "") return undefined;
  const patch: Record<string, unknown> = { name: clean };
  if (s.role === "other" || s.role === roleOfName(s.name)) patch.role = roleOfName(clean);
  return { op: "update", coll: "sections", id, patch };
}

/**
 * Resize a section to [start, end) in beats, snapped to `step`: at least one step long, never before beat 0. ONE command; undefined for an unknown section or when nothing
 * changes.
 */
export function resizeSectionCommand(song: Song, id: string, start: number, end: number, step: number): Command | undefined {
  const s = song.sections.find((x) => x.id === id);
  if (s === undefined) return undefined;
  const a = Math.max(0, snapBeat(Math.round(start / step) * step));
  const b = Math.max(a + step, snapBeat(Math.round(end / step) * step));
  if (a === s.start && snapBeat(b - a) === s.length) return undefined;
  return { op: "update", coll: "sections", id, patch: { start: a, length: snapBeat(b - a) } };
}

export const deleteSectionCommand = (song: Song, id: string): Command | undefined => (song.sections.some((s) => s.id === id) ? { op: "remove", coll: "sections", id } : undefined);

/**
 * Where the arrangement ends: the song's end handle (`lengthBeats`) when it is set, else the last block's end rounded up to a whole bar; undefined when neither exists.
 */
export function arrangementEnd(song: Song): number | undefined {
  if (song.lengthBeats !== undefined) return song.lengthBeats;
  const end = lastBlockEnd(song);
  if (end <= 0) return undefined;
  const bar = beatsPerBar(song);
  return snapBeat(Math.ceil(end / bar - 1e-9) * bar);
}

/** The commands that move the end handle to `beat` (snapped to `step`, at least one bar), or undefined when it would not change. ONE command. */
export function setSongEndCommand(song: Song, beat: number, step: number): Command | undefined {
  const bar = beatsPerBar(song);
  const at = Math.max(bar, snapBeat(Math.round(beat / step) * step));
  return song.lengthBeats === at ? undefined : { op: "set", field: "lengthBeats", value: at };
}

/** Back to "follow the last block": the field goes absent. undefined when it already is. */
export const resetSongEndCommand = (song: Song): Command | undefined => (song.lengthBeats === undefined ? undefined : { op: "set", field: "lengthBeats", value: undefined });

/**
 * The loop range after a handle is dragged to `beat` (snapped to `step`): the start stays at least `minLen` before the end and the end at least `minLen` after the start.
 */
export function dragLoopHandle(loop: { start: number; end: number }, which: "start" | "end", beat: number, step: number, minLen: number): { start: number; end: number } {
  const at = Math.max(0, snapBeat(Math.round(beat / step) * step));
  return which === "start" ? { start: Math.max(0, Math.min(at, loop.end - minLen)), end: loop.end } : { start: loop.start, end: Math.max(at, loop.start + minLen) };
}

/** A section click selects its snapped time span, just like a ruler drag. */
export const sectionRange = (section: Pick<Section, "start" | "length">, step: number) => rangeFromDrag(section.start, sectionEnd(section), step);
