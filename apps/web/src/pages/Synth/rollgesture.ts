// One finger on the roll's grid, as a small state machine with no DOM: pointer down, move, up (and cancel, when a second finger arrives) go in as plain
// coordinates; what the view should draw (a draft of the notes, the selection, a selection box) and what to commit (ONE change per gesture) come out as callbacks.
// The view owns the pointers and the two-finger scroll and zoom; this owns what a single finger MEANS in each tool:
//   Draw    a tap places a note of the current length (or a chord or arp stamp), a drag sets its length; on an existing note it works as Select
//   Select  a tap selects (a tap on a selected note lets go of it), a drag on the body moves the selection (time and pitch), on an end grip resizes, on empty
//           space draws a selection box; a long press adds a note to the selection or takes it out (the tap alternative to Shift)
//   Erase   a tap or a swipe removes the notes the finger crosses, as one change
// A drag begins only after `slop` pixels, so a tap is never a tiny drag. Every number comes from roll.ts.
import type { Note } from "@creation-studio/synth";
import {
  addNotes, deleteNotes, feelDuration, hitNote, moveNotes, nearestInScale, notesInBox, pitchByRows, resizeNotes, rowAtY, snapTo, floorTo, beatAtX, stepOf, toggleId, trimStarts,
  type NewNote, type Pt, type RowMap, type SnapMode, type View,
} from "./roll.ts";

export type Tool = "draw" | "select" | "erase";

export type GestureContext = {
  tool: Tool;
  notes: Note[];
  selection: string[];
  view: View;
  map: RowMap;
  lengthBeats: number;
  /** The grid step in beats, and the snap mode. */
  grid: number;
  snap: SnapMode;
  /** How long a note a tap places, in beats. */
  newLength: number;
  /** The 303 feel: a drawn note gets a gate of half a grid step unless it is tied (see `feelDuration`). */
  feel303?: boolean;
  /** Pitch classes of the scale when the lock is on, else undefined. */
  lock: readonly number[] | undefined;
  /** A chord or arp stamp: the notes a tap at (start, pitch) places, or undefined when no stamp is on. */
  stamp?: (start: number, pitch: number) => NewNote[];
  velocity?: number;
};

export type GestureOutput = {
  /** The notes to draw while the finger is down; undefined clears the draft. */
  draft: (notes: Note[] | undefined) => void;
  select: (ids: string[]) => void;
  box: (box: { a: Pt; b: Pt } | undefined) => void;
  /** The gesture is done: `before` and `after` are the track's notes. The caller turns the difference into one envelope. */
  commit: (label: string, before: Note[], after: Note[]) => void;
  /** A note to hear (a note placed, or dragged to a new pitch). */
  sound: (pitch: number, velocity: number, beats: number, accent?: boolean) => void;
};

type State =
  | { kind: "idle" }
  | { kind: "erase"; ids: Set<string> }
  | { kind: "draw"; start: number; pitch: number; length: number; at: Pt; id: string; before: Note[]; stamped: boolean }
  | { kind: "pending"; hit: { id: string; part: "body" | "end" | "start" }; at: Pt; before: Note[]; grabbed: Note; wasSelected: boolean; selectionAtDown: string[]; offset: number; moved: false }
  | { kind: "moving" | "resizing" | "trimming"; hit: { id: string; part: "body" | "end" | "start" }; at: Pt; before: Note[]; grabbed: Note; ids: string[]; offset: number; lastPitch: number }
  | { kind: "boxing"; at: Pt; before: Note[]; moved: boolean };

export type Gesture = {
  down(p: Pt, mods?: { toggle?: boolean }): void;
  move(p: Pt): void;
  up(p: Pt): void;
  /** Another finger came down, or the browser took the touch: drop the draft, commit nothing. */
  cancel(): void;
  /** The finger has been held still on a note: add it to the selection or take it out. True when it did. */
  longPress(): boolean;
  readonly active: boolean;
  /** True while a press on a note has not yet become a drag (a long press may still fire). */
  readonly pendingOnNote: boolean;
};

export const SLOP = 6;

export function createGesture(getContext: () => GestureContext, out: GestureOutput, slop = SLOP): Gesture {
  let state: State = { kind: "idle" };
  const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) > slop;

  const pitchAt = (c: GestureContext, p: Pt): number | undefined => {
    const row = rowAtY(c.view, p.y);
    const pitch = c.map.pitches[row];
    return pitch === undefined ? undefined : c.lock === undefined ? pitch : nearestInScale(pitch, c.lock);
  };
  const minLength = (c: GestureContext) => Math.max(stepOf(c.grid, c.snap), 1 / 64);
  /** The length a drawn note ends up with: as drawn, or (with the 303 feel) a half-step gate unless it is tied into the next note. */
  const fit = (c: GestureContext, start: number, length: number) => (c.feel303 === true && c.stamp === undefined ? feelDuration(c.notes, start, length, c.grid) : length);

  /** The notes a moving, resizing or trimming gesture means with the pointer at `p`, and how far the grabbed note moved in pitch. */
  const compute = (c: GestureContext, s: Extract<State, { kind: "moving" | "resizing" | "trimming" }>, p: Pt): { notes: Note[]; dPitch: number } => {
    if (s.kind === "moving") {
      const newStart = snapTo(beatAtX(c.view, p.x) - s.offset, c.grid, c.snap);
      const target = pitchByRows(c.map, s.grabbed.pitch, rowAtY(c.view, p.y) - rowAtY(c.view, s.at.y));
      const pitch = c.lock === undefined ? target : nearestInScale(target, c.lock);
      const moved = moveNotes(s.before, s.ids, newStart - s.grabbed.start, pitch - s.grabbed.pitch, c.lengthBeats);
      return { notes: moved.notes, dPitch: moved.dPitch };
    }
    const at = snapTo(beatAtX(c.view, p.x), c.grid, c.snap);
    if (s.kind === "resizing") return { notes: resizeNotes(s.before, s.ids, at - (s.grabbed.start + s.grabbed.duration), minLength(c), c.lengthBeats), dPitch: 0 };
    return { notes: trimStarts(s.before, s.ids, at - s.grabbed.start, minLength(c)), dPitch: 0 };
  };

  const startDraw = (c: GestureContext, p: Pt) => {
    const pitch = pitchAt(c, p);
    if (pitch === undefined) return;
    const start = floorTo(beatAtX(c.view, p.x), c.grid, c.snap);
    if (start >= c.lengthBeats) return;
    const first = fit(c, start, c.newLength);
    const specs: NewNote[] = c.stamp?.(start, pitch) ?? [{ pitch, start, duration: first, velocity: c.velocity }];
    const made = addNotes(c.notes, specs, c.lengthBeats);
    state = { kind: "draw", start, pitch, length: first, at: p, id: made.ids[0] ?? "", before: c.notes, stamped: c.stamp !== undefined };
    out.draft(made.notes);
    out.select(made.ids);
    for (const s of specs.slice(0, 1)) out.sound(s.pitch, s.velocity ?? c.velocity ?? 0.8, Math.min(s.duration, 1), s.accent === true);
  };

  return {
    get active() {
      return state.kind !== "idle";
    },
    get pendingOnNote() {
      return state.kind === "pending";
    },
    down(p, mods = {}) {
      const c = getContext();
      state = { kind: "idle" };
      const hit = hitNote(c.notes, c.view, c.map, p);
      if (c.tool === "erase") {
        const ids = new Set<string>(hit === undefined ? [] : [hit.id]);
        state = { kind: "erase", ids };
        if (ids.size > 0) out.draft(deleteNotes(c.notes, [...ids]));
        return;
      }
      if (hit === undefined) {
        if (c.tool === "draw") startDraw(c, p);
        else state = { kind: "boxing", at: p, before: c.notes, moved: false };
        return;
      }
      const grabbed = c.notes.find((n) => n.id === hit.id)!;
      if (mods.toggle === true) {
        out.select(toggleId(c.selection, hit.id));
        return;
      }
      const selectionAtDown = [...c.selection];
      const wasSelected = selectionAtDown.includes(hit.id);
      if (!wasSelected) out.select([hit.id]);
      state = { kind: "pending", hit, at: p, before: c.notes, grabbed, wasSelected, selectionAtDown, offset: beatAtX(c.view, p.x) - grabbed.start, moved: false };
      // a press on a note sounds it (hearing what you grabbed)
      out.sound(grabbed.pitch, grabbed.velocity, Math.min(grabbed.duration, 1), grabbed.accent);
    },

    move(p) {
      const c = getContext();
      const s = state;
      if (s.kind === "erase") {
        const hit = hitNote(c.notes, c.view, c.map, p);
        if (hit !== undefined && !s.ids.has(hit.id)) {
          s.ids.add(hit.id);
          out.draft(deleteNotes(c.notes, [...s.ids]));
        }
        return;
      }
      if (s.kind === "draw") {
        if (s.stamped) return;
        const end = snapTo(beatAtX(c.view, p.x), c.grid, c.snap);
        const length = fit(c, s.start, far(s.at, p) ? Math.max(minLength(c), end - s.start) : c.newLength);
        if (length === s.length) return;
        state = { ...s, length };
        const made = addNotes(s.before, [{ pitch: s.pitch, start: s.start, duration: length, velocity: c.velocity }], c.lengthBeats);
        out.draft(made.notes);
        return;
      }
      if (s.kind === "boxing") {
        if (!s.moved && !far(s.at, p)) return;
        state = { ...s, moved: true };
        out.box({ a: s.at, b: p });
        out.select(notesInBox(c.notes, c.view, c.map, s.at, p));
        return;
      }
      if (s.kind === "pending") {
        if (!far(s.at, p)) return;
        const ids = s.wasSelected ? s.selectionAtDown : [s.hit.id];
        const kind = s.hit.part === "end" ? "resizing" : s.hit.part === "start" ? "trimming" : "moving";
        state = { kind, hit: s.hit, at: s.at, before: s.before, grabbed: s.grabbed, ids, offset: s.offset, lastPitch: s.grabbed.pitch };
        if (!s.wasSelected) out.select([s.hit.id]);
      }
      const t = state;
      if (t.kind === "moving" || t.kind === "resizing" || t.kind === "trimming") {
        const r = compute(c, t, p);
        out.draft(r.notes);
        const now = t.grabbed.pitch + r.dPitch;
        if (t.kind === "moving" && now !== t.lastPitch) {
          state = { ...t, lastPitch: now };
          out.sound(now, t.grabbed.velocity, Math.min(t.grabbed.duration, 1), t.grabbed.accent);
        }
      }
    },

    up(p) {
      const c = getContext();
      const s = state;
      state = { kind: "idle" };
      if (s.kind === "erase") {
        out.draft(undefined);
        if (s.ids.size > 0) out.commit(s.ids.size === 1 ? "Erase a note" : "Erase notes", c.notes, deleteNotes(c.notes, [...s.ids]));
        return;
      }
      if (s.kind === "draw") {
        out.draft(undefined);
        const specs = s.stamped ? c.stamp?.(s.start, s.pitch) ?? [] : [{ pitch: s.pitch, start: s.start, duration: s.length, velocity: c.velocity }];
        const made = addNotes(s.before, specs, c.lengthBeats);
        if (made.ids.length > 0) out.commit(s.stamped ? "Stamp notes" : "Add a note", s.before, made.notes);
        out.select(made.ids);
        return;
      }
      if (s.kind === "boxing") {
        out.box(undefined);
        if (!s.moved) out.select([]);
        return;
      }
      if (s.kind === "pending") {
        // a tap: a selected note lets go (a single one) or becomes the only one (in a group)
        if (s.wasSelected) out.select(s.selectionAtDown.length > 1 ? [s.hit.id] : []);
        return;
      }
      if (s.kind === "moving" || s.kind === "resizing" || s.kind === "trimming") {
        // The draft was produced from the last move; finish it at the final point so the commit matches what was on screen.
        const final = compute(c, s, p).notes;
        out.draft(undefined);
        out.commit(s.kind === "moving" ? "Move notes" : s.kind === "resizing" ? "Resize notes" : "Trim notes", s.before, final);
      }
    },

    cancel() {
      if (state.kind !== "idle") {
        out.draft(undefined);
        out.box(undefined);
      }
      state = { kind: "idle" };
    },

    longPress() {
      const s = state;
      if (s.kind !== "pending") return false;
      state = { kind: "idle" };
      out.select(toggleId(s.selectionAtDown, s.hit.id));
      return true;
    },
  };
}
