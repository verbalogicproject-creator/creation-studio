// The piano roll's note model: pure functions over a pattern's notes and the song, with no DOM and no audio. The Roll view, and later the drum roll and the
// recorder, edit notes only through this file, so they cannot disagree about what a gesture means.
//
// The shape of it:
//   - a gesture is computed on a copy (`moveNotes`, `resizeNotes`, `addNote`...: Note[] in, Note[] out) so the view can show it while the finger is down;
//   - letting go turns the difference into commands (`diffCommands`): ONE envelope per gesture, `update_notes` for what changed, `add` and `remove` for the rest;
//   - the domain commands that already exist (`quantize_notes`, `transpose_pattern`, `split_note`, `merge_notes`, `make_unique`) are used as they are.
// Time is in beats (a quarter note), on the song's 1/960 grid; every grid here is an exact number of ticks.
import { noteName, psyPattern, snapBeat, type Command, type Note, type Song } from "@creation-studio/synth";

export type NoteRef = { pattern: string; channel: string };
export const collOf = (r: NoteRef): string => `patterns/${r.pattern}/notes/${r.channel}`;
export const TICK = 1 / 960;
export const MIDI_MAX = 127;

// ---------- patterns, channels, notes ----------

type MidiPattern = Extract<Song["patterns"][number], { kind: "midi" }>;

export const midiPattern = (song: Song, id: string | undefined): MidiPattern | undefined => {
  const p = song.patterns.find((x) => x.id === id);
  return p?.kind === "midi" ? p : undefined;
};
export const notesOf = (song: Song, ref: NoteRef): Note[] => midiPattern(song, ref.pattern)?.notes[ref.channel] ?? [];
export const midiPatterns = (song: Song): MidiPattern[] => song.patterns.filter((p): p is MidiPattern => p.kind === "midi");

/** The pattern the roll opens on: the one the first block plays, else the first MIDI pattern. */
export function defaultPattern(song: Song): string | undefined {
  for (const lane of song.lanes) for (const b of lane.blocks) if (midiPattern(song, b.pattern) !== undefined) return b.pattern;
  return midiPatterns(song)[0]?.id;
}

/** The tracks a pattern can be edited on: the instrument channels. */
export const rollChannels = (song: Song): Song["channels"] => song.channels.filter((c) => c.kind === "instrument");

/** The track the roll opens on for a pattern: the one with the most notes that is not the kick or the drums, else the first one with notes, else the first instrument track. */
export function defaultChannel(song: Song, patternId: string | undefined): string | undefined {
  const p = midiPattern(song, patternId);
  const channels = rollChannels(song);
  const head = (id: string) => song.channels.find((c) => c.id === id)?.instrument?.nodes[0]?.module.id ?? "";
  const withNotes = channels.filter((c) => (p?.notes[c.id]?.length ?? 0) > 0);
  const melodic = withNotes.filter((c) => !["kick", "drumkit"].includes(head(c.id))).sort((a, b) => (p?.notes[b.id]?.length ?? 0) - (p?.notes[a.id]?.length ?? 0));
  return (melodic[0] ?? withNotes[0] ?? channels.find((c) => p?.notes[c.id] !== undefined) ?? channels[0])?.id;
}

/** A name not in `taken`: "n7" after "n6". Notes, patterns and blocks all get theirs this way. */
export function freshIds(taken: readonly string[], count: number, prefix = "n"): string[] {
  const re = new RegExp(`^${prefix}(\\d+)$`);
  let top = 0;
  for (const id of taken) {
    const m = re.exec(id);
    if (m !== null) top = Math.max(top, Number(m[1]));
  }
  return Array.from({ length: count }, (_, i) => `${prefix}${top + i + 1}`);
}

export const beatsPerBar = (song: Song): number => {
  const m = song.meter[0];
  return m === undefined ? 4 : (m.numerator * 4) / m.denominator;
};

// ---------- the grid and snapping ----------

export type GridId = "1/4" | "1/8" | "1/16" | "1/32" | "1/4T" | "1/8T" | "1/16T" | "1/32T";
export const GRIDS: readonly { id: GridId; label: string; beats: number }[] = [
  { id: "1/4", label: "1/4", beats: 1 },
  { id: "1/8", label: "1/8", beats: 1 / 2 },
  { id: "1/16", label: "1/16", beats: 1 / 4 },
  { id: "1/32", label: "1/32", beats: 1 / 8 },
  { id: "1/4T", label: "1/4 triplet", beats: 2 / 3 },
  { id: "1/8T", label: "1/8 triplet", beats: 1 / 3 },
  { id: "1/16T", label: "1/16 triplet", beats: 1 / 6 },
  { id: "1/32T", label: "1/32 triplet", beats: 1 / 12 },
];
export const gridBeats = (id: GridId): number => GRIDS.find((g) => g.id === id)?.beats ?? 0.25;

export type SnapMode = { snap: boolean; fine: boolean };

/** The step a position moves in: the grid, a quarter of it in fine mode, one tick with snap off. */
export const stepOf = (grid: number, mode: SnapMode): number => (!mode.snap ? TICK : mode.fine ? grid / 4 : grid);

/** A position on the grid (or on its fine step, or the nearest tick when snap is off). Never below 0. */
export const snapTo = (beat: number, grid: number, mode: SnapMode): number => {
  const step = stepOf(grid, mode);
  return Math.max(0, snapBeat(Math.round(beat / step) * step));
};
/** The same, rounding down: where a tap lands inside a cell. */
export const floorTo = (beat: number, grid: number, mode: SnapMode): number => {
  const step = stepOf(grid, mode);
  return Math.max(0, snapBeat(Math.floor(beat / step + 1e-9) * step));
};

/**
 * "Short": the gate of the starter pattern's notes, as a share of a grid step. It is READ from the generator that makes the starter bass (the first note's length
 * over a 1/16), not typed in here, and it is a share, so a Short note follows the grid: 0.6 of a 1/16 is 0.15 beat, 0.6 of a 1/8 is 0.3.
 */
export const SHORT_SHARE: number = Math.round((psyPattern({ idPrefix: "p", bars: 1 }).bass[0]!.duration / 0.25) * 1000) / 1000;

/** The lengths a drawn note can have, in grid cells, smallest first: a half cell, Short (the starter's gate), then whole cells up to a bar's worth. */
export const LENGTH_CELLS: readonly number[] = [0.5, SHORT_SHARE, 1, 2, 3, 4, 6, 8, 12, 16];

/** The next length up (1) or down (-1) from a length that may not be on the list (a touched note's): the nearest listed value beyond it, or the end of the list. */
export function stepLength(cells: number, dir: 1 | -1): number {
  const eps = 1e-6;
  if (dir > 0) return LENGTH_CELLS.find((c) => c > cells + eps) ?? LENGTH_CELLS[LENGTH_CELLS.length - 1]!;
  return [...LENGTH_CELLS].reverse().find((c) => c < cells - eps) ?? LENGTH_CELLS[0]!;
}

/** The read-out of a draw length: "Short", "½ × 1/16", "2 × 1/16", or beats when it is none of those (a touched note's own length). */
export function lengthLabel(cells: number, gridLabel: string, gridBeats: number): string {
  const eps = 1e-6;
  if (Math.abs(cells - SHORT_SHARE) < eps) return "Short";
  if (Math.abs(cells - 0.5) < eps) return `½ × ${gridLabel}`;
  if (LENGTH_CELLS.some((c) => Math.abs(c - cells) < eps)) return `${cells} × ${gridLabel}`;
  return `${Math.round(cells * gridBeats * 1000) / 1000} beats`;
}

/** The length a track's roll starts with: Short when its pattern already holds notes of that length (the starter bass does), else two cells as before. */
export function defaultDrawCells(notes: readonly Pick<Note, "duration">[], gridBeats: number): number {
  return notes.some((n) => Math.abs(n.duration - SHORT_SHARE * gridBeats) < 2 * TICK) ? SHORT_SHARE : 2;
}

// ---------- scales ----------

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The pitch class of a key's tonic: "F" 5, "F#" 6, "Bb" 10; undefined when it is not a note name. */
export function tonicClass(tonic: string): number | undefined {
  const m = /^([A-Ga-g])([#b♯♭]?)/.exec(tonic.trim());
  if (m === null) return undefined;
  const acc = m[2] === "#" || m[2] === "♯" ? 1 : m[2] === "b" || m[2] === "♭" ? -1 : 0;
  return (((LETTER[m[1]!.toUpperCase()]! + acc) % 12) + 12) % 12;
}

/** The pitch classes (0..11) of the song's key, or undefined when the song has no key. */
export function scaleClasses(key: Song["key"]): number[] | undefined {
  if (key === undefined) return undefined;
  const root = tonicClass(key.tonic);
  if (root === undefined) return undefined;
  return (key.mode === "minor" ? MINOR : MAJOR).map((s) => (s + root) % 12);
}
export const inScale = (pitch: number, classes: readonly number[] | undefined): boolean => classes === undefined || classes.includes(((pitch % 12) + 12) % 12);
export const isTonic = (pitch: number, key: Song["key"]): boolean => key !== undefined && tonicClass(key.tonic) === ((pitch % 12) + 12) % 12;

/** The nearest pitch in the scale (the one above on a tie, so a tap on a black key lands consistently). Unchanged without a scale. */
export function nearestInScale(pitch: number, classes: readonly number[] | undefined): number {
  if (classes === undefined || inScale(pitch, classes)) return pitch;
  for (let d = 1; d <= 6; d++) {
    if (pitch + d <= MIDI_MAX && inScale(pitch + d, classes)) return pitch + d;
    if (pitch - d >= 0 && inScale(pitch - d, classes)) return pitch - d;
  }
  return pitch;
}

/** The note name of a pitch ("A2"), the same naming the rest of the studio uses. */
export const pitchName = (pitch: number): string => noteName(pitch);
export const isBlackKey = (pitch: number): boolean => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
export const isC = (pitch: number): boolean => pitch % 12 === 0;

// ---------- rows (pitches on screen) ----------

/** The pitches the grid shows, top to bottom (127 first). Folded to the scale, the rows outside it go, except those that hold a note. */
export type RowMap = { pitches: number[]; indexOf: (pitch: number) => number };
export function rowMap(classes: readonly number[] | undefined, fold: boolean, keep: Iterable<number> = []): RowMap {
  const keepSet = new Set(keep);
  const pitches: number[] = [];
  for (let p = MIDI_MAX; p >= 0; p--) if (!fold || classes === undefined || inScale(p, classes) || keepSet.has(p)) pitches.push(p);
  const index = new Map(pitches.map((p, i) => [p, i]));
  return { pitches, indexOf: (p) => index.get(p) ?? -1 };
}
/** The pitch `delta` rows below (negative: above) a pitch, staying inside the map. */
export function pitchByRows(map: RowMap, pitch: number, delta: number): number {
  const at = map.indexOf(pitch);
  if (at < 0) return pitch;
  return map.pitches[Math.min(map.pitches.length - 1, Math.max(0, at + delta))] ?? pitch;
}

// ---------- the view: scroll and zoom ----------

/** What part of the pattern the grid shows: the beat at its left edge, the row at its top (a float), pixels per beat and per row. */
export type View = { x: number; y: number; ppb: number; rowPx: number };
export const PPB_RANGE = { min: 12, max: 480 } as const;
export const ROW_RANGE = { min: 22, max: 72 } as const;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Keep a view inside the pattern: not before beat 0, not past a little after the end, rows inside the map. */
export function clampView(v: View, o: { width: number; height: number; lengthBeats: number; rows: number }): View {
  const ppb = clamp(v.ppb, PPB_RANGE.min, PPB_RANGE.max), rowPx = clamp(v.rowPx, ROW_RANGE.min, ROW_RANGE.max);
  const visibleBeats = o.width / ppb, visibleRows = o.height / rowPx;
  const maxX = Math.max(0, o.lengthBeats + 1 - visibleBeats), maxY = Math.max(0, o.rows - visibleRows);
  return { ppb, rowPx, x: clamp(v.x, 0, maxX), y: clamp(v.y, 0, maxY) };
}
export const xOfBeat = (v: View, beat: number): number => (beat - v.x) * v.ppb;
export const beatAtX = (v: View, x: number): number => v.x + x / v.ppb;
export const yOfRow = (v: View, row: number): number => (row - v.y) * v.rowPx;
export const rowAtY = (v: View, y: number): number => Math.floor(v.y + y / v.rowPx);

/** The view after a two-finger gesture: zoom follows how the fingers spread (sideways for time, up and down for pitch), and the point between them stays between them. */
export type Pt = { x: number; y: number };
export function pinchView(start: View, a0: Pt, b0: Pt, a1: Pt, b1: Pt): View {
  const spread = (a: Pt, b: Pt) => ({ dx: Math.abs(a.x - b.x), dy: Math.abs(a.y - b.y), d: Math.hypot(a.x - b.x, a.y - b.y) });
  const s0 = spread(a0, b0), s1 = spread(a1, b1);
  const uniform = s1.d / Math.max(1, s0.d);
  // an axis the fingers barely spread along is left alone (a sideways pinch zooms time only, an up-and-down one only pitch); fingers close on both axes zoom both by their distance
  const wide = { x: s0.dx >= 48, y: s0.dy >= 48 };
  const sx = wide.x ? s1.dx / s0.dx : wide.y ? 1 : uniform, sy = wide.y ? s1.dy / s0.dy : wide.x ? 1 : uniform;
  const ppb = clamp(start.ppb * sx, PPB_RANGE.min, PPB_RANGE.max), rowPx = clamp(start.rowPx * sy, ROW_RANGE.min, ROW_RANGE.max);
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const beat = start.x + m0.x / start.ppb, row = start.y + m0.y / start.rowPx;
  return { ppb, rowPx, x: beat - m1.x / ppb, y: row - m1.y / rowPx };
}

/** Scroll by pixels (two fingers dragging, a wheel). */
export const panView = (v: View, dx: number, dy: number): View => ({ ...v, x: v.x + dx / v.ppb, y: v.y + dy / v.rowPx });

/** Zoom about a point (the +/− keys, ctrl and wheel). */
export function zoomView(v: View, factorX: number, factorY: number, about: Pt): View {
  const ppb = clamp(v.ppb * factorX, PPB_RANGE.min, PPB_RANGE.max), rowPx = clamp(v.rowPx * factorY, ROW_RANGE.min, ROW_RANGE.max);
  const beat = v.x + about.x / v.ppb, row = v.y + about.y / v.rowPx;
  return { ppb, rowPx, x: beat - about.x / ppb, y: row - about.y / rowPx };
}

/** A starting view: the first notes at the left, the notes' pitch range in the middle of the rows. */
export function initialView(notes: readonly Note[], map: RowMap, width: number, height: number, rowPx = 44, ppb = 88): View {
  if (notes.length === 0) {
    const mid = map.indexOf(60) >= 0 ? map.indexOf(60) : Math.floor(map.pitches.length / 2);
    return { x: 0, y: Math.max(0, mid - height / rowPx / 2), ppb, rowPx };
  }
  const hi = Math.max(...notes.map((n) => n.pitch)), lo = Math.min(...notes.map((n) => n.pitch));
  const centre = (map.indexOf(hi) + map.indexOf(lo)) / 2;
  return { x: 0, y: Math.max(0, centre + 0.5 - height / rowPx / 2), ppb, rowPx };
}

// ---------- hit-testing ----------

export type NoteRect = { x: number; y: number; w: number; h: number };
const NOTE_INSET = 2;

/** Where a note is drawn, or undefined when its row is not on screen (folded away). */
export function noteRect(n: Pick<Note, "pitch" | "start" | "duration">, v: View, map: RowMap): NoteRect | undefined {
  const row = map.indexOf(n.pitch);
  if (row < 0) return undefined;
  return { x: xOfBeat(v, n.start), y: yOfRow(v, row) + NOTE_INSET, w: Math.max(4, n.duration * v.ppb), h: v.rowPx - NOTE_INSET * 2 };
}

export type NoteHit = { id: string; part: "body" | "end" | "start" };

/** A note narrower than this has no grips: any drag on it moves it (resize it with the length keys, the inspector, or after zooming in). */
export const GRIP_MIN_WIDTH = 44;
/** A tap on a note counts from its start to at least this far (px), and to the end of its grid cell. */
export const TAP_MIN_WIDTH = 24;

/**
 * The note under a point, the last-drawn one first. The grips are the end (and, on a wide note, the start) of a note: `grip` px wide, but never more than a third
 * of the note. A note narrower than GRIP_MIN_WIDTH (a 1/16 note at the default zoom is about 22 px) has no grips at all: its whole body moves it.
 */
export function hitNote(notes: readonly Note[], v: View, map: RowMap, p: Pt, grip = 22, cell = 0): NoteHit | undefined {
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]!;
    const r = noteRect(n, v, map);
    if (r === undefined || p.x < r.x || p.x > r.x + r.w || p.y < r.y - NOTE_INSET || p.y > r.y + r.h + NOTE_INSET) continue;
    if (r.w < GRIP_MIN_WIDTH) return { id: n.id, part: "body" };
    const g = Math.min(grip, r.w / 3);
    return { id: n.id, part: p.x >= r.x + r.w - g ? "end" : p.x <= r.x + g && r.w >= grip * 2 ? "start" : "body" };
  }
  // Not on any note's own body: a tap may still land in the rest of a note's grid cell (never a target narrower than TAP_MIN_WIDTH). A Short note fills 60 % of its cell,
  // and the other 40 % is still that note. Only the body: a grip is the real end of the note.
  if (cell > 0 || TAP_MIN_WIDTH > 0) {
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i]!;
      const r = noteRect(n, v, map);
      if (r === undefined || p.x < r.x || p.y < r.y - NOTE_INSET || p.y > r.y + r.h + NOTE_INSET) continue;
      if (p.x <= r.x + Math.max(r.w, cell * v.ppb, TAP_MIN_WIDTH)) return { id: n.id, part: "body" };
    }
  }
  return undefined;
}

/** The notes whose rectangle touches a box (a box select). */
export function notesInBox(notes: readonly Note[], v: View, map: RowMap, a: Pt, b: Pt): string[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return notes.filter((n) => {
    const r = noteRect(n, v, map);
    return r !== undefined && r.x <= x1 && r.x + r.w >= x0 && r.y <= y1 && r.y + r.h >= y0;
  }).map((n) => n.id);
}

// ---------- selection ----------

export const selectOnly = (id: string): string[] => [id];
export const toggleId = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
export const selectAll = (notes: readonly Note[]): string[] => notes.map((n) => n.id);
/** The ids that still exist (after an undo or a delete elsewhere). */
export const pruneSelection = (ids: readonly string[], notes: readonly Note[]): string[] => {
  const have = new Set(notes.map((n) => n.id));
  return ids.filter((id) => have.has(id));
};

// ---------- gestures: Note[] in, Note[] out ----------

const sameNote = (a: Note, b: Note) => a.start === b.start && a.duration === b.duration && a.pitch === b.pitch && a.velocity === b.velocity && a.slide === b.slide && a.accent === b.accent && a.muted === b.muted;

type MuteContext = { ref: NoteRef | undefined; notes: readonly Note[]; selection: readonly string[]; view: View; map: RowMap; grid: number };
/** T paints one mute state across touched notes, or box-selects from empty space. Nothing is saved until release. */
export function createNoteMuteGesture(getContext: () => MuteContext, out: {
  draft: (notes: Note[] | undefined) => void;
  box: (box: { a: Pt; b: Pt } | undefined) => void;
  commit: (command: Command) => void;
}) {
  let drag: { context: MuteContext; a: Pt; last: Pt; ids: string[]; box: boolean; muted: boolean | undefined } | undefined;
  const preview = () => {
    if (!drag) return;
    const { context, ids, muted } = drag;
    out.draft(context.notes.map((n) => ids.includes(n.id) ? { ...n, muted: muted === true } : n));
  };
  const cancel = () => { drag = undefined; out.draft(undefined); out.box(undefined); };
  const move = (p: Pt) => {
    if (!drag) return;
    const c = drag.context;
    const crossed = notesInBox(c.notes, c.view, c.map, drag.box ? drag.a : drag.last, p);
    drag.ids = drag.box ? crossed : [...new Set([...drag.ids, ...crossed])];
    const firstId = drag.ids[0];
    if (drag.muted === undefined && firstId) drag.muted = !c.notes.find((n) => n.id === firstId)?.muted;
    drag.last = p;
    if (drag.box) out.box({ a: drag.a, b: p });
    preview();
  };
  return {
    get active() { return drag !== undefined; },
    down(p: Pt) {
      const context = getContext();
      if (!context.ref) return;
      const hit = hitNote(context.notes, context.view, context.map, p, 22, context.grid);
      const ids = hit ? [hit.id, ...(context.selection.includes(hit.id) ? context.selection.filter((id) => id !== hit.id) : [])] : [];
      drag = { context, a: p, last: p, ids, box: !hit, muted: hit ? !context.notes.find((n) => n.id === hit.id)?.muted : undefined };
      preview();
    },
    move,
    up(p: Pt) {
      // A click uses the expanded hit target; a drag has already collected its notes.
      if (drag && (p.x !== drag.last.x || p.y !== drag.last.y)) move(p);
      const done = drag;
      cancel();
      if (done?.context.ref && done.ids.length && done.muted !== undefined) out.commit({ op: "set_notes_muted", ...done.context.ref, ids: done.ids, muted: done.muted });
    },
    cancel,
  };
}

/** The tick-exact start and length a note may have in a pattern `length` beats long: a note begins inside the pattern. */
const maxStart = (length: number) => Math.max(0, snapBeat(length - TICK));

export type Moved = { notes: Note[]; dBeat: number; dPitch: number };

/**
 * Move the selected notes together by `dBeat` beats and `dPitch` semitones. The group is clamped as one (so the notes keep their places against each other):
 * nothing before beat 0, nothing ending past the pattern (a note already past the end can still move earlier), nothing outside MIDI. Returns what the
 * move really was, so a drag that ran into a wall shows where it stopped.
 */
export function moveNotes(notes: readonly Note[], ids: readonly string[], dBeat: number, dPitch: number, lengthBeats: number): Moved {
  const sel = notes.filter((n) => ids.includes(n.id));
  if (sel.length === 0) return { notes: [...notes], dBeat: 0, dPitch: 0 };
  const minStart = Math.min(...sel.map((n) => n.start)), maxEnd = Math.max(...sel.map((n) => n.start + n.duration));
  const lo = -minStart, hi = Math.max(0, lengthBeats - maxEnd);
  const db = snapBeat(clamp(dBeat, lo, Math.max(lo, hi)));
  const dp = clamp(Math.round(dPitch), -Math.min(...sel.map((n) => n.pitch)), MIDI_MAX - Math.max(...sel.map((n) => n.pitch)));
  return { notes: notes.map((n) => (ids.includes(n.id) ? { ...n, start: snapBeat(n.start + db), pitch: n.pitch + dp } : n)), dBeat: db, dPitch: dp };
}

/**
 * Change the length of the selected notes by `dDuration` beats each (a handle dragged, or a stepper). A note never gets shorter than `minDuration` and never
 * reaches past the end of the pattern.
 */
export function resizeNotes(notes: readonly Note[], ids: readonly string[], dDuration: number, minDuration: number, lengthBeats: number): Note[] {
  return notes.map((n) => {
    if (!ids.includes(n.id)) return n;
    const room = snapBeat(lengthBeats - n.start);
    const lo = Math.min(minDuration, Math.max(TICK, room));
    const duration = snapBeat(clamp(n.duration + dDuration, lo, Math.max(lo, room, n.duration > room ? n.duration : 0)));
    return { ...n, duration: Math.max(TICK, duration) };
  });
}

/** Set the length of every selected note to the same value (the length field). */
export function setDurations(notes: readonly Note[], ids: readonly string[], duration: number, lengthBeats: number): Note[] {
  return notes.map((n) => (ids.includes(n.id) ? { ...n, duration: Math.max(TICK, snapBeat(Math.min(duration, Math.max(TICK, lengthBeats - n.start)))) } : n));
}

/** Move the START of the selected notes (the left grip): the end stays where it is. */
export function trimStarts(notes: readonly Note[], ids: readonly string[], dStart: number, minDuration: number): Note[] {
  return notes.map((n) => {
    if (!ids.includes(n.id)) return n;
    const end = n.start + n.duration;
    const start = snapBeat(clamp(n.start + dStart, 0, end - minDuration));
    return { ...n, start, duration: Math.max(TICK, snapBeat(end - start)) };
  });
}

export type NewNote = { pitch: number; start: number; duration: number; velocity?: number; slide?: boolean; accent?: boolean; muted?: boolean };

/** Add notes (ids made here). Notes that begin at or past the end of the pattern are left out. */
export function addNotes(notes: readonly Note[], specs: readonly NewNote[], lengthBeats: number, takenIds: readonly string[] = notes.map((n) => n.id)): { notes: Note[]; ids: string[] } {
  const keep = specs.filter((s) => s.start >= 0 && s.start < lengthBeats && s.pitch >= 0 && s.pitch <= MIDI_MAX);
  const ids = freshIds(takenIds, keep.length);
  const made = keep.map((s, i): Note => ({ id: ids[i]!, pitch: s.pitch, start: snapBeat(s.start), duration: Math.max(TICK, snapBeat(Math.min(s.duration, lengthBeats - s.start))), velocity: s.velocity ?? 0.8, slide: s.slide ?? false, accent: s.accent ?? false, ...(s.muted === undefined ? {} : { muted: s.muted }) }));
  return { notes: [...notes, ...made], ids };
}

export const deleteNotes = (notes: readonly Note[], ids: readonly string[]): Note[] => notes.filter((n) => !ids.includes(n.id));

/** Copies of the selected notes, `offset` beats later (default: just after the selection, to the next grid line). Copies past the end are left out. */
export function duplicateNotes(notes: readonly Note[], ids: readonly string[], lengthBeats: number, grid: number, offset?: number): { notes: Note[]; ids: string[] } {
  const sel = notes.filter((n) => ids.includes(n.id));
  if (sel.length === 0) return { notes: [...notes], ids: [] };
  const from = Math.min(...sel.map((n) => n.start)), to = Math.max(...sel.map((n) => n.start + n.duration));
  const by = offset ?? Math.max(grid, Math.ceil((to - from) / grid - 1e-9) * grid);
  return addNotes(notes, sel.map((n) => ({ ...n, start: n.start + by })), lengthBeats);
}

export type Clip = { notes: Omit<Note, "id">[]; span: number };

/** What copy takes: the selected notes with their starts relative to the first one. */
export function copyClip(notes: readonly Note[], ids: readonly string[]): Clip | undefined {
  const sel = notes.filter((n) => ids.includes(n.id)).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  if (sel.length === 0) return undefined;
  const from = sel[0]!.start;
  return { notes: sel.map(({ id: _id, ...n }) => ({ ...n, start: snapBeat(n.start - from) })), span: snapBeat(Math.max(...sel.map((n) => n.start + n.duration)) - from) };
}

/** Paste a clip so it begins at `at`. Notes that would begin past the end of the pattern are left out. */
export function pasteClip(notes: readonly Note[], clip: Clip, at: number, lengthBeats: number): { notes: Note[]; ids: string[] } {
  return addNotes(notes, clip.notes.map((c) => ({ ...c, start: at + c.start })), lengthBeats);
}

/** Set a velocity (0..1) on the selected notes. */
export const setVelocity = (notes: readonly Note[], ids: readonly string[], velocity: number): Note[] => notes.map((n) => (ids.includes(n.id) ? { ...n, velocity: clamp(velocity, 0.01, 1) } : n));

/** Scale the velocities of the selected notes together: the loudest keeps its place relative to the rest, and none leaves 0.01..1. */
export function scaleVelocities(notes: readonly Note[], ids: readonly string[], factor: number): Note[] {
  return notes.map((n) => (ids.includes(n.id) ? { ...n, velocity: clamp(n.velocity * factor, 0.01, 1) } : n));
}

/** The velocity a drag in the velocity lane means: the top of the lane is full, the bottom nearly silent. */
export const velocityAt = (y: number, height: number): number => clamp(Math.round((1 - y / Math.max(1, height)) * 127) / 127, 1 / 127, 1);
/** MIDI velocity 1..127 for display and for the sound of a note. */
export const midiVelocity = (v: number): number => Math.max(1, Math.min(127, Math.round(v * 127)));

export const setFlag = (notes: readonly Note[], ids: readonly string[], flag: "slide" | "accent", on: boolean): Note[] => notes.map((n) => (ids.includes(n.id) ? { ...n, [flag]: on } : n));
/** Flip a flag on the selected notes: all on if any is off, all off otherwise (so one tap on a mixed selection makes it uniform). */
export const toggleFlag = (notes: readonly Note[], ids: readonly string[], flag: "slide" | "accent"): Note[] => {
  const sel = notes.filter((n) => ids.includes(n.id));
  return setFlag(notes, ids, flag, sel.some((n) => !n[flag]));
};

/** Move a pitch by semitones, clamped to MIDI (the pitch field, and the arrow keys with the roll's lock). */
export const nudgePitch = (notes: readonly Note[], ids: readonly string[], semitones: number): Note[] => {
  const sel = notes.filter((n) => ids.includes(n.id));
  if (sel.length === 0) return [...notes];
  const dp = clamp(semitones, -Math.min(...sel.map((n) => n.pitch)), MIDI_MAX - Math.max(...sel.map((n) => n.pitch)));
  return notes.map((n) => (ids.includes(n.id) ? { ...n, pitch: n.pitch + dp } : n));
};

// ---------- gesture to commands ----------

/**
 * The commands that turn `before` into `after` for one track of one pattern, as ONE batch: `update_notes` for the notes that changed (only the fields that
 * changed), `add` for new ones, `remove` for ones that are gone. Empty when nothing changed.
 */
export function diffCommands(ref: NoteRef, before: readonly Note[], after: readonly Note[]): Command[] {
  const had = new Map(before.map((n) => [n.id, n]));
  const out: Command[] = [];
  const updates: { id: string; [k: string]: unknown }[] = [];
  const now = new Set(after.map((n) => n.id));
  for (const n of before) if (!now.has(n.id)) out.push({ op: "remove", coll: collOf(ref), id: n.id });
  for (const n of after) {
    const old = had.get(n.id);
    if (old === undefined) {
      out.push({ op: "add", coll: collOf(ref), item: { ...n } });
      continue;
    }
    if (sameNote(old, n)) continue;
    if (old.muted !== n.muted) {
      // Replace rather than patch: JSON cannot carry undefined when removing an optional flag.
      out.push({ op: "remove", coll: collOf(ref), id: n.id }, { op: "add", coll: collOf(ref), item: { ...n }, index: after.indexOf(n) });
      continue;
    }
    const patch: { id: string; [k: string]: unknown } = { id: n.id };
    for (const k of ["start", "duration", "pitch", "velocity", "slide", "accent"] as const) if (old[k] !== n[k]) patch[k] = n[k];
    updates.push(patch);
  }
  if (updates.length > 0) out.unshift({ op: "update_notes", pattern: ref.pattern, channel: ref.channel, notes: updates });
  return out;
}

/** The domain commands the roll uses as they are. */
export const quantizeCommand = (ref: NoteRef, grid: number, strength: number, ids?: readonly string[], lengths = false): Command => ({ op: "quantize_notes", pattern: ref.pattern, channel: ref.channel, grid, strength, lengths, ...(ids === undefined || ids.length === 0 ? {} : { ids: [...ids] }) });

/** Transpose by semitones. undefined when a note would leave MIDI (the command would be refused). */
export function transposeCommand(notes: readonly Note[], ref: NoteRef, semitones: number, ids?: readonly string[]): Command | undefined {
  const sel = ids === undefined || ids.length === 0 ? notes : notes.filter((n) => ids.includes(n.id));
  if (sel.length === 0 || semitones === 0 || sel.some((n) => n.pitch + semitones < 0 || n.pitch + semitones > MIDI_MAX)) return undefined;
  return { op: "transpose_pattern", pattern: ref.pattern, channel: ref.channel, semitones, ...(ids === undefined || ids.length === 0 ? {} : { ids: [...ids] }) };
}

/** Split every note that crosses `at` (the playhead) in two there; with `ids`, only those. Empty when none crosses. */
export function splitCommands(notes: readonly Note[], ref: NoteRef, at: number, ids?: readonly string[]): Command[] {
  const crossing = notes.filter((n) => (ids === undefined || ids.length === 0 || ids.includes(n.id)) && at > n.start + TICK / 2 && at < n.start + n.duration - TICK / 2);
  const newIds = freshIds(notes.map((n) => n.id), crossing.length);
  return crossing.map((n, i): Command => ({ op: "split_note", pattern: ref.pattern, channel: ref.channel, id: n.id, at: snapBeat(at), newId: newIds[i]! }));
}

/** Merge the selected notes into one that runs from the first start to the last end. undefined with fewer than two. */
export const mergeCommand = (ref: NoteRef, ids: readonly string[]): Command | undefined => (ids.length < 2 ? undefined : { op: "merge_notes", pattern: ref.pattern, channel: ref.channel, ids: [...ids] });

// ---------- the 303 feel ----------

/** A note drawn with the 303 feel is this share of a step long (acid-303-research-2026-10-02: the gate is about 58 % of the step). */
export const FEEL_GATE_SHARE = 0.58;

/**
 * The length a note drawn with the 303 feel gets. On a TB-303 every note has the same short gate, and a longer sound comes from TYING it into the next note (a slide). So:
 * a drawn note is `grid * FEEL_GATE_SHARE` long (58 % of a step, the research's figure for the 303 gate), unless the next note begins before the drawn length ends (the drawn note reaches into it: tied), or the note
 * has the slide flag; then it keeps the length it was drawn with. Notes that already exist are never changed by this: it is only asked when a note is drawn.
 */
export function feelDuration(notes: readonly Pick<Note, "start">[], start: number, drawn: number, grid: number, slide = false): number {
  if (slide) return drawn;
  const tied = notes.some((n) => n.start > start + TICK / 2 && n.start < start + drawn - TICK / 2);
  return tied ? drawn : snapBeat(grid * FEEL_GATE_SHARE);
}

/** The 303 feel starts ON for a track whose instrument is the Acid (still switchable), off for every other. */
export const feelDefault = (song: Song, channelId: string): boolean => song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0]?.module.id === "acid";

// ---------- chords and arps ----------

export type ChordQuality = { id: string; label: string; intervals: readonly number[] };
export const CHORDS: readonly ChordQuality[] = [
  { id: "maj", label: "Major", intervals: [0, 4, 7] },
  { id: "min", label: "Minor", intervals: [0, 3, 7] },
  { id: "dim", label: "Diminished", intervals: [0, 3, 6] },
  { id: "aug", label: "Augmented", intervals: [0, 4, 8] },
  { id: "sus2", label: "Sus 2", intervals: [0, 2, 7] },
  { id: "sus4", label: "Sus 4", intervals: [0, 5, 7] },
  { id: "power", label: "Power (5th)", intervals: [0, 7, 12] },
  { id: "maj7", label: "Major 7", intervals: [0, 4, 7, 11] },
  { id: "min7", label: "Minor 7", intervals: [0, 3, 7, 10] },
  { id: "dom7", label: "Dominant 7", intervals: [0, 4, 7, 10] },
];
export const chordById = (id: string): ChordQuality => CHORDS.find((c) => c.id === id) ?? CHORDS[0]!;

/**
 * The pitches of a chord on `root`, lowest first. Inversion n lifts the n lowest notes an octave (the first inversion of C major is E G C); pitches outside
 * MIDI are dropped, never wrapped.
 */
export function chordPitches(root: number, quality: string, inversion: number): number[] {
  const base = chordById(quality).intervals.map((i) => root + i);
  const lifted = base.map((p, i) => p + 12 * Math.max(0, Math.floor((Math.max(0, inversion) - i - 1) / base.length) + 1));
  return lifted.sort((a, b) => a - b).filter((p) => p >= 0 && p <= MIDI_MAX);
}
export const MAX_INVERSION = 3;

export type ArpPattern = "up" | "down" | "updown";
export const ARP_PATTERNS: readonly { id: ArpPattern; label: string }[] = [
  { id: "up", label: "Up" },
  { id: "down", label: "Down" },
  { id: "updown", label: "Up and down" },
];

/** The pitch order of an arp for `steps` steps: up goes low to high and again, down the other way, up-down goes up and back without repeating the ends. */
export function arpOrder(pitches: readonly number[], pattern: ArpPattern, steps: number): number[] {
  if (pitches.length === 0 || steps <= 0) return [];
  const n = pitches.length;
  const cycle = pattern === "up" ? pitches : pattern === "down" ? [...pitches].reverse() : n <= 2 ? pitches : [...pitches, ...pitches.slice(1, -1).reverse()];
  return Array.from({ length: steps }, (_, i) => cycle[i % cycle.length]!);
}

/** An arp stamp: the chord spread over `span` beats, one note every `rate` beats, each as long as the step. */
export function arpNotes(pitches: readonly number[], pattern: ArpPattern, rate: number, span: number, start: number, velocity = 0.8): NewNote[] {
  const steps = Math.max(1, Math.floor(span / rate + 1e-9));
  return arpOrder(pitches, pattern, steps).map((pitch, i) => ({ pitch, start: snapBeat(start + i * rate), duration: rate, velocity }));
}
/** A chord stamp: all its notes at once. */
export const chordNotes = (pitches: readonly number[], start: number, duration: number, velocity = 0.8): NewNote[] => pitches.map((pitch) => ({ pitch, start, duration, velocity }));

// ---------- other tracks, the kick, the playhead ----------

export type Ghost = { channel: string; note: Note };

/** The notes of the other tracks in this pattern, for the faint ghost drawing. */
export function ghostNotes(song: Song, patternId: string, exceptChannel: string): Ghost[] {
  const p = midiPattern(song, patternId);
  if (p === undefined) return [];
  return Object.entries(p.notes).flatMap(([channel, list]) => (channel === exceptChannel ? [] : list.map((note) => ({ channel, note }))));
}

/** The beats where the kick plays in a pattern, for the marks on the ruler. The kick is the track whose instrument is the kick module. */
export function kickMarks(song: Song, patternId: string): number[] {
  const p = midiPattern(song, patternId);
  if (p === undefined) return [];
  const kicks = song.channels.filter((c) => c.instrument?.nodes[0]?.module.id === "kick");
  return kicks.flatMap((c) => (p.notes[c.id] ?? []).filter((n) => n.start < p.lengthBeats).map((n) => n.start)).sort((a, b) => a - b);
}

/** Where, inside a pattern, the song position is: through the block the roll was opened from (when it names one), else the first block that plays it (a repeating block repeats the pattern). undefined when nothing plays it there. */
export function patternBeatAt(song: Song, patternId: string, songBeat: number, blockId?: string): number | undefined {
  const p = song.patterns.find((x) => x.id === patternId);
  if (p === undefined) return undefined;
  // A roll opened from the playlist follows THAT block (its start, offset and repeats); when the block is gone, or plays another pattern, the first block that plays the pattern does, as before.
  const wanted = blockId === undefined ? undefined : song.lanes.flatMap((l) => l.blocks).find((b) => b.id === blockId && b.pattern === patternId);
  if (wanted !== undefined) {
    if (wanted.muted || songBeat < wanted.start || songBeat >= wanted.start + wanted.length) return undefined;
    const inside = songBeat - wanted.start + wanted.offset;
    return inside - Math.floor(inside / p.lengthBeats) * p.lengthBeats;
  }
  for (const lane of song.lanes) {
    for (const b of lane.blocks) {
      if (b.pattern !== patternId || b.muted || songBeat < b.start || songBeat >= b.start + b.length) continue;
      const inside = songBeat - b.start + b.offset;
      return inside - Math.floor(inside / p.lengthBeats) * p.lengthBeats;
    }
  }
  return undefined;
}

// ---------- pattern length, new pattern, make unique ----------

export const LENGTH_PRESETS_BARS: readonly number[] = [1, 2, 4, 8];
export const barsOf = (song: Song, patternId: string): number => (midiPattern(song, patternId)?.lengthBeats ?? 0) / beatsPerBar(song);

/**
 * Set a pattern's length as ONE envelope. Notes past the new end stay in the pattern (dimmed in the roll, silent in the song, and back when the length grows).
 * A block that played exactly one pass of the pattern (it was the default) follows the new length; a block that repeats it keeps its own.
 */
export function lengthCommands(song: Song, patternId: string, lengthBeats: number): Command[] | undefined {
  const p = song.patterns.find((x) => x.id === patternId);
  if (p === undefined || !(lengthBeats > 0) || p.lengthBeats === lengthBeats) return undefined;
  const out: Command[] = [{ op: "update", coll: "patterns", id: patternId, patch: { lengthBeats } }];
  for (const lane of song.lanes) {
    for (const b of lane.blocks) if (b.pattern === patternId && b.length === p.lengthBeats && b.offset === 0) out.push({ op: "update", coll: `lanes/${lane.id}/blocks`, id: b.id, patch: { length: lengthBeats } });
  }
  return out;
}

/** A channel-owned notes clip, placed at the requested bar on its home lane. One envelope. */
export function newPatternCommands(song: Song, bars = 1, at: { channel?: string; lane?: string; start?: number } = {}): { commands: Command[]; id: string; lane: string; block: string; channel: string } {
  const home = song.lanes.find((l) => l.id === at.lane);
  const channel = home?.channel ?? at.channel ?? defaultChannel(song, defaultPattern(song));
  if (!channel) throw new Error("Select an instrument track before making a clip.");
  const lane = home ?? song.lanes.find((l) => l.channel === channel);
  const laneId = lane?.id ?? freshIds(song.lanes.map((l) => l.id), 1, "L")[0]!;
  const id = freshIds(song.patterns.map((p) => p.id), 1, "p")[0]!;
  const block = freshIds(song.lanes.flatMap((l) => l.blocks.map((b) => b.id)), 1, "b")[0]!;
  const bar = beatsPerBar(song);
  const start = Math.max(0, Math.floor((at.start ?? 0) / bar) * bar);
  return { commands: [{ op: "new_clip", channel, lane: laneId, start, pattern: id, block, lengthBeats: bars * bar }], id, lane: laneId, block, channel };
}

/** Give the first block that plays a pattern its own copy (so editing it leaves the other blocks alone). The new pattern's id comes back so the roll can switch to it. */
export function makeUniqueCommand(song: Song, patternId: string): { command: Command; id: string } | undefined {
  for (const lane of song.lanes) {
    const block = lane.blocks.find((b) => b.pattern === patternId);
    if (block !== undefined) {
      const id = freshIds(song.patterns.map((p) => p.id), 1, "p")[0]!;
      return { command: { op: "make_unique", lane: lane.id, block: block.id, newPattern: id }, id };
    }
  }
  return undefined;
}

/** How many blocks play a pattern (more than one means "Make unique" has something to do). */
export const usesOf = (song: Song, patternId: string): number => song.lanes.reduce((n, l) => n + l.blocks.filter((b) => b.pattern === patternId).length, 0);

// ---------- clip-local time ranges ----------
export type RollRange = { start: number; end: number };
export type RollRangeAction = "duplicate" | "clear" | "shift";
/** Clip-local ruler endpoints; snap and clamp both ends to the editable pattern. */
export function rollRangeFromDrag(a: number, b: number, step: number, lengthBeats: number): RollRange | undefined {
  const at = (v: number) => Math.min(lengthBeats, Math.max(0, snapBeat(Math.round(v / step) * step)));
  const start = at(Math.min(a, b)), end = at(Math.max(a, b));
  return end > start ? { start, end } : undefined;
}
/** Like note selection, ranges include note starts in [start, end), retaining whole notes. */
export const notesInRange = (notes: readonly Note[], range: RollRange): string[] => notes.filter((n) => n.start >= range.start && n.start < range.end).map((n) => n.id);
/** One envelope of ordinary note primitives. Copies fit inside the clip; shifts clamp as a group. */
export function rollRangeCommands(ref: NoteRef, notes: readonly Note[], range: RollRange, action: RollRangeAction, lengthBeats: number, shift = 0): Command[] {
  const ids = notesInRange(notes, range), selected = new Set(ids), coll = collOf(ref);
  if (action === "clear") return ids.map((id) => ({ op: "remove", coll, id }));
  if (action === "duplicate") {
    const copied = duplicateNotes(notes, ids, lengthBeats, TICK, range.end - range.start);
    return copied.notes.filter((n) => copied.ids.includes(n.id)).map((n) => ({ op: "add", coll, item: { ...n } }));
  }
  const moved = moveNotes(notes, ids, shift, 0, lengthBeats);
  if (moved.dBeat === 0) return [];
  return moved.notes.filter((n) => selected.has(n.id)).map((n) => ({ op: "update", coll, id: n.id, patch: { start: n.start } }));
}
