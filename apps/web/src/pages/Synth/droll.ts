// The drum roll's model: pure functions over the song, with no DOM and no audio. The drum roll is the SAME song seen as a grid of steps: its rows are the kick (the kick
// channel's notes) and the Drum Kit's eight pads (the drums channel's notes at each pad's pitch); its columns are steps of the pattern; a step is off, on or accent.
// A step is a Note in `patterns/<id>/notes/<channel>` and an accent is `Note.accent`: nothing here stores anything of its own, so the piano roll, the drum roll and
// the recorder always show the same notes. Every gesture ends in ONE envelope (`editCommands`), built from the notes before and after with roll.ts's `diffCommands`.
import { instrumentRoot, type Command, type Note, type Song } from "@creation-studio/synth";
import { PAD_COUNT, padNote, padsOf } from "./drumkit.ts";
import { TICK, diffCommands, freshIds, midiPattern, type NoteRef } from "./roll.ts";

export type StepState = "off" | "on" | "accent";
export const nextState = (s: StepState): StepState => (s === "off" ? "on" : s === "on" ? "accent" : "off");

/** The kick's own default pitch (C3, as the starter pattern writes it): the kick module plays its own tune whatever the note says. */
export const KICK_PITCH = 48;
export const DEFAULT_VELOCITY = 0.8;

export type DrumRow = {
  /** `kick` or `pad1` ... `pad8`. */
  id: string;
  label: string;
  /** The channel whose notes this row writes. */
  channel: string;
  kind: "kick" | "pad";
  pad?: number;
  /** The pitch a step on this row is written at. */
  pitch: number;
};

/** The drum rows of a song: the first kick channel, then the first Drum Kit's eight pads (named as the kit names them). */
export function drumRows(song: Song): DrumRow[] {
  const head = (c: Song["channels"][number]) => instrumentRoot(c.instrument)?.module.id;
  const rows: DrumRow[] = [];
  const kick = song.channels.find((c) => c.kind === "instrument" && head(c) === "kick");
  if (kick !== undefined) rows.push({ id: "kick", label: kick.name === "Kick" ? "Kick" : kick.name, channel: kick.id, kind: "kick", pitch: KICK_PITCH });
  const kit = song.channels.find((c) => c.kind === "instrument" && head(c) === "drumkit");
  if (kit !== undefined) {
    const pads = padsOf(song, kit.id);
    for (let n = 1; n <= PAD_COUNT; n++) rows.push({ id: `pad${n}`, label: pads[n - 1]?.name ?? `Pad ${n}`, channel: kit.id, kind: "pad", pad: n, pitch: padNote(n) });
  }
  return rows;
}

/** The kick row writes at the pitch the kick channel's own notes already have (so a pattern made elsewhere keeps its pitch), else the default. */
export function rowPitch(row: DrumRow, channelNotes: readonly Note[]): number {
  return row.kind === "kick" ? channelNotes[0]?.pitch ?? row.pitch : row.pitch;
}

/** The notes of a channel that belong to a row: all of the kick channel's, or the drums channel's at the pad's pitch. */
export const rowNotes = (row: DrumRow, channelNotes: readonly Note[]): Note[] => (row.kind === "kick" ? [...channelNotes] : channelNotes.filter((n) => n.pitch === row.pitch));

/** A row's notes by their grid step. The grid builds this once per row, then each cell only looks up its hits. */
export function indexRowNotes(row: DrumRow, channelNotes: readonly Note[], stepBeats: number): Map<number, Note[]> {
  const indexed = new Map<number, Note[]>();
  for (const note of rowNotes(row, channelNotes)) {
    const step = Math.floor((note.start + TICK / 2) / stepBeats);
    const hits = indexed.get(step);
    if (hits) hits.push(note);
    else indexed.set(step, [note]);
  }
  return indexed;
}

export const stepState = (notes: readonly Note[]): StepState => (notes.length === 0 ? "off" : notes.some((n) => n.accent) ? "accent" : "on");

/** The notes of a row in one step's window [step × stepBeats, (step + 1) × stepBeats). */
export function cellNotes(row: DrumRow, channelNotes: readonly Note[], step: number, stepBeats: number): Note[] {
  const from = step * stepBeats - TICK / 2, to = (step + 1) * stepBeats - TICK / 2;
  return rowNotes(row, channelNotes).filter((n) => n.start >= from && n.start < to);
}

export function cellState(row: DrumRow, channelNotes: readonly Note[], step: number, stepBeats: number): StepState {
  return stepState(cellNotes(row, channelNotes, step, stepBeats));
}

/** How many steps a pattern has at a step length (a partial last step does not count). */
export const stepCount = (lengthBeats: number, stepBeats: number): number => Math.max(0, Math.floor(lengthBeats / stepBeats + 1e-9));

/**
 * Put one step into a state, on a channel's notes (the whole list in, the whole list out). `off` removes the notes in the step's window. `on` and `accent` keep ONE note
 * there (the first, moved to the step's start, with the accent flag set to match) and drop any others, or add a note at the step's start, one step long.
 * A step past the end of the pattern is left alone.
 */
export function setStep(notes: readonly Note[], row: DrumRow, step: number, stepBeats: number, state: StepState, lengthBeats: number): Note[] {
  if (step < 0 || step >= stepCount(lengthBeats, stepBeats)) return [...notes];
  const inCell = cellNotes(row, notes, step, stepBeats);
  if (state === "off") return notes.filter((n) => !inCell.includes(n));
  const start = Math.round(step * stepBeats * 960) / 960;
  if (inCell.length === 0) {
    const [id] = freshIds(notes.map((n) => n.id), 1);
    return [...notes, { id: id!, pitch: rowPitch(row, notes), start, duration: Math.round(stepBeats * 960) / 960, velocity: DEFAULT_VELOCITY, slide: false, accent: state === "accent" }];
  }
  const keep = inCell[0]!;
  return notes.filter((n) => !inCell.includes(n) || n === keep).map((n) => (n === keep ? { ...n, start, accent: state === "accent" } : n));
}

/** Set many steps of one row to one state at once (a paint). */
export function setSteps(notes: readonly Note[], row: DrumRow, steps: readonly number[], stepBeats: number, state: StepState, lengthBeats: number): Note[] {
  return steps.reduce<Note[]>((acc, s) => setStep(acc, row, s, stepBeats, state, lengthBeats), [...notes]);
}

/** A step's velocity (0..1) for its notes. */
export function setStepVelocity(notes: readonly Note[], row: DrumRow, step: number, stepBeats: number, velocity: number): Note[] {
  const mine = new Set(cellNotes(row, notes, step, stepBeats).map((n) => n.id));
  return notes.map((n) => (mine.has(n.id) ? { ...n, velocity: Math.min(1, Math.max(0.01, velocity)) } : n));
}

// ---------- the helpers: each one is one edit ----------

/** The steps of a row whose beat satisfies a test (beats counted in the pattern, bars of `beatsPerBar`). */
function stepsWhere(lengthBeats: number, stepBeats: number, test: (beat: number) => boolean): number[] {
  const out: number[] = [];
  for (let s = 0; s < stepCount(lengthBeats, stepBeats); s++) if (test(Math.round(s * stepBeats * 960) / 960)) out.push(s);
  return out;
}
const isWhole = (x: number) => Math.abs(x - Math.round(x)) < 1e-6;

/** Four on the floor: a step on every beat (replacing what the row had on those steps). */
export const fourOnTheFloor = (notes: readonly Note[], row: DrumRow, stepBeats: number, lengthBeats: number): Note[] => setSteps(notes, row, stepsWhere(lengthBeats, stepBeats, isWhole), stepBeats, "on", lengthBeats);
/** Offbeat: a step on the "and" of every beat (half a beat after it): the open-hat habit. */
export const offbeat = (notes: readonly Note[], row: DrumRow, stepBeats: number, lengthBeats: number): Note[] => setSteps(notes, row, stepsWhere(lengthBeats, stepBeats, (b) => isWhole(b - 0.5)), stepBeats, "on", lengthBeats);
/** Backbeat: a step on beats 2 and 4 of every bar (the snare and clap habit). */
export const backbeat = (notes: readonly Note[], row: DrumRow, stepBeats: number, lengthBeats: number, beatsPerBar: number): Note[] =>
  setSteps(notes, row, stepsWhere(lengthBeats, stepBeats, (b) => isWhole(b) && [1, 3].includes(Math.round(b) % Math.max(4, beatsPerBar))), stepBeats, "on", lengthBeats);

/** Fill every n-th step of a row from a step's phase (every 2, 4 or 8 steps), as on, leaving the others as they are. */
export function fillEvery(notes: readonly Note[], row: DrumRow, from: number, every: number, stepBeats: number, lengthBeats: number, state: StepState = "on"): Note[] {
  const steps: number[] = [];
  for (let s = from % every; s < stepCount(lengthBeats, stepBeats); s += every) steps.push(s);
  return setSteps(notes, row, steps, stepBeats, state, lengthBeats);
}

/** Clear a row: its notes go (the kick row clears the whole kick channel's pattern). */
export const clearRow = (notes: readonly Note[], row: DrumRow): Note[] => {
  const mine = new Set(rowNotes(row, notes).map((n) => n.id));
  return notes.filter((n) => !mine.has(n.id));
};

/** Shift a row by whole steps, wrapping inside the pattern (a note pushed off the end comes back at the start). */
export function shiftRow(notes: readonly Note[], row: DrumRow, steps: number, stepBeats: number, lengthBeats: number): Note[] {
  const mine = new Set(rowNotes(row, notes).filter((n) => n.start < lengthBeats).map((n) => n.id));
  return notes.map((n) => {
    if (!mine.has(n.id)) return n;
    let start = (n.start + steps * stepBeats) % lengthBeats;
    if (start < 0) start += lengthBeats;
    return { ...n, start: Math.round(start * 960) / 960 };
  });
}

/** Copy bar 1 of a channel's notes onto every other bar (the other bars' notes are replaced). `rows` limits it to those rows; undefined is every note of the channel. */
export function copyBarOne(notes: readonly Note[], beatsPerBar: number, lengthBeats: number, rows?: readonly DrumRow[]): Note[] {
  const inRows = (n: Note) => rows === undefined || rows.some((r) => rowNotes(r, [n]).length > 0);
  const bars = Math.floor(lengthBeats / beatsPerBar + 1e-9);
  if (bars < 2) return [...notes];
  const first = notes.filter((n) => inRows(n) && n.start < beatsPerBar - TICK / 2);
  const kept = notes.filter((n) => !inRows(n) || n.start < beatsPerBar - TICK / 2 || n.start >= bars * beatsPerBar - TICK / 2);
  const ids = freshIds([...kept.map((n) => n.id)], first.length * (bars - 1));
  let k = 0;
  const copies: Note[] = [];
  for (let bar = 1; bar < bars; bar++) for (const n of first) copies.push({ ...n, id: ids[k++]!, start: Math.round((n.start + bar * beatsPerBar) * 960) / 960 });
  return [...kept, ...copies];
}

// ---------- edits as one envelope ----------

/** A change to one channel's notes in the pattern. */
export type DrumEdit = { channel: string; before: Note[]; after: Note[] };

/** The notes of a channel in a pattern. */
export const channelNotes = (song: Song, pattern: string, channel: string): Note[] => midiPattern(song, pattern)?.notes[channel] ?? [];

/** All the edits as ONE batch of commands (an empty batch when nothing changed). */
export function editCommands(pattern: string, edits: readonly DrumEdit[]): Command[] {
  return edits.flatMap((e) => diffCommands({ pattern, channel: e.channel } as NoteRef, e.before, e.after));
}

// ---------- a pattern from outside (the pack's MIDI patterns) ----------

/** A hit from a parsed drum pattern: which row it is for (`kick`, or a pad 1 to 8), when, how hard, and whether it is accented. Times are in beats. */
export type DrumHit = { target: "kick" | number; start: number; velocity: number; accent?: boolean };

/**
 * THE SEAM for "Load a pattern from a pack". Worker A's `midiToDrumPattern` (packages/synth) is meant to give hits like these; until it is merged this takes them as they
 * are, so the page's side is built and tested on fixtures. The drum rows' notes in the pattern are REPLACED by the hits (the kick channel's and the drums channel's;
 * other channels are untouched), hits at or past the pattern's end are left out, and every hit is one step long. One envelope.
 */
export function patternFromHits(song: Song, patternId: string, hits: readonly DrumHit[], stepBeats = 0.25): { commands: Command[]; placed: number } | undefined {
  const p = midiPattern(song, patternId);
  const rows = drumRows(song);
  if (p === undefined || rows.length === 0) return undefined;
  const edits: DrumEdit[] = [];
  let placed = 0;
  for (const channel of new Set(rows.map((r) => r.channel))) {
    const before = p.notes[channel] ?? [];
    const mine = rows.filter((r) => r.channel === channel);
    let after = mine.reduce<Note[]>((acc, r) => clearRow(acc, r), [...before]);
    for (const h of hits) {
      const row = mine.find((r) => (h.target === "kick" ? r.kind === "kick" : r.pad === h.target));
      if (row === undefined || h.start < 0 || h.start >= p.lengthBeats - TICK / 2) continue;
      const [id] = freshIds(after.map((n) => n.id), 1);
      after = [...after, { id: id!, pitch: rowPitch(row, before), start: Math.round(h.start * 960) / 960, duration: Math.round(stepBeats * 960) / 960, velocity: Math.min(1, Math.max(0.01, h.velocity)), slide: false, accent: h.accent === true }];
      placed += 1;
    }
    edits.push({ channel, before: [...before], after });
  }
  return { commands: editCommands(patternId, edits), placed };
}
